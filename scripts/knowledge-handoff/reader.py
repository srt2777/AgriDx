"""Offline handoff reader. No training, network, model or extra packages."""
from __future__ import annotations

import argparse
from collections import Counter, defaultdict
from contextlib import closing
import gzip
from hashlib import sha256
import json
from pathlib import Path
import re
import sqlite3
import unicodedata
import zlib

HERE = Path(__file__).resolve().parent


def encode(value):
    return json.dumps(value, ensure_ascii=False, separators=(',', ':')).encode()


def require(ok, error):
    if not ok:
        raise ValueError(error)


def folded(value):
    return ' '.join(unicodedata.normalize('NFKC', value).lower().split())


def model_key(value):
    key = re.sub(r'欧豹|系列|平台|拖拉机|[\s\-_/()（）]', '', folded(value))
    return {'3022дц.1': '3022dc.1', 'stα30': 'sta30', 'stα35': 'sta35'}.get(key, key)


def valid_model_locator(raw, model, selected):
    """Validate compact shared lists without treating them as ranges."""
    if not re.match(r'PDF物理第\d+、', raw):
        return bool(selected) and all(page and page in raw for page in selected.split('；'))
    group = re.fullmatch(r'PDF物理第([1-9]\d*(?:、[1-9]\d*)+)页，印刷第([A-Z0-9、-]+)页（([^（）；]+)）', raw)
    if not group or model_key(model) not in {model_key(m) for m in group[3].split('、')}:
        return False
    physical, printed = group[1].split('、'), group[2].split('、')
    if len(physical) != len(printed) or any(not re.fullmatch(r'[A-Z0-9]+(?:-[A-Z0-9]+)*', p) for p in printed):
        return False
    return selected == '；'.join('PDF物理第' + pdf + '页，印刷第' + paper + '页'
                                for pdf, paper in zip(physical, printed))


