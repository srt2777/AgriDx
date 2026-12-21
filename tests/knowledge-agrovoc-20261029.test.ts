import { octoberLgIndex, octoberLgHierarchy, octoberLgCardHash } from './helpers/historical-yto-lg';
import { readBeforeNovemberEditionReview } from './helpers/historical-manual-editions-20261122';
import { beforeWodeFaultCard, beforeWodeFaultReview } from './helpers/historical-wode-source';
import { octoberComponents } from './helpers/historical-component-parts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { observeSnapshotReads } from './helpers/snapshot-read';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { getKnowledgeCatalog } from '../server/knowledge/catalog';
import { loadKnowledgeSnapshot, reloadKnowledgeSnapshot } from '../server/knowledge/snapshot';
import { describeSource, retrieve, stats } from '../server/knowledge/retriever';
import { hasDiagnosticEvidence } from '../server/knowledge/systemPrompt';
import { buildDiagnosticReply, renderDiagnosticReply } from '../server/diagnosis/reply';
import { decideCoordination } from '../server/knowledge/coordination';
import { parseKnowledgeCatalog } from '../src/features/knowledge/catalog-api';
import { beforeJd1404TitleCorrection } from './helpers/legacy-jd1404-archive';

test('875条FAO术语逐条对应官方来源子集，累计目录包含原13000条和新增手册知识，且保留原6000条通识', () => {
  const result = spawnSync(process.execPath, ['scripts/agrovoc-learning.mjs', '--check'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const records = JSON.parse(fs.readFileSync('docs/tractor-knowledge/expansion-875/source-concepts.json', 'utf8'));
  const terms = loadKnowledgeSnapshot().chunks.filter(chunk => chunk.learningKind === 'terminology');
  assert.equal(terms.length, 875);
  assert.equal(new Set(terms.map(chunk => chunk.sourceUrl)).size, 875);
  for (const [i, chunk] of terms.entries()) {
    assert.equal(chunk.entryId, `TK-${6001 + i}`);
    assert.equal(chunk.sourceUrl, records[i].uri);
    assert.ok(chunk.text.includes(records[i].zh));
    assert.ok(chunk.text.includes(records[i].en));
    assert.equal(chunk.diagnosticEvidence, false);
    assert.equal(chunk.sourceId, undefined);
    assert.match(chunk.scopeBoundary!, /不表示部件组成、故障因果/);
  }
  const { counts } = JSON.parse(fs.readFileSync('知识库/整理后的知识库/农用拖拉机知识库/kb-version.json', 'utf8'));
  const total = counts.archive + 6875;
  assert.deepEqual(stats(), { archivedEntries: counts.archive, learningEntries: 6875, totalEntries: total, chunks: total + 9 });
  assert.equal(getKnowledgeCatalog({ collection: 'all' }).library!.total, total);
  const baseline = JSON.parse(fs.readFileSync('docs/tractor-knowledge/expansion-875/validation.json', 'utf8'));
  const priorTitles: Record<string, [string, string]> = {
    '002': ['动力输出不停转', '1404/1504/1604/1804动力输'],
    '003': ['动力输出离合器打滑', '1404/1504/1604/1804动力输（2）'],
    '004': ['动力输出不转', '1404/1504/1604/1804动力输（3）'],
    '008': ['动力输出压力过高或过低', '1404/1504/1604/1804动力输（4）'],
    '009': ['差速锁压力过高或过低', '1404/1504/1604/1804差速锁'],
    '038': ['动力输出压力不显示', '1404/1504/1604/1804动力输（5）'],
  };
  // Derived from 8ebaff0 by removing only Wuzheng records 0003, 0005, 0006,
  // 0010, 0011, 0012, 0015 and 0016. Every remaining byte is still compared.
  const afterNoticeRemoval: Record<string, string> = {
    '32e8e677d92efc7520ab3030564c398a2e2df36c18694be1067ee9daea6ec81a': '2c2350501a578c02336350291f18fe59caec9f16b7f190e0b7f220546d9de484',
    '8afe6042b2dd42ebedc9226fc0d8c25886bc3958188f64aceb6596673ffa7214': '669aa2ae450b276369cbe53a395ccbb791f079fdcd861832a3b58dacc36147ef',
    '2458130fbdd63748affa63b85fdfb6ff8746aa74b0b18fa98badbc02c2d8aff6': '966af4a4268a2a19f6eaa1e172e9d800ec28fc7faf54653cc29b07c810372fd4',
    '30373e8cffe3633fea6a05b3c45bd0cf7a017ad386c2902a77ea185b5fce05aa': '95aaee2bbf257339f1c182259b55b3aee7a8fc561d7677cc5abdb4a6e21481bf',
  };
  for (const [file, expected] of Object.entries(baseline.baseline_files as Record<string, string>)) {
    let content = beforeWodeFaultCard(beforeJd1404TitleCorrection(readBeforeNovemberEditionReview(file)));
    // The 2026-10-29 snapshot is an immutable prefix, not a ban on future additions.
    if (file.endsWith('/农用拖拉机知识库/entries.jsonl')) {
      content = content.split('\n').slice(0, 6125 - 8).join('\n') + '\n';
      // Six legacy titles were deliberately completed in 2026-11-14; reconstruct only
      // those exact old titles when comparing against the immutable 2026-10-29 snapshot.
      content = octoberLgIndex(content);
      const corrected = new Set<string>();
      content = content.split('\n').map(line => {
        if (!line) return line;
        const row = JSON.parse(line) as { entry_id: string; title: string };
        const suffix = row.entry_id.match(/^KB-YTO-EBUY-WFAQ-(002|003|004|008|009|038)$/)?.[1];
        if (!suffix) return line;
        const [current, original] = priorTitles[suffix];
        assert.equal(row.title, current);
        corrected.add(suffix);
        return line.replace(`"title": "${current}"`, `"title": "${original}"`);
      }).join('\n');
      assert.equal(corrected.size, 6);
    } else if (file.endsWith('/机型知识卡/东方红_e购_WFAQ.md')) {
      for (const [suffix, [current, original]] of Object.entries(priorTitles)) {
        const marker = `## KB-YTO-EBUY-WFAQ-${suffix}｜${current}`;
        assert.ok(content.includes(marker));
        content = content.replace(marker, `## KB-YTO-EBUY-WFAQ-${suffix}｜${original}`);
      }
    } else if (file.endsWith('/农用拖拉机知识库/entry-roles.jsonl')) {
      // 2026-10-29 快照前缀为前 2,222 行；试点批（kb300k-pilot-jd-20261115）
      // 与 JD5 批（kb300k-batch2-jd5-20261115）起首次追加旁路行（+754、+357），前缀哈希须保持不变。
      content = content.split('\n').slice(0, 2222).join('\n') + '\n';
    } else if (file.endsWith('/农用拖拉机知识库/role-review-queue.jsonl')) {
      // 2026-10-29 快照前缀为前 3,346 行；8R 批（kb300k-batch2-jd8r-20261116）
      // 起首次追加队列表行（+339），前缀哈希须保持不变。
      content = content.split('\n').slice(0, 3346 - 8).join('\n') + '\n';
    } else if (file.endsWith('/农用拖拉机知识库/sources.json')) {
      content = beforeWodeFaultReview(content);
      const nextSource = content.indexOf(',\n  {\n    "source_id": "SRC-NH-T1254B-T1404B-91783224"');
      assert.ok(nextSource > 0);
      content = content.slice(0, nextSource) + '\n]\n';
    } else if (file.endsWith('/农用拖拉机知识库/hierarchy.json')) {
      const hierarchy = JSON.parse(content);
      hierarchy.updated_at = '2026-10-29';
      hierarchy.components = octoberComponents(hierarchy.components);
      hierarchy.entries = octoberLgHierarchy(hierarchy.entries.slice(0, 6125 - 8));
      content = JSON.stringify(hierarchy, null, 2) + '\n';
    }
    assert.equal(octoberLgCardHash(file, createHash('sha256').update(content).digest('hex')), afterNoticeRemoval[expected] ?? expected, file);
  }
});

test('术语关系可显式查阅，不能成为故障证据或挤占症状检索', () => {
  const last = retrieve('查阅 TK-6875');
  assert.equal(last.length, 1);
  assert.equal(last[0].learningKind, 'terminology');
  assert.equal(last[0].generalEvidence, undefined);
  assert.equal(last[0].retrieval?.referenceOnly, true);
  assert.equal(hasDiagnosticEvidence(last), false);
  assert.match(describeSource(last[0]), /FAO AGROVOC/);
  assert.match(describeSource(last[0]), /不作为故障诊断证据/);
  for (const query of ['拖拉机发动机启动困难', '东方红 LF804S 启动机不转', '液压提升无力']) {
    assert.ok(retrieve(query, 30).every(chunk => chunk.learningKind !== 'terminology'), query);
  }
  const glossary = retrieve('四轮驱动拖拉机英文术语', 6);
  assert.ok(glossary.some(chunk => chunk.learningKind === 'terminology' && chunk.heading.includes('四轮驱动拖拉机')));
  const reply = buildDiagnosticReply({ query: '查阅 TK-6875', chunks: last, scope: {},
    coordination: decideCoordination({ query: '查阅 TK-6875', currentQuery: '查阅 TK-6875', scope: {}, retrieved: last, llmConfigured: false }) });
  assert.equal(reply.supportLevel, 'reference_only');
  assert.deepEqual([reply.causes, reply.suggestions, reply.questions], [[], [], []]);
  assert.match(renderDiagnosticReply(reply), /词表直接上位概念/);
  assert.match(renderDiagnosticReply(reply), /aims.fao.org/);
  assert.equal(getKnowledgeCatalog({ collection: 'learning', q: 'TK-6875' }).library!.total, 1);
  const catalog = structuredClone(getKnowledgeCatalog({ collection: 'learning', q: 'TK-6875' }));
  assert.equal(parseKnowledgeCatalog(catalog), catalog);
  const term = catalog.library!.entries[0];
  assert.equal(term.collection, 'learning');
  term.sourceUrl = 'javascript:alert(1)';
  assert.throws(() => parseKnowledgeCatalog(catalog));
});

test('术语原始概念错绑时拒绝切换快照，继续提供上次完整知识库', t => {
  const before = loadKnowledgeSnapshot();
  const read = fs.readFileSync;
  const mock = observeSnapshotReads(t, (...args) => {
    const data = read(...args);
    if (String(args[0]).replaceAll('\\', '/').endsWith('expansion-875/index.jsonl') && typeof data === 'string') {
      return data.replace(/"source_uri":"[^"]+"/, '"source_uri":"http://aims.fao.org/aos/agrovoc/c_wrong"');
    }
    return data;
  });
  try {
    assert.throws(() => reloadKnowledgeSnapshot(), /术语来源无效/);
    assert.equal(loadKnowledgeSnapshot(), before);
  } finally {
    mock.mock.restore();
    reloadKnowledgeSnapshot();
  }
});
