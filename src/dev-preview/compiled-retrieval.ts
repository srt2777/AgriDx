import { readManualEntry } from '../../shared/retrieval-manual';
import { serviceIds } from '../../shared/service-topics';
import { readServiceEntries } from '../../shared/retrieval-service';
import { parseManualReference } from '../../shared/manual-reference';
import { readFaultTables } from '../../shared/retrieval-symptoms';
import { selectionBand, cellRequest } from '../../server/knowledge/table-selection';
import { publicationPositions, type PublicationRequest } from '../../server/knowledge/publication-lookup';
import { standaloneTyreField } from '../../server/knowledge/tyre-lookup';
import { engineRequest } from '../../server/knowledge/engine-trouble';
import { wheelTableSubjects } from '../../server/knowledge/wheel-table';
import { figureLabelQuery } from '../../server/knowledge/figure-legend';
import type { DiagnosticRequest } from '../../server/diagnosis/request';
import { canIdentifyTurn, needsReferenceDirectory, readIntake, readSearchIndex, type Intake } from '../../shared/retrieval-intake';
import { readRetrievalDirectory, readRetrievalManifest } from '../../shared/retrieval-manifest';
import { rimTreadSubjects } from '../../server/knowledge/rim-tread';
import { axleSubjects } from '../../server/knowledge/axle-chart';
import { sriSpeedSubjects } from '../../server/knowledge/sri-speed';
import { requestedFaultCodes, asksForPrintedFaultCodeComparison } from '../../server/knowledge/fault-codes';
import { compiledReader, directEntryParts, modelParts, controllerParts, figureParts, relevantParts, tableParts, type CompiledRetrieval } from '../../shared/compiled-retrieval';
import type { RetrievalData } from '../../server/knowledge/retrieval-data';
import { archiveApplicability, configureModelVocabulary, queryWithoutIdentity, requestedEntryIds, resolveScope, type RetrievalContext } from '../../server/knowledge/scope';
import { loadAsset } from '../features/knowledge/view-assets';

let current: RetrievalData | undefined;

export function peekRetrievalData() { return current; }
export function loadRetrievalData() {
  if (!current) throw new Error('Compiled knowledge is not available yet');
  return current;
}

type Directory = Awaited<ReturnType<typeof readRetrievalDirectory>>;
type Ready = { data: CompiledRetrieval; activate: ReturnType<typeof compiledReader> };
let registry: Directory | Ready | undefined;
let recognition: Intake | undefined;

/** Build identity recognition from the complete vocabulary, before the
 * diagnostic service resolves context from earlier turns. */
export async function prepareCompiledRetrieval(signal?: AbortSignal, input?: DiagnosticRequest) {
  if (registry && !recognition) return;
  const intake = __AGRIDX_KNOWLEDGE_VIEW__.intake;
  const initial = intake && input && (canIdentifyTurn(input) || parseManualReference(input.history.at(-1)?.content ?? ''));
  if (recognition && initial) return;
  const timeout = AbortSignal.timeout(45_000);
  const deadline = signal ? AbortSignal.any([signal, timeout]) : timeout;
  if (initial && intake) {
    const value = await loadAsset(intake, deadline, 'knowledge-retrieval-');
    deadline.throwIfAborted();
    const identity = readIntake(value, __AGRIDX_KNOWLEDGE_VIEW__, __AGRIDX_RETRIEVAL__);
    configureModelVocabulary(identity.vocabulary, identity.sources);
    recognition = identity;
    return;
  }
  const data = await readRetrievalDirectory(__AGRIDX_RETRIEVAL__, __AGRIDX_KNOWLEDGE_VIEW__,
    sha => loadAsset(sha, deadline, 'knowledge-retrieval-'));
  deadline.throwIfAborted();
  configureModelVocabulary(data.vocabulary, data.sources);
  recognition = undefined;
  registry = data;
}

