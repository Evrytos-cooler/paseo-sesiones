import test from 'node:test';
import assert from 'node:assert/strict';
import { hierarchyAppearance } from './hierarchy-appearance.ts';
const palettes = [
  { foreground: '#eeeeee', foregroundMuted: '#aaaaaa', surface1: '#252525', border: '#444444' },
  { foreground: '#171717', foregroundMuted: '#666666', surface1: '#f3f3f3', border: '#cccccc' },
];
for (const [index, colors] of palettes.entries()) for (const mobile of [false, true]) {
  test(`hierarchy is distinct in palette ${index}, mobile=${mobile}`, () => {
    const style = hierarchyAppearance(colors, mobile);
    assert(style.project.marginTop > style.workspace.paddingTop);
    assert.equal(style.project.backgroundColor, colors.surface1);
    assert.equal(style.project.borderColor, colors.border);
    assert.equal(style.workspace.borderLeftColor, colors.border);
    assert.equal(style.session.borderLeftColor, colors.border);
    assert(style.workspace.marginLeft > 0);
    assert.equal(style.workspace.marginLeft, style.session.marginLeft); // one project guide rail
    assert(style.session.paddingLeft > style.workspace.paddingLeft); // sessions one level deeper
    assert(style.title('project').fontSize > style.title('workspace').fontSize);
    assert(Number(style.title('project').fontWeight) > Number(style.title('workspace').fontWeight));
    assert.notEqual(style.icon('project').name, style.icon('workspace').name);
    assert.equal(style.title('project').color, colors.foreground);
    assert.equal(style.title('workspace').color, colors.foreground);
    if (mobile) assert(style.minHeaderHeight >= 44);
  });
}
test('compact hierarchy saves width without flattening child levels', () => {
  const mobile = hierarchyAppearance(palettes[0], true), desktop = hierarchyAppearance(palettes[0], false);
  assert(mobile.workspace.marginLeft < desktop.workspace.marginLeft);
  assert(mobile.session.paddingLeft < desktop.session.paddingLeft);
  assert(mobile.session.marginLeft + mobile.session.paddingLeft <= 44);
});
