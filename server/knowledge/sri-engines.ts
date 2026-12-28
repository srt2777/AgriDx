import { cabRimBook, cabRimEdition, cabRimModel } from './cab-rims';
import { clusterBook } from './rim-cluster';
import type { KnowledgeChunk } from './types';

type SpeedScope = Pick<KnowledgeChunk, 'entryId' | 'requiredManualNumber' | 'engineModel' | 'models' | 'scopeBoundary'>;

// Only these editions use the later specification tables. They change
// both the engine variants and the aftertreatment exceptions. Keep this
// scope local to their wheel charts, including secondary citations.
function laterRim(view: SpeedScope) {
  return !!view.entryId && /-RIM-P\d+-\d+$/.test(view.entryId) &&
    /^OMAL(?:219(?:392|616|620|652)|226(?:029|282))$/.test(view.requiredManualNumber ?? '');
}

// These 6.8 L tables include several engine variants on a single page.
// Gate the mapping on the cited book, including a secondary edition.
export const sixCylinderSpeedBook = /^(?:OMAL(?:211531|2131(?:62|86|90))|OMETN(?:78776|78900))$/;

function sixCylinderSpeed(view: SpeedScope) {
  return !!view.entryId && /-SRI-P\d+-\d+$/.test(view.entryId) &&
    sixCylinderSpeedBook.test(view.requiredManualNumber ?? '');
}

// Open-station wheel tables combine the diagram's axle code with
// the cover and vehicle overview. They use engine family identifiers,
// not the engine-type codes used by older rim charts.
function openStationRim(view: SpeedScope) {
  return !!view.entryId && /-RIM-P\d+-\d+$/.test(view.entryId) &&
    clusterBook.test(view.requiredManualNumber ?? '');
}

function openStationEngines(view: SpeedScope): Record<string, string[]> {
  const book = view.requiredManualNumber;
  const isNA = book === 'OMAL232870';
  const issue = isNA ? 'K5' : 'J5';
  const lines = view.scopeBoundary?.split('\n').filter(line =>
    line.startsWith('仅限约翰迪尔 ') && line.includes(' 的 ' + book + ' ' + issue + ' 英文') &&
    line.includes('发动机按车架识别表与封面逐型核对，轮辋与轮胎按原表。') &&
    line.includes('适用年款及范围为 开放式驾驶台 MY20 起。'));
  if (lines?.length !== 1 || !view.models?.length) return {};
  const segments = lines[0].split(/[。，]/);
  const result: Record<string, string[]> = {};
  for (const model of view.models) {
    // 6145M is inconsistent between axle and engine tables in both
    // printings. K5's cover also excludes the G-only configurations.
    if (!(isNA ? /^6(?:110|120|130|155)M$/ : /^6(?:110|120|125|130|135|140|155)M$/).test(model)) return {};
    const prefix = model + ' 配 ';
    const rows = segments.filter(row => row.startsWith(prefix));
    if (rows.length !== 1) return {};
    const engines = rows[0].slice(prefix.length).split(' 或 ');
    const family = model === '6140M' || model === '6155M' ? '6068' : '4045';
    const allowG = !isNA && (model === '6110M' || model === '6125M' || model === '6140M' || model === '6155M');
    const allowU = model !== '6125M' && model !== '6140M';
    if (new Set(engines).size !== engines.length ||
        engines.some(name => !(allowU && name === family + 'U' || allowG && name === family + 'G'))) return {};
    result[model.toLowerCase()] = engines;
  }
  return result;
}

function cabRim(view: SpeedScope) {
  return !!view.entryId && /-RIM-P\d+-\d+$/.test(view.entryId) && cabRimBook.test(view.requiredManualNumber ?? '');
}

