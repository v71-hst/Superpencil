// Swap component (src/model/swap.ts and the "swap" operation). No browser. Usage: node swap-unit.mjs
import { checker, load } from './bundle.mjs';
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const { swapped, swappable, applySwap, indexDoc, materializeRef } = await load('model/swap.ts', 'model/doc.ts', 'model/resolve.ts');
const { ok, same, done } = checker();
const text = (id, name, content) => ({ type: 'text', id, ...(name ? { name } : {}), content });
const comp = (id, name, children, extra = {}) => ({ type: 'frame', id, name, reusable: true, width: 100, height: 40, children, ...extra });
const inst = (ref, descendants, extra = {}) => ({ type: 'ref', id: 'i', ref, x: 5, y: 6, ...(descendants ? { descendants } : {}), ...extra });
const doc = children => ({ version: '2.21', children });
const run = (from, to, d, extra) => {
  const i = inst('A', d, extra);
  const idx = indexDoc(doc([from, to, i]));
  const r = swapped(i, 'B', idx);
  return { ...r, out: materializeRef(r.node, idx) };
};

let r = run(comp('A', 'Red', [text('a1', 'Label', 'Buy')]), comp('B', 'Blue', [text('b1', 'Label', 'Go')]), { a1: { content: 'Sell', fill: '#f00' } }, { width: 300, opacity: 0.5 });
ok('it keeps its place, id, size and look', r.node.id === 'i' && r.node.x === 5 && r.node.y === 6 && r.node.width === 300 && r.node.opacity === 0.5 && r.node.ref === 'B');
ok('a layer of the same name takes its changes over', r.out.children[0].content === 'Sell' && r.out.children[0].fill === '#f00' && r.lost === 0, r);
r = run(comp('A', 'Red', [text('a1', '', 'Buy')]), comp('B', 'Blue', [{ type: 'frame', id: 'box', children: [text('b1', 'Title', 'Go')] }]), { a1: { content: 'Sell', fill: '#f00' } });
ok('one text each: the words move, the look does not', r.out.children[0].children[0].content === 'Sell' && r.out.children[0].children[0].fill === undefined, r.node);
r = run(comp('A', 'Red', [text('a1', '', 'Buy'), text('a2', '', '5')]), comp('B', 'Blue', [text('b1', '', 'Go'), text('b2', '', '0')]), { a2: { content: '99' } });
ok('as many texts: by their order', r.out.children[1].content === '99' && r.out.children[0].content === 'Go', r.node);
r = run(comp('A', 'Red', [text('a1', '', 'Buy'), text('a2', '', '5')]), comp('B', 'Blue', [text('b1', '', 'Go')]), { a2: { content: '99' } });
ok('no telling which: left out, and said so', r.lost === 1 && !r.node.descendants && r.out.children[0].content === 'Go', r);
r = run(comp('A', 'Red', [text('a1', 'Label', '')]), comp('B', 'Blue', [{ type: 'rectangle', id: 'b1', name: 'Label' }]), { a1: { content: 'x' } });
ok('the same name on another kind of layer is no match', r.lost === 1, r);
r = run(comp('A', 'Red', [text('a1', 'T', ''), text('a2', 'T', '')]), comp('B', 'Blue', [text('b1', 'T', ''), text('b2', 'T', '')]), { a2: { content: '2' } });
ok('two layers of one name: by their order', r.out.children[1].content === '2', r.node);

