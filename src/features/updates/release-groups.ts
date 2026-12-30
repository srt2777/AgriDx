import type history from 'virtual:agridx-version-history';

export type Release = (typeof history)['releases'][number];

export const topics = {
  knowledge: ['手册与知识归档', 'Manuals and knowledge'],
  graph: ['知识图谱', 'Knowledge graph'],
  agent: ['智能诊断', 'Diagnostic assistant'],
  field: ['田间驾驶', 'Field driving'],
  models: ['展厅与拆解', 'Gallery and assemblies'],
  history: ['版本记录', 'Release history'],
  workbench: ['工作台与导航', 'Workspace and navigation'],
  preview: ['开发预览', 'Development preview'],
} as const;

type Topic = keyof typeof topics;
export type ReleaseGroup = { topic: Topic | null; records: Release[] };

const markers: [Topic, RegExp][] = [
  ['graph', /图谱|点云|粒子/],
  ['agent', /助手|智能诊断|问答|对话|追问|智能体|agent\b/i],
  ['field', /田间驾驶|农场驾驶|农田展场|田间漫游/],
  ['models', /农机展厅|展机|模型工坊|拆解|三维模型/],
  ['history', /版本历史|更新日志|版本记录|批次编号/],
  ['workbench', /工作台|侧边栏|侧栏|导航栏/],
  ['preview', /预览网关|开发站|开发预览/],
];

function topicFor(record: Release): Topic | null {
  if (record.kind === 'knowledge') return 'knowledge';
  const matches = markers.filter(([, test]) => test.test(record.summary ?? ''));
  return matches.length === 1 ? matches[0][0] : null;
}

// Keep a stage release, a gap in numbering and unclassified entries visible.
// We group the original sequence only. A search must never create new neighbours.
function adjacent(first: Release, second: Release) {
  if (!first.date || first.date !== second.date || first.legacy !== second.legacy ||
      !first.kind || first.kind !== second.kind || first.kind === 'breaking') return false;
  const [a, b, c] = first.version.split('.');
  const [x, y, z] = second.version.split('.');
  return a === x && b === y && Number(z) > 0 && Number(c) === Number(z) + 1;
}

export function groupReleases(records: Release[], { grouped = true, includeLegacy = false, search = '' } = {}) {
  const term = search.trim().toLowerCase();
  const versionTerm = term.match(/^v?(\d+\.\d+\.\d+)$/)?.[1];
  const groups: ReleaseGroup[] = [];
  let last: ReleaseGroup | undefined;
  for (const record of records) {
    if (record.draft || (!includeLegacy && record.legacy)) {
      last = undefined;
      continue;
    }
    if (term && !(versionTerm ? record.version === versionTerm :
      [record.version, record.date, record.details, record.summary, ...record.prs].some(text => text?.toLowerCase().includes(term)))) {
      continue;
    }
    const topic = topicFor(record);
    if (grouped && !term && topic && last?.topic === topic && adjacent(last.records[last.records.length - 1], record)) {
      last.records.push(record);
    } else {
      last = { topic, records: [record] };
      groups.push(last);
    }
  }
  return groups;
}
