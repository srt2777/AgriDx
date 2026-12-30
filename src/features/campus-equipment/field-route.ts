/** Only machines with four independent wheel pivots can enter the driving scene. */
export const fieldTractors = ['t70', 'a1', 'a2', 'a3', 'b2'] as const;
export type FieldTractor = typeof fieldTractors[number];

export function canDrive(id: string | null): id is FieldTractor {
  return fieldTractors.some(item => item === id);
}

export function fieldLink(id: FieldTractor, query = '') {
  const params = new URLSearchParams(query);
  if (id === 't70') params.delete('machine');
  else params.set('machine', id);
  return '/showroom' + (params.size ? '?' + params : '');
}
