import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { matchingModels } from '../src/pages/KnowledgePage/model-search';
import { offerOverheatWorkspace } from '../src/features/chat/presentation';

// Git may check out CSS with CRLF on Windows; source assertions use normalized lines.
const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

const shell = read('../src/components/NewVersionShell.tsx');
const style = read('../src/styles/platform.css');

test('保留院徽、官方链接、语言和焦点反馈，彻底移除旧版入口', () => {
  assert.match(shell, /njau-engineering-mark\.jpg/);
  assert.match(shell, /https:\/\/coe\.njau\.edu\.cn\//);
  assert.match(shell, /setLang\(/);
  assert.match(style, /focus-visible \{\s*outline: 2px solid var\(--ring\)/);
  assert.doesNotMatch(shell + read('../src/components/Layout.tsx') + read('../src/app.tsx'), /agridx-ui-version|[vV]ersionSwitch|useUiVersion|WorkspaceShell/);
  assert.match(shell, /getItem\(sidebarPreference\) \?\? localStorage\.getItem\('agridx-classic-sidebar-collapsed'\)/);
});

test('四级目录、可展开的适用范围与唯一知识图谱共用同一入口', () => {
  const knowledge = read('../src/pages/KnowledgePage/KnowledgePage.tsx');
  const css = read('../src/styles/surface.css');
  assert.equal(knowledge.match(/<KnowledgeGraph\b/g)?.length, 1);
  assert.match(knowledge, /className="library-collections"/);
  assert.match(knowledge, /<details className="catalog-applicability"/);
  assert.match(css, /\.library-collections select \{\s*display: block/);
  assert.match(css, /\.library-collections button\[aria-pressed='true'\]/);
});

test('工作台深链继续指向对应工具，部件定位、GLB 导入和拆解都能从模型工坊进入', () => {
  const app = read('../src/app.tsx');
  const studio = read('../src/pages/ModelPage/ModelPage.tsx');
  assert.match(app, /path="workspace" element=\{<Navigate to="\/workspace\/overview"/);
  assert.match(app, /path="field-overview" element=\{<Navigate to="\/workspace\/assets"/);
  assert.match(app, /\/workspace\/data\$\{search\}/);
  assert.match(studio, /className="model-view-picker/);
  assert.match(studio, /<PartsStudio onImport=\{selectModel\}/);
  assert.match(studio, /<TractorViewer controls studio/);
});

test('机型筛选兼容全角、字母大小写和空格，完整型号排在系列匹配前，保留后缀及唯一 ID', () => {
  const all = [
    { id: 'series', name: '6135M 系列' },
    { id: 'other', name: '6135R' },
    { id: 'machine', name: '6135M' },
    { id: 'export', name: '6135M-E' },
  ];
  assert.deepEqual(matchingModels(all, '６１３５ ｍ').map(item => item.id), ['machine', 'series', 'export']);
  assert.deepEqual(matchingModels(all, '6135M-E'), [all[3]]);
  assert.deepEqual(matchingModels(all, '6135ME'), []);
  assert.equal(matchingModels(all, '   '), all);
  assert.equal(all[0].id, 'series');
});

test('对话中的水温观察与诊断入口一致，否认、暖机、假设不会打开过热入口', () => {
  for (const question of ['水温就上去了', '一拉犁，水温表的指针一直往上窜', '开了一会儿冷却液温度慢慢升上去']) {
    assert.equal(offerOverheatWorkspace(question), true, question);
  }
  for (const question of ['水温上不去', '暖机时水温慢慢上去了', '不是水温上去了', '如果水温上去了', '油温往上窜']) {
    assert.equal(offerOverheatWorkspace(question), false, question);
  }
});
