import { compiledReader, relevantParts, type CompiledRetrieval } from '../../shared/compiled-retrieval';
import type { RetrievalData } from '../../server/knowledge/retrieval-data';
import { archiveApplicability, configureModelVocabulary, requestedEntryIds, resolveScope, type RetrievalContext } from '../../server/knowledge/scope';
import { loadAsset } from '../features/knowledge/view-assets';

let current: RetrievalData | undefined;

export function peekRetrievalData() { return current; }
export function loadRetrievalData() {
  if (!current) throw new Error('Compiled knowledge is not available yet');
  return current;
}

let registry: { data: CompiledRetrieval; activate: ReturnType<typeof compiledReader> } | undefined;

/** Build identity recognition from the complete vocabulary, before the
 * diagnostic service resolves context from earlier turns. */
export async function prepareCompiledRetrieval(signal?: AbortSignal) {
  if (registry) return;
  const timeout = AbortSignal.timeout(45_000);
  const data = await loadAsset(__AGRIDX_RETRIEVAL__, signal ? AbortSignal.any([signal, timeout]) : timeout, 'knowledge-retrieval-') as CompiledRetrieval;
  signal?.throwIfAborted();
  const activate = compiledReader(data, __AGRIDX_KNOWLEDGE_VIEW__);
  configureModelVocabulary(data.vocabulary, data.sources);
  registry = { data, activate };
}

export async function prepareCompiledTurn(query: string, context: RetrievalContext, signal?: AbortSignal) {
  if (!registry) throw new Error('Missing compiled model dictionary');
  const { data, activate } = registry;
  const scope = resolveScope(query, context);
  // Trial samples are evidence-level fields and must be checked on the rows.
  const selection = relevantParts(data, scope, requestedEntryIds(query),
    scope.trial ? undefined : profile => !!archiveApplicability(profile, scope));
  const controller = new AbortController();
  const timeout = AbortSignal.any([controller.signal, AbortSignal.timeout(60_000), ...(signal ? [signal] : [])]);
  try {
    const next = await activate(sha => loadAsset(sha, timeout, 'knowledge-retrieval-'), selection);
    timeout.throwIfAborted();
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
  const { causal } = await loadAsset(__AGRIDX_RETRIEVAL__, signal, 'knowledge-retrieval-') as CompiledRetrieval;
  if (causal?.kbVersion !== __AGRIDX_KNOWLEDGE_VIEW__.kbVersion ||
      causal.snapshotSha256 !== __AGRIDX_KNOWLEDGE_VIEW__.snapshotSha256) throw new Error('Invalid causal generation');
  return causal;
}
