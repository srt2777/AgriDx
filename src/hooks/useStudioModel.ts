import { useEffect, useState } from 'react';
import type { Group } from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { disposeStudioModel, readStudioModel } from '../lib/studio-model';

type Prepared<T> = { url: string; source: Group; detail: T };

/** Keep only the current model. The scene and its display clone share geometry
 * and textures, so ownership lasts until this visit ends. */
export function useStudioModel(url: string): Prepared<undefined> | undefined;
export function useStudioModel<T>(url: string, prepare: (data: GLTF) => Promise<T>): Prepared<T> | undefined;
export function useStudioModel<T>(url: string, prepare?: (data: GLTF) => Promise<T>) {
  const [result, setResult] = useState<Prepared<T | undefined> | { url: string; error: Error }>();
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let source: Group | undefined;
    async function load() {
      try {
        const data = await readStudioModel(url, signal);
        if (signal.aborted) return disposeStudioModel(data.scene);
        source = data.scene;
        const detail = await prepare?.(data);
        if (!signal.aborted) setResult({ url, source, detail });
      } catch (error) {
        if (!signal.aborted) setResult({ url, error: error instanceof Error ? error : new Error(String(error)) });
      }
    }
    void load();
    return () => {
      controller.abort();
      if (source) disposeStudioModel(source);
    };
  }, [url, prepare]);
  if (result?.url !== url) return;
  if ('error' in result) throw result.error;
  return result;
}
