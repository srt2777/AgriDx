import * as THREE from 'three';
import { studioShadow } from '../../lib/studio-shadow';
import type { PartRecord } from './load-parts-tractor';

/** The supplied T70 uses a single scanned material for all parts. Keep
 * its normal and colour maps, but give the cloned rubber and painted parts
 * different reflectance. Store the same colour for hover/selection resets.
 * Do not apply this adjustment to imports or the diesel model. */
export function finishT70(records: readonly PartRecord[]) {
  for (const { partId, slots } of records) {
    for (const { paint, color } of slots) {
      if (!paint || !color) continue;
      finishT70Paint(paint, partId);
      color.copy(paint.color);
    }
  }
}

export function finishT70Paint(paint: THREE.MeshStandardMaterial, partId: string) {
  const tyre = partId.startsWith('wheel_');
  const body = partId === 'body_shell' || partId === 'roof_cap';
  if (tyre) {
    paint.color.multiplyScalar(.225);
    paint.metalness = 0;
    paint.roughness = 1;
  } else if (body) {
    paint.roughness = .57;
    paint.normalScale.multiplyScalar(.55);
  }
  if (paint instanceof THREE.MeshPhysicalMaterial) {
    paint.specularColor.setScalar(tyre ? .31 : .83);
    if (body) {
      paint.clearcoat = .35;
      paint.clearcoatRoughness = .24;
    }
  }
}

/** Include every endpoint of the existing part explosion in the shadow volume. */
export function studioShadowVolume(bounds: THREE.Box3, offsets: readonly THREE.Vector3[]) {
  const sphere = bounds.getBoundingSphere(new THREE.Sphere());
  const spread = offsets.reduce((maximum, offset) => Math.max(maximum, offset.length()), 0);
  const radius = Math.max(.05, sphere.radius + spread);
  return { center: sphere.center, radius, extent: radius * 1.2, near: radius * .1, far: radius * 14, normalBias: radius * .0015 };
}

/** Frame the requested pose, even while the scene still shows the previous one.
 * GLB node translations are measured in the parent's space. The object's own
 * scale may undo mesh quantisation and must not scale its explode direction. */
export function studioPoseBounds(
  records: readonly { object: THREE.Object3D; base: THREE.Vector3; dir: THREE.Vector3 }[],
  eased: number,
) {
  const bounds = new THREE.Box3(), part = new THREE.Box3();
  const delta = new THREE.Vector3(), parentAxes = new THREE.Matrix3();
  for (const { object, base, dir } of records) {
    object.updateWorldMatrix(true, false);
    part.setFromObject(object);
    delta.copy(base).addScaledVector(dir, eased).sub(object.position);
    if (object.parent) delta.applyMatrix3(parentAxes.setFromMatrix4(object.parent.matrixWorld));
    bounds.union(part.translate(delta));
  }
  return bounds;
}

/** Rest the display floor below the lowest mesh throughout the split. Some
 * catalogued offsets point down (T70 battery and diesel gearbox). Interpolate
 * their world-space heights without modifying the model or its dimensions. */
export function studioGround(records: Parameters<typeof studioPoseBounds>[0]) {
  const levels = records.map(record => {
    const start = studioPoseBounds([record], 0).min.y;
    const end = studioPoseBounds([record], 1).min.y;
    return { start, end };
  }).filter(({ start, end }) => Number.isFinite(start) && Number.isFinite(end));
  return (eased: number) => {
    let height = 0;
    for (const { start, end } of levels) height = Math.min(height, start + (end - start) * eased);
    return height - .0001;
  };
}

export function studioQuality(constrained: boolean) {
  return constrained
    ? { dpr: [1, 1.5] as [number, number], shadowSize: 768, reflectionSize: 64, anisotropy: 4 }
    : { dpr: [1, 1.75] as [number, number], shadowSize: 1536, reflectionSize: 128, anisotropy: 8 };
}

export { motionFrames } from '../../lib/motion-frames';

