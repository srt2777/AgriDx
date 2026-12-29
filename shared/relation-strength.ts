import type { RoleCoverage } from './knowledge-catalog';

/** Versioned heuristics; they are neither probabilities nor semantic similarity. */
export const RELATION_FORMULA_VERSION = '1.0.0';
export const SEMANTIC_RELATION_WEIGHTS: Readonly<Record<string, number>> = { complementary: .3, scope_variant: .35, partial_overlap: .45, semantic_duplicate: .55, uncertain: .2, exact_duplicate: .6 };
export function membershipStrength(parent: number, child: number): number {
  if (parent <= 0 || child <= 0) return 0;
  return Math.min(1, Math.log1p(child) / Math.log1p(parent));
}
export function roleSimilarity(a: RoleCoverage | undefined, b: RoleCoverage | undefined): number {
  if (!a || !b) return 0;
  // These five counts are the versioned formula. Keep stable property
  // accesses in the loop over cross-model edges. Exclude tagged totals.
  const intersection = Math.min(a.symptom, b.symptom) + Math.min(a.cause, b.cause) + Math.min(a.check, b.check) +
    Math.min(a.action, b.action) + Math.min(a.retest, b.retest);
  const union = Math.max(a.symptom, b.symptom) + Math.max(a.cause, b.cause) + Math.max(a.check, b.check) +
    Math.max(a.action, b.action) + Math.max(a.retest, b.retest);
  return union ? intersection / union : 0;
}
export function componentStrength(aCount: number, bCount: number, aRole: RoleCoverage | undefined, bRole: RoleCoverage | undefined, aMembership: number, bMembership: number): number {
  return componentStrengthByWeight(Math.log1p(aCount), Math.log1p(bCount), roleSimilarity(aRole, bRole), aMembership, bMembership);
}

/** Log counts are per-node, role similarity is shared with this edge's evidence. */
export function componentStrengthByWeight(a: number, b: number, similarity: number, aMembership: number, bMembership: number) {
  if (!(a > 0 && b > 0)) return 0;
  const balance = Math.min(a, b) / Math.max(a, b);
  return Math.min(aMembership, bMembership) * balance * similarity;
}
