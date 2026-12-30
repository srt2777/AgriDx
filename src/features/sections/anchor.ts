import { Box3, Mesh, Raycaster, Vector3, type Camera } from 'three';
import type { Solid } from './geometry/solid';

export type SurfaceAnchor = { id: string; mesh: Mesh; local: Vector3 };
type Part = NonNullable<ReturnType<Solid['pieces']['get']>>;

/** For a list selection hit the actual part: a hub can have a hollow centre,
 * a harness can loop back, and only some subassemblies move. Keep the
 * resulting point in one mesh's local coordinates just as for a direct tap. */
export function surfaceAnchor(part: Part, camera: Camera): SurfaceAnchor | undefined {
  const { node, spec } = part;
  const target = spec.focus ? new Vector3(...spec.focus).applyMatrix4(node.children[0].matrixWorld)
    : new Box3().setFromObject(node).getCenter(new Vector3());
  const origin = camera.getWorldPosition(new Vector3());
  const direction = target.clone().sub(origin).normalize();
  const ray = new Raycaster(origin, direction);
  const hits = ray.intersectObject(node);
  const hit = hits.find(item => item.object instanceof Mesh && !item.object.material.transparent) ?? hits[0];
  if (hit && hit.object instanceof Mesh) return {
    id: spec.id, mesh: hit.object, local: hit.object.worldToLocal(hit.point),
  };
  // The ray passed through a hole. Find the closest surface vertex to
  // that sightline, with a small preference for the near face. This scan
  // happens once per selection, never on each rotation or animation tick.
  let closest: SurfaceAnchor | undefined;
  let score = Infinity;
  const world = new Vector3();
  node.traverseVisible(mesh => {
    if (!(mesh instanceof Mesh)) return;
    const position = mesh.geometry.getAttribute('position');
    let index = -1;
    for (let i = 0; i < position.count; i++) {
      world.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
      const distance = ray.ray.distanceSqToPoint(world) + .012 * world.distanceToSquared(origin);
      if (distance < score) { score = distance; index = i; }
    }
    if (index >= 0) closest = { id: spec.id, mesh, local: new Vector3().fromBufferAttribute(position, index) };
  });
  return closest;
}
