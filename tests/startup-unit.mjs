// Every module of the editor loads, in the order the real page loads them: a circular import that would leave the
// editor blank ("Cannot access ... before initialization") shows up here. No browser. Usage: node startup-unit.mjs
import { checker, fakePage, load } from './bundle.mjs';
fakePage();
const { ok, done } = checker();
try {
  const m = await load('App.tsx', 'editor/store.ts', 'ui/RenameMany.tsx', 'ui/SwapComponent.tsx', 'ui/SliceControls.tsx', 'ui/StartPanel.tsx', 'editor/designPanel.ts', 'editor/chromeSpace.ts', "export { renderToStaticMarkup } from 'react-dom/server.browser';", "export { createElement } from 'react';");
  ok('the editor loads', typeof m.App === 'function');
  // The dialogs draw what they should (their first picture; nothing can be clicked here).
  const text = (id, content) => ({ type: 'text', id, name: 'Label', content });
  m.useStore.getState().openDoc(
    {
      version: '2.21',
      children: [
        { type: 'frame', id: 'A', name: 'Red', reusable: true, width: 100, height: 40, children: [text('a1', 'Buy')] },
        { type: 'frame', id: 'B', name: 'Blue', reusable: true, width: 100, height: 40, children: [text('b1', 'Go')] },
        { type: 'ref', id: 'i1', name: 'Slot 1', ref: 'A', x: 300, y: 0 },
        { type: 'ref', id: 'i2', name: 'Slot 7', ref: 'A', x: 500, y: 0, enabled: false },
      ],
    },
    { name: 't.spen', path: 't.spen' },
  );
  const draw = (C, props = {}) => m.renderToStaticMarkup(m.createElement(C, props));
  ok('rename with nothing selected says what to do', /Select the layers/.test(draw(m.RenameMany)));
  m.useStore.getState().select(['i2', 'i1']);
  let html = draw(m.RenameMany);
  ok('rename shows a pattern and every new name, a hidden layer too', /value="Slot #"/.test(html) && /Slot 1<\/b>/.test(html) && /Slot 2<\/b>/.test(html) && /Rename 2 layers/.test(html), html.slice(0, 500));
  html = draw(m.SwapComponent);
  ok('swap offers the other component', /Blue/.test(html) && !/title="Red"/.test(html), html.slice(0, 500));
  html = draw(m.SliceControls, { paint: { type: 'image', url: 'a.png', mode: 'stretch', slice: [4, 5, 6, 7] }, onChange() {} });
  ok('9-slice shows its four numbers', [4, 5, 6, 7].every(v => html.includes(`value="${v}"`)), html.slice(0, 500));
  ok('the start panel offers the guide', /Show me around/.test(draw(m.StartPanel)));
  // The design panel's switch: hidden stays hidden.
  const s = () => m.useStore.getState();
  m.setDesignPanel(false);
  ok('hiding the design panel hides it and is remembered', !m.rightShown(s()) && localStorage.getItem('pen.designPanel') === 'hidden');
  s().select(['A']);
  s().select([]);
  for (const w of [700, 500, 1400]) m.useStore.setState(x => m.resized(x, w));
  ok('selecting layers and resizing do not bring it back', !m.rightShown(s()));
  m.toggleDesignPanel();
  ok('the switch shows it again', m.rightShown(s()) && localStorage.getItem('pen.designPanel') === 'shown');
  m.useStore.setState(x => m.resized(x, 700));
  if (!m.rightShown(s())) m.toggleDesignPanel();
  m.setDesignPanel(false);
  m.useStore.setState(x => m.showPanel(x, 'left', true));
  m.useStore.setState(x => m.showPanel(x, 'left', false));
  m.useStore.setState(x => m.resized(x, 1400));
  ok('hidden in a narrow pane, it stays hidden in a wide one', !m.rightShown(s()));
  localStorage.setItem('pen.designPanel', 'hidden');
  const again = await load('editor/store.ts');
  ok('a design opened later starts with it hidden', again.useStore.getState().rightOpen === false);
} catch (e) {
  ok('the editor loads', false, String(e?.stack ?? e).slice(0, 600));
}
done();
