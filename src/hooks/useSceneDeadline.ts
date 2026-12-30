import { useEffect, useEffectEvent } from 'react';

/** The file transfer has its own timeout. Bound module import, decoding and
 * first-frame stalls too, so static views and Retry remain reachable. */
export function useSceneDeadline(loading: boolean, request: string, fail: () => void) {
  const expire = useEffectEvent(() => { if (loading) fail(); });
  useEffect(() => {
    if (!loading) return;
    // A background tab suspends animation frames, including the first draw.
    // Give the renderer a fresh opportunity when the user returns.
    let timer: number | undefined;
    const arm = () => {
      window.clearTimeout(timer);
      if (!document.hidden) timer = window.setTimeout(() => expire(), 60_000);
    };
    arm();
    document.addEventListener('visibilitychange', arm);
    return () => {
      document.removeEventListener('visibilitychange', arm);
      window.clearTimeout(timer);
    };
  }, [loading, request]);
}
