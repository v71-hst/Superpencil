// The Roblox export (src/roblox): what a design becomes, in node. How the script behaves in Studio itself was checked
// there by hand (docs/HANDOFF.md); `node tests/roblox-unit.mjs --script <file>` writes the script of the test design.
import fs from 'node:fs';
import { checker, load } from './bundle.mjs';

const { buildPlan, planScript, planData, planModel, planSheet, PROPS, propNumber, robloxFont, assetId, exportSettings, layoutTree, TreeBuilder, defaultTheme, flatten, gradientOf } = await load(
  'roblox/plan.ts', 'roblox/paint.ts', 'roblox/luau.ts', 'roblox/runtime.ts', 'roblox/fonts.ts', 'roblox/settings.ts', 'roblox/model.ts', 'roblox/sheet.ts', 'layout/layout.ts', 'model/resolve.ts', 'model/doc.ts',
);
const { ok, same, done } = checker();

// Every letter is 0.55 em wide, and a line as high as the font's own.
const LINE = 1.21;
const measure = (n, max) => {
  const p = n.props, size = p.fontSize ?? 14, line = Math.round(typeof p.lineHeight === 'number' ? p.lineHeight * size : size * LINE);
  const rows = String(p.content ?? '').split('\n').flatMap(row => {
    if (max === null) return [row.length * size * 0.55];
    const out = [];
    let w = 0;
    for (const word of row.split(' ')) {
      const ww = word.length * size * 0.55, sp = size * 0.55;
      if (w && w + sp + ww > max) out.push(w), (w = ww);
      else w += (w ? sp : 0) + ww;
    }
    return [...out, w];
  });
  return { w: Math.max(...rows), h: rows.length * line };
};

const text = (id, content, more = {}) => ({ id, type: 'text', content, fontFamily: 'Inter', fontSize: 16, fill: '#ffffff', ...more });
const frame = (id, more = {}, children = []) => ({ id, type: 'frame', name: id, layout: 'none', x: 0, y: 0, width: 100, height: 40, ...more, children });
const plan = (root, settings, doc = {}, imageSize) => {
  const d = { version: '2.25', children: [root], ...doc };
  const laid = layoutTree(new TreeBuilder().build(d, defaultTheme(d))[0], measure, { doc: d });
  return buildPlan({ layout: laid, doc: d, measure, settings, imageSize });
};
const find = (o, id) => (o.id === id ? o : o.children.map(c => find(c, id)).find(Boolean));
const mod = (o, cls) => o.children.find(c => c.class === cls);

const SHOP = frame('shop', { name: 'Shop', width: 1280, height: 720, fill: '#101418' }, [
  frame('top', { name: 'Top bar', x: 0, y: 0, width: 1280, height: 64, layout: 'horizontal', alignItems: 'center', justifyContent: 'space_between', padding: [0, 24], fill: '#1b2026', stroke: { fill: '#ffffff20', thickness: { bottom: 1 } } }, [
    text('title', 'Shop', { fontSize: 28, fontWeight: 700 }),
    frame('coins', { name: 'Coins', layout: 'horizontal', gap: 8, padding: [6, 14], cornerRadius: 999, fill: '#00000060', alignItems: 'center', width: 'fit_content', height: 'fit_content' }, [
      { id: 'coin', type: 'ellipse', name: 'Coin', width: 20, height: 20, fill: '#ffc83d' },
      text('amount', '12,500', { fontWeight: 600 }),
    ]),
  ]),
  frame('panel', { name: 'Panel', x: 340, y: 160, width: 600, height: 400, cornerRadius: 16, fill: { type: 'gradient', gradientType: 'linear', rotation: 180, colors: [{ color: '#2a313a', position: 0 }, { color: '#1b2026', position: 1 }] }, stroke: { fill: '#ffffff1a', thickness: 2 }, effect: { type: 'shadow', shadowType: 'outer', color: '#00000080', offset: { x: 0, y: 12 }, blur: 32 } }, [
    frame('cards', { name: 'Cards', x: 24, y: 24, width: 552, height: 260, layout: 'horizontal', gap: 12 }, ['a', 'b', 'c'].map(k => frame(k, { name: `Card ${k}`, layout: 'vertical', width: 'fill_container', height: 'fill_container', gap: 6, padding: 12, cornerRadius: 12, fill: '#ffffff0d' }, [
      { id: `${k}icon`, type: 'path', name: 'Art', width: 60, height: 60, geometry: 'M0 0L60 0L30 60Z', fill: '#4f8cff' },
      text(`${k}name`, 'Speed coil', { fontWeight: 600 }),
      text(`${k}desc`, 'Run a lot faster for ten minutes', { fontSize: 13, fill: '#ffffffb0', textGrowth: 'fixed-width', width: 'fill_container' }),
      frame(`${k}buy`, { name: 'Buy button', layout: 'horizontal', width: 'fill_container', height: 36, justifyContent: 'center', alignItems: 'center', cornerRadius: 8, fill: '#2f7bff' }, [text(`${k}price`, '250', { fontWeight: 700 })]),
    ]))),
    frame('close', { name: 'Close button', x: 552, y: 12, width: 36, height: 36, cornerRadius: 18, fill: '#ffffff20' }, [text('x', 'X', { x: 13, y: 8 })]),
    text('hint', 'Tap a card to look at it', { x: 24, y: 356, fontSize: 14 }),
  ]),
  frame('rows', { name: 'Rows', x: 24, y: 160, width: 280, height: 200, layout: 'vertical', gap: 8, clip: true }, [1, 2, 3, 4, 5, 6].map(i => frame(`row${i}`, { name: `Row ${i}`, width: 'fill_container', height: 48, fill: '#ffffff10' }, []))),
  { id: 'tilt', type: 'rectangle', name: 'Sticker', x: 1100, y: 600, width: 120, height: 40, rotation: 10, fill: '#ff4d6d' },
]);

