import type { CompiledRetrieval, RetrievalProfile } from './compiled-retrieval';
import { sameRevision, type KnowledgeViewManifest } from './knowledge-view';

type Facets = CompiledRetrieval['retrievalOrganization'];
type Base = Omit<CompiledRetrieval, 'vocabulary' | 'locationsById' | 'ordinals' | 'profiles' | 'vectors' | 'retrievalOrganization'>;
type Directory = Pick<CompiledRetrieval, 'vocabulary' | 'locationsById' | 'ordinals'> & {
  components: (readonly string[])[];
  byReference: number[];
};
type Metadata = Pick<RetrievalProfile[0], 'diagnosticMetadata' | 'entryType' | 'roles' | 'status'>;
type Profiles = {
  templates: RetrievalProfile[];
  metadata: Metadata[];
  boundaries: string[];
  rows: [scope: number, metadata: number, boundary: number | null][];
};

interface Manifest extends Base {
  layout: 1;
  facets: Omit<Facets, 'entryComponents'>;
  directory: string;
  profiles: string;
  vectors: string;
}

function dictionary<T>() {
  const values: T[] = [];
  const position = new Map<string, number>();
  function add(value: T) {
    const identity = JSON.stringify(value);
    const id = position.get(identity);
    if (id !== undefined) return id;
    position.set(identity, values.length);
    return values.push(value) - 1;
  }
  return { values, add };
}

/** Share repeated source, applicability and diagnostic fields independently.
 * An absent safety boundary is distinct from a published empty string. */
function packProfiles(profiles: RetrievalProfile[]): Profiles {
  const templates = dictionary<RetrievalProfile>();
  const metadata = dictionary<Metadata>();
  const boundaries = dictionary<string>();
  const rows = profiles.map(([scope, key]): Profiles['rows'][number] => {
    const { scopeBoundary, diagnosticMetadata, entryType, roles, status, ...rest } = scope;
    return [templates.add([rest, key]), metadata.add({ diagnosticMetadata, entryType, roles, status }),
      scopeBoundary === undefined ? null : boundaries.add(scopeBoundary)];
  });
  return { templates: templates.values, metadata: metadata.values, boundaries: boundaries.values, rows };
}

export function unpackProfiles({ templates, metadata, boundaries, rows }: Profiles): RetrievalProfile[] {
  if (!Array.isArray(templates) || !Array.isArray(metadata) || !Array.isArray(boundaries) ||
      !Array.isArray(rows) || metadata.some(fields => !fields || typeof fields !== 'object' || Array.isArray(fields) ||
        Object.keys(fields).some(field => !['diagnosticMetadata', 'entryType', 'roles', 'status'].includes(field)))) {
    throw new Error('Invalid retrieval profile dictionary');
  }
  return rows.map(row => {
    if (!Array.isArray(row) || row.length !== 3) throw new Error('Invalid retrieval profile row');
    const [id, fields, boundary] = row;
    const template = templates[id];
    if (!Number.isSafeInteger(id) || !Array.isArray(template) || !template[0]?.source || !template[1] ||
        !Number.isSafeInteger(fields) || !metadata[fields] ||
        (boundary !== null && (!Number.isSafeInteger(boundary) || typeof boundaries[boundary] !== 'string'))) {
      throw new Error('Invalid retrieval profile');
    }
    const [scope, key] = template;
    const profile = { ...scope, ...metadata[fields] };
    if (boundary !== null) profile.scopeBoundary = boundaries[boundary];
    return [profile, key];
  });
}

/** The reference dictionary already stores every entry ID. Address it by
 * ordinal here and share equal lists of component IDs between entries. */
function packDirectory(data: CompiledRetrieval): Directory {
  const { vocabulary, locationsById, ordinals } = data;
  const { entryComponents } = data.retrievalOrganization;
  const components: Directory['components'] = [];
  const ids = new Map<string, number>();
  let assigned = 0;
  const byReference = vocabulary.referenceIds.map(id => {
    if (!Object.hasOwn(entryComponents, id)) return -1;
    const values = entryComponents[id];
    assigned++;
    const key = JSON.stringify(values);
    let index = ids.get(key);
    if (index === undefined) {
      index = components.length;
      ids.set(key, index);
      components.push(values);
    }
    return index;
  });
  if (assigned !== Object.keys(entryComponents).length) throw new Error('Missing component references');
  return { vocabulary, locationsById, ordinals, components, byReference };
}

