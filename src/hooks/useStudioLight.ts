import { useEffect, useState } from 'react';
import { readStudioLight } from '../lib/studio-environment';

/** Start with the model transfer. Undefined is still loading, null requests
 * the local light rig. Keep GPU textures owned by each individual renderer. */
export function useStudioLight(enabled = true) {
  const [pixels, setPixels] = useState<Uint16Array | null>();
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    void readStudioLight(controller.signal).then(data => {
      if (!controller.signal.aborted) setPixels(data);
    });
    return () => controller.abort();
  }, [enabled]);
  return pixels;
}