// One of everything the writers have to spell out.
const MIX = frame('mix', { name: 'Mix <&> "one"', width: 300, height: 200, fill: '#223344' }, [
  frame('box', { name: 'Box', x: 10, y: 10, width: 120, height: 60, cornerRadius: [4, 8, 12, 0], opacity: 0.5, fill: { type: 'gradient', gradientType: 'radial', center: { x: 0.25, y: 0.5 }, size: { width: 2, height: 2 }, colors: [{ color: '#ff0000', position: 0 }, { color: '#0000ff00', position: 1 }] }, stroke: { fill: '#00ff0080', thickness: 3, align: 'outside' } }, [text('it', 'Leaning', { fontFamily: 'Oswald', fontStyle: 'italic', x: 10, y: 10 })]),
  { id: 'pic', type: 'rectangle', name: 'Pic', x: 150, y: 10, width: 120, height: 60, fill: { type: 'image', url: 'button.png', mode: 'stretch', slice: [16, 10, 12, 14] } },
  text('big', 'Huge', { fontSize: 120, x: 10, y: 80 }),
]);

if (process.argv[2] === '--script') {
  const p = process.argv[4] === 'mix' ? plan(MIX, {}, {}, () => ({ w: 64, h: 64 })) : plan(SHOP);
  fs.writeFileSync(process.argv[3], planScript(p, { module: true, design: 'test.spen#shop' }));
  fs.writeFileSync(process.argv[3].replace(/\.\w+$/, '.rbxmx'), planModel(p, 'test.spen#shop'));
  console.log(planSheet(p));
  console.log(JSON.stringify(p.counts), p.notes, planScript(p).length, planData(p).length);
  process.exit(0);
}


const mods = o => o.children.map(c => c.class).join(' ');
const near = (a, b, d = 0.02) => a.every((v, i) => (typeof v === 'number' ? Math.abs(v - b[i]) <= d : v === b[i]));
const one = (node, settings, doc, imageSize) => { const p = plan(frame('root', { width: 400, height: 300 }, [node]), settings, doc, imageSize); return Object.assign(find(p.root, node.id) ?? {}, { plan: p }); };

// ---------- the screen, its lists and what sticks where ----------
{
  const p = plan(SHOP);
  const at = id => find(p.root, id);
  ok('a screen fills its ScreenGui', p.screen && same(p.root.props.Size, ['udim2', 1, 0, 1, 0]));
  ok('growing with the screen adds a UIScale and its script', mod(p.root, 'UIScale')?.name === 'FitScale' && /DESIGN = Vector2.new\(1280, 720\)/.test(mod(p.root, 'LocalScript')?.props.Source ?? ''));
  ok('a row is a UIListLayout, its gap and padding the design\'s', same(mod(at('cards'), 'UIListLayout')?.props, { FillDirection: 'Horizontal', SortOrder: 'LayoutOrder', Padding: ['udim', 0, 12], HorizontalAlignment: 'Left', VerticalAlignment: 'Top' }), mod(at('cards'), 'UIListLayout')?.props);
  ok('filling the row is a flex item, filling the height a scale', mod(at('a'), 'UIFlexItem')?.props.FlexMode === 'Fill' && same(at('a').props.Size, ['udim2', 0, 0, 1, 0]));
  ok('space between is flex, not gaps', mod(at('top#content'), 'UIListLayout')?.props.HorizontalFlex === 'SpaceBetween');
  ok('a one-sided outline is a line of its own, outside the list', at('top').children.some(c => c.name === 'BottomLine') && at('top').children.some(c => c.name === 'Content') && !mod(at('top'), 'UIListLayout'));
  ok('a box as large as its contents is sized by them', at('coins').props.AutomaticSize === 'XY' && same(at('coins').props.Size, ['udim2', 0, 0, 0, 0]));
  ok('a full pill stays one at any size', same(mod(at('coins'), 'UICorner')?.props.CornerRadius, ['udim', 0.5, 0]));
  ok('a circle is a frame with round corners', at('coin').class === 'Frame' && same(mod(at('coin'), 'UICorner')?.props.CornerRadius, ['udim', 0.5, 0]));
  ok('a layer in the middle stays in the middle', same(at('panel').props.AnchorPoint, ['vector2', 0.5, 0.5]) && same(at('panel').props.Position, ['udim2', 0.5, 0, 0.5, 0]), at('panel').props);
  ok('a layer near the right edge sticks to it', same(at('close').props.AnchorPoint, ['vector2', 1, 0]) && same(at('close').props.Position, ['udim2', 1, -12, 0, 12]), at('close').props);
  ok('a bar from edge to edge stretches', same(at('top').props.Size, ['udim2', 1, 0, 0, 64]));
  ok('one with the same space on both sides keeps that space', same(at('cards').props.Size, ['udim2', 1, -48, 0, 260]), at('cards').props);
  ok('its name makes a button of it, with its text on it', at('abuy').class === 'TextButton' && at('abuy').props.Text === '' && at('aprice').class === 'TextLabel');
  ok('a list with more in it than it shows scrolls', at('rows').class === 'ScrollingFrame' && at('rows').props.AutomaticCanvasSize === 'Y' && p.notes.some(n => n.key === 'rows'));
  ok('the same drawing three times is one picture', p.pictures.length === 1 && p.pictures[0].keys.length === 3, p.pictures.map(x => x.keys));
  ok('rows keep the order they have', at('row3').props.LayoutOrder === 3 && at('row3').props.ZIndex === undefined);
  // A corner turned by 10 degrees about the design's top-left corner, as a middle in Roblox.
  const c = Math.cos(Math.PI / 18), q = Math.sin(Math.PI / 18), mx = 1100 + 60 * c + 20 * q, my = 600 - 60 * q + 20 * c;
  const t = at('tilt').props;
  ok('a turned layer turns about its middle, the other way round', t.Rotation === -10 && Math.abs(1280 + t.Position[2] - 60 - mx) <= 1 && Math.abs(720 + t.Position[4] - 20 - my) <= 1 && at('tilt').box === undefined, { t, mx, my });
  ok('every layer says where it should come out', near(at('aprice').box, [438.8, 333.5, 26.4, 19], 0.6), at('aprice').box);
}

