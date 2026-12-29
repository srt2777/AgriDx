import * as THREE from 'three';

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
    ? { dpr: [1, 1.25] as [number, number], shadowSize: 768, reflectionSize: 64, anisotropy: 4 }
    : { dpr: [1, 1.75] as [number, number], shadowSize: 1536, reflectionSize: 128, anisotropy: 8 };
}

// During camera, split or engine motion, a slower GPU can still be painting
// when the next animation tick arrives. Keep the newest pose and skip submissions
// until that frame has completed. No client-side wait, polling task or timer.
export function motionFrames(context: WebGL2RenderingContext) {
  let pending: WebGLSync | null = null;
  function release() {
    if (pending) context.deleteSync(pending);
    pending = null;
  }
  return {
    draw(render: () => void) {
      if (pending) {
        if (context.clientWaitSync(pending, 0, 0) === context.TIMEOUT_EXPIRED) return false;
        release();
      }
      render();
      pending = context.fenceSync(context.SYNC_GPU_COMMANDS_COMPLETE, 0);
      return true;
    },
    release,
  };
}