function unpackComponents({ vocabulary, components, byReference }: Directory): Facets['entryComponents'] {
  const refs = vocabulary?.referenceIds;
  if (!Array.isArray(refs) || !Array.isArray(byReference) || refs.length !== byReference.length ||
      !Array.isArray(components) || components.some(group => !Array.isArray(group) ||
      group.some(value => typeof value !== 'string'))) throw new Error('Invalid component directory');
  const entries: Record<string, readonly string[]> = {};
  for (let i = 0; i < refs.length; i++) {
    const n = byReference[i];
    if (n === -1) continue;
    const key = refs[i];
    if (!Number.isSafeInteger(n) || !components[n] || typeof key !== 'string' || !key ||
        key === '__proto__' || Object.hasOwn(entries, key)) throw new Error('Invalid component reference');
    entries[key] = components[n];
  }
  return entries;
}

/** Hash each compressed resource separately. A causal lookup reads just
 * the manifest, never the vector, identity or applicability dictionaries. */
export function exportRetrievalManifest(data: CompiledRetrieval, emit: (value: unknown) => string,
  reportProfiles?: (digest: string) => void): string {
  const { vocabulary: _vocabulary, locationsById: _locations, ordinals: _ordinals, profiles, vectors, retrievalOrganization, ...base } = data;
  const { symptoms, editionComponents } = retrievalOrganization;
  const manifest: Manifest = { ...base, layout: 1, facets: { symptoms, editionComponents },
    directory: emit(packDirectory(data)), profiles: emit(packProfiles(profiles)), vectors: emit(vectors) };
  reportProfiles?.(manifest.profiles);
  return emit(manifest);
}

type Read = (sha: string) => Promise<unknown>;
export async function readRetrievalManifest(sha: string, expected: KnowledgeViewManifest, read: Read) {
  const root = await read(sha) as Manifest;
  if (root?.layout !== 1 || root.schema !== 1 || !sameRevision(root, expected) || root.count !== expected.chunks ||
      root.causal?.kbVersion !== expected.kbVersion || root.causal?.snapshotSha256 !== expected.snapshotSha256 ||
      ![root.directory, root.profiles, root.vectors].every(key => typeof key === 'string' && /^[a-f0-9]{64}$/.test(key))) {
    throw new Error('Invalid retrieval manifest');
  }
  return root;
}

/** A clarification only needs the complete identity dictionary. Keep the
 * directory pinned to this generation until the first evidence request. */
export async function readRetrievalDirectory(sha: string, expected: KnowledgeViewManifest, read: Read) {
  const { layout: _layout, facets, directory, profiles, vectors, ...base } = await readRetrievalManifest(sha, expected, read);
  const mapping = await read(directory) as Directory;
  const { vocabulary, locationsById, ordinals } = mapping ?? {};
  if (!Array.isArray(base.sources) || !Array.isArray(vocabulary?.referenceIds) ||
      !Array.isArray(vocabulary.models) || !Array.isArray(vocabulary.manualReferences) ||
      !Array.isArray(vocabulary.engineNames) || !Array.isArray(vocabulary.faultCodes) ||
      !Array.isArray(vocabulary.trials) || vocabulary.referenceIds.length !== locationsById?.length ||
      vocabulary.referenceIds.length !== mapping.byReference?.length || ordinals?.length !== base.count) {
    throw new Error('Invalid retrieval directory');
  }
  return {
    vocabulary, sources: base.sources,
    // The original request may already be over. Always use the new deadline
    // and reader, and publish only after both remaining assets validate.
    async complete(load: Read): Promise<CompiledRetrieval> {
      const entryComponents = unpackComponents(mapping);
      const values = await load(vectors) as CompiledRetrieval['vectors'];
      const scopes = unpackProfiles(await load(profiles) as Profiles);
      return { ...base, vocabulary, locationsById, ordinals, profiles: scopes, vectors: values,
        retrievalOrganization: { ...facets, entryComponents } };
    },
  };
}

export async function readRetrievalIndex(sha: string, expected: KnowledgeViewManifest, read: Read): Promise<CompiledRetrieval> {
  const identity = await readRetrievalDirectory(sha, expected, read);
  return identity.complete(read);
}