// ---------- looks ----------
{
  const r = (more, settings, doc, size) => one({ id: 'r', type: 'rectangle', name: 'R', x: 20, y: 20, width: 200, height: 100, ...more }, settings, doc, size);
  ok('a colour, its transparency and the opacity in one', same([r({ fill: '#ff800080', opacity: 0.5 }).props.BackgroundColor3, r({ fill: '#ff800080', opacity: 0.5 }).props.BackgroundTransparency], [['color', 'ff8000'], 0.75]));
  ok('two fills are painted over each other', same(r({ fill: ['#ff0000', '#0000ff80'] }).props.BackgroundColor3, ['color', '7f0080']), r({ fill: ['#ff0000', '#0000ff80'] }).props.BackgroundColor3);
  ok('a hidden fill is not there', r({ fill: [{ type: 'color', color: '#ff0000', enabled: false }] }).props.BackgroundTransparency === 1);
  ok('variables are followed', same(r({ fill: '$brand' }, {}, { variables: { brand: { type: 'color', value: '#123456' } } }).props.BackgroundColor3, ['color', '123456']));
  const lin = (rotation, more = {}) => mod(r({ fill: { type: 'gradient', gradientType: 'linear', rotation, colors: [{ color: '#000000', position: 0 }, { color: '#ffffff', position: 1 }], ...more } }), 'UIGradient').props;
  ok('gradients: up, down, right, left', same([0, 180, 270, 90].map(a => lin(a).Rotation ?? 0), [-90, 90, 0, 180]), [0, 180, 270, 90].map(a => lin(a).Rotation));
  ok('a gradient half as long starts and ends inside', same(lin(180, { size: { height: 0.5 } }).Color.slice(1).map(c => c[0]), [0, 0.25, 0.75, 1]), lin(180, { size: { height: 0.5 } }).Color);
  ok('a gradient twice as long is cut off', same(lin(180, { size: { height: 2 } }).Color.slice(1).map(c => c[1]), ['404040', 'bfbfbf']) || same(lin(180, { size: { height: 2 } }).Color.slice(1).map(c => c[1]), ['404040', 'c0c0c0']), lin(180, { size: { height: 2 } }).Color);
  const g = fitGradient => mod(r({ fill: ['#ff0000', { type: 'gradient', gradientType: 'linear', rotation: 180, colors: [{ color: '#00000000', position: 0 }, { color: '#000000', position: 1 }] }] }), 'UIGradient').props;
  ok('a see-through gradient over a colour is one solid gradient', same(g().Color.slice(1).map(c => c[1]), ['ff0000', '000000']) && !g().Transparency, g());
  ok('more than 20 stops are thinned out', lin(180, { colors: Array.from({ length: 40 }, (_, i) => ({ color: '#ffffff', position: i / 39 })) }).Color.length === 21);
  const radial = mod(r({ fill: { type: 'gradient', gradientType: 'radial', center: { x: 0.25, y: 0.5 }, size: { width: 1, height: 2 }, colors: [{ color: '#000', position: 0 }, { color: '#fff', position: 1 }] } }), 'UIGradient').props;
  ok('a round gradient in a box that is not square', radial.Type === 'Radial' && radial.Scale === 1.33333 && same(radial.Offset, ['vector2', -0.25, 0]), radial);
  const angular = r({ fill: { type: 'gradient', gradientType: 'angular', colors: [{ color: '#000', position: 0 }, { color: '#fff', position: 1 }] } });
  ok('what Roblox has no gradient for is a picture of the fill only', angular.class === 'ImageLabel' && angular.plan.pictures[0].name === 'R background', angular.class);
  const st = o => mod(r({ fill: '#fff', ...o }), 'UIStroke')?.props;
  ok('outlines lie inside, unless they say otherwise', st({ stroke: { fill: '#000', thickness: 3 } }).BorderStrokePosition === 'Inner' && st({ stroke: { fill: '#000', thickness: 3, align: 'outside' } }).BorderStrokePosition === 'Outer', st({ stroke: { fill: '#000', thickness: 3 } }));
  ok('a square box keeps sharp corners in its outline', st({ stroke: { fill: '#000', thickness: 3 } }).LineJoinMode === 'Miter' && !st({ stroke: { fill: '#000', thickness: 3 }, cornerRadius: 8 }).LineJoinMode);
  const sh = r({ fill: '#fff', effect: [{ type: 'shadow', shadowType: 'outer', color: '#00000040', offset: { x: 1, y: 6 }, blur: 12, spread: -2 }, { type: 'shadow', shadowType: 'inner', color: '#ffffff', offset: { x: 0, y: 1 }, blur: 0 }] }).children.filter(c => c.class === 'UIShadow').map(c => c.props);
  ok('shadows are UIShadows: outside and inside', sh.length === 2 && same(sh[0].BlurRadius, ['udim', 0, 12]) && same(sh[0].Spread, ['udim2', 0, -2, 0, -2]) && sh[1].Inset === true && sh[0].ZIndex > sh[1].ZIndex, sh);
  ok('a blur is a picture, with room for it around the layer', (x => x.class === 'Frame' && x.children[0].class === 'ImageLabel' && x.plan.pictures[0].w > 200)(r({ fill: '#fff', effect: { type: 'blur', radius: 10 } })));
  const four = mod(r({ fill: '#fff', cornerRadius: [1, 2, 3, 400] }), 'UICorner').props;
  ok('a radius per corner', same([four.TopLeftRadius, four.BottomRightRadius, four.BottomLeftRadius], [['udim', 0, 1], ['udim', 0, 3], ['udim', 0.5, 0]]), four);

  const image = (more, size = { w: 2048, h: 1024 }) => r({ fill: { type: 'image', url: 'art/panel.png', ...more } }, {}, {}, () => size);
  ok('a picture file is used as it is, at most 1024 large', (x => x.class === 'ImageLabel' && x.props.ScaleType === 'Crop' && same(x.plan.pictures[0].px, { w: 1024, h: 512 }) && x.plan.pictures[0].name === 'panel')(image({ mode: 'cover' })), image({ mode: 'cover' }).plan.pictures[0]);
  const cut = image({ mode: 'stretch', slice: [40, 20, 60, 30], sliceScale: 0.5 });
  ok('a 9-slice, in the pixels of the smaller file', cut.props.ScaleType === 'Slice' && same(cut.props.SliceCenter, ['rect', 20, 10, 994, 497]) && cut.props.SliceScale === undefined, cut.props);
  ok('a cropped picture is drawn as it looks', image({ transform: [2, 0, 0, 2, -1, 0] }).props.ScaleType === 'Stretch' && image({ transform: [2, 0, 0, 2, -1, 0] }).plan.pictures[0].why.includes('cropped'));

  const icon = (id, fill, size) => ({ id, type: 'icon', library: 'lucide', icon: 'coins', x: 0, y: 0, width: size, height: size, fill });
  const icons = plan(frame('root', { width: 400, height: 300 }, [icon('i1', '#ff0000', 16), icon('i2', '#00ff0080', 32)]));
  ok('one white picture for an icon in every colour and size', icons.pictures.length === 1 && icons.pictures[0].w === 32 && same(find(icons.root, 'i2').props.ImageColor3, ['color', '00ff00']) && find(icons.root, 'i2').props.ImageTransparency === 0.5, icons.pictures.map(x => x.w));
  const saved = plan(frame('root', { width: 400, height: 300 }, [icon('i1', '#ff0000', 16)]), {}, { robloxImages: { [icons.pictures[0].id]: '1234567' } });
  ok('an uploaded picture is remembered by what it looks like', find(saved.root, 'i1').props.Image === 'rbxassetid://1234567');
  const other = plan(frame('root', { width: 400, height: 300 }, [{ ...icon('i1', '#ff0000', 16), icon: 'gem' }]), {}, { robloxImages: { [icons.pictures[0].id]: '1234567' } });
  ok('changed art asks for a new upload', !other.pictures[0].asset);
}