/** Keep the soft floor in the exported image as well as the live canvas. */
export function studioBackdrop(bottom: string, top: string) {
  const start = new THREE.Color(bottom), end = new THREE.Color(top), mix = new THREE.Color();
  const rows = 256;
  const data = new Uint8Array(rows * 4);
  for (let y = 0; y < rows; y++) {
    mix.lerpColors(start, end, y / (rows - 1)).convertLinearToSRGB();
    data.set([Math.round(255 * mix.r), Math.round(255 * mix.g), Math.round(255 * mix.b), 255], y * 4);
  }
  const result = new THREE.DataTexture(data, 1, rows);
  result.colorSpace = THREE.SRGBColorSpace;
  result.minFilter = result.magFilter = THREE.LinearFilter;
  result.needsUpdate = true;
  return result;
}

/** Restore the contact shadow in the original unscaled coordinates.
 * GLB coordinates can be quantised and the origin can be off-centre. */
export function partsFootprint(root: THREE.Group) {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root, true);
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const scale = Math.max(size.x, size.y, size.z, .001) / 3;
  let radiusSquared = 0;
  const samples: Array<{ xyz: Float32Array }> = [];
  const point = new THREE.Vector3();
  root.traverse(child => {
    if (!(child instanceof THREE.Mesh)) return;
    const position = child.geometry.getAttribute('position');
    const xyz = new Float32Array(position.count * 3);
    for (let i = 0; i < position.count; i++) {
      point.fromBufferAttribute(position, i).applyMatrix4(child.matrixWorld);
      radiusSquared = Math.max(radiusSquared, point.distanceToSquared(center));
      xyz[3 * i] = (point.x - center.x) / scale;
      xyz[3 * i + 1] = (point.y - box.min.y) / scale;
      xyz[3 * i + 2] = (point.z - center.z) / scale;
    }
    samples.push({ xyz });
  });
  const { floor, map } = studioShadow(samples);
  floor.position.set(center.x, box.min.y, center.z);
  floor.scale.setScalar(scale);
  floor.raycast = () => {};
  return {
    floor,
    center,
    radius: Math.sqrt(radiusSquared),
    dispose() {
      floor.geometry.dispose();
      floor.material.dispose();
      map.dispose();
    },
  };
}

/** Both workshop tractors face +X; their left and right parts sit at
 * opposite Z offsets. Use the exterior face of each part, independent of
 * which component was previously selected. */
export function exteriorDirection({ partId, base }: Pick<PartRecord, 'partId' | 'base'>, grouped = false) {
  if (/^(wheel|hub)_[fr][lr]$/.test(partId) && base.z) {
    return new THREE.Vector3(.32 * Math.sign(base.x), .19, Math.sign(base.z));
  }
  if (/^sensor_roof_[lr]$/.test(partId)) {
    return new THREE.Vector3(-.45, .85, Math.sign(base.z));
  }
  // The rear hitch and power take-off are completely hidden from the
  // usual front quarter. Keep both lower linkage arms in the same frame.
  if (partId === 'pto') return new THREE.Vector3(-1, .18, .07);
  if (partId === 'hydraulic_lift') return new THREE.Vector3(-1, .51, .08);
  if (partId === 'three_point_hitch') return new THREE.Vector3(-1, .23, -.1);
  if (partId === 'fenders') return new THREE.Vector3(-1, .3, grouped ? 0 : .42 * Math.sign(base.z));
  if (partId === 'headlights') {
    if (grouped) return new THREE.Vector3(1, .2, .08);
    if (Math.abs(base.z) < .01) return new THREE.Vector3(.56, .13, -1);
    return new THREE.Vector3(1, .12, .23 * Math.sign(base.z));
  }
  if (partId === 'battery_box') return new THREE.Vector3(.29, .27, 1);
  if (partId === 'fuel_tank') return new THREE.Vector3(.06, .15, -1);
  if (partId === 'seat') return new THREE.Vector3(.56, .51, -1);
  if (partId === 'steering_wheel') return new THREE.Vector3(.02, .21, -1);
  if (partId === 'cab') return new THREE.Vector3(-.38, .48, 1);
  if (partId === 'exhaust') return new THREE.Vector3(1, .45, .65);
  if (partId === 'engine_hood') return new THREE.Vector3(1, .45, 1.1);
  if (partId === 'front_axle') return new THREE.Vector3(1, .35, -.24);
  if (partId === 'rear_axle') return new THREE.Vector3(-1, .35, .24);
  if (partId === 'radiator') return new THREE.Vector3(1, .28, .42);
  if (partId === 'frame') return new THREE.Vector3(.76, .65, -1);
  if (partId === 'gps_antenna') return new THREE.Vector3(-.42, 1.1, .38);
  return null;
}
