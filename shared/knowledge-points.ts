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