// ---------- containers ----------
{
  const inner = { id: 'in', type: 'rectangle', x: 0, y: 0, width: 50, height: 50, fill: '#fff' };
  ok('see-through with things in it is a CanvasGroup', (x => x.class === 'CanvasGroup' && x.props.GroupTransparency === 0.5 && x.props.BackgroundTransparency === 0)(one(frame('f', { opacity: 0.5, fill: '#000' }, [inner]))));
  ok('round corners that cut something off need one too', one(frame('f', { clip: true, cornerRadius: 20, width: 200, height: 200, fill: '#000' }, [inner])).class === 'CanvasGroup');
  ok('and are plain when nothing is in the corners', one(frame('f', { clip: true, cornerRadius: 20, width: 200, height: 200, fill: '#000' }, [{ ...inner, x: 60, y: 60 }])).class === 'Frame');
  const g = plan(frame('root', { width: 400, height: 300 }, [{ id: 'g', type: 'group', name: 'G', x: 100, y: 50, children: [{ ...inner, x: 10, y: 20 }, { ...inner, id: 'in2', x: 90, y: 20 }] }]));
  ok('a group is as large as what is in it', near(find(g.root, 'g').box, [110, 70, 130, 50]) && same(find(g.root, 'in').props.Position, ['udim2', 0, 0, 0.5, 0]), [find(g.root, 'g').box, find(g.root, 'in').props]);
  const mask = one(frame('f', { height: 60 }, [{ id: 'm', type: 'ellipse', x: 0, y: 0, width: 40, height: 40, mask: true, fill: '#fff' }, inner]));
  const path = (id, x) => ({ id, type: 'path', geometry: 'M0 0L10 0L5 9Z', x, y: 0, width: 10, height: 9, fill: '#fff' });
  ok('a drawing of several shapes is one picture', one(frame('logo', {}, [path('p1', 0), path('p2', 20)])).class === 'ImageLabel');
  const single = one(frame('star', { name: 'Star button', fill: '#333' }, [path('p1', 0)]));
  ok('a button with one drawing on it stays a button', single.class === 'TextButton' && single.children.some(c => c.id === 'p1' && c.class === 'ImageLabel'), single.class);
  ok('a masked frame is one picture', mask.class === 'ImageLabel' && !mask.children.length);
  const abs = one(frame('f', { layout: 'horizontal', gap: 4, width: 'fit_content', height: 'fit_content' }, [inner, { ...inner, id: 'badge', layoutPosition: 'absolute', x: 40, y: -6, width: 12, height: 12 }]));
  ok('a badge on a row stays out of the list', abs.children.some(c => c.name === 'Content' && find(c, 'in')) && abs.children.some(c => c.id === 'badge') && !abs.props.AutomaticSize, mods(abs));
  const turned = one(frame('f', { layout: 'horizontal', width: 200, height: 50 }, [{ ...inner, rotation: 45 }]));
  ok('a turned layer in a row gets a box to turn in', find(turned, 'in#holder')?.children[0].props.Rotation === -45 && same(find(turned, 'in#holder').props.Size, ['udim2', 0, 50, 0, 50]));
  const box = one(frame('f', { layout: 'vertical', clip: true, width: 200, height: 60, cornerRadius: 12, stroke: { fill: '#fff', thickness: 1 } }, [inner, { ...inner, id: 'in3' }]));
  ok('a scrolling area with round corners scrolls inside its box', box.class === 'Frame' && find(box, 'f#scroll')?.class === 'ScrollingFrame' && !mod(find(box, 'f#scroll'), 'UICorner') && mod(box, 'UICorner'), mods(box));
  const skip = plan(frame('root', { width: 400, height: 300 }, [{ id: 'n', type: 'note', content: 'x', x: 0, y: 0 }, { ...inner, roblox: { as: 'skip' } }, { ...inner, id: 'off', enabled: false }]));
  ok('notes and layers set to be left out are', skip.skipped === 2 && !find(skip.root, 'n') && !find(skip.root, 'in') && !find(skip.root, 'off'), skip.skipped);
  const set = one({ ...inner, roblox: { as: 'button', name: 'BuyButton', anchor: 'bottom-right', image: 'https://create.roblox.com/store/asset/12345/x' } });
  ok('a layer\'s own settings win', set.class === 'ImageButton' && set.name === 'BuyButton' && same(set.props.AnchorPoint, ['vector2', 1, 1]) && set.props.Image === 'rbxassetid://12345' && !set.plan.pictures.length, set.props);
  const field = one(text('t', 'Type here', { roblox: { as: 'textbox' } }));
  ok('a text can be one to type in', field.class === 'TextBox' && field.props.PlaceholderText === 'Type here' && field.props.Text === '');
  const whole = plan(frame('card', { width: 400, height: 300, rotation: 30, x: 900, y: 900 }, [inner]));
  ok('the exported frame itself is a panel in the middle, not turned', same(whole.root.props.Position, ['udim2', 0.5, 0, 0.5, 0]) && !whole.root.props.Rotation && near(whole.root.box, [0, 0, 400, 300]) && /SCREEN/.test(mod(whole.root, 'LocalScript').props.Source));
}

