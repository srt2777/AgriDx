#!/usr/bin/env python3
"""离线语义去重预审：在 3.4.10 语义候选（语义去重.py / knowledge_semantic.scan）之上
1) 折叠同来源、只差机型的模板条目为范围变体簇（只加标签）；
2) 对其余高相似候选分级：跨来源为 dup_candidate / conflict_candidate（送审），同来源为 same_source_similar（只报告）；
3) 可选调用外部 AI 预审器（默认关闭），写 JSON 结论；
4) 按 pair_id 增量合并到人工审核文件 dedup-review.jsonl。
永不删除、永不修改条目或正文；不接入诊断服务。"""
import argparse
import array
import collections
import datetime
import functools
import gc
import hashlib
import itertools
import json
import os
from pathlib import Path
import re
import shlex
import shutil
import struct
import subprocess
import sys

sys.dont_write_bytecode = True
from archive_index import archive_entry_rows
from knowledge_quality import atomic_write, safe_output
import knowledge_semantic as semantic
from semantic_relations import normalized_card_line, protection_reasons, section_protections
from knowledge_semantic import scan, validator

KB_ROOT = Path('知识库/整理后的知识库/农用拖拉机知识库')
REVIEW_FILE = KB_ROOT / 'dedup-review.jsonl'
DECISIONS = ('pending', 'keep', 'merge', 'supersede', 'conflict')
AI_RELATIONS = ('duplicate', 'complementary', 'scope_variant', 'conflict', 'unrelated', 'uncertain')
REVIEW_TIERS = ('dup_candidate', 'conflict_candidate')
PROMPT = """你是农机维修知识库审核助手。比较下面两条知识（正文与元数据），只依据给出的文字判断关系。
relation 取 duplicate|complementary|scope_variant|conflict|unrelated|uncertain；不确定时必须判 uncertain。
机型、配置、排放、Section/页码、数值、单位、否定或安全限制不同，不能判 duplicate。
只输出 JSON：{"relation":..., "keep_both": true|false, "reason": "...", "evidence_spans": ["原文片段", ...]}"""


def norm(text):
    # Neither the identifiers nor Unicode composition cross a newline.
    return ''.join(map(_norm_line, text.split('\n')))


@functools.lru_cache(maxsize=8192)
def _norm_line(text):
    text = normalized_card_line(text)
    text = re.sub(r'(src|kb)[-\w]+', '', text)
    return re.sub(r'[\W_]+', '', text)


def shingles(text, n=3):
    return {text[i:i + n] for i in range(max(1, len(text) - n + 1))}


def jaccard(a, b):
    if not a or not b:
        return 0.0
    shared = len(a & b)
    return shared / (len(a) + len(b) - shared)


def load_entries(repo, *, indexed=None, audit=None):
    # In check mode the audit has already loaded these exact JSONL rows.
    # Preserve this reader's own section boundaries, including ### headers.
    entries = indexed if indexed is not None else {
        entry['entry_id']: entry for entry in archive_entry_rows(repo / KB_ROOT)}

    ids_by_path = collections.defaultdict(set)
    for eid, entry in entries.items():
        ids_by_path[entry['knowledge_path']].add(eid)

    sections = re.compile(r'^##+ ', re.M)
    bodies = {}
    for path, ids in ids_by_path.items():
        lengths = {len(eid) for eid in ids}
        if audit is not None:
            resolved = audit.input_paths.get((path, '知识库/整理后的知识库'))
            if resolved in audit.canonical_cards:
                # This reader matches the first prefix (so KB-A can
                # legitimately select KB-AB). Preserve that order for
                # every distinct length, including non-indexed headers.
                for section in audit.documents[resolved].values():
                    for length in lengths:
                        eid = section['heading'][:length]
                        if len(eid) == length and eid in ids:
                            bodies.setdefault(eid, section['body'])
                continue
        text = (repo / path).read_text(encoding='utf8')
        # Search for headings once. A final unterminated header still
        # ends the preceding body, but has no body of its own.
        headings = list(sections.finditer(text))
        for i, match in enumerate(headings):
            end = headings[i + 1].start() if i + 1 < len(headings) else len(text)
            position = text.find('\n', match.end(), end)
            if position == -1:
                continue
            heading, body = text[match.end():position], text[position + 1:end]
            for length in lengths:
                eid = heading[:length]
                if len(eid) == length and eid in ids:
                    bodies.setdefault(eid, body.strip())
    return {eid: {**entry, 'body': bodies.get(eid, '')} for eid, entry in entries.items()}


