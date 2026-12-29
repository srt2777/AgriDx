import gzip
import json
from pathlib import Path
import sqlite3
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts/knowledge-handoff'))
from reader import digest, encode, group_plan, make_index, match, sha256, valid_model_locator, verify_view


class PairedLocators(unittest.TestCase):
    def test_shared_cab_table_needs_model_and_ordered_physical_printed_pairs(self):
        raw = 'PDF物理第491、483页，印刷第80A-14、80A-6页（6M 95、6M 105）'
        first, second = 'PDF物理第491页，印刷第80A-14页', 'PDF物理第483页，印刷第80A-6页'
        selected = first + '；' + second
        self.assertTrue(valid_model_locator(raw, '6m95', selected))
        self.assertTrue(valid_model_locator(raw, '6M 105', selected))
        self.assertFalse(valid_model_locator(raw, '6MH 105', selected))
        for invalid in (first, second + '；' + first, selected.replace('80A-14', '80A-6'), None):
            self.assertFalse(valid_model_locator(raw, '6M 95', invalid))
        self.assertFalse(valid_model_locator(raw.replace('、483', ''), '6M 95', selected))


def example(key, source, model, lane='evidence'):
    scope = {'entryId': key, 'sourceId': source['source_id'], 'locator': 'PDF 1', 'scopeBoundary': model,
             'models': [model], 'minimumMachineSerial': '080001', 'requiredManualIssue': 'J5'}
    citation = {**scope, 'card': 'a.md', 'originalSha256': None, 'url': source['url'],
                'sourceSha256': sha256(encode(source)).hexdigest(), 'version': source['version']}
    return {'entryId': key, 'title': 'topic-' + key, 'index': {'entry_id': key, 'knowledge_path': 'a.md',
            'source_id': source['source_id']}, 'brand': '测试', 'lineage': {'reviewPaths': []},
            'entryType': '安全操作', 'views': [{
                'id': key + '@' + source['source_id'], 'primary': True, 'revision': 'v1',
                'scope': scope, 'text': key, 'textSha256': sha256(key.encode()).hexdigest(), 'lane': lane,
                'citation': citation, 'lookup': {'models': [model], 'manuals': [], 'keywords': ['制动器'],
                                                 'faultCodes': ['ECU 000027.03']},
                'review': {'verification': 'verified' if lane == 'evidence' else 'unspecified',
                           'sourceCheck': 'unspecified'}}]}


class HandoffTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        base = Path(tmp.name)
        root = self.root = base / 'data'
        root.mkdir()
        self.dbpath = base / 'test.sqlite'
        sources = [{'source_id': k, 'version': 'J5', 'url': 'https://example.org/' + k} for k in 'abcd']
        sources[1].update(version='MHM2049A 01NOV24', publication_number='MHM2049A', printed_issue='01NOV24')
        items = [example('a', sources[0], 'a30'), example('b', sources[0], 'b30'),
                 example('c', sources[1], 'b30'), example('d', sources[2], 'd30'),
                 example('e', sources[3], 'e30', 'quarantine')]
        items[0]['views'][0]['lookup']['manuals'] = ['OMAR194992']
        items[0]['views'][0]['scope']['requiredAttachment'] = 'front_pto'
        items[0]['views'][0]['scope']['modelEngines'] = {'a30': ['A3', 'A4'], 'x30': ['X3']}
        items[1]['views'][0]['scope']['engineModel'] = 'B3'
        installation = items[2]['views'][0]
        del installation['scope']['requiredManualIssue']
        installation['citation'].update(publicationNumber='MHM2049A', printedIssue='01NOV24')
        installation['lookup']['manuals'] = ['MHM2049A']
        items[0]['views'][0]['scope']['locator'] = 'PDF 1；PDF 3'
        items[0]['views'][0]['citation'].update(locator='PDF 1；PDF 3', locatorsByModel={'a30': 'PDF 3'})
        mixed = items[3]['views'][0]
        mixed['scope'].update(requiredManualNumber='OMAL226282', models=['6105MC', '6105RC'])
        mixed['lookup'].update(manuals=['OMAL226282'], models=['6105mc', '6105rc'],
                               keywords=['表速配置aq4024ws', '表速配置pq4024ws'])
        mixed['text'] = 'PowrQuad PLUS 或 AutoQuad PLUS，表速配置aq4024ws、表速配置pq4024ws'
        mixed['textSha256'] = sha256(mixed['text'].encode()).hexdigest()
        books = [{'source': s, 'digest': sha256(encode(s)).hexdigest()} for s in sources]
        files = {}
        for name, rows in [('entries.jsonl.gz', items), ('sources.jsonl.gz', books)]:
            path = root / name
            path.write_bytes(gzip.compress(b''.join(encode(row) + b'\n' for row in rows)))
            files[name] = {'sha256': digest(path), 'rows': len(rows)}
        self.manifest = {'schema': 'agridx-evidence-v1', 'git': {'commit': 'a' * 40}, 'snapshotSha256': 'b' * 64,
                         'counts': {'formal': 5, 'views': 5, 'sources': 4, 'entriesWithVerifiedEvidence': 4,
                                    'byLane': {'quarantine': 1, 'evidence': 4}, 'codedViews': 5,
                                    'byVerification': {'verified': 4, 'unspecified': 1}}, 'files': files}
        (root / 'manifest.json').write_bytes(encode(self.manifest))
        self.pin = digest(root / 'manifest.json')
        make_index(root, self.pin, self.dbpath)
        self.db = sqlite3.connect(self.dbpath)
        self.addCleanup(self.db.close)

    def plan(self, items, prior=()):
        requests = [{'id': k, 'evidence': [row], 'scenario': scene, 'split': split}
                    for k, row, scene, split in items]
        return list(group_plan(self.db, requests, self.manifest, self.pin, prior))

    def test_engine_scope_follows_model_or_explicit_single_engine(self):
        for code in ('a3', 'A4'):
            self.assertEqual(len(list(match(self.db, model='A30', engine=code))), 1)
        self.assertFalse(list(match(self.db, model='A30', engine='X3')))
        self.assertFalse(list(match(self.db, manual='OMAR194992', engine='A4')))
        self.assertEqual(len(list(match(self.db, model='B30', engine='b3'))), 1)
        self.assertFalse(list(match(self.db, model='B30', engine='A4')))

    def test_merged_gearbox_table_excludes_rc_only_keyword_and_text_for_mc(self):
        for field in [dict(keyword='表速配置aq4024ws'), dict(contains='ＡｕｔｏＱｕａｄ'),
                      dict(contains='表速配置aq4024ws')]:
            self.assertFalse(list(match(self.db, model='6105MC', **field)))
            self.assertEqual(len(list(match(self.db, model='6105RC', **field))), 1)
        for model in ['6105 MC', '6105RC']:
            self.assertEqual(len(list(match(self.db, model=model, keyword='表速配置pq4024ws'))), 1)

    def test_filtered_locator_keeps_the_full_evidence(self):
        selected = next(match(self.db, model='A-30', keyword='制动器'))
        self.assertEqual(selected['modelLocator'], 'PDF 3')
        self.assertEqual(selected['evidence']['citation']['locator'], 'PDF 1；PDF 3')
        self.assertNotIn('modelLocator', next(match(self.db, evidence=selected['evidence']['id'])))
        exact = dict(evidence=selected['evidence']['id'], keyword='制动器', code='ECU 000027.03',
                     model='A-30', manual='OMAR 194992', issue='J5')
        self.assertEqual(list(match(self.db, **exact)), [selected])
        for conflict in [dict(model='B-30'), dict(issue='J6'), dict(keyword='制动'), dict(code='ECU 000027.30'),
                         dict(manual='OMAR19499'), dict(lane='quarantine')]:
            self.assertFalse(list(match(self.db, **{**exact, **conflict})))

    def test_printed_issue_follows_the_registered_manual_only(self):
        selected = dict(manual='mhm2049a', issue='01nov24', model='B30')
        result = list(match(self.db, **selected))
        self.assertEqual([row['entryId'] for row in result], ['c'])
        self.assertNotIn('requiredManualIssue', result[0]['evidence']['scope'])
        for wrong in [dict(issue='1NOV24'), dict(issue='01NOV25'), dict(model='A30'),
                      dict(evidence='b@a'), dict(manual='MHM2049')]:
            self.assertFalse(list(match(self.db, **{**selected, **wrong})))

    def test_registry_must_agree_with_citation_lookup_and_explicit_scope(self):
        with gzip.open(self.root / 'sources.jsonl.gz') as stream:
            sources = {row['source']['source_id']: row for row in map(json.loads, stream)}
        with gzip.open(self.root / 'entries.jsonl.gz') as stream:
            item = next(row for row in map(json.loads, stream) if row['entryId'] == 'c')
        view = item['views'][0]
        verify_view(item, view, sources)
        for field, patch, error in [
            ('citation', {'publicationNumber': 'MHM2049'}, '手册编号'),
            ('lookup', {'manuals': ['OTHER']}, '手册编号'),
            ('scope', {'requiredManualNumber': 'MHM2049B'}, '手册编号'),
            ('citation', {'printedIssue': '1NOV24'}, '印次'),
            ('scope', {'requiredManualIssue': '01NOV25'}, '印次'),
        ]:
            with self.subTest(field=field, patch=patch), self.assertRaisesRegex(ValueError, error):
                verify_view(item, {**view, field: {**view[field], **patch}}, sources)

    def test_selection(self):
        self.assertEqual(len(list(match(self.db, model='A-30', keyword='制动器', code='ECU 000027.03',
                                        serial='080001', issue='J5'))), 1)
        self.assertEqual(len(list(match(self.db, manual='OMAR 194992', code='ecu000027.03',
                                        attachment='front_pto'))), 1)
        for kwargs in [{'model': 'A-3'}, {'manual': 'OMAR 19499'}, {'manual': 'OMAR 194992', 'attachment': 'front_hitch'}, {'model': 'A-30', 'serial': '080000'}, {'model': 'A-30', 'issue': 'J6'},
                       {'model': 'a30', 'configuration': 'CAB'}, {'code': 'ECU 27.3'}, {'code': 'ECU 000027.30'},
                       {'keyword': '制动'}, {'model': 'E30'}]:
            self.assertEqual(list(match(self.db, **kwargs)), [])
        self.assertEqual(len(list(match(self.db, model='E30', lane='quarantine'))), 1)

    def test_connected_components_and_freeze(self):
        # a-b share source, b-c share model, c-d share scenario.
        rows = [('1', 'a@a', 'A', 'train'), ('2', 'b@a', 'B', 'auto'),
                ('3', 'c@b', 'C', 'auto'), ('4', 'd@c', 'C', 'auto')]
        plan = self.plan(rows)
        self.assertEqual(len({r['group'] for r in plan}), 1)
        self.assertEqual({r['split'] for r in plan}, {'train'})
        self.assertEqual(self.plan(rows[::-1])[0]['group'], plan[0]['group'])
        with self.assertRaisesRegex(ValueError, '泄漏'):
            self.plan(rows[:-1] + [('5', 'd@c', 'C', 'test')])
        with self.assertRaisesRegex(ValueError, '泄漏'):
            self.plan([('6', 'd@c', 'new', 'validation')], plan)
        self.assertEqual(len(self.plan([rows[0], ('7', 'd@c', 'D', 'test')])), 2)

    def test_reject_missing_scope_review_pin_and_duplicate_request(self):
        for items in [[('1', 'e@d', 'X', 'train')], [('1', 'a@a', '', 'auto')], [('1', 'a@a', 'X', 'auto')] * 2]:
            with self.assertRaises(ValueError):
                self.plan(items)
        with self.assertRaises(FileExistsError):
            make_index(self.root, self.pin, self.dbpath)
        target = self.dbpath.with_suffix('.other')
        with self.assertRaises(ValueError):
            make_index(self.root, '0' * 64, target)
        with (self.root / 'entries.jsonl.gz').open('ab') as stream:
            stream.write(b'bad')
        with self.assertRaises(ValueError):
            make_index(self.root, self.pin, target)
        self.assertFalse(target.exists())


if __name__ == '__main__':
    unittest.main()