// ---------- text ----------
{
  const t = (more, settings) => one(text('t', 'Hello there', { x: 10, y: 10, ...more }), settings);
  ok('TextSize is the height of a line, a whole number', t({ fontSize: 16 }).props.TextSize === 19 && t({ fontSize: 20, fontFamily: 'Oswald' }).props.TextSize === 30, t({ fontSize: 16 }).props.TextSize);
  const big = t({ fontSize: 120 });
  ok('larger than 100 is made larger by a UIScale', big.props.TextSize === 100 && Math.abs(mod(big, 'UIScale').props.Scale - 1.452) < 0.001 && Math.abs(big.props.Size[4] * 1.452 - 145) < 2, big.props);
  ok('a font Roblox does not have is said', t({ fontFamily: 'Papyrus' }).plan.notes.some(n => /Papyrus/.test(n.text)) && /BuilderSans/.test(t({ fontFamily: 'Papyrus' }).props.FontFace[1]));
  ok('a font named after something every object has is no font', robloxFont('constructor').substitute === true);
  const wrap = t({ textGrowth: 'fixed-width', width: 60, lineHeight: 1.5 });
  ok('wrapped text wraps, with its line height', wrap.props.TextWrapped === true && wrap.lines === 2 && Math.abs(wrap.props.LineHeight - 24 / 19) < 0.01, [wrap.props, wrap.lines]);
  ok('underlined text is rich text, its own signs kept', t({ content: 'a < b & c', underline: true }).props.Text === '<u>a &lt; b &amp; c</u>');
  ok('text in fractions fits its box', (x => x.props.TextScaled === true && mod(x, 'UITextSizeConstraint') && x.props.Size[2] === 0)(t({}, { resize: 'scale' })));
  const right = one(text('t', 'Hello', { x: 340, y: 10 }));
  ok('text at the right edge grows to the left', right.props.TextXAlignment === 'Right' && right.props.AnchorPoint[1] === 1, right.props);
}

