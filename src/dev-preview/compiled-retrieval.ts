import { selectionBand, cellRequest } from '../../server/knowledge/table-selection';
import { publicationPositions, publicationRequest } from '../../server/knowledge/publication-lookup';
import { standaloneTyreField } from '../../server/knowledge/tyre-lookup';
import { engineRequest } from '../../server/knowledge/engine-trouble';
import { wheelTableSubjects } from '../../server/knowledge/wheel-table';
import { figureLabelQuery } from '../../server/knowledge/figure-legend';
import { readRetrievalDirectory, readRetrievalManifest } from '../../shared/retrieval-manifest';
import { rimTreadSubjects } from '../../server/knowledge/rim-tread';
import { axleSubjects } from '../../server/knowledge/axle-chart';
import { sriSpeedSubjects } from '../../server/knowledge/sri-speed';
import { requestedFaultCodes, asksForPrintedFaultCodeComparison } from '../../server/knowledge/fault-codes';
import { compiledReader, modelParts, controllerParts, figureParts, relevantParts, tableParts, type CompiledRetrieval } from '../../shared/compiled-retrieval';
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

/** Build identity recognition from the complete vocabulary, before the
 * diagnostic service resolves context from earlier turns. */
export async function prepareCompiledRetrieval(signal?: AbortSignal) {
  if (registry) return;
  const timeout = AbortSignal.timeout(45_000);
  const deadline = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const data = await readRetrievalDirectory(__AGRIDX_RETRIEVAL__, __AGRIDX_KNOWLEDGE_VIEW__,
    sha => loadAsset(sha, deadline, 'knowledge-retrieval-'));
  deadline.throwIfAborted();
  configureModelVocabulary(data.vocabulary, data.sources);
  registry = data;
}

export async function prepareCompiledTurn(query: string, context: RetrievalContext, signal?: AbortSignal) {
  if (!registry) throw new Error('Missing compiled model dictionary');
  const controller = new AbortController();
  const timeout = AbortSignal.any([controller.signal, AbortSignal.timeout(60_000), ...(signal ? [signal] : [])]);
  try {
    const load = (sha: string) => loadAsset(sha, timeout, 'knowledge-retrieval-');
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
    let exact: number[] | undefined;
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
    const publication = publicationRequest(query, context);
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
  current = undefined;
}

/** A causal graph request does not need any of the diagnostic evidence parts. */
export async function readCompiledCausal(signal: AbortSignal) {
  const { causal } = await readRetrievalManifest(__AGRIDX_RETRIEVAL__, __AGRIDX_KNOWLEDGE_VIEW__,
    sha => loadAsset(sha, signal, 'knowledge-retrieval-'));
  return causal;
}
