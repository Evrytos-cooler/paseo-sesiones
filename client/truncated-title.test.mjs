import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { hierarchyAppearance } from './hierarchy-appearance.ts';

function load(file, dependencies) {
  const output = ts.transpileModule(readFileSync(new URL(file, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const exports = {};
  const jsx = (type, props) => ({ type, props });
  const require = name => name === 'react/jsx-runtime' ? { jsx, jsxs: jsx } : dependencies[name] ?? assert.fail(`Unexpected import ${name}`);
  new Function('require', 'exports', output)(require, exports);
  return exports;
}

test('titles always use one line and tail ellipsis, preserving the full name for hover and accessibility', () => {
  const calls = [], ref = { current: null };
  const { TruncatedTitle } = load('./truncated-title.tsx', {
    react: { useRef: () => ref }, 'react-native': { Text: 'Text' }, './web': { useFullName: (...args) => calls.push(args) },
  });
  const name = 'A very long project/workspace/session 标题';
  for (const width of [100, 320, 460]) {
    // Even accidentally forwarded JS overrides cannot make names wrap.
    const element = TruncatedTitle({ name, testID: 'title', style: { width }, numberOfLines: 2, ellipsizeMode: 'clip' });
    assert.equal(element.props.numberOfLines, 1);
    assert.equal(element.props.ellipsizeMode, 'tail');
    assert.equal(element.props.children, name);
    assert.equal(element.props.accessibilityLabel, name);
    assert.equal(element.props.testID, 'title');
    assert.equal(element.props.ref, ref);
    assert.deepEqual(calls.at(-1), [ref, true, name]);
  }
});

test('project and workspace toggles keep type accessibility but render no type badge', () => {
  const { SectionToggle } = load('./section-toggle.tsx', {
    react: { useState: () => [false, () => {}] },
    'react-native': { Pressable: 'Pressable', View: 'View' },
    '@getpaseo/plugin/client/react-native': { Icon: 'Icon' },
    './hierarchy-appearance': { hierarchyAppearance }, './truncated-title': { TruncatedTitle: 'Title' },
  });
  const colors = { foreground: '#eee', foregroundMuted: '#aaa', surface1: '#222', surface2: '#333', border: '#444' };
  for (const kind of ['project', 'workspace']) {
    let toggled = false;
    const tree = SectionToggle({ name: 'Same name', kind, typeLabel: kind.toUpperCase(), collapsed: false, disabled: false, mobile: true, theme: { colors }, onToggle: () => { toggled = true; } });
    assert.equal(tree.props.accessibilityLabel, `${kind.toUpperCase()}: Same name`);
    assert.equal(tree.props.accessibilityState.expanded, true);
    const children = tree.props.children;
    assert.equal(children.length, 3); // Icon, truncated name, chevron: no badge line.
    assert.equal(children[1].type, 'Title');
    assert.equal(children[1].props.name, 'Same name');
    tree.props.onPress(); assert(toggled);
  }
});