// ---------- the ways to resize, settings ----------
{
  const s = plan(SHOP, { resize: 'scale' });
  const offsets = [];
  (function walk(o) {
    for (const k of ['Position', 'Size']) if (o.props[k] && (o.props[k][2] || o.props[k][4])) offsets.push(o.id);
    o.children.forEach(walk);
  })(s.root);
  ok('in fractions there is not one pixel', !offsets.length && !mod(s.root, 'LocalScript') && !mod(s.root, 'UIScale'), offsets.slice(0, 5));
  ok('and parts keep their shape', mod(find(s.root, 'panel'), 'UIAspectRatioConstraint')?.props.AspectRatio === 1.5 && !mod(find(s.root, 'top'), 'UIAspectRatioConstraint'));
  const px = plan(SHOP, { resize: 'pixels', lists: 'placed' });
  ok('fixed places: no lists, every layer has its own position', !px.counts.UIListLayout && !px.counts.UIFlexItem && !px.counts.LocalScript && find(px.root, 'aprice').props.Position, px.counts);
  const own = plan({ ...SHOP, roblox: { export: { resize: 'pixels', into: ' game.StarterGui . Shop.. ' } } });
  ok('the frame remembers its settings, a call can overrule them', own.settings.resize === 'pixels' && own.settings.into === 'StarterGui.Shop' && plan({ ...SHOP, roblox: { export: { resize: 'pixels' } } }, { resize: 'fit' }).settings.resize === 'fit');
  ok('nonsense in the settings is ignored', same(exportSettings({ roblox: { export: { resize: 'big', lists: 4, pictures: 900, into: {} } } }), { resize: 'fit', lists: 'live', into: '', pictures: 2 }) && same(exportSettings({ roblox: 'x' }), exportSettings({})));
  ok('image ids: numbers, addresses, and nothing else', same(['123456', 'rbxassetid://99887', 'https://create.roblox.com/store/asset/5555/Coin', 'https://evil.example/5555', 'abc', '0000', null].map(assetId), ['rbxassetid://123456', 'rbxassetid://99887', 'rbxassetid://5555', null, null, null, null]));
}

