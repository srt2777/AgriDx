import { createHash } from 'node:crypto';
import type { Plugin } from 'vite';

// Backport pmndrs/react-three-fiber@bec1bf67 to the bundled 9.8.1 ESM loop.
// The last frame otherwise retains an unmounted renderer, its canvas and React tree.
// Restrict this to the reviewed build. Remove when upgrading to a fixed version.
// https://github.com/pmndrs/react-three-fiber/commit/bec1bf67de44af6b95b43a22dfb5032e8cce0a7e
export function scopeFiberFrame(source: string) {
  const code = source.replaceAll('\r\n', '\n');
  if (createHash('sha256').update(code).digest('hex') !== '0f2563472e4f3c6a4691e01d22358f15db9adeb750c366ab53ed84989ecec755') return null;
  return code
    .replace('let subscribers;\nlet subscription;\n', '')
    .replace('let state;\nfunction loop(', 'function loop(')
    .replace('  subscribers = state.internal.subscribers;', '  const subscribers = state.internal.subscribers;')
    .replace('    subscription = subscribers[i];', '    const subscription = subscribers[i];')
    .replace('    state = root.store.getState();', '    const state = root.store.getState();');
}

export function releaseFiberFrame(): Plugin {
  return {
    name: 'agridx-scope-fiber-frame',
    apply: 'build',
    enforce: 'pre',
    transform(source, id) {
      if (!id.replaceAll('\\', '/').endsWith('/@react-three/fiber/dist/events-9ce18a08.esm.js')) return null;
      const code = scopeFiberFrame(source);
      if (!code) return null;
      return { code, map: null };
    },
  };
}
