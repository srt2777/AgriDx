import type { KnowledgeChunk } from './types';

type SpeedScope = Pick<KnowledgeChunk, 'entryId' | 'requiredManualNumber' | 'engineModel' | 'models' | 'scopeBoundary'>;

// These ten publications list the engine options by exact tractor model.
// Only their indexed speed and wheel tables have this validated layout.
export function hasSeries6TableScope(view: SpeedScope) {
  return !!view.entryId && /-(?:SRI|RIM)-P\d+-\d+$/.test(view.entryId) &&
    /^OMAL(?:2131(?:26|50|58)|2125(?:00|24|32)|2228(?:27|51)|2162(?:52|76))$/.test(view.requiredManualNumber ?? '');
}

// Per-model rows are local to the selected edition. A code on the publication's
// cover, another model's row or a neighbouring edition cannot fill a missing row.
export function sriModelEngines(view: SpeedScope): Record<string, string[]> | undefined {
  if (view.engineModel || !hasSeries6TableScope(view)) return;
  const subject = view.entryId?.includes('-RIM-P') ? '轮辋' : '变速箱';
  const lines = view.scopeBoundary?.split('\n').filter(line =>
    line.startsWith('仅限约翰迪尔 ') && line.includes(' 的 ' + view.requiredManualNumber + ' ') &&
    line.includes('发动机按规格表逐型核对，' + subject + '与轮胎按原表。'));
  if (lines?.length !== 1 || !view.models?.length) return {};
  const segments = lines[0].split(/[。，]/);
  const result: Record<string, string[]> = {};
  for (const model of view.models) {
    if (!/^6\d{3}[MR]C?$/.test(model)) return {};
    const prefix = model + ' 配 ';
    const matches = segments.filter(piece => piece.startsWith(prefix));
    if (matches.length !== 1) return {};
    const engines = matches[0].slice(prefix.length).split(' 或 ');
    if (engines.some(name => !/^(?:4045HL(?:289|490|496|497|500)|6068HL286)$/.test(name))) return {};
    if (engines.some(needsNoAftertreatment) && !lines[0].includes('仅用于无尾气净化系统的对应机型。')) return {};
    result[model.toLowerCase()] = engines;
  }
  return result;
}

function needsNoAftertreatment(name: string) {
  return name === '4045HL289' || name === '6068HL286';
}

export function sriEngineDescription(engines?: readonly string[]) {
  if (!engines?.length) return;
  return engines.map(name => (name.startsWith('6068') ? '6 缸 ' : '4 缸 ') + name +
    (needsNoAftertreatment(name) ? '，仅限无尾气净化系统' : '')).join(' 或 ');
}
