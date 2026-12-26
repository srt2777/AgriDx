import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

// Git may check out CSS with CRLF on Windows; source assertions use normalized lines.
const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

const frame = read('../src/styles/platform.css');
const layout = read('../src/pages/ChatPage/chat-layout.css');
const mobile = read('../src/new-version-mobile-harmony.css');
const entry = read('../src/index.tsx');
const typography = read('../src/typography.css');

test('手机端、工作台与对话使用统一的排版与控件尺寸', () => {
  const paths = ['typography', 'new-version-mechanical', 'ui/workbench', 'new-version-mobile-harmony',
    'styles/surface', 'styles/platform', 'pages/ChatPage/chat-layout'];
  const positions = paths.map(name => entry.indexOf(`import './${name}.css';`));
  assert.ok(positions.every((pos, i) => pos !== -1 && (i === 0 || pos > positions[i - 1])));
  assert.match(typography, /--ui-font: system-ui/);
  assert.match(typography, /--ui-body: 1rem/);
  assert.match(typography, /--ui-title: clamp\(1\.5rem,/);
  assert.match(typography, /font-family: var\(--ui-font\)/);
  assert.match(frame, /--control-height: 2\.75rem/);
  assert.match(layout, /@media \(pointer: coarse\)[^}]*min-height: 44px/);
  assert.doesNotMatch(entry + frame + layout + mobile, /ui-version-switch|data-ui-version=['"]old|fluid-workspace|classic-system/);
});

test('小屏侧栏收进页头，手册、开发控制台和使用说明在窄屏可访问', () => {
  const shell = read('../src/components/NewVersionShell.tsx');
  const preview = read('../src/dev-preview/PreviewStatus.tsx');
  const note = read('../src/components/DemoNote.tsx');
  assert.match(shell, /dialog\.showModal\(\)/);
  assert.match(shell, /trigger\.current\?\.focus/);
  assert.match(frame, /navigation-drawer .*new-version-nav-item/);
  assert.match(frame, /new-version-nav-toggle\[data-collapsed=true\]/);
  assert.match(mobile, /\.knowledge-page \.page-container/);
  assert.match(preview, /to="\/developer" aria-label=\{consoleLabel\}/);
  assert.match(frame, /dev-preview-status > a span \{ display: none/);
  assert.doesNotMatch(frame, /dev-preview-status > a \{ display: none/);
  assert.match(note, /dialog\.navigation-drawer\[open\]/);
});

test('竖屏与低高度横屏保留园区舞台、输入和独立对话滚动区', () => {
  assert.match(mobile, /@media \(max-width: 600px\)/);
  assert.match(mobile, /56svh/);
  assert.match(mobile, /orientation: landscape[\s\S]*68svh/);
  assert.match(mobile, /\.expo-world-dock > button/);
  assert.match(layout, /@media \(max-height: 530px\)/);
  assert.match(layout, /height: 100dvh/);
  assert.match(layout, /\.chat-scroll \{[^}]*position: relative[^}]*overflow: auto/);
  assert.match(layout, /env\(safe-area-inset-bottom/);
  assert.match(layout, /chat-available-height/);
});

test('独立界面版本只显示当前统一界面序号', async () => {
  const { UI_RELEASE } = await import('../src/lib/ui-versions');
  assert.match(UI_RELEASE, /^NV\d+\.\d+$/);
  assert.doesNotMatch(mobile, /[NO]V\d+\./);
});