def template_key(entry):
    """机型名、编号、Section/Group 号换成占位符后的正文骨架。"""
    text = entry['title'] + '\n' + entry['body']
    models = {entry.get('model', '')} | set(re.findall(r'[“"]([^”"]{2,40})[”"]', text))
    for model in sorted((m for m in models if m and re.search(r'\d', m)), key=len, reverse=True):
        text = text.replace(model, '<M>')
    text = re.sub(r'(?i)\b(section|group)\s*\d+', r'\1#', text)
    return norm(re.sub(r'\d+', '#', text))


def fold_templates(entries):
    # A source with only one model cannot form a scope-variant cluster.
    different_models = collections.defaultdict(set)
    for e in entries.values():
        different_models[e['source_id']].add(e.get('model'))
    groups = collections.defaultdict(list)
    for eid, e in entries.items():
        if len(different_models[e['source_id']]) < 2:
            continue
        groups[(e['source_id'], template_key(e))].append(eid)
    clusters, member_of = [], {}
    for (source, _), ids in groups.items():
        if len(ids) > 1 and len({entries[i].get('model') for i in ids}) > 1:
            cid = 'TG-' + hashlib.sha256('\n'.join(sorted(ids)).encode()).hexdigest()[:16]
            clusters.append({'cluster_id': cid, 'tier': 'scope_variant', 'source_id': source,
                             'members': sorted(ids), 'models': sorted({entries[i].get('model', '') for i in ids})})
            for i in ids:
                member_of[i] = cid
    return clusters, member_of


