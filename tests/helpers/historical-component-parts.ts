// October snapshots hash the original part definitions, in order. From the
// Ningbo fault-table and Lovol TD batches onwards these lists have appendices.
const octoberLengths: Record<string, number> = {
  machine: 0,
  engine: 3,
  fuel: 5,
  cooling: 6,
  lubrication: 4,
  electrical: 8,
  transmission: 7,
  hydraulics: 8,
  steering: 4,
  brakes: 4,
  chassis: 4,
  pto: 4,
  cab: 3,
  navigation: 5,
  documents: 0,
};

// Later service manuals supply synonyms for these October part definitions.
const octoberTermCounts: Record<string, number> = {
  'electrical/instrument-panel': 7,
  'electrical/fuel-sensor': 2,
  'hydraulics/hitch-control': 23,
  'hydraulics/hydraulic-seal': 2,
  'hydraulics/hydraulic-hose': 11,
  'hydraulics/hydraulic-valve': 10,
  'steering/steering-valve': 3,
  'transmission/gears': 2,
  'transmission/clutch-friction': 5,
};

export function octoberComponents<T extends {id: string; parts: {id: string; evidence_terms: string[]}[]}>(components: T[]) {
  return components.map(component => ({
    ...component,
    parts: component.parts.slice(0, octoberLengths[component.id] ?? component.parts.length).map(part => ({
      ...part,
      evidence_terms: part.evidence_terms.slice(0, octoberTermCounts[component.id + '/' + part.id]),
    })),
  }));
}
