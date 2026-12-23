import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { gzipSync } from 'node:zlib';
import type { Plugin } from 'vite';

// The same asset names and bytes work with the Vite server, the application
// server and the development site's application/octet-stream binary responses.
// Keep this path versioned: the development site also serves older, open tabs.
export function handAssets(root: string): Plugin {
  const prefix = 'assets/hand-0.10.17-v1/';
  const lib = dirname(createRequire(import.meta.url).resolve('@mediapipe/tasks-vision'));
  const files = new Map([
    ['vision.js', join(lib, 'vision_bundle.mjs')],
    ['hand.bin', join(root, 'resources/hand-tracking/hand_landmarker.task')],
    ...['vision_wasm_internal', 'vision_wasm_nosimd_internal'].flatMap(name => [
      [name + '.js', join(lib, 'wasm', name + '.js')] as const,
      [name + '.bin', join(lib, 'wasm', name + '.wasm')] as const,
    ]),
  ]);
  function bytes(name: string, file: string) {
    const data = readFileSync(file);
    if (name === 'hand.bin' && createHash('sha256').update(data).digest('hex') !==
      'fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1') {
      throw new Error('MediaPipe hand tracker v1 checksum mismatch');
    }
    return name.endsWith('.bin') ? gzipSync(data, { level: 6 }) : data;
  }
  return {
    name: 'agridx-hand-tracking',
    configureServer(server) {
      server.middlewares.use('/' + prefix, (request, response, next) => {
        const name = request.url?.slice(1).split('?')[0] ?? '';
        const file = files.get(name);
        if (!file) return next();
        response.setHeader('Content-Type', name.endsWith('.js') ? 'application/javascript' : 'application/octet-stream');
        response.end(bytes(name, file));
      });
    },
    generateBundle() {
      for (const [name, file] of files) this.emitFile({ type: 'asset', fileName: prefix + name, source: bytes(name, file) });
    },
  };
}
