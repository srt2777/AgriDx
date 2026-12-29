import { isManualCollectionStats, type KnowledgeCatalog } from '../../../shared/knowledge-catalog';
import { isGuidanceCitation } from '../../../shared/guidance';
import { isCommonFramework } from '../../../shared/common-knowledge';
import { isRecord } from '../../lib/is-record';
import { isRiskCoverage, isRoleCoverage } from './catalog-distributions';

const isCount = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const isStrings = (value: unknown) => Array.isArray(value) && value.every(item => typeof item === 'string');
const hasCounts = (value: Record<string, unknown>) =>
  ['entryCount', 'faultCount', 'sourceCount'].every(key => isCount(value[key])) &&
  (value.entryTypes === undefined || isStrings(value.entryTypes)) &&
  (value.roleCoverage === undefined || isRoleCoverage(value.roleCoverage, Number(value.entryCount))) &&
  (value.riskCoverage === undefined || isRiskCoverage(value.riskCoverage, Number(value.entryCount)));
const hasIdentity = (value: Record<string, unknown>) => typeof value.id === 'string' && typeof value.name === 'string';

function isPart(value: unknown): boolean {
  return isRecord(value) && hasIdentity(value) && hasCounts(value);
}

function isComponent(value: unknown): boolean {
  return isRecord(value) && hasIdentity(value) && hasCounts(value) && isCount(value.unresolvedPartCount) &&
    Array.isArray(value.parts) && value.parts.every(isPart);
}

function isModel(value: unknown): boolean {
  return isRecord(value) && hasIdentity(value) && hasCounts(value) &&
    ['exact', 'series', 'pending'].includes(String(value.scope)) &&
    ['拖拉机', '配套导航系统', '待核实'].includes(String(value.machineType)) &&
    Array.isArray(value.components) && value.components.every(isComponent);
}

function isBrand(value: unknown): boolean {
  return isRecord(value) && hasIdentity(value) && hasCounts(value) &&
    Array.isArray(value.models) && value.models.every(isModel);
}

function isEntry(value: unknown): boolean {
  if (!isRecord(value)) return false;
  const fields = ['entryId', 'title', 'entryType', 'content', 'sourceId', 'sourceUrl', 'locator',
    'version', 'scopeBoundary', 'status', 'knowledgePath'];
  return fields.every(key => typeof value[key] === 'string') &&
    (value.configuration === undefined || value.configuration === 'CAB' || value.configuration === 'ROPS') &&
    (value.driveConfiguration === undefined || value.driveConfiguration === '2WD' || value.driveConfiguration === '4WD') &&
    (value.emissionStage === undefined || value.emissionStage === '国三' || value.emissionStage === '国四');
}

function validEvidencePage(value: unknown, count: number): boolean {
  if (value === undefined) return true;
  if (!isRecord(value) || !isCount(value.total) || !isCount(value.page) || value.pageSize !== 20 ||
      typeof value.query !== 'string' || value.query.length > 100) return false;
  const page = Number(value.page), total = Number(value.total);
  return page >= 1 && page <= Math.max(1, Math.ceil(total / 20)) &&
    count === Math.min(20, total - (page - 1) * 20);
}

function isSelection(value: unknown): boolean {
  return isRecord(value) && typeof value.brand === 'string' && typeof value.model === 'string' &&
    (value.component === undefined || typeof value.component === 'string') &&
    (value.part === undefined || typeof value.part === 'string') &&
    Array.isArray(value.entries) && validEvidencePage(value.evidence, value.entries.length) &&
    value.entries.every(isEntry) && isStrings(value.gaps);
}

