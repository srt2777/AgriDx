import { dieselModelPath, t70ModelPath, catalogParts, selectionForPart, type CatalogPart, type PartsModelId } from './parts-catalog';

export type PartsShowcase = {
  id: PartsModelId;
  titleZh: string;
  titleEn: string;
  summaryZh: string;
  summaryEn: string;
  file: string;
  shotName: string;
  frameMin: number;
  orbitMin: number;
  camera: readonly [number, number, number];
};

/** New-version studio opens on the Honghu T70. The diesel parts tractor stays one switch away. */
export const DEFAULT_PARTS_MODEL: PartsModelId = 't70';

/** Legacy /models?part= links describe the default T70. A request for
 * a different machine must never transfer a similarly named part to it. */
export function studioEntry(params: URLSearchParams) {
  const requested = params.get('machine');
  const model = requested === 'diesel' ? 'diesel' : DEFAULT_PARTS_MODEL;
  const part = params.get('part');
  if (part && (requested === null || requested === model)) {
    for (const node of catalogParts(model)) {
      if (node.partId === part || node.name === part) {
        return { model, selection: selectionForPart(node.partId, model) };
      }
      // Both individual headlamps can share their parent's part id.
      const child = node.children.find(item => item.name === part);
      if (child) return { model, selection: child.name };
    }
  }
  return { model, selection: null };
}

export const PARTS_SHOWCASE: Record<PartsModelId, PartsShowcase> = {
  t70: {
    id: 't70',
    titleZh: '鸿鹄 T70',
    titleEn: 'Honghu T70',
    summaryZh: '电动无人拖拉机部件示意',
    summaryEn: 'Electric unmanned tractor, parts schematic',
    file: t70ModelPath,
    shotName: 'sijia-honghu-t70.png',
    frameMin: 0.32,
    orbitMin: 0.28,
    camera: [2.1, 1.25, 2.1],
  },
  diesel: {
    id: 'diesel',
    titleZh: '柴油拖拉机',
    titleEn: 'Diesel tractor',
    summaryZh: '柴油拖拉机部件示意',
    summaryEn: 'Diesel tractor, parts schematic',
    file: dieselModelPath,
    shotName: 'sijia-parts-tractor.png',
    frameMin: 2.4,
    orbitMin: 1.2,
    camera: [4.4, 2.5, 4.4],
  },
};

export const PARTS_MODEL_ORDER: readonly PartsModelId[] = ['t70', 'diesel'];

const T70_TREE: readonly string[] = [
  'body_shell', 'roof_cap', 'battery_box',
  'sensor_roof_l', 'sensor_roof_r', 'gps_antenna',
  'wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr',
  'hub_fl', 'hub_fr', 'hub_rl', 'hub_rr',
];

/** Sidebar order. Diesel keeps the catalog order; T70 reads shell, roof, battery, then sensors and running gear. */
export function orderedParts(model: PartsModelId): CatalogPart[] {
  const parts = [...catalogParts(model)];
  if (model !== 't70') return parts;
  const rank = new Map(T70_TREE.map((id, index) => [id, index]));
  return parts.sort((a, b) => (rank.get(a.partId) ?? 99) - (rank.get(b.partId) ?? 99));
}

/** Read the titles and selections from the same manifest as the studio.
 * The electric model has a battery bay, never diesel engine motion. */
export const T70_WALKTHROUGH = (['body_shell', 'gps_antenna', 'wheel_fl', 'battery_box'] as const).map((name) => ({
  name,
  presentation: name === 'battery_box' ? 'xray' as const : 'solid' as const,
}));
