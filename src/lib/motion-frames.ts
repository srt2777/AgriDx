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
