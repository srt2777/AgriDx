/** Export exactly the geometry used by the browser, with no browser or network.
 * node --import tsx tools/blender/export-sections.ts /tmp/parts engine cut */
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { Mesh } from 'three';
import { recipes } from '../../src/features/sections/geometry/recipes';
import { assemble } from '../../src/features/sections/geometry/solid';
import {
  bookTopics, choices, jdSource, movingSections, scopeNote, symptoms, t70Article, t70Source, titles,
  type Section, type SectionMachine,
} from '../../src/features/sections/catalog';
import { partGuide } from '../../shared/section-parts';

const [, , output, part = 'all', mode = 'cut'] = process.argv;
if (!output || !['cut', 'solid', 'split', 'split-cut'].includes(mode)) {
  throw new Error('Expected an output directory, assembly or all, and cut, solid, split or split-cut');
}
if (part !== 'all' && !Object.hasOwn(recipes, part)) throw new Error('Unknown assembly');
await mkdir(output, { recursive: true });

// GLTFExporter only needs Blob.readAsArrayBuffer for texture-free binary GLB.
class BlobReader {
  result?: ArrayBuffer;
  onloadend?: () => void;
  async readAsArrayBuffer(blob: Blob) {
    this.result = await blob.arrayBuffer();
    this.onloadend?.();
  }
}
if (typeof FileReader === 'undefined') Object.defineProperty(globalThis, 'FileReader', { value: BlobReader });

for (const [name, recipe] of Object.entries(recipes)) {
  if (part !== 'all' && name !== part) continue;
  const { model, pose } = assemble(recipe, mode.endsWith('cut'));
  pose(mode.startsWith('split') ? 1 : 0, .43);
  model.name = name;
  model.userData = { purpose: 'Illustrative only. No service dimensions, wiring or assembly instructions.', mode };
  let triangles = 0, meshes = 0;
  model.traverse(node => {
    if (!(node instanceof Mesh)) return;
    triangles += node.geometry.index.count / 3;
    meshes++;
  });
  const glb = await new GLTFExporter().parseAsync(model, { binary: true, onlyVisible: true });
  if (!(glb instanceof ArrayBuffer)) throw new Error('Expected binary glTF');
  await writeFile(resolve(output, name + '-' + mode + '.glb'), new Uint8Array(glb));
  console.log(name, mode, model.children.length, 'parts', meshes, 'meshes', triangles, 'triangles');
}

if (part === 'all') {
  const menu = Object.keys(choices) as SectionMachine[];
  const sections = (Object.keys(recipes) as Section[]).map(id => {
    const machines = menu.filter(m => choices[m].includes(id));
    return {
      id, title: titles[id], scope: scopeNote(id), machines, motion: movingSections.includes(id),
      parts: Object.values(partGuide[id]),
      symptoms: machines.flatMap(m => symptoms[m].filter(s => s.section === id)),
      ...(machines.includes('6m') && bookTopics[id] ? { manual6m: bookTopics[id] } : {}),
    };
  });
  const manifest = {
    version: 1, purpose: 'Illustration only. References describe topics, not the geometry or a repair procedure.',
    sources: { '6m': { id: jdSource, edition: 'OMAL249104', serialFrom: '100001', date: '2026-09-15' },
      t70: { id: t70Source, url: t70Article, paragraph: 6, date: '2025-04-14', type: 'article' } },
    sections,
  };
  await writeFile(resolve(output, 'guide.json'), JSON.stringify(manifest, null, 2) + '\n');
}