// The small table snapshot never replaces the general-purpose registry.
// An unconfirmed group must call prepareCompiledTurn before another search.
let tableSnapshot: { digest: string; data: RetrievalData } | undefined;
export async function prepareFaultTables(signal?: AbortSignal) {
  const identity = recognition;
  const info = identity?.faultTables;
  if (!identity || !info) return false;
  signal?.throwIfAborted();
  if (tableSnapshot?.digest !== info.digest) {
    const timeout = AbortSignal.timeout(12_000);
    const deadline = signal ? AbortSignal.any([signal, timeout]) : timeout;
    try {
      const raw = await loadAsset(info.digest, deadline, 'knowledge-retrieval-');
      deadline.throwIfAborted();
      if (identity !== recognition) return false;
      const data = readFaultTables(raw, identity, identity.retrieval, info.count);
      tableSnapshot = { digest: info.digest, data };
    } catch {
      signal?.throwIfAborted();
      return false; // Old or unavailable optimization. Use the regular shards.
    }
  }
  current = tableSnapshot.data;
  return true;
}

export async function readCompiledManual(entryId: string, signal?: AbortSignal) {
  const identity = recognition;
  if (!identity) return;
  const deadline = AbortSignal.timeout(45_000);
  const timeout = signal ? AbortSignal.any([deadline, signal]) : deadline;
  if (identity.service && serviceIds.has(entryId)) {
    try {
      // Leave most of the turn for the regular directory if the small
      // optional file stalls. An explicit cancellation still ends both.
      const shortRead = identity.manual ? AbortSignal.any([timeout, AbortSignal.timeout(3500)]) : timeout;
      const raw = await loadAsset(identity.service, shortRead, 'knowledge-retrieval-');
      shortRead.throwIfAborted();
      if (recognition !== identity) throw new Error('Manual directory released');
      const rows = readServiceEntries(raw, identity, identity.retrieval).get(entryId);
      if (rows) return rows;
    } catch (error) {
      timeout.throwIfAborted();
      if (recognition !== identity) throw error;
      // Missing or stale optional asset. Re-read the original record from
      // the independently hash-checked directory for this generation only.
    }
  }
  if (!identity.manual) return;
  const rows = await readManualEntry(entryId, __AGRIDX_KNOWLEDGE_VIEW__, identity.retrieval, identity.manual,
    sha => loadAsset(sha, timeout, 'knowledge-retrieval-'), sha => loadAsset(sha, timeout));
  timeout.throwIfAborted();
  if (recognition !== identity) throw new Error('Manual directory released');
  return rows;
}