// ---------- what is written ----------
{
  const all = [plan(SHOP), plan(MIX, {}, {}, () => ({ w: 64, h: 64 })), plan(SHOP, { resize: 'scale' })];
  for (const p of all) planData(p); // throws on a property it does not know
  const data = JSON.parse(planData(all[0], { design: 'a.spen#shop', into: 'StarterGui.X' }));
  const size = n => 1 + (n.s ?? []).reduce((a, c) => a + size(c), 0);
  ok('the script carries every object', size(data.root) === Object.values(all[0].counts).reduce((a, b) => a + b, 0) && data.into === 'StarterGui.X' && data.design === 'a.spen#shop');
  ok('properties are numbered once, and the list only grows', new Set(PROPS).size === PROPS.length && PROPS[0] === 'Position:dL' && PROPS[61] === 'Text:pT' && PROPS[77] === 'Source:pL', [PROPS[61], PROPS[77]]);
  ok('the same name on different objects is told apart', propNumber('UIGradient', 'Color', ['colors']) !== propNumber('UIStroke', 'Color', ['color', 'fff']) && propNumber('UIGradient', 'Rotation', 5) !== propNumber('Frame', 'Rotation', 5));
  const nasty = plan(frame('root', { width: 400, height: 300, name: 'A ]=] "b"\n--' }, [text('t', ']=] ]==] \\ "q" \u0001 é\nnew')]));
  const code = planScript(nasty);
  const m = code.match(/local DATA = \[(=+)\[([\s\S]*?)\]\1\]/);
  ok('no text in a design can end the data early', JSON.parse(m[2]).root.s[0].p.includes(']=] ]==] \\ "q" \u0001 é\nnew') && !/^--(?!\[)/m.test(code), code.slice(0, 200));
  ok('nothing in the script depends on its line ends', !code.slice(code.indexOf('local MARK')).match(/--/), code.slice(code.indexOf('local MARK')).match(/.*--.*/)?.[0]);
  ok('it runs with what was asked', /build\(\{ dry = true, update = "look" \}\)/.test(planScript(all[0], { mode: 'dry', update: 'look' })) && /check = true/.test(planScript(all[0], { mode: 'check' })) && /return build\n$/.test(planScript(all[0], { module: true })));

  const xml = planModel(all[1]);
  const open = [];
  const bad = xml.replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '').match(/<[^>]+>/g).some(tag => (tag.startsWith('</') ? open.pop() !== tag.slice(2, -1) : (open.push(tag.slice(1).split(/[ >]/)[0]), false)));
  ok('the Studio file is well formed', !bad && !open.length && (xml.match(/<Item /g).length === (xml.match(/<\/Item>/g).length)), open);
  ok('marks are in it, for updating later', atob(xml.match(/AttributesSerialize">([^<]+)/)[1]).includes('Superpencil'));
  const enums = [...xml.matchAll(/<string name="(\w+)">/g)].map(x => x[1]).filter(x => !['Name', 'Text', 'PlaceholderText'].includes(x));
  ok('every enum is written as its number', !enums.length && !planModel(all[0]).match(/<string name="(?!Name|Text")/), enums);

  const sheet = planSheet(all[0]);
  ok('the sheet has every layer once, and copies in a line', ['shop', 'panel', 'close', 'row6'].every(k => sheet.includes(`[${k}]`)) && /"Card b".*the same as "Card a"/.test(sheet) && sheet.length < 9000, sheet.length);
}

// ---------- a whole screen or a panel ----------
{
  const body = [frame('box', { x: 10, y: 10, fill: '#ff0000' })];
  const line = { fill: '#ffffff33', thickness: 2 };
  const phone = plan(frame('phone', { width: 844, height: 390, cornerRadius: 28, clip: true, fill: '#101418', stroke: line }, [frame('bar', { width: 844, height: 50, fill: '#222222' }), ...body]));
  ok('a drawn phone fills the screen without its round corners, outline and group', phone.screen && phone.root.class === 'Frame' && !mod(phone.root, 'UICorner') && !mod(phone.root, 'UIStroke') && phone.root.props.ClipsDescendants === true, phone.root);
  ok('which is said', phone.notes.some(x => /drawn device/.test(x.text)), phone.notes);
  const kept = plan(frame('phone', { width: 844, height: 390, cornerRadius: 28, clip: true, fill: '#101418', stroke: line, roblox: { as: 'group' } }, body));
  ok('unless it is set to be a Canvas group', kept.root.class === 'CanvasGroup' && !!mod(kept.root, 'UICorner') && !!mod(kept.root, 'UIStroke'), kept.root);
  const board = plan(frame('board', { width: 1100, height: 600, cornerRadius: 28, fill: '#101418', stroke: line }, body));
  ok('a large round board is a panel and keeps its corners', !board.screen && !!mod(board.root, 'UICorner') && !!mod(board.root, 'UIStroke') && same(board.root.props.Size, ['udim2', 0, 1100, 0, 600]), board.root.props);
  const pinned = plan(frame('hud', { width: 1280, height: 720, fill: '#101418', roblox: { anchor: 'bottom-right' } }, body));
  ok('an anchor on the frame makes it a panel pinned there', !pinned.screen && same(pinned.root.props.Position, ['udim2', 1, 0, 1, 0]) && same(pinned.root.props.AnchorPoint, ['vector2', 1, 1]), pinned.root.props);
  ok('a phone made with See on every device is a screen in any shape', plan(frame('tall', { width: 390, height: 844, robloxDevice: 'x' }, body)).screen);
}

// ---------- scrolling, thin art, mirrored boxes, cut names ----------
{
  const area = { width: 300, height: 200, clip: true, roblox: { as: 'scroll' } };
  const rows = [0, 110, 380].map((y, i) => frame(`r${i}`, { x: 0, y, width: 300, height: 50, fill: '#ffffff' }));
  const s = find(plan(frame('home', { width: 400, height: 300 }, [frame('area', { ...area, x: 0, y: 0 }, rows)])).root, 'area');
  const at = id => find(s, id).props;
  // Anchored in the canvas of 430: from the top, from the top (110 above, 270 below), and to its end.
  ok('what is in a scrolling area is placed in all of it, not in what is in view', same(s.props.CanvasSize, ['udim2', 0, 0, 0, 430]) && same(at('r1').Position, ['udim2', 0.5, 0, 0, 110]) && same(at('r2').Position, ['udim2', 0.5, 0, 1, 0]), [s.props.CanvasSize, at('r1'), at('r2')]);
  const f = find(plan(frame('home', { width: 400, height: 300 }, [frame('area', { ...area, x: 0, y: 0 }, rows)]), { resize: 'scale' }).root, 'area');
  ok('as fractions too', same(f.props.CanvasSize, ['udim2', 0, 0, 1.43333, 0]) && Math.abs(find(f, 'r1').props.Size[3] - 50 / 430) < 1e-4, [f.props.CanvasSize, find(f, 'r1').props]);
  const thin = plan(frame('home', { width: 400, height: 300 }, [{ id: 'dash', type: 'path', x: 10, y: 10, width: 200, height: 0, geometry: 'M0 0L200 0', stroke: { fill: '#ffffff', thickness: 4 } }]));
  const art = find(thin.root, 'dash#art');
  ok('a flat drawing has art that can be seen', art && art.props.Size[3] === 0 && art.props.Size[4] >= 4, art?.props);
  const two = [{ color: '#ff0000', position: 0 }, { color: '#0000ff', position: 1 }];
  const flip = plan(frame('home', { width: 400, height: 300 }, [{ id: 'g', type: 'rectangle', width: 100, height: 50, flipX: true, fill: { type: 'gradient', gradientType: 'linear', rotation: 90, colors: two } }, { id: 'p', type: 'rectangle', x: 200, width: 100, height: 50, flipX: true, fill: '#ff0000' }]));
  ok('a mirrored gradient is a picture, a mirrored plain box is not', !!find(flip.root, 'g').picture && !find(flip.root, 'p').picture, flip.pictures.map(x => x.why));
  const cut = plan(frame('home', { width: 400, height: 300 }, [frame('e', { name: 'Coins \ud83d', fill: '#ff0000' }), frame('w', { name: 'Coins \ud83d\ude00', fill: '#ff0000' })]));
  ok('half a character never reaches Studio', find(cut.root, 'e').name === 'Coins ' && find(cut.root, 'w').name === 'Coins \ud83d\ude00' && !/\\ud[89a-f]/i.test(planData(cut)), find(cut.root, 'e').name);
  const code = planScript(cut, { into: 'game.StarterGui.My "HUD"' });
  ok('a place for this run only is an option of the run', code.includes('build({ into = "StarterGui.My \\"HUD\\"" })'), code.slice(-200));
  ok('the Studio file says what each object was given', (() => { const b = Buffer.from(planModel(cut).match(/AttributesSerialize">([^<]+)/)[1], 'base64').toString(); const m = JSON.parse(b.slice(b.indexOf('{"n"'), b.lastIndexOf(']}') + 2)); return m.n === 'home' && m.p === '' && m.v.length > 0; })());
}

// ---------- odd designs ----------
{
  const odd = [
    { id: 'o1', type: 'rectangle', width: 0, height: 0, fill: '#fff' }, { id: 'o2', type: 'rectangle', width: 50, height: 20, fill: 'nonsense', cornerRadius: 'x', stroke: { fill: [], thickness: 'a' } },
    { id: 'o3', type: 'text' }, { id: 'o4', type: 'group', children: [] }, { id: 'o5', type: 'line', x: 5, y: 5, width: 100, height: 0, stroke: { fill: '#fff', thickness: 2 } }, { id: 'o6', type: 'ref', ref: 'gone' },
    { id: 'o7', type: 'frame', layout: 'horizontal', children: [] }, { id: 'o8', type: 'rectangle', width: 40, height: 40, fill: { type: 'gradient', gradientType: 'linear', colors: [] } }, { id: 'o9', type: 'rectangle', width: 40, height: 40, fill: { type: 'image' } },
    { id: 'o10', type: 'text', content: '', width: 40, height: 40, fill: { type: 'image', url: 'x.png' } }, { id: 'o11', type: 'browser', url: 'https://example.com' }, { id: 'o12', type: 'rectangle', width: 10, height: 10, roblox: [1], fill: null },
  ];
  for (const settings of [{}, { resize: 'scale' }, { lists: 'placed' }])
    for (const layout of ['none', 'vertical']) {
      let p, error;
      try {
        p = plan(frame('root', { width: 400, height: 300, layout }, odd), settings);
        planScript(p), planModel(p), planSheet(p);
      } catch (e) {
        error = e.stack;
      }
      ok(`a design full of odd values comes through (${layout}, ${JSON.stringify(settings)})`, p && !error && !/NaN|Infinity|undefined/.test(planData(p) + planModel(p)), error ?? (planData(p) + planModel(p)).match(/.{60}(NaN|Infinity|undefined).{40}/)?.[0]);
    }
}
done();