def classify(relations, entries, member_of, threshold, *, reasons_for=None, batch_scores=None):
    normalized = {}

    # Same-source comparisons dominate for long tables. Each source gets
    # a local bit position for each distinct trigram, without hashing or
    # truncation. Cap the mask width to keep very large sources bounded.
    # Cross-source and wider rows use the same global exact sets as before.
    vocabulary = collections.defaultdict(itertools.count().__next__)
    encoded = {}
    masks = {}
    per_source = {}
    cap = 12288

    def encode(eid):
        if eid not in encoded:
            grams = shingles(normalized.get(eid, ''))
            encoded[eid] = array.array('I', map(vocabulary.__getitem__, grams))
        return encoded[eid]

    def mask(eid, source):
        if eid not in masks:
            if source not in per_source:
                per_source[source] = collections.defaultdict(itertools.count().__next__)
            positions = per_source[source]
            if len(positions) >= cap:
                return None
            slots = list(map(positions.__getitem__, encoded[eid]))
            if len(positions) >= cap:
                return None
            packed = bytearray((len(positions) + 7) // 8)
            for slot in slots:
                packed[slot >> 3] |= 1 << (slot & 7)
            masks[eid] = int.from_bytes(packed, 'little')
        return masks[eid]

    @functools.lru_cache(maxsize=16384)
    def sh(eid):
        return set(encoded[eid])

    # Each distinct shingle toggles one bit. Applying XOR to two
    # signatures cancels shared shingles. Collisions only reduce the
    # count, so the exact intersection can never exceed this upper bound.
    @functools.lru_cache(maxsize=65536)
    def signature(eid):
        flags = bytearray(256)
        for slot in encoded[eid]:
            flags[(slot >> 3) & 255] ^= 1 << (slot & 7)
        return int.from_bytes(flags, 'little')

    exact = collections.defaultdict(list)
    for eid, e in entries.items():
        if e['body']:
            normalized[eid] = norm(e['body'])
            exact[normalized[eid]].append(eid)
    pairs = {}
    if batch_scores:
        candidates = ((a, b, None, None, score) for a, b, score in batch_scores(normalized))
    elif reasons_for is None:
        candidates = ((r['left_entry_id'], r['right_entry_id'], r.get('reasons', []),
                       r.get('semantic_similarity'), None) for r in relations)
    else:
        candidates = ((a, b, None, None, None) for a, b in relations)
    # The original shingles() returns one item even for a short string.
    # Matching nonempty bodies with identical normalized text score one.
    exact_pairs = ((a, b, [], None, 1.0) for ids in exact.values() for a, b in itertools.combinations(ids, 2))
    for a, b, reasons, cosine, score in itertools.chain(candidates, exact_pairs):
        if a > b:
            a, b = b, a
        if (a, b) in pairs or a not in entries or b not in entries:
            continue
        if member_of.get(a) and member_of.get(a) == member_of.get(b):
            continue  # 同模板簇：范围变体，整簇只审一次
        if score is None:
            left, right = encode(a), encode(b)
            # Intersection cannot exceed the smaller set and union cannot
            # be smaller than the larger one. Equality must still be checked.
            n, m = len(left), len(right)
            if max(n, m) and min(n, m) / max(n, m) < threshold:
                continue
            source = entries[a]['source_id']
            if source == entries[b]['source_id'] and (ma := mask(a, source)) is not None and (mb := mask(b, source)) is not None:
                shared = (ma & mb).bit_count()
                score = shared / (n + m - shared) if shared else 0.0
            else:
                delta = (signature(a) ^ signature(b)).bit_count()
                if n + m and (n + m - delta) / (n + m + delta) < threshold:
                    continue
                score = jaccard(sh(a), sh(b))
        if score < threshold:
            continue
        # Exact-only pairs never had relation reasons. Defer only the lexical
        # relations, preserving their precedence over exact matches.
        cross = entries[a]['source_id'] != entries[b]['source_id']
        # Within a single source the output is always same_source_similar,
        # independent of the relation's reasons. Retain the pair and score.
        if reasons is None and cross:
            reasons = reasons_for(a, b)
        risky = cross and any(re.search('数值|单位|否定|安全', reason) for reason in reasons)
        # 同来源高相似多为同一手册模板下的不同主题（如不同 Section），只入报告不送审
        tier = ('conflict_candidate' if risky else 'dup_candidate') if cross else 'same_source_similar'
        pairs[(a, b)] = {
            'pair_id': 'DP-' + hashlib.sha256(f'{a}\n{b}'.encode()).hexdigest()[:16], 'a': a, 'b': b,
            'jaccard': round(score, 4), 'cosine': cosine,
            'cross_source': cross, 'tier': tier}
    signature.cache_clear()
    sh.cache_clear()
    return sorted(pairs.values(), key=lambda p: p['pair_id'])


class NoReviewer:
    """默认：不调用 AI，不生成结论。"""
    identity = None

    def review(self, payload):
        return None


class CommandReviewer:
    """外部预审器：命令从 stdin 读一对 JSON，向 stdout 写结论 JSON。由维护者显式配置、离线运行。"""

    def __init__(self, command, timeout=120):
        self.argv = shlex.split(command)
        self.timeout = timeout
        self.identity = os.environ.get('AGRIDX_DEDUP_REVIEWER_MODEL') or self.argv[0]

    def review(self, payload):
        done = subprocess.run(self.argv, input=json.dumps(payload, ensure_ascii=False), capture_output=True,
                              text=True, encoding='utf8', timeout=self.timeout, check=False)
        if done.returncode != 0:
            raise RuntimeError(f'预审器退出码 {done.returncode}')
        return validate_verdict(json.loads(done.stdout))


def validate_verdict(verdict):
    if not isinstance(verdict, dict) or verdict.get('relation') not in AI_RELATIONS \
            or not isinstance(verdict.get('keep_both'), bool) or not isinstance(verdict.get('reason'), str) \
            or not isinstance(verdict.get('evidence_spans', []), list):
        raise ValueError('预审结论 JSON 字段不合规')
    return {k: verdict[k] for k in ('relation', 'keep_both', 'reason')} | {
        'evidence_spans': [str(s) for s in verdict.get('evidence_spans', [])][:8]}


def payload_for(pair, entries):
    side = lambda eid: {k: entries[eid].get(k) for k in ('entry_id', 'brand', 'model', 'title', 'source_id', 'locator', 'body')}
    return {'prompt': PROMPT, 'pair_id': pair['pair_id'], 'tier': pair['tier'], 'a': side(pair['a']), 'b': side(pair['b'])}


def read_review(path):
    rows = {}
    if path.exists():
        for line in path.read_text(encoding='utf8').splitlines():
            if line.strip():
                row = json.loads(line)
                if row.get('decision') not in DECISIONS:
                    raise ValueError(f"{row.get('pair_id')} 的 decision 须为 {'|'.join(DECISIONS)}")
                rows[row['pair_id']] = row
    return rows


def merge_review(existing, pairs, verdicts, kb_version, ai_model):
    """新候选追加为 pending；已有行可补空的 AI 建议结论，人工决定字段不变；消失的候选保留原行。"""
    rows = dict(existing)
    for p in pairs:
        if p['tier'] not in REVIEW_TIERS:
            continue
        row = rows.get(p['pair_id']) or {
            'pair_id': p['pair_id'], 'a': p['a'], 'b': p['b'], 'jaccard': p['jaccard'], 'cosine': p['cosine'],
            'tier': p['tier'], 'ai_verdict': None, 'ai_model': None, 'reviewer': None,
            'decision': 'pending', 'decided_at': None, 'kb_version': kb_version}
        # 只填空的 ai_verdict；不改 decision/reviewer/decided_at（人工决定保留）
        if p['pair_id'] in verdicts and not row.get('ai_verdict'):
            row = {**row, 'ai_verdict': verdicts[p['pair_id']], 'ai_model': ai_model}
        rows[p['pair_id']] = row
    return [rows[k] for k in sorted(rows)]


def unreviewed(rows, pairs):
    decided = {r['pair_id'] for r in rows if r['decision'] != 'pending'}
    return [p for p in pairs if p['tier'] in REVIEW_TIERS and p['pair_id'] not in decided]


def ensure_valid(quality):
    if quality['summary']['errors']:
        errors = quality.get('errors', [])[:3]
        raise RuntimeError(f'质量检查存在错误，预审中止：{json.dumps(errors, ensure_ascii=False)[:600]}')


def _can_overlap(count):
    # A fork shares the checked archive but scoring dirties many pages.
    # Reserve a separate budget for that copy and for the product arrays.
    # Never fork threaded, non-Linux or memory-constrained applications.
    if sys.platform != 'linux' or count < 200000:
        return False
    try:
        if len(os.listdir('/proc/self/task')) != 1 or len(os.sched_getaffinity(0)) < 2:
            return False
        available = next(int(s.split()[1]) for s in Path('/proc/meminfo').read_text().splitlines()
                         if s.startswith('MemAvailable:')) * 1024
        group = Path('/sys/fs/cgroup')
        if (group / 'memory.max').is_file():
            limit = (group / 'memory.max').read_text().strip()
            if limit != 'max':
                used = dict(line.split() for line in (group / 'memory.stat').read_text().splitlines())
                available = min(available, int(limit) - sum(int(used[k]) for k in ('anon', 'shmem', 'kernel')))
        return available >= max(4 * 1024 ** 3, count * 14500)
    except (AttributeError, KeyError, OSError, ValueError, StopIteration):
        return False


def _candidate_blocks(keys, blocks):
    for first, data in zip(range(0, len(keys), 1024), blocks, strict=True):
        offsets = memoryview(data).cast('I')
        end = min(first + 1024, len(keys))
        slot = 0
        rows = []
        for _ in range(first, end):
            if slot >= len(offsets) or slot + offsets[slot] >= len(offsets):
                raise RuntimeError('Incomplete candidate block')
            size = offsets[slot]
            rows.append(offsets[slot + 1:slot + 1 + size])
            slot += 1 + size
        if slot != len(offsets):
            raise RuntimeError('Unexpected candidate offsets')
        pairs = array.array('I')
        for index, neighbours in enumerate(rows, first):
            if neighbours:
                for other in sorted(set(neighbours)):
                    if not index < other < len(keys):
                        raise RuntimeError('Invalid candidate position')
                    pairs.append(index)
                    pairs.append(other)
        yield pairs


def _unpack_candidates(keys, blocks):
    for pairs in _candidate_blocks(keys, blocks):
        for a, b in struct.iter_unpack('=II', pairs):
            yield keys[a], keys[b]


def _batch_scores(node, normalized, keys, blocks):
    # Only transmit normalized text and dense row positions, in the same
    # order used by the Python reader. Keep raw evidence, risk checks,
    # exact matches, thresholds, scores and review decisions in Python.
    tool = Path(__file__).with_name('semantic-intersections.mjs')
    with subprocess.Popen([node, str(tool)], stdin=subprocess.PIPE, stdout=subprocess.PIPE) as process:
        def write(data):
            process.stdin.write(struct.pack('<I', len(data)))
            process.stdin.write(data)

        try:
            process.stdin.write(struct.pack('<I', len(keys)))
            for first in range(0, len(keys), 1024):
                rows = [normalized.get(key, '') for key in keys[first:first + 1024]]
                write(json.dumps(rows, ensure_ascii=False).encode('utf8'))
            for pairs in _candidate_blocks(keys, blocks):
                write(memoryview(pairs).cast('B'))
                process.stdin.flush()
                size = len(pairs) * 8
                result = process.stdout.read(size)
                if len(result) != size:
                    raise RuntimeError('Incomplete intersection block')
                for i, (a, b, common, total) in enumerate(struct.iter_unpack('<IIII', result)):
                    if pairs[2*i] != a or pairs[2*i+1] != b or not total or common > total:
                        raise RuntimeError('Invalid intersection record')
                    yield keys[a], keys[b], common / total
            process.stdin.close()
            if process.stdout.read(1) or process.wait():
                raise RuntimeError('Unfinished intersection stream')
        finally:
            if process.poll() is None:
                process.terminate()
                process.wait()


def screen(repo, threshold):
    """Same rules and candidates as scan() without materializing a second report.

    This mode has no embeddings, reviewer, file writes or relation report. Keep
    the complete archive audit and stable-input check. Evaluate the original
    relation safety checks for cross-source candidates that survive the original
    template and Jaccard filters. Same-source pairs keep their own tier.
    """
    audit = validator.ArchiveAudit(repo, {}, None, False)
    worker = reader = None
    keys = []
    by_source = {}
    by_id = {}

    def feature(identity):
        row = by_id[identity]
        section = documents[row['knowledge_path']][identity]
        return semantic.extract_features(row, by_source[row['source_id']], section, recall_only=True)

    documents = {}

    def index(sources, records):
        nonlocal worker, reader, keys, by_id, by_source
        if not _can_overlap(len(records)):
            return
        # Validate paths in the parent. A child receives only the same
        # parsed objects by copy-on-write, and never reopens source files.
        # Leave incomplete rows, duplicate IDs and malformed inputs to
        # the validator. No pair can be published before ensure_valid().
        try:
            by_source = {row['source_id']: row for row in sources}
            by_id = {row['entry_id']: row for _, row in records}
            if len(by_id) != len(records) or len(by_source) != len(sources):
                return
            for key, row in by_id.items():
                file = row['knowledge_path']
                if file not in documents:
                    audit.dependency(file, '知识库/整理后的知识库')
                    documents[file] = audit.document(file)
                if key not in documents[file] or row['source_id'] not in by_source:
                    return
            keys = sorted(by_id)
        except (TypeError, KeyError, ValueError, OSError):
            return
        import multiprocessing
        ctx = multiprocessing.get_context('fork')
        reader, writer = ctx.Pipe(duplex=False)
        try:
            process = ctx.Process(target=compute, args=(writer,))
            process.start()
            worker = process
        finally:
            writer.close()

    @functools.lru_cache(maxsize=16384)
    def protections(identity):
        row = entries[identity]
        return section_protections(row, audit.document(row['knowledge_path'])[identity])

    def reasons_for(a, b):
        # Same safety tier as classify(). Only differences in numbers,
        # negations and safety constraints can yield a conflict candidate.
        return protection_reasons(protections(a), protections(b))

    def compute(sink=None):
        return semantic.lexical_candidates(by_id, semantic.DEFAULT_TOP_K, pairs_only=True,
                                           ordered=True, feature_for=feature, ordered_sink=sink)

    def receive():
        # Never read a partial list as an empty result.
        try:
            blocks = [reader.recv_bytes() for _ in range(0, len(keys), 1024)]
        except EOFError as error:
            raise RuntimeError('Incomplete candidate stream') from error
        worker.join()
        if worker.exitcode != 0:
            raise RuntimeError('Candidate scoring process failed')
        return blocks

    try:
        report, sources, records = audit.run_with_records(on_index=index)
        ensure_valid(report)
        del report
        if worker is None:
            by_source = {row['source_id']: row for row in sources}
            by_id = {row['entry_id']: row for _, row in records}
            for row in by_id.values():
                file = row['knowledge_path']
                if file not in documents:
                    documents[file] = audit.document(file)
        del records
        candidates = compute() if worker is None else None
        entries = load_entries(repo, indexed=by_id, audit=audit)
        del by_id
        clusters, member_of = fold_templates(entries)
        # Node is already used by the application. Keep the standalone
        # Python path available without it, including for small archives.
        node = shutil.which('node') if worker and sys.byteorder == 'little' and array.array('I').itemsize == 4 else None
        if node and Path(__file__).with_name('semantic-intersections.mjs').is_file():
            pairs = classify(None, entries, member_of, threshold, reasons_for=reasons_for,
                             batch_scores=lambda normalized: _batch_scores(node, normalized, keys, receive()))
        else:
            if worker is not None:
                candidates = _unpack_candidates(keys, receive())
            pairs = classify(candidates, entries, member_of, threshold, reasons_for=reasons_for)
    finally:
        if reader is not None:
            reader.close()
        if worker is not None:
            if worker.is_alive():
                worker.terminate()
            worker.join()
            worker.close()
    semantic.assert_stable(audit, hash_content=True)
    return entries, clusters, pairs


def main():
    parser = argparse.ArgumentParser(description='离线语义去重预审；只出标签、结论和待审记录，不修改知识')
    parser.add_argument('--threshold', type=float, default=0.8, help='字符3-gram Jaccard 下限')
    parser.add_argument('--reviewer', choices=['none', 'command'], default='none',
                        help='command 需设置 AGRIDX_DEDUP_REVIEWER_CMD；默认不调用 AI')
    parser.add_argument('--limit', type=int, default=50, help='单次最多送审对数')
    parser.add_argument('--write-review', action='store_true', help='增量合并到 dedup-review.jsonl')
    parser.add_argument('--check', action='store_true', help='只报告未审候选数（警告，退出码 0）')
    parser.add_argument('--report', type=Path, help='簇、分级与预审结论 JSON（写入 server/data/knowledge-quality/）')
    args = parser.parse_args()
    repo = validator.REPO
    if args.check and not args.write_review and not args.report and args.reviewer == 'none':
        # This CLI phase keeps the complete archive live. The records and
        # inverted postings contain no cycles. Avoid rescanning millions of
        # live objects every generation; preserve the caller's GC setting.
        enabled = gc.isenabled()
        try:
            gc.disable()
            entries, clusters, pairs = screen(repo, args.threshold)
        finally:
            if enabled:
                gc.enable()
    else:
        result = scan(repo=repo)
        ensure_valid(result['quality'])
        entries = load_entries(repo)
        clusters, member_of = fold_templates(entries)
        pairs = classify(result['relations'], entries, member_of, args.threshold)
    review_path = repo / REVIEW_FILE
    existing = read_review(review_path)
    kb_version = json.loads((repo / KB_ROOT / 'kb-version.json').read_text(encoding='utf8'))['kb_version']

    if args.reviewer == 'command':
        command = os.environ.get('AGRIDX_DEDUP_REVIEWER_CMD')
        if not command:
            raise ValueError('--reviewer command 需要环境变量 AGRIDX_DEDUP_REVIEWER_CMD')
        reviewer = CommandReviewer(command)
    else:
        reviewer = NoReviewer()
    verdicts, errors = {}, {}
    if reviewer.identity:
        # 对尚无 ai_verdict 的跨来源候选送审（含已人工决定、仅缺 AI 建议的行）；不改人工决定
        todo = [p for p in pairs if p['tier'] in REVIEW_TIERS
                and not existing.get(p['pair_id'], {}).get('ai_verdict')][:args.limit]
        for p in todo:
            try:
                verdicts[p['pair_id']] = reviewer.review(payload_for(p, entries))
            except (RuntimeError, ValueError, OSError, subprocess.TimeoutExpired, json.JSONDecodeError) as error:
                errors[p['pair_id']] = str(error)

    rows = merge_review(existing, pairs, verdicts, kb_version, reviewer.identity)
    if args.write_review:
        atomic_write(review_path, ''.join(json.dumps(r, ensure_ascii=False) + '\n' for r in rows))
    if args.report:
        atomic_write(safe_output(args.report, repo), json.dumps(
            {'generated_at_utc': datetime.datetime.now(datetime.timezone.utc).isoformat(), 'kb_version': kb_version,
             'clusters': clusters, 'pairs': pairs, 'verdicts': verdicts, 'errors': errors},
            ensure_ascii=False, indent=2) + '\n')
    tiers = collections.Counter(p['tier'] for p in pairs)
    pending = unreviewed(list(existing.values()) if args.check else rows, pairs)
    summary = {'entries': len(entries), 'template_clusters': len(clusters),
               'template_members': sum(len(c['members']) for c in clusters), 'pairs_by_tier': dict(sorted(tiers.items())),
               'unreviewed': len(pending), 'ai_reviewer': reviewer.identity, 'ai_verdicts': len(verdicts),
               'ai_errors': len(errors)}
    print(json.dumps(summary, ensure_ascii=False))
    if args.check and pending:
        print(f'::warning title=知识去重::{len(pending)} 对重复/冲突候选未经人工审核（dedup-review.jsonl），不阻断合入。')
    return 0


if __name__ == '__main__':
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding='utf-8')
    try:
        sys.exit(main())
    except (ValueError, OSError, RuntimeError) as error:
        print(f'语义预审失败：{error}', file=sys.stderr)
        sys.exit(1)