export async function prepareCompiledTurn(query: string, context: RetrievalContext, signal?: AbortSignal,
  publication?: PublicationRequest) {
  // Internal readers can introduce an explicit ID after user input was parsed.
  if (recognition && needsReferenceDirectory(query)) await prepareCompiledRetrieval(signal);
  const controller = new AbortController();
  const timeout = AbortSignal.any([controller.signal, AbortSignal.timeout(60_000), ...(signal ? [signal] : [])]);
  try {
    const load = (sha: string) => loadAsset(sha, timeout, 'knowledge-retrieval-');
    if (!registry && recognition) {
      const identity = recognition;
      const { data, map } = await readSearchIndex(identity, __AGRIDX_KNOWLEDGE_VIEW__, load);
      timeout.throwIfAborted();
      if (recognition !== identity) throw new Error('Retrieval directory released');
      registry = { data, activate: compiledReader(data, __AGRIDX_KNOWLEDGE_VIEW__, map) };
    }
    if (!registry) throw new Error('Missing compiled model dictionary');
    if ('complete' in registry) {
      const identity = registry;
      const loaded = await identity.complete(load);
      timeout.throwIfAborted();
      if (registry !== identity) throw new Error('Retrieval directory released');
      registry = { data: loaded, activate: compiledReader(loaded, __AGRIDX_KNOWLEDGE_VIEW__) };
    }
    const { data, activate } = registry;
    const scope = resolveScope(query, context);
    // Trial samples are evidence-level fields and must be checked on the rows.
    const requested = requestedEntryIds(query);
    let exact = publication?.kind === 'id' && publication.id && requested.size === 1 && requested.has(publication.id)
      ? directEntryParts(data, publication.id) : undefined;
    const cell = cellRequest(query);
    if (cell && data.tableRows && !requested.size && !context.faultCodes?.length && !scope.trial &&
        !scope.ambiguous && !scope.identityConflict && !scope.customBuild && scope.models.length === 1) {
      exact = modelParts(data, scope.models[0], data.tableRows[selectionBand(cell.key)]);
    }
    if (!cell && data.tableRows && !requested.size && !context.faultCodes?.length && !scope.trial &&
        !scope.ambiguous && !scope.identityConflict && !scope.customBuild && scope.models.length === 1 &&
        scope.manualNumbers?.length === 1 && scope.manualIssues?.length === 1) {
      const label = !scope.engineModels?.length && figureLabelQuery(query, scope.models[0]);
      if (label) exact = figureParts(data, scope, label);
      if (!exact && !scope.engineModels?.length && scope.manualNumbers[0] === 'OMRE579770' && scope.manualIssues[0] === 'J5') {
        // Use the same identity-stripped selector as the canonical ranker.
        // Incomplete questions, damage, and mixed intents use normal routing.
        const field = standaloneTyreField(queryWithoutIdentity(query).normalize('NFKC').toLowerCase(), context);
        if (field) exact = modelParts(data, scope.models[0], data.tableRows[scope.manualNumbers[0] + '｜轮胎表｜' + field]);
      }
      if (!exact) {
        const lookup = engineRequest(query, scope);
        if (lookup) exact = modelParts(data, scope.models[0], data.tableRows[lookup.number + '｜排查｜' + lookup.subject]);
      }
      if (!exact && !scope.engineModels?.length) {
        const wheels = wheelTableSubjects(query);
        if (wheels.size === 3) exact = tableParts(data, scope, requested, wheels);
      }
      if (!exact) {
        const axle = axleSubjects(query);
        if (axle.size === 4) exact = tableParts(data, scope, requested, axle);
      }
      if (!exact) {
        const rim = rimTreadSubjects(query, scope.models[0]);
        exact = tableParts(data, scope, requested, rim.size ? rim : sriSpeedSubjects(query));
      }
      if (!exact && scope.brand === '约翰迪尔' && !scope.engineModels?.length &&
          /\d[.．]\d/.test(query) && !asksForPrintedFaultCodeComparison(query)) {
        exact = controllerParts(data, scope, requestedFaultCodes(query, []));
      }
    }
    // An unsuccessful passage lookup falls through to the canonical
    // diagnostic query, which can have identical text. Only the explicit
    // document read is allowed to restrict the search to these publications.
    if (!exact && publication?.keys.length && data.tableRows) {
      const filtered = publicationPositions(publication, key => data.tableRows![key] ?? []);
      if (filtered.length || publication.kind === 'kit') exact = filtered;
    }
    const selection = exact ?? relevantParts(data, scope, requested,
      scope.trial ? undefined : profile => !!archiveApplicability(profile, scope));
    const next = await activate(load, selection);
    timeout.throwIfAborted();
    if (registry?.activate !== activate) throw new Error('Retrieval selection released');
    current = next;
  } finally {
    controller.abort();
  }
}

/** Called only when the page fallback is idle. */
export function releaseCompiledRetrieval() {
  registry = undefined;
  recognition = undefined;
  tableSnapshot = undefined;
  current = undefined;
}

/** A causal graph request does not need any of the diagnostic evidence parts. */
export async function readCompiledCausal(signal: AbortSignal) {
  const { causal } = await readRetrievalManifest(__AGRIDX_RETRIEVAL__, __AGRIDX_KNOWLEDGE_VIEW__,
    sha => loadAsset(sha, signal, 'knowledge-retrieval-'));
  return causal;
}
