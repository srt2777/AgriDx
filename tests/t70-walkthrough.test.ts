import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { resolveSelection, partTitle, t70ModelPath } from '../src/components/parts-tractor/parts-catalog';
import { PARTS_SHOWCASE, T70_WALKTHROUGH } from '../src/components/parts-tractor/parts-models';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('T70 导览与工坊复用渲染、解码和顶点色处理', () => {
  const info = read('../src/components/tractor-model-info.ts');
  const stage = read('../src/components/parts-tractor/PartsTractorScene.tsx');
  const model = read('../src/components/TractorModel.tsx');
  const loader = read('../src/components/parts-tractor/load-parts-tractor.ts');
  const asset = read('../src/lib/studio-model.ts');
  const path = 'models/t70-parts/t70_parts_meshopt.glb';
  const version = createHash('sha256').update(readFileSync(new URL('../public/' + path, import.meta.url))).digest('hex').slice(0, 12);
  assert.equal(t70ModelPath, path + '?v=' + version);
  assert.equal(PARTS_SHOWCASE.t70.file, t70ModelPath);
  assert.match(info, /HONGHU_T70_PARTS_URL = publicAsset\(t70ModelPath\)/);
  assert.match(stage, /loadPartsTractor\(url/);
  assert.match(stage, /catalogByName\(name, modelId\)/);
  assert.match(asset, /three\/examples\/jsm\/libs\/meshopt_decoder\.module\.js/);
  assert.match(asset, /loader\.setMeshoptDecoder\(MeshoptDecoder\)/);
  assert.match(asset, /await MeshoptDecoder\.ready/);
  assert.match(asset, /readPackagedModel\(url, signal\)/);
  assert.match(model, /useStudioModel\(props\.modelUrl\)/);
  assert.match(model, /copy\.vertexColors = false/);
  assert.match(loader, /paint\.vertexColors = false/);
  assert.match(loader, /readStudioModel\(url, signal\)/);
});

test('T70 四个导览位置都有可用的中英文部件，只有电池舱需要透视', () => {
  assert.deepEqual(T70_WALKTHROUGH.map(step => step.name), ['body_shell', 'gps_antenna', 'wheel_fl', 'battery_box']);
  for (const { name, presentation } of T70_WALKTHROUGH) {
    const item = resolveSelection(name, 't70');
    assert.ok(item);
    assert.match(partTitle(item.node, 'zh', 't70'), /[\u4e00-\u9fff]/u);
    assert.match(partTitle(item.node, 'en', 't70'), /[a-z]/i);
    assert.equal(presentation, name === 'battery_box' ? 'xray' : 'solid');
  }
});

test('隐去其他型号的导览，切换部件不叠加画布，遵守减少动态效果偏好', () => {
  const studio = read('../src/components/parts-tractor/PartsStudio.tsx');
  const scene = read('../src/components/parts-tractor/PartsTractorScene.tsx');
  assert.match(studio, /modelId === 't70' && <details className="parts-walkthrough"/);
  assert.equal(studio.match(/<PartsTractorScene\b/g)?.length, 1);
  assert.equal(scene.match(/<Canvas\b/g)?.length, 1);
  assert.match(scene, /!reduced \? 'always' : 'demand'/);
  assert.match(studio, /useReducedMotion\(\)/);
  assert.doesNotMatch(studio, /window\.addEventListener\('(?:scroll|pointermove)'/);
});
