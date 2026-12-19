export type KnowledgePoint = [id: string, title: string];

export interface KnowledgePointGroup {
  collection: 'archive' | 'learning';
  label: string;
  entries: KnowledgePoint[];
}

export interface KnowledgePoints {
  kbVersion: string | null;
  snapshotSha256: string | null;
  groups: KnowledgePointGroup[];
}

/**
 * LF is legal JSON whitespace and never appears unescaped inside a string.
 * Old clients can still use response.json(). A streaming reader can discard
 * the source text of each small run of entries while retaining the rows.
 */
export function encodeKnowledgePoints({ kbVersion, snapshotSha256, groups }: KnowledgePoints): string {
  const lines = [JSON.stringify({ kbVersion, snapshotSha256 }).slice(0, -1) + ',"groups":['];
  for (const { collection, label, entries } of groups) {
    const prefix = lines.length === 1 ? '' : ',';
    lines.push(prefix + JSON.stringify({ collection, label }).slice(0, -1) + ',"entries":[');
    for (let i = 0; i < entries.length; i += 1024) {
      const run = JSON.stringify(entries.slice(i, i + 1024));
      lines.push((i ? ',' : '') + run.slice(1, -1));
    }
    lines.push(']}');
  }
  lines.push(']}');
  return lines.join('\n');
}