const icon = comp('I', 'Icon', [text('t', 'Badge', '1')]);
{
  const A = comp('A', 'Red', [{ type: 'ref', id: 'ai', name: 'Pic', ref: 'I' }]), B = comp('B', 'Blue', [{ type: 'ref', id: 'bi', name: 'Pic', ref: 'I' }]);
  const i = inst('A', { 'ai/t': { content: '7' } });
  const idx = indexDoc(doc([icon, A, B, i]));
  const s = swapped(i, 'B', idx);
  ok('changes inside a nested instance move too', same(s.node.descendants, { 'bi/t': { content: '7' } }), s.node);
}
r = run(comp('A', 'Red', []), comp('B', 'Blue', []), undefined, { name: 'Red' });
ok('named after its component: takes the new name', r.node.name === 'Blue');
r = run(comp('A', 'Red', []), comp('B', 'Blue', []), undefined, { name: 'Shop button' });
ok('a name of its own stays', r.node.name === 'Shop button');
r = run(comp('A', 'Red', [], { states: { hover: {} } }), comp('B', 'Blue', [], { states: { pressed: {} } }), undefined, { state: 'hover' });
ok('a state the new one lacks is dropped', !('state' in r.node));
r = run(comp('A', 'Red', [{ type: 'frame', id: 's', name: 'Body', slot: [], children: [] }]), comp('B', 'Blue', [{ type: 'frame', id: 'z', name: 'Body', slot: [], children: [] }]), { s: { children: [text('n', '', 'in')] } });
ok('what was put in a slot moves to the slot of that name', r.out.children[0].children[0].content === 'in', r.node);
r = run(comp('A', 'Red', [{ type: 'frame', id: 's', name: 'Body', slot: [], children: [] }]), comp('B', 'Blue', [{ type: 'frame', id: 'z', name: 'Body', slot: [], children: [] }]), { s: { children: [text('n', '', 'in')] }, 's/n': { content: 'edited' } });
ok('and so do changes to it', r.out.children[0].children[0].content === 'edited' && r.lost === 0, r.node);
r = run(comp('A', 'Red', []), comp('B', 'Blue', [text('b1', '', 'Go')]), undefined, { children: [text('own', '', 'mine')] });
ok('contents of its own do not hide the new component, and count as left out', r.out.children[0].content === 'Go' && r.lost === 1);

{
  // Card holds a button; instances of Card, one of them inside another component, changed the button's words.
  const A = comp('A', 'Red', [text('a1', 'Label', 'Buy')]), B = comp('B', 'Blue', [text('b1', 'Label', 'Go')]);
  const card = comp('Card', 'Card', [{ type: 'frame', id: 'row', children: [{ type: 'ref', id: 'btn', ref: 'A' }] }, text('head', 'Head', 'x')], { states: { hover: { descendants: { 'row/btn/a1': { fill: '#fff' } } } } });
  const page = comp('Page', 'Page', [{ type: 'ref', id: 'pc', ref: 'Card' }]);
  const d = doc([A, B, card, page, { type: 'ref', id: 'k1', ref: 'Card', descendants: { 'row/btn/a1': { content: 'Sell' }, head: { content: 'Shop' }, 'row/btn': { opacity: 0.5 } } }, { type: 'ref', id: 'k2', ref: 'Page', descendants: { 'pc/row/btn/a1': { content: 'Deep' } } }, { type: 'ref', id: 'other', ref: 'A', descendants: { a1: { content: 'Mine' } } }]);
  const s = applySwap(d, 'btn', 'B');
  const k = id => d.children.find(n => n.id === id);
  ok('a swap inside a component keeps what its instances changed', s.lost === 0 && s.inComponent && same(k('k1').descendants, { head: { content: 'Shop' }, 'row/btn': { opacity: 0.5 }, 'row/btn/b1': { content: 'Sell' } }), k('k1').descendants);
  ok('also through another component', same(k('k2').descendants, { 'pc/row/btn/b1': { content: 'Deep' } }), k('k2').descendants);
  ok('and in its states', same(card.states.hover.descendants, { 'row/btn/b1': { fill: '#fff' } }), card.states);
  ok('other instances are left alone', same(k('other'), { type: 'ref', id: 'other', ref: 'A', descendants: { a1: { content: 'Mine' } } }));
  B.children = [];
  ok('what has nowhere to go is counted', applySwap(doc([A, B, comp('C2', 'C2', [{ type: 'ref', id: 'b2', ref: 'A' }]), { type: 'ref', id: 'k3', ref: 'C2', descendants: { 'b2/a1': { content: 'gone' } } }]), 'b2', 'B').lost === 1);
}

{
  const A = comp('A', 'A', []), B = comp('B', 'B', [{ type: 'ref', id: 'inB', ref: 'A' }]), C = comp('C', 'C', [{ type: 'ref', id: 'inC', ref: 'B' }]);
  const idx = indexDoc(doc([A, B, C, inst('A')]));
  ok('anything but itself for one on the canvas', same(swappable('i', idx, ['A', 'B', 'C']), ['B', 'C']));
  ok('never something that holds the component it is in', same(swappable('inB', idx, ['A', 'B', 'C']), []));
  ok('nor one that is gone', same(swappable('i', idx, ['nope']), []));
}
done();
