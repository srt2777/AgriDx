"""语义预审的纯函数回归：不运行 AI、不修改知识库。"""
import importlib.util
import json
from pathlib import Path
import sys
import unittest
import tempfile
from unittest.mock import patch

TOOLS = Path(__file__).resolve().parents[1] / '知识库/工具'
sys.path.insert(0, str(TOOLS))
sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location('prereview', TOOLS / '语义预审.py')
pr = importlib.util.module_from_spec(spec)
spec.loader.exec_module(pr)


def entry(eid, source, model, body, title='Rear PTO'):
    return {'entry_id': eid, 'source_id': source, 'model': model, 'title': title, 'body': body}


class PrereviewTest(unittest.TestCase):

    def test_common_punctuation_fast_path_preserves_whole_line_nfkc(self):
        # Compatibility punctuation must not hide units, decomposed accents
        # or full-width digits from the Unicode pass.
        import unicodedata
        for punctuation in '：，（）；＋｜／':
            for sample in ('机油：０．５㎫／２，５００', 'Ａa\u0301', '\u0338', 'ECU 000097.03', '㎜Ⅱ㍑', '각'):
                text = sample + punctuation + sample
                self.assertEqual(pr.normalized_card_line(text), unicodedata.normalize('NFKC', text).lower())
                self.assertEqual(pr.norm(text), pr.norm(unicodedata.normalize('NFKC', text)))

    def test_local_masks_and_large_vocabulary_equal_literal_shingles(self):
        # Repeated grams, differing positions across manuals, exactly 0.8,
        # and two comparisons after a single manual exceeds the bit budget.
        wide = ''.join(chr(0x4e00 + i) for i in range(12500))
        bodies = ['abcdef', 'abcdefg', 'ab' * 52, 'baba', wide, wide + '维护', wide[1234:],
                  'xy', 'xyzz', 'abcdefg', '维护', '维护时先停机']
        entries = {str(i).zfill(2): entry(str(i).zfill(2), 'first' if i < 7 else 'next', 'M', text)
                   for i, text in enumerate(bodies)}
        grams = {key: pr.shingles(pr.norm(value['body'])) for key, value in entries.items()}
        queries = [{'left_entry_id': a, 'right_entry_id': b} for a in entries for b in entries if a < b]
        for threshold in (0.0, 0.8, 1.0):
            expected = {(a, b): round(score, 4) for a in entries for b in entries if a < b
                        and (score := pr.jaccard(grams[a], grams[b])) >= threshold}
            for order in (queries, list(reversed(queries))):
                obtained = pr.classify(order, entries, {}, threshold)
                self.assertEqual({(pair['a'], pair['b']): pair['jaccard'] for pair in obtained}, expected)

    def test_shared_check_inputs_keep_guard_and_line_boundaries(self):
        import re
        import unicodedata
        import semantic_relations as rel
        item = entry('J-2', 'S-1', 'M3', '')
        for body in ('- 证据：步骤 32\n- 原表可能原因：禁止接近 12.5 MPa\n- 安全：断电',
                     '无 1.2 V\n安全 10.0 kPa\n20\n.0，不足 80°F\n１．０',
                     'aΣ\nΣ1＿A\u0301\u0300\nSRC-A2。\nA，B。🔩\n1.\n7', ''):
            raw = unicodedata.normalize('NFKC', body).lower()
            expected = re.sub(r'[\s\W_]+', '', re.sub(r'(src|kb)[-\w]+', '', raw))
            self.assertEqual(pr.norm(body), expected)
            raw = raw.replace('–', '-').replace('—', '-').replace('−', '-').replace('～', '~')
            expected = re.sub(r'[.,]', rel.retain_numeric_separator, raw).translate(rel.presentation_character_map())
            self.assertEqual(rel.normalize(body), expected)
            section = {'body': body}
            self.assertEqual(rel.extract_features(item, {}, section)['protected'],
                             rel.section_protections(item, section))

    def test_load_entries_keeps_nested_headers_and_trailing_boundary(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / 'test.md').write_text('## K1｜标题\n文本1\n### 备注\n附加\n'
                                          '## K2｜标题\n文本2\n## 末尾', encoding='utf8')
            data = {k: {'knowledge_path': 'test.md'} for k in ('K1', 'K2')}
            actual = pr.load_entries(root, indexed=data)
            self.assertEqual([item['body'] for item in actual.values()], ['文本1', '文本2'])

    def test_check_only_matches_the_full_report_and_still_audits_the_sources(self):
        from knowledge_semantic_test import ArchiveFixture, BASE
        with tempfile.TemporaryDirectory() as directory:
            f = ArchiveFixture(directory)
            f.add()
            f.add()
            f.add({**BASE, 'body': BASE['body'] + ' 12 V'})
            f.add({**BASE, 'body': BASE['body'] + ' 禁止启动'})
            f.add({**BASE, 'body': '一般说明，非特定机型的作业步骤。'})
            result = f.scan()
            self.assertFalse(result['blocked'])
            entries = pr.load_entries(f.root)
            clusters, member = pr.fold_templates(entries)
            for threshold in (0, 0.8, 1):
                expected = pr.classify(result['relations'], entries, member, threshold)
                self.assertTrue(expected)
                self.assertEqual(pr.screen(f.root, threshold), (entries, clusters, expected))
                if sys.platform == 'linux':
                    with patch.object(pr, '_can_overlap', return_value=True):
                        self.assertEqual(pr.screen(f.root, threshold), (entries, clusters, expected))
            with patch.object(pr.semantic, 'assert_stable', side_effect=RuntimeError('changed input')):
                with self.assertRaisesRegex(RuntimeError, 'changed input'):
                    pr.screen(f.root, 0.8)
            (f.root / f.sources[0]['path']).write_text('changed', encoding='utf8')
            with self.assertRaisesRegex(RuntimeError, '质量检查存在错误'):
                pr.screen(f.root, 0.8)

    def test_compact_candidate_stream_preserves_offsets_and_rejects_short_results(self):
        import array
        keys = [f'行{i:04}' for i in range(2071)]
        data = {k: {'case_key': str(i % 384), 'title': '转向限位 ' + str(i % 400)}
                for i, k in enumerate(reversed(keys))}
        class Blocks(list):
            def send_bytes(self, value):
                self.append(value.tobytes())

        pipe = Blocks()
        expected = list(pr.semantic.lexical_candidates(data, 4, pairs_only=True, ordered=True))
        pr.semantic.lexical_candidates(data, 4, pairs_only=True, ordered=True, ordered_sink=pipe)
        self.assertEqual(list(pr._unpack_candidates(keys, pipe)), expected)
        self.assertEqual(len(pipe), 3)
        for bad in (pipe[:-1], [b''] + pipe[1:], [pipe[0][:-1]] + pipe[1:],
                    [array.array('I', [1, len(keys)] + [0] * 1023).tobytes()] + pipe[1:]):
            with self.assertRaises((TypeError, ValueError, RuntimeError)):
                list(pr._unpack_candidates(keys, bad))

    def test_only_large_single_threaded_linux_checks_can_use_a_second_process(self):
        self.assertFalse(pr._can_overlap(99))
        with patch.object(pr.sys, 'platform', 'win32'):
            self.assertFalse(pr._can_overlap(500000))
        with patch.object(pr.os, 'listdir', return_value=['a', 'b']):
            self.assertFalse(pr._can_overlap(500000))

    def test_streamed_pairs_keep_exact_buckets_ties_and_lexical_order(self):
        data = {f'行{i:04}': {
            'normalized_hash': str(i % 8), 'normalized': '小型拖拉机 ' + str(i % 8),
            'case_key': str(i % 12), 'symptom': str(i % 25), 'title': '变速时转速异常 ' + str(i % 17),
        } for i in reversed(range(155))}
        for k in (0, 1, 12, 180):
            expected = sorted(pr.semantic.lexical_candidates(data, k))
            actual = pr.semantic.lexical_candidates(dict.fromkeys(data), k, pairs_only=True, ordered=True,
                                                    feature_for=data.__getitem__)
            self.assertEqual(list(actual), expected)

    def test_compact_recall_is_the_same_for_ties_legacy_cards_and_exact_groups(self):
        features, minimal = {}, {}
        for n in range(35):
            eid = 'test-' + str(n)
            entry = {'entry_id': eid, 'case_key': 'repeat' if n < 2 else None,
                     'title': '转速变化 ' + str(n % 4)}
            body = '热机转速变化 ' + str(n % 24)
            if n % 3:
                body = '- 故障现象：' + body
            full = pr.semantic.extract_features(entry, {}, {'body': body})
            lean = pr.semantic.extract_features(entry, {}, {'body': body}, recall_only=True)
            self.assertEqual(lean, {k: full[k] for k in lean})
            features[eid] = full
            minimal[eid] = lean
        for k in (1, 12, 128):
            self.assertEqual(set(pr.semantic.lexical_candidates(features, k)),
                             pr.semantic.lexical_candidates(minimal, k, pairs_only=True))

    def test_reuse_audited_rows_preserves_nested_headings_and_input_rows(self):
        from knowledge_semantic_test import ArchiveFixture, BASE
        with tempfile.TemporaryDirectory() as directory:
            fixture = ArchiveFixture(directory)
            eid = fixture.add({**BASE, 'body': BASE['body'] + '\n### 附表\n不属于正文'})
            indexed = {row['entry_id']: row for row in fixture.entries}
            expected = pr.load_entries(fixture.root)
            self.assertEqual(expected[eid]['body'], BASE['body'])
            with patch.object(pr, 'archive_entry_rows', side_effect=AssertionError('second index read')):
                self.assertEqual(pr.load_entries(fixture.root, indexed=indexed), expected)
            self.assertNotIn('body', indexed[eid])

    def test_deferred_reasons_preserve_exact_only_and_same_source_tiers(self):
        entries = {key: entry(key, source, 'M1', 'same body') for key, source
                   in [('a', 's1'), ('b', 's2'), ('c', 's1')]}
        rows = pr.classify([('a', 'b')], entries, {}, 0.8, reasons_for=lambda a, b: ['安全禁令不同'])
        self.assertEqual({(r['a'], r['b']): r['tier'] for r in rows}, {
            ('a', 'b'): 'conflict_candidate', ('a', 'c'): 'same_source_similar', ('b', 'c'): 'dup_candidate'})

    def test_template_entries_fold_into_one_scope_variant_cluster(self):
        entries = {e['entry_id']: e for e in [
            entry('A-1', 'S1', '5055E', '目录Section 50列出“Rear PTO”；精确型号“5055E”。'),
            entry('A-2', 'S1', '5065E', '目录Section 51列出“Rear PTO”；精确型号“5065E”。'),
            entry('B-1', 'S2', '5055E', '目录Section 50列出“Rear PTO”；精确型号“5055E”。')]}
        clusters, member_of = pr.fold_templates(entries)
        self.assertEqual(len(clusters), 1)
        self.assertEqual(clusters[0]['members'], ['A-1', 'A-2'])
        self.assertEqual(clusters[0]['tier'], 'scope_variant')
        self.assertNotIn('B-1', member_of)

    def test_only_cross_source_pairs_are_queued_and_risky_reasons_become_conflicts(self):
        body = '故障现象：雨刮器不工作。原因：开关损坏。处理：更换开关。'
        entries = {e['entry_id']: e for e in [entry('A', 'S1', 'M1', body), entry('B', 'S2', 'M2', body),
                                               entry('C', 'S1', 'M3', body + '。')]}
        relations = [{'left_entry_id': 'A', 'right_entry_id': 'B', 'reasons': ['数值或单位不同']},
                     {'left_entry_id': 'A', 'right_entry_id': 'C', 'reasons': []}]
        tiers = {(p['a'], p['b']): p['tier'] for p in pr.classify(relations, entries, {}, 0.8)}
        self.assertEqual(tiers[('A', 'B')], 'conflict_candidate')
        self.assertEqual(tiers[('A', 'C')], 'same_source_similar')

    def test_merge_keeps_human_decisions_and_can_backfill_empty_ai_verdict(self):
        pairs = [{'pair_id': 'DP-1', 'a': 'A', 'b': 'B', 'jaccard': 0.9, 'cosine': None, 'tier': 'dup_candidate'},
                 {'pair_id': 'DP-2', 'a': 'A', 'b': 'C', 'jaccard': 0.9, 'cosine': None, 'tier': 'dup_candidate'},
                 {'pair_id': 'DP-3', 'a': 'A', 'b': 'D', 'jaccard': 0.9, 'cosine': None, 'tier': 'same_source_similar'}]
        decided = {'pair_id': 'DP-1', 'a': 'A', 'b': 'B', 'decision': 'keep', 'reviewer': 'x',
                   'decided_at': 't', 'ai_verdict': None}
        already = {'pair_id': 'DP-2', 'a': 'A', 'b': 'C', 'decision': 'pending', 'reviewer': None,
                   'ai_verdict': {'relation': 'uncertain', 'keep_both': True, 'reason': 'old', 'evidence_spans': []},
                   'ai_model': 'old-model'}
        verdict = {'relation': 'duplicate', 'keep_both': False, 'reason': 'r', 'evidence_spans': []}
        rows = pr.merge_review({'DP-1': decided, 'DP-2': already}, pairs,
                               {'DP-1': verdict, 'DP-2': verdict}, '2026.10.1', 'm')
        self.assertEqual([r['pair_id'] for r in rows], ['DP-1', 'DP-2'])
        self.assertEqual(rows[0]['decision'], 'keep')
        self.assertEqual(rows[0]['reviewer'], 'x')
        self.assertEqual(rows[0]['decided_at'], 't')
        self.assertEqual(rows[0]['ai_verdict'], verdict)
        self.assertEqual(rows[0]['ai_model'], 'm')
        self.assertEqual(rows[1]['ai_verdict'], already['ai_verdict'])  # 已有 AI 结论不覆盖
        self.assertEqual(rows[1]['ai_model'], 'old-model')
        self.assertEqual([p['pair_id'] for p in pr.unreviewed(rows, pairs)], ['DP-2'])

    def test_default_reviewer_produces_no_verdicts_and_verdicts_are_validated(self):
        self.assertIsNone(pr.NoReviewer().identity)
        self.assertIsNone(pr.NoReviewer().review({}))
        with self.assertRaises(ValueError):
            pr.validate_verdict({'relation': 'same', 'keep_both': True, 'reason': ''})
        ok = pr.validate_verdict({'relation': 'uncertain', 'keep_both': True, 'reason': 'x', 'extra': 1})
        self.assertNotIn('extra', ok)

    def test_command_reviewer_round_trips_json_over_stdin(self):
        script = 'import json,sys; json.load(sys.stdin); print(json.dumps({"relation":"uncertain","keep_both":True,"reason":"t"}))'
        reviewer = pr.CommandReviewer(f'{sys.executable} -c {json.dumps(script)}')
        self.assertEqual(reviewer.review({'a': 1})['relation'], 'uncertain')

    def test_committed_review_file_is_valid(self):
        rows = pr.read_review(Path(__file__).resolve().parents[1] / pr.REVIEW_FILE)
        historical = {'content', 'exact-title-cross-book', 'exact-title-cross-batch-jd5', 'exact-title-new-vs-main',
                      'near-title-cross-batch-jd5', 'near-title-new-vs-main', 'near-title-within-batch'}
        for row in rows.values():
            self.assertIn(row['decision'], pr.DECISIONS)
            if row['tier'] not in pr.REVIEW_TIERS:
                self.assertIn(row['tier'], historical)
                self.assertNotEqual(row['decision'], 'pending')


if __name__ == '__main__':
    unittest.main()