function cabEngines(view: SpeedScope): Record<string, string[]> {
  const book = view.requiredManualNumber ?? '';
  const edition = cabRimEdition(book);
  if (!edition || !view.models?.length) return {};
  const lines = view.scopeBoundary?.split('\n').filter(line =>
    line.startsWith('仅限约翰迪尔 ') && line.includes(' 的 ' + book + ' ' + edition.issue + ' 英文') &&
    line.includes('适用年款及范围为 带驾驶室 ' + edition.year + ' 起。'));
  if (lines?.length !== 1) return {};
  const rows = lines[0].split(/[。，]/);
  const result: Record<string, string[]> = {};
  for (const model of view.models) {
    const series = cabRimModel(book, model);
    if (!series) return {};
    const prefix = model + ' ' + series.frame + ' 配 ';
    const matches = rows.filter(row => row.startsWith(prefix));
    if (matches.length !== 1 || matches[0] !== prefix + series.engines.join(' 或 ')) return {};
    result[model.toLowerCase().replace(/\s+/g, '')] = series.engines;
  }
  return result;
}

// The earlier publications list the engine options by exact tractor model.
// Only their indexed speed and wheel tables have this validated layout.
export function hasSeries6TableScope(view: SpeedScope) {
  if (laterRim(view) || sixCylinderSpeed(view) || openStationRim(view) || cabRim(view)) return true;
  return !!view.entryId && /-(?:SRI|RIM)-P\d+-\d+$/.test(view.entryId) &&
    /^OMAL(?:2131(?:26|50|58)|2125(?:00|24|32)|2228(?:27|51)|2162(?:52|76))$/.test(view.requiredManualNumber ?? '');
}

// Per-model rows are local to the selected edition. A code on the publication's
// cover, another model's row or a neighbouring edition cannot fill a missing row.
export function sriModelEngines(view: SpeedScope): Record<string, string[]> | undefined {
  if (view.engineModel || !hasSeries6TableScope(view)) return;
  if (cabRim(view)) return cabEngines(view);
  if (openStationRim(view)) return openStationEngines(view);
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
    const pattern = sixCylinderSpeed(view)
      ? /^6068HL(?:286|490|495|497)$/ : laterRim(view)
      ? /^(?:4045HL(?:289|50[0-6]|55[56])|6068HL(?:289|49[89]|501|504|506|508|555))$/
      : /^(?:4045HL(?:289|490|496|497|500)|6068HL286)$/;
    if (engines.some(name => !pattern.test(name)) || new Set(engines).size !== engines.length) return {};
    if (engines.some(needsNoAftertreatment) && !lines[0].includes('仅用于无尾气净化系统的对应机型。')) return {};
    result[model.toLowerCase()] = engines;
  }
  return result;
}

function needsNoAftertreatment(name: string) {
  return name === '4045HL289' || name === '6068HL286' || name === '6068HL289';
}

export function sriEngineDescription(engines?: readonly string[]) {
  if (!engines?.length) return;
  return engines.map(name => (name.startsWith('6068') ? '6 缸 ' : '4 缸 ') + name +
    (needsNoAftertreatment(name) ? '，仅限无尾气净化系统' : '')).join(' 或 ');
}

// Thousands of rows can repeat one verified model/engine matrix. A build
// owns its own short-lived cache. Reuse a matrix only with the same frozen
// model list, manual, table family and exact scope statement. Retain just
// the last statement for each model list and manual. No row text, lookup
// result or mutable caller's model list is kept here.
export function indexedTableEngines(): typeof sriModelEngines {
  type Matrix = { scope?: string; table: string; rim: boolean; engines: ReturnType<typeof sriModelEngines> };
  const recent = new WeakMap<NonNullable<SpeedScope['models']>, Map<string, Matrix>>();
  return view => {
    if (view.engineModel || !view.entryId) return;
    const id = view.entryId;
    const table = /-(RIM|SRI)-P\d+-\d+$/.exec(id)?.[1];
    if (!table) return;
    const models = view.models, book = view.requiredManualNumber;
    if (!models?.length || !book || !Object.isFrozen(models)) return sriModelEngines(view);
    const rim = id.includes('-RIM-P');
    let books = recent.get(models);
    if (!books) { books = new Map(); recent.set(models, books); }
    const prior = books.get(book);
    if (prior && prior.table === table && prior.rim === rim && prior.scope === view.scopeBoundary) return prior.engines;
    const engines = sriModelEngines(view);
    books.set(book, { scope: view.scopeBoundary, table, rim, engines });
    return engines;
  };
}
