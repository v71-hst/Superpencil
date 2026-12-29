// Layers an AI chat inserts with ids that are already used: they get new ones, what points at them follows, and the
// chat is told. No browser. Usage: node ids-unit.mjs
import { checker, fakePage, load } from './bundle.mjs';
fakePage();
const { useStore, applyOperations, indexDoc, TreeBuilder, defaultTheme, cloneWithNewIds, allIds } = await load('editor/store.ts', 'model/operations.ts', 'model/doc.ts', 'model/resolve.ts');
const { ok, same, done } = checker();
const s = () => useStore.getState();
const open = children => s().openDoc({ version: '2.25', children }, { name: 't.spen', path: null });
const op = ops => { let r; s().edit(d => void (r = applyOperations(d, ops))); return r.results; };
const node = id => indexDoc(s().doc).byId.get(id);
const text = (id, content) => ({ type: 'text', id, content });
const old = () => [{ type: 'frame', id: 'card', name: 'Old card', children: [text('title', 'Old')] }, { type: 'frame', id: 'btn', name: 'Old button', reusable: true, children: [text('label', 'Old label')] }];

open(old());
let r = op([{ op: 'insert', node: { type: 'frame', id: 'fresh', children: [text('fresh2', 'x')] } }]);
ok('free ids are kept, and nothing is said', r[0].id === 'fresh' && !r[0].renamed && !r[0].note && !!node('fresh2'));
r = op([{ op: 'insert', node: { type: 'frame', id: 'card', name: 'New card', children: [text('title', 'New')] } }]);
ok('taken ids are replaced, and the chat is told which', r[0].id !== 'card' && same(Object.keys(r[0].renamed), ['card', 'title']) && r[0].renamed.card === r[0].id && /new ids/.test(r[0].note) && node(r[0].renamed.title).content === 'New', r);
ok('the layers that had them are left alone', node('card').name === 'Old card' && node('title').content === 'Old');

r = op([
  { op: 'insert', node: { type: 'frame', id: 'card', name: 'Third', children: [text('title', 'Third')] } },
  { op: 'insert', parent: 'card', node: text('extra', 'in the third') },
  { op: 'update', id: 'title', props: { content: 'changed' } },
]);
const third = node(r[0].id);
ok('later operations of the same batch mean the new layers', third.children.length === 2 && third.children[0].content === 'changed' && node('title').content === 'Old' && node('card').children.length === 1, [third, node('card')]);
op([{ op: 'update', id: 'title', props: { content: 'Old, edited' } }]);
ok('the next batch means the old ones again', node('title').content === 'Old, edited' && node(r[0].renamed.title).content === 'changed');

const button = { type: 'frame', id: 'btn', name: 'New button', reusable: true, children: [text('label', 'Play'), { type: 'frame', id: 'icon' }], states: { hover: { root: { fill: '#ffffff' }, descendants: { label: { content: 'Hover' } } } } };
r = op([
  { op: 'insert', node: button },
  { op: 'insert', node: { type: 'frame', id: 'row', children: [{ type: 'ref', id: 'b1', ref: 'btn', descendants: { label: { content: 'Shop' } } }] } },
  { op: 'instantiate', component: 'btn', props: { state: 'hover' } },
]);
const made = node(r[0].id), label = r[0].renamed.label;
ok('a component\'s states follow its layers', same(Object.keys(made.states.hover.descendants), [label]) && made.children[0].id === label && made.children[1].id === 'icon', made.states);
ok('instances put in with it show it, not the old one', node('b1').ref === made.id && same(node('b1').descendants, { [label]: { content: 'Shop' } }) && node(r[2].id).ref === made.id, node('b1'));
const tree = new TreeBuilder().build(s().doc, defaultTheme(s().doc));
const all = [];
(function walk(ns) { for (const n of ns) all.push(n), walk(n.children); })(tree);
ok('so the state and the override are really drawn', all.filter(n => n.type === 'text' && ['Hover', 'Shop'].includes(n.props.content)).length === 2, all.filter(n => n.type === 'text').map(n => n.props.content));
r = op([{ op: 'insert', node: { type: 'ref', id: 'title', ref: 'btn', descendants: { label: { content: 'Mine' } } } }]);
ok('an instance of a component that was there keeps its overrides', node(r[0].id).ref === 'btn' && same(node(r[0].id).descendants, { label: { content: 'Mine' } }));
r = op([{ op: 'insert', node: { type: 'frame', id: 'pair', children: [text('twin', 'a'), text('twin', 'b')] } }]);
ok('two layers with one id: the first has it', node('twin').content === 'a' && node('pair').children[1].id !== 'twin' && !r[0].renamed);
r = op([{ op: 'replace', id: 'card', node: { type: 'frame', name: 'Replaced', children: [text('label', 'z')] } }]);
ok('replace keeps the id of what it replaces and reports the rest', r[0].id === 'card' && node('card').name === 'Replaced' && same(Object.keys(r[0].renamed), ['label']));

// Duplicating a component: its states change the copy's own layers.
open([button, { type: 'ref', id: 'i', ref: 'btn' }]);
r = op([{ op: 'duplicate', id: 'btn' }]);
const copy = node(r[0].id);
ok('a duplicated component keeps working states', same(Object.keys(copy.states.hover.descendants), [copy.children[0].id]) && copy.children[0].id !== 'label', copy.states);
const both = cloneWithNewIds({ type: 'frame', id: 'g', children: [button, { type: 'ref', id: 'i2', ref: 'btn', descendants: { label: { content: 'q' } } }] }, new Set(allIds(s().doc)));
ok('so does an instance copied together with it', both.children[1].ref === both.children[0].id && same(Object.keys(both.children[1].descendants), [both.children[0].children[0].id]));

// Shape recipes that cannot be read are reported where they were written.
r = op([{ op: 'insert', node: { type: 'frame', id: 'sh', shape: 'top: wobble(3)' } }, { op: 'update', id: 'sh', props: { shape: 'corners: cut 9' } }, { op: 'insert', node: { ...text('t9', 'x'), shape: 'corners: cut 9' } }]);
ok('a recipe with a mistake says so, a good one does not', /shape of #sh/.test(r[0].note) && !r[1].note && /only frames and rectangles/.test(r[2].note), r);
done();