function isLibrary(value: unknown): boolean {
  if (!isRecord(value) || !['all', 'archive', 'learning'].includes(String(value.collection)) ||
    typeof value.query !== 'string' || !isCount(value.page) || Number(value.page) < 1 ||
    value.pageSize !== 20 || !isCount(value.total) || !Array.isArray(value.entries) || value.entries.length > 20) return false;
  const valid = value.entries.every(entry => {
    if (!isRecord(entry) || (value.collection !== 'all' && entry.collection !== value.collection)) return false;
    if (entry.collection === 'archive') return isEntry(entry) && typeof entry.brand === 'string' && isStrings(entry.models);
    return entry.collection === 'learning' && entry.entryType === '通识学习' && entry.diagnosticEvidence === false &&
      (entry.guidance === undefined || entry.learningKind === undefined && isGuidanceCitation(entry.guidance)) &&
      (entry.learningKind === undefined || entry.learningKind === 'terminology' && typeof entry.sourceUrl === 'string' &&
        /^http:\/\/aims\.fao\.org\/aos\/agrovoc\/c_[a-zA-Z0-9]+$/.test(entry.sourceUrl)) &&
      ['entryId', 'title', 'content', 'topic', 'status', 'knowledgePath'].every(key => typeof entry[key] === 'string');
  });
  const total = Number(value.total), page = Number(value.page);
  return valid && page <= Math.max(1, Math.ceil(total / 20)) &&
    value.entries.length === Math.min(20, Math.max(0, total - (page - 1) * 20)) &&
    new Set(value.entries.map(entry => entry.entryId)).size === value.entries.length;
}

/** Verify disjoint totals and unique topic identities before using them for graph navigation. */
function isOrganization(value: unknown, totals: Record<string, unknown>): boolean {
  if (!isRecord(value) || !isRecord(value.counts) || !Array.isArray(value.archiveTypes) || !Array.isArray(value.topics)) return false;
  const { counts, archiveTypes, topics } = value;
  if (!['archive', 'general', 'terminology'].every(key => isCount(counts[key])) ||
    counts.archive !== totals.archivedEntries || Number(counts.general) + Number(counts.terminology) !== totals.learningEntries) return false;
  if (!archiveTypes.every(item => isRecord(item) && typeof item.name === 'string' && Boolean(item.name.trim()) && isCount(item.count)) ||
    !topics.every(item => isRecord(item) && (item.kind === 'general' || item.kind === 'terminology') &&
      typeof item.name === 'string' && Boolean(item.name.trim()) && item.name.length <= 100 && isCount(item.count))) return false;
  if (new Set(archiveTypes.map(item => item.name)).size !== archiveTypes.length ||
    new Set(topics.map(item => JSON.stringify([item.kind, item.name]))).size !== topics.length) return false;
  return archiveTypes.reduce((sum, item) => sum + Number(item.count), 0) === counts.archive &&
    topics.filter(item => item.kind === 'general').reduce((sum, item) => sum + Number(item.count), 0) === counts.general &&
    topics.filter(item => item.kind === 'terminology').reduce((sum, item) => sum + Number(item.count), 0) === counts.terminology;
}

/** Validate every nested collection consumed by the four-level browser before rendering it. */
export function parseKnowledgeCatalog(value: unknown): KnowledgeCatalog {
  if (!isRecord(value) || !isRecord(value.totals)) throw new Error('Invalid knowledge catalog');
  const totals = value.totals;
  if (!['entries', 'archivedEntries', 'learningEntries', 'sources', 'brands', 'models', 'faultEntries', 'mappedEntries'].every(key => isCount(totals[key])) ||
    totals.entries !== Number(totals.archivedEntries) + Number(totals.learningEntries) ||
    (value.kbVersion !== undefined && value.kbVersion !== null && typeof value.kbVersion !== 'string') ||
    (value.snapshotSha256 !== undefined && value.snapshotSha256 !== null && (typeof value.snapshotSha256 !== 'string' || !/^[a-f0-9]{64}$/.test(value.snapshotSha256))) ||
    (value.manualCollection !== undefined && !isManualCollectionStats(value.manualCollection)) ||
    !Array.isArray(value.brands) || !value.brands.every(isBrand) || !isStrings(value.limitations) ||
    !isRecord(value.expansion) || value.expansion.targetLabel !== '1w+' ||
    value.expansion.countingUnit !== 'indexed-entry' || !['planned', 'reached'].includes(String(value.expansion.status)) ||
    (value.organization !== undefined && !isOrganization(value.organization, totals)) ||
    (value.library !== undefined && !isLibrary(value.library)) ||
    (value.selected !== undefined && !isSelection(value.selected)) ||
    (value.common !== undefined && !isCommonFramework(value.common))) {
    throw new Error('Invalid knowledge catalog');
  }
  return value as unknown as KnowledgeCatalog;
}
