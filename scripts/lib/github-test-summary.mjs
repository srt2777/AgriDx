import { appendFileSync } from 'node:fs';

// Only aggregated counters and fixed labels are public. Never interpolate a
// diagnostic message, PR title, test name, user path or error into a command.
export function appendSummary(markdown) {
  if (process.env.GITHUB_ACTIONS !== 'true' || !process.env.GITHUB_STEP_SUMMARY) return;
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, markdown + '\n\n', 'utf8');
}

export function knowledgeCounts(record) {
  const { archive, learning } = record.counts;
  if (!/^\d+\.\d+\.\d+$/.test(record.kb_version) ||
      ![archive, learning].every(n => Number.isSafeInteger(n) && n >= 0)) throw Error('知识库版本和统计字段无效');
  const fmt = n => n.toLocaleString('en-US');
  return [
    '### 拖拉机知识库 ' + record.kb_version,
    '| 正式归档 | 距 500,000 条 | 通识学习（单列） |',
    '| ---: | ---: | ---: |',
    '| ' + [archive, Math.max(0, 500000 - archive), learning].map(fmt).join(' | ') + ' |',
    '', '已核对当前检出版本的内容哈希。合并状态以 PR 为准。训练样例、重复引用与待核内容不计入归档目标。',
  ].join('\n');
}

const group = name => /^(?:agent-consultation|agent-learning|diagnosis-field-observations)\.test\.ts$/.test(name) ? '现场问诊和奖励'
  : /^(?:archive-|knowledge-|retrieval-|all-knowledge-|diagnosis-ln2104-)/.test(name) ? '知识证据与检索'
  : '其他测试';

export function testTable(total, groups) {
  const line = (label, row) => '| ' + [label, row.passed, row.failed, row.cancelled, row.skipped, row.todo].join(' | ') + ' |';
  return ['### 自动测试', '| 范围 | 通过 | 失败 | 取消 | 跳过 | 待实现 |',
    '| --- | ---: | ---: | ---: | ---: | ---: |', ...[...groups].map(([label, row]) => line(label, row)),
    line('Node 合计', total), '', '分组按测试文件统计。问诊使用模拟报告，结果不代表实车诊断准确率。'].join('\n');
}

// A second node:test reporter leaves the normal console and exit status intact.
export default async function* githubTestSummary(source) {
  const groups = new Map();
  let notices = 0;
  for await (const { type, data } of source) {
    if (type === 'test:summary' && !data.file) appendSummary(testTable(data.counts, groups));
    if (!['test:pass', 'test:fail'].includes(type) || data.details?.type === 'suite') continue;
    const file = (data.file ?? '').replaceAll('\\', '/').split('/').at(-1);
    const label = group(file);
    if (!groups.has(label)) groups.set(label, { passed: 0, failed: 0, cancelled: 0, skipped: 0, todo: 0 });
    const failure = data.details?.error?.failureType;
    const key = data.skip !== undefined ? 'skipped' : data.todo !== undefined ? 'todo'
      : type === 'test:pass' ? 'passed' : ['cancelledByParent', 'aborted'].includes(failure) ? 'cancelled' : 'failed';
    groups.get(label)[key]++;
    if (key === 'failed' && notices < 10 && /^[a-zA-Z0-9_-]+\.test\.(?:ts|mjs)$/.test(file) &&
        Number.isSafeInteger(data.line) && data.line > 0) {
      notices++;
      yield '::error file=tests/' + file + ',line=' + data.line + '::' + label + '未通过，请查看测试日志。\n';
    }
  }
}