def digest(file):
    h = sha256()
    with file.open('rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            h.update(block)
    return h.hexdigest()


def rows(root, manifest, name):
    path = root / name
    expected = manifest['files'][name]
    require(not path.is_symlink() and digest(path) == expected['sha256'], '文件校验失败 ' + name)
    n = 0
    with gzip.open(path) as stream:
        for n, line in enumerate(stream, 1):
            yield json.loads(line), line
    require(n == expected['rows'] and digest(path) == expected['sha256'], '文件已变化 ' + name)


def verify_manifest(root, pin):
    blob = (root / 'manifest.json').read_bytes()
    require(sha256(blob).hexdigest() == pin, '清单哈希与固定值不符')
    data = json.loads(blob)
    require(data['schema'] == 'agridx-evidence-v1' and
            re.fullmatch('[a-f0-9]{40}', data['git']['commit']) and
            re.fullmatch('[a-f0-9]{64}', data['snapshotSha256']), '未知的知识快照')
    return data


def verify_view(entry, view, sources):
    c, scope, review = view['citation'], view['scope'], view['review']
    source = sources[c['sourceId']]
    key = entry['entryId'] + '@' + c['sourceId']
    require(view['id'] == key and c['entryId'] == scope['entryId'] == entry['entryId'] and
            source['digest'] == c['sourceSha256'] and c['sourceId'] == scope['sourceId'] and
            c['locator'] == scope['locator'] and c['locator'] and c['version'] == source['source']['version'] and
            c['card'] == entry['index']['knowledge_path'] and scope['scopeBoundary'].strip() and
            view['textSha256'] == sha256(view['text'].encode()).hexdigest(), '证据断链 ' + key)
    # Older v1 snapshots may not project either field. New citations must
    # agree with the exact edition, including the separator and leading zeros.
    if 'publicationNumber' in c:
        number = c['publicationNumber']
        require(number and number == source['source'].get('publication_number') and
                number in view['lookup']['manuals'] and scope.get('requiredManualNumber', number) == number,
                '手册编号与来源不符 ' + key)
    if 'printedIssue' in c:
        issue = c['printedIssue']
        require(issue and issue == source['source'].get('printed_issue') and
                scope.get('requiredManualIssue', issue) == issue, '印次与来源不符 ' + key)
    cleared = review['verification'] == 'verified' and review['sourceCheck'] in ('verified', 'unspecified')
    factual = entry['entryType'] in ('维护/故障知识', '安全操作', '操作/维护知识', '系统安装/调试')
    expected = ('evidence' if factual else 'reference') if cleared else 'quarantine'
    require(view['lane'] == expected, '核验或用途不符 ' + key)


def new_output(path, root):
    resolved = path.resolve()
    require(resolved.is_absolute() and root.resolve() not in resolved.parents and
            not any((p / 'manifest.json').exists() for p in resolved.parents) and
            not any((p / '.git').exists() for p in resolved.parents), '输出必须放在快照和 Git 工作树之外')
    with path.open('xb'):
        pass


def make_index(root, pin, target):
    manifest = verify_manifest(root, pin)
    sources = {}
    for row, _ in rows(root, manifest, 'sources.jsonl.gz'):
        key = row['source']['source_id']
        require(key not in sources and sha256(encode(row['source'])).hexdigest() == row['digest'], '来源记录不符 ' + key)
        sources[key] = row
    require(len(sources) == manifest['counts']['sources'], '来源数量不符')
    new_output(target, root)
    try:
        with closing(sqlite3.connect(target)) as db, db:
            db.executescript("""
              PRAGMA temp_store=FILE;
              CREATE TABLE metadata(pin TEXT PRIMARY KEY, manifest BLOB);
              CREATE TABLE entries(id TEXT PRIMARY KEY, data BLOB);
              CREATE TABLE views(id TEXT PRIMARY KEY, entry TEXT, lane TEXT, brand TEXT, source TEXT, title TEXT);
              CREATE TABLE terms(kind TEXT, term TEXT, row INTEGER);
            """)
            stats = Counter()
            lanes = Counter()
            reviews = Counter()
            for entry, line in rows(root, manifest, 'entries.jsonl.gz'):
                key = entry['entryId']
                views = entry['views']
                require(views and entry['index']['entry_id'] == key and
                        entry['index']['source_id'] == views[0]['citation']['sourceId'] and
                        all(x['primary'] == (i == 0) for i, x in enumerate(views)) and
                        all(f in manifest['reviewFiles'] for f in entry['lineage']['reviewPaths']), '条目或复核依据不符 ' + key)
                db.execute('INSERT INTO entries VALUES(?,?)', (key, zlib.compress(line, 1)))
                stats['formal'] += 1
                stats['entriesWithVerifiedEvidence'] += any(v['lane'] == 'evidence' for v in views)
                for v in views:
                    verify_view(entry, v, sources)
                    k = v['lookup']
                    lanes[v['lane']] += 1
                    reviews[v['review']['verification']] += 1
                    stats['views'] += 1
                    stats['codedViews'] += bool(k['faultCodes'])
                    rid = db.execute('INSERT INTO views VALUES(?,?,?,?,?,?)', (
                        v['id'], key, v['lane'], folded(entry['brand']), v['citation']['sourceId'], entry['title'])).lastrowid
                    tokens = {(kind, folded(value), rid)
                              for kind in ('models', 'manuals', 'faultCodes', 'keywords')
                              for value in k[kind] if value.strip()}
                    db.executemany('INSERT INTO terms VALUES(?,?,?)', sorted(tokens))
            count = manifest['counts']
            require(all(count[k] == n for k, n in stats.items()) and lanes == count['byLane']
                    and reviews == count['byVerification'], '全量审计计数不符')
            db.execute('CREATE INDEX exact_term ON terms(kind,term,row)')
            db.execute('CREATE INDEX by_source ON views(source,lane)')
            db.execute('INSERT INTO metadata VALUES(?,?)', (pin, encode(manifest)))
            require(db.execute('PRAGMA quick_check').fetchone()[0] == 'ok', '索引校验失败')
        return dict(stats, byLane=dict(lanes), manifestSha256=pin, bytes=target.stat().st_size)
    except BaseException:
        target.unlink(missing_ok=True)
        raise


def view_by_id(db, key, lane='evidence'):
    row = db.execute('SELECT data FROM entries JOIN views ON entries.id=views.entry WHERE views.id=? AND lane=?',
                     (key, lane)).fetchone()
    require(row, '未知证据或不在指定核验范围 ' + key)
    entry = json.loads(zlib.decompress(row[0]))
    return entry, next(v for v in entry['views'] if v['id'] == key)


def match(db, *, brand=None, model=None, code=None, keyword=None, manual=None, source=None,
          evidence=None, lane='evidence', limit=10, issue=None, market=None, serial=None,
          configuration=None, drive=None, service=None, attachment=None, engine=None, emission=None, contains=None):
    require(1 <= limit <= 100 and any((brand, model, code, keyword, manual, source, evidence)), '需要检索条件和有效上限')
    require(all(x is None or x.strip() for x in (brand, model, code, keyword, manual, source, evidence,
            issue, market, serial, configuration, drive, service, attachment, engine, emission, contains)), '空过滤条件')
    checks = ['lane=?']
    values = [lane]
    # Start from the most selective posting list and probe the other
    # dimensions by (kind, term, row) instead of materialising every model.
    table, order = 'views', 'views.rowid'
    # Match whole identifiers. Retain every digit, prefix, separator and suffix.
    if manual:
        manual = re.sub(r'^(om[a-z]{1,5}) (\d{5,7}[a-z]?)$', r'\1\2', folded(manual))
    if code:
        code = re.sub(r'^([a-z]{2,8})(\d{1,7}\.\d{1,2})$', r'\1 \2', folded(code))
    for name, term in [('faultCodes', code), ('keywords', keyword), ('models', model), ('manuals', manual)]:
        if term is not None:
            # The evidence key is unique. Probe its term memberships directly
            # instead of scanning every row of the model or manual.
            if table == 'views' and not evidence:
                table = 'terms AS first CROSS JOIN views ON first.row=views.rowid'
                order = 'first.row'
                checks.append('first.kind=? AND first.term=?')
            else:
                checks.append('EXISTS (SELECT 1 FROM terms AS t WHERE t.kind=? AND t.term=? AND t.row=views.rowid)')
            values.extend([name, model_key(term) if name == 'models' else folded(term)])
    for name, term in [('brand', folded(brand) if brand is not None else None), ('source', source), ('id', evidence)]:
        if term is not None:
            checks.append(name + '=?')
            values.append(term)
    attributes = dict(requiredMarket=market, configuration=configuration,
                      requiredServiceOption=service, requiredAttachment=attachment,
                      emissionStage=emission)
    if serial is not None:
        serial = serial.upper()
        require(re.fullmatch(r'\d{5,6}|[A-Z]{1,2}\d{6}|[A-Z][A-Z0-9]{9}\d{7}', serial), '序列号格式错误')
    sql = 'SELECT id FROM ' + table + ' WHERE ' + ' AND '.join(checks) + ' ORDER BY ' + order
    for key, in db.execute(sql, values):
        entry, view = view_by_id(db, key, lane)
        scope = view['scope']
        if issue is not None:
            actual_issue = scope.get('requiredManualIssue') or view['citation'].get('printedIssue')
            if not actual_issue or folded(actual_issue) != folded(issue):
                continue
        if any(folded(scope.get(k, '')) != folded(v) for k, v in attributes.items() if v is not None):
            continue
        if engine is not None:
            # Several speed tables list engine options by exact tractor model.
            # Never use a sibling model's engine as an applicable variant.
            direct = scope.get('engineModel')
            engines = [direct] if direct else scope.get('modelEngines', {}).get(model_key(model or ''), [])
            if not any(folded(name) == folded(engine) for name in engines):
                continue
        # In the A0 combined table the MC tractors share the PowrQuad
        # column only. A text filter must not restore the RC-only option.
        if scope.get('requiredManualNumber') == 'OMAL226282' and model_key(model or '').endswith('mc'):
            if (re.fullmatch(r'表速配置aq4024[wnhx][sc]', folded(keyword or ''))
                    or re.search(r'auto\s*quad|表速配置aq4024[wnhx][sc]', folded(contains or ''))):
                continue
        if drive is not None:
            actual = scope.get('driveConfiguration') or scope.get('modelDrives', {}).get(model_key(model or ''))
            if not actual or folded(actual) != folded(drive):
                continue
        if serial is not None:
            low, high = scope.get('minimumMachineSerial'), scope.get('maximumMachineSerial')
            prefix = 10 if len(serial) == 17 else max(0, len(serial) - 6)
            if (not low or len(serial) != len(low) or serial[:prefix] != low[:prefix] or
                    serial < low or (high and serial > high)):
                continue
        if contains is not None and folded(contains) not in folded(entry['title'] + '\n' + view['text']):
            continue
        result = {'entryId': entry['entryId'], 'title': entry['title'], 'entryType': entry['entryType'],
                  'lineage': entry['lineage'], 'evidence': view}
        # The complete cited evidence and its revision never change at lookup.
        locators = view['citation'].get('locatorsByModel')
        if model and locators is not None:
            locator = locators.get(model_key(model))
            require(valid_model_locator(view['citation']['locator'], model, locator),
                    '机型对应的页码缺失或与原引用不一致')
            result['modelLocator'] = locator
        yield result
        limit -= 1
        if not limit:
            return


def guards(entry, scenario):
    """Conservative isolation. Alternate editions, even unused ones, can bridge two samples."""
    tokens = set()

    def add(kind, value):
        if value:
            tokens.add(kind + ':' + sha256(folded(value).encode()).hexdigest())

    add('scenario', scenario)
    add('entry', entry['entryId'])
    add('case', entry['index'].get('case_key'))
    add('title', re.sub(r'[\s\W_]+', '', folded(entry['title'])))
    for v in entry['views']:
        c = v['citation']
        add('source', c['sourceId'])
        add('original', c['originalSha256'])
        add('url', c['url'].split('#')[0])
        for manual in v['lookup']['manuals']:
            add('manual', manual)
        for model in v['lookup']['models']:
            add('model', model_key(model))
        for label, phrase in re.findall(r'^[-*] *(故障现象|手册要点|原件要点|事实)[:：] *(.+)$', v['text'], re.M):
            add('statement', re.sub(r'[\s\W_]+', '', folded(phrase)))
    return tokens


def group_plan(db, requests, manifest, pin, prior=()):
    """Return references and locked groups, never examples, prompts or model outputs."""
    owner, parent, sizes, members, seen = {}, {}, {}, [], set()

    def root(x):
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    def connect(i, keys):
        parent[i], sizes[i] = i, 1
        for key in keys:
            left, right = root(i), root(owner.setdefault(key, i))
            if left != right:
                if sizes[left] < sizes[right]:
                    left, right = right, left
                parent[right] = left
                sizes[left] += sizes[right]

    def record(keys, split, row):
        require(split in ('train', 'validation', 'test', 'auto') and keys, '分组或用途无效')
        connect(len(members), keys)
        members.append((keys, split, row))

    for lock in prior:
        require(lock.get('schema') == 'agridx-group-v1' and lock['split'] in ('train', 'validation', 'test')
                and all(re.fullmatch(r'[a-z]+:[0-9a-f]{64}', key) for key in lock['guards']), '旧分组锁无效')
        record(set(lock['guards']), lock['split'], None)
    for item in requests:
        label, scenario, ids = item['id'], item['scenario'], item['evidence']
        require(isinstance(label, str) and re.fullmatch(r'[A-Za-z0-9_.:-]{1,160}', label) and label not in seen,
                '需要唯一的派生记录编号')
        require(isinstance(scenario, str) and re.fullmatch(r'[\w./:-]{1,128}', scenario) and
                folded(scenario) not in ('unknown', '未知', '待核', 'other', '其他'), '必须先标注可复用的场景类别')
        require(isinstance(ids, list) and ids and all(isinstance(key, str) for key in ids)
                and len(ids) == len(set(ids)), '需要无重复的证据编号')
        seen.add(label)
        keys = {'sample:' + sha256(label.encode()).hexdigest()}
        refs = []
        for key in ids:
            entry, v = view_by_id(db, key)
            require(v['scope'].get('models') and v['lookup']['models'], '缺少明确机型，排除 ' + key)
            keys.update(guards(entry, scenario))
            refs.append({'id': key, 'revision': v['revision'], 'textSha256': v['textSha256'],
                         'lineage': entry['lineage'], 'review': v['review'],
                         'citation': v['citation'], 'scope': v['scope']})
        record(keys, item.get('split', 'auto'), {'id': label, 'scenario': scenario, 'evidence': refs})
    require(seen, '未提供带场景的候选记录')
    groups, locks = defaultdict(set), {}
    for i, (keys, split, _) in enumerate(members):
        cluster = root(i)
        groups[cluster].update(keys)
        if split != 'auto':
            require(locks.setdefault(cluster, split) == split, '存在跨用途泄漏，同来源、机型、场景或重复事实不得跨组')
    group_info = {}
    for cluster, keys in groups.items():
        gid = sha256(encode(sorted(keys))).hexdigest()
        bucket = int(gid[:8], 16) % 10
        group_info[cluster] = (gid, locks.get(cluster, 'test' if bucket == 9 else 'validation' if bucket == 8 else 'train'))
    for i, (keys, _, row) in enumerate(members):
        if row is None:
            continue
        group, split = group_info[root(i)]
        yield {'schema': 'agridx-group-v1', 'manifestSha256': pin, 'git': manifest['git']['commit'],
               'snapshotSha256': manifest['snapshotSha256'], 'group': group, 'split': split,
               'guards': sorted(keys), **row}


def read_lines(file):
    with file.open(encoding='utf8') as stream:
        for line in stream:
            if line.strip():
                yield json.loads(line)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--pin', required=True, help='trusted manifest SHA-256')
    parser.add_argument('--index', type=Path, required=True, help='local derived SQLite file')
    sub = parser.add_subparsers(dest='command', required=True)
    check = sub.add_parser('index')
    check.add_argument('snapshot', type=Path)
    query = sub.add_parser('lookup')
    for name in ('model', 'brand', 'manual', 'source', 'code', 'keyword', 'evidence', 'serial', 'issue',
                 'market', 'configuration', 'drive', 'service', 'attachment', 'engine', 'emission', 'contains'):
        query.add_argument('--' + name)
    query.add_argument('--lane', choices=['evidence', 'reference', 'quarantine'], default='evidence')
    query.add_argument('--limit', type=int, default=10)
    plan = sub.add_parser('plan')
    plan.add_argument('requests', type=Path)
    plan.add_argument('--out', type=Path, required=True)
    plan.add_argument('--prior', type=Path, action='append', default=[])
    args = parser.parse_args()
    target, pin, command = args.index, args.pin, args.command
    if command == 'index':
        print(json.dumps(make_index(args.snapshot, pin, target)))
        return
    with closing(sqlite3.connect(target.resolve().as_uri() + '?mode=ro', uri=True)) as db:
        db.execute('PRAGMA trusted_schema=OFF')
        meta = db.execute('SELECT manifest FROM metadata WHERE pin=?', (pin,)).fetchone()
        require(meta, '索引与固定快照不匹配')
        manifest = json.loads(meta[0])
        if command == 'lookup':
            options = {k: v for k, v in vars(args).items() if k not in ('index', 'pin', 'command')}
            for row in match(db, **options):
                print(encode({'manifestSha256': pin, 'git': manifest['git']['commit'], **row}).decode())
        else:
            previous = (row for path in args.prior for row in read_lines(path))
            groups = group_plan(db, read_lines(args.requests), manifest, pin, previous)
            split_counts = Counter()
            new_output(args.out, HERE)
            try:
                with args.out.open('wb') as output:
                    for row in groups:
                        split_counts[row['split']] += 1
                        output.write(encode(row) + b'\n')
            except BaseException:
                args.out.unlink(missing_ok=True)
                raise
            print(json.dumps({'groupedReferences': split_counts, 'sha256': digest(args.out)}))


if __name__ == '__main__':
    try:
        main()
    except (OSError, KeyError, ValueError, sqlite3.Error) as exc:
        raise SystemExit(str(exc)) from exc
