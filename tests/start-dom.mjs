// The app's own screens: start page, introduction, settings, loading screen and the title sequence (src/app), in a
// simulated page (jsdom) with Rust played by the script. No browser and no app is started. Each part has a page of its own.
// Usage: node start-dom.mjs [start | first | calm | film]
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checker } from './bundle.mjs';
import { appState, openPage, recent, wait } from './apppage.mjs';

const part = process.argv[2], me = fileURLToPath(import.meta.url);
if (!part) {
  const all = ['start', 'first', 'calm', 'film'].map(p => spawnSync(process.execPath, [me, p], { stdio: 'inherit' }).status);
  process.exit(all.some(Boolean) ? 1 : 0);
}
const { ok, same, done } = checker();
const active = () => document.activeElement;

/** A canvas that remembers how often it was painted. */
function paper() {
  const seen = { fills: 0, clips: 0 };
  const g = { addColorStop() {} };
  return { seen, ctx: new Proxy({}, { get: (o, k) => (k in o ? o[k] : k === 'measureText' ? t => ({ width: t.length * 10 }) : /Gradient/.test(String(k)) ? () => g : () => void (k === 'fillRect' ? seen.fills++ : k === 'clip' && seen.clips++)), set: (o, k, v) => ((o[k] = v), true) }) };
}

if (part === 'start') {
  const watched = [];
  const many = [recent('shop.spen', 0.5), recent('old.pen', 30, { dir: 'D:\\Work\\Quests\\Old' }), recent('gone.spen', 200, { exists: false }), ...Array.from({ length: 7 }, (_, i) => recent(`screen-${i}.spen`, 300 + i))];
  const p = await openPage({ app: appState({ settings: { onboarded: true, theme: 'dark' }, recents: many }) });
  const { $, $$, w, m } = p;
  globalThis.IntersectionObserver = class { constructor(f) { this.f = f; } observe(el) { watched.push({ el, see: () => this.f([{ isIntersecting: true, target: el }]) }); } disconnect() {} };
  await p.mount();
  ok('before Rust has spoken nothing but the loading screen', !$('.start') && !$('#loading').hidden && !$('.intro'));
  p.say({ type: 'start', state: p.app });
  await p.until(() => $('.start'));
  ok('the start page comes', !!$('.start') && m.useLoading.getState().shown);
  ok('introduced before: no introduction', !$('.intro') && !$('.app-stage'));
  ok('every recent design is there', $$('.frame').length === 10, $$('.frame').length);
  ok('the newest is chosen, so Enter opens it', active() === $$('.frame-open')[0]);
  ok('name without ending, .pen is said, folder, when', $$('.frame-name')[0].textContent === 'shop' && $$('.frame-name')[1].textContent === 'old.pen' && $('.frame-dir').textContent === '…\\Designs\\Harbour' && $$('.frame-about')[0].textContent.endsWith('30 min ago') && $$('.frame-about')[1].textContent.endsWith('Yesterday') === (new Date(Date.now() - 30 * 3.6e6).getDate() === new Date(Date.now() - 24 * 3.6e6).getDate()), $$('.frame-about').slice(0, 2).map(x => x.textContent));

  // pictures
  ok('no picture is asked for before its card is near', p.asked('recentPicture').length === 0 && watched.length === 9, watched.length);
  let running = 0, most = 0;
  p.answers.recentPicture = async a => { most = Math.max(most, ++running); await wait(10); running--; return a.path.endsWith('shop.spen') ? 'data:image/png;base64,AAAA' : null; };
  await p.act(async () => { watched.slice(0, 4).forEach(x => x.see()); await wait(100); });
  ok('then one after the other', p.asked('recentPicture').length === 4 && most === 1, [p.asked('recentPicture').length, most]);
  ok('the picture is shown, without one the mark', $$('.frame-picture')[0].querySelector('img')?.src.startsWith('data:') && !!$$('.frame-picture')[1].querySelector('.app-mark'));

  // a missing one
  const gone = $('.frame.missing');
  ok('a missing design says so and cannot be opened', gone.textContent.includes('Moved or deleted') && !gone.querySelector('.frame-open'));
  await p.click(p.byText('Remove from list'));
  ok('it can be taken off the list', same(p.asked('forgetRecent').map(x => x.path), ['C:\\Designs\\Harbour\\gone.spen']) && !$('.frame.missing') && $$('.frame').length === 9);

  // keyboard
  $$('.frame-open')[0].focus();
  await p.key('ArrowRight');
  ok('right: the next one', active() === $$('.frame-open')[1]);
  await p.key('ArrowLeft');
  await p.key('ArrowLeft');
  ok('left stops at the first', active() === $$('.frame-open')[0]);
  await p.key('ArrowRight', { ctrlKey: true });
  ok('with Ctrl it is not ours', active() === $$('.frame-open')[0]);
  p.answers.forgetRecent = () => ({ error: 'The list could not be written.' });
  await p.key('Delete');
  ok('a removal that fails is said, and the design stays', $('[role=alert]')?.textContent.includes('shop.spen is still in the list. The list could not be written.') && $$('.frame').length === 9, $('[role=alert]')?.textContent);
  await p.click($('[aria-label="Close this message"]'));
  ok('the message can be closed', !$('[role=alert]'));

  // search
  const find = $('.start-find input');
  await p.type(find, 'old quests');
  ok('search looks at names and folders', same($$('.frame-name').map(x => x.textContent), ['old.pen']));
  await p.type(find, 'zzz');
  ok('nothing found is said, with a way back', $('.start-none')?.textContent.includes('No recent design matches “zzz”'));
  find.focus();
  await p.key('Escape');
  ok('Escape empties the search', find.value === '' && $$('.frame').length === 9);
  await p.type(find, 'screen-3');
  await p.key('Enter');
  ok('Enter in the search opens the first', p.asked('openDesign').pop()?.path.endsWith('screen-3.spen'));
  await p.type(find, '');

  // opening
  p.answers.openDesign = async () => { await wait(230); return { ok: true }; };
  const opening = p.click($$('.frame-open')[0]);
  await wait(200);
  ok('a design that takes a moment: its name on the loading screen', m.useLoading.getState().opening === 'shop.spen');
  await opening;
  await p.settle(100);
  p.answers.openDesign = a => (a.path ? { error: 'The file is not there any more.' } : { cancelled: true });
  await p.click($$('.frame-open')[1]);
  await p.settle(200);
  ok('one that cannot be opened: why, and no loading screen', $('[role=alert]')?.textContent.includes('old.pen was not opened. The file is not there any more.') && !m.useLoading.getState().opening, $('[role=alert]')?.textContent);

  // new
  await p.click(p.byText('New design'));
  ok('New: an empty design, the message is gone', same(p.asked('newDesign').pop(), { ...p.asked('newDesign').pop(), name: 'Untitled' }) && p.asked('newDesign').pop().text === undefined && !$('[role=alert]'));
  await p.click(p.byText('Roblox on a phone'));
  const phone = p.asked('newDesign').pop(), doc = JSON.parse(phone.text);
  ok('a screen: one frame of that size', phone.name === 'Phone screen' && doc.children.length === 1 && doc.children[0].width === 874 && doc.children[0].height === 402 && doc.children[0].robloxDevice === 'iphone-16-pro');
  await p.click(p.byText('Open the example'));
  const ex = p.asked('newDesign').pop();
  ok('the example goes where the user says, and needs no other file', ex.name === 'Tackle shop' && JSON.parse(ex.text).children.length > 2 && !/"url":\s*"(?!data:)/.test(ex.text));
  await p.click(p.byText('Open…'));
  ok('Open asks the system', p.asked('openDesign').pop().path === undefined);

  // the chat line
  const line = () => $('.start-chat').textContent;
  ok('no chat: says so, with Connect', line() === 'No AI chat connectedConnect', line());
  const chats = async c => { p.app = { ...p.app, chats: { ...p.app.chats, ...c } }; await p.act(async () => { await m.refreshAppState(); await wait(); }); };
  await chats({ claudeCode: 'connected', codex: 'connected' });
  ok('connected ones by name', line() === 'Claude Code and Codex connected', line());
  await chats({ node: false });
  ok('without Node.js none of them works', line() === 'AI chats need Node.jsSet up', line());
  await chats({ node: true, claudeCode: 'available', codex: 'missing' });

  // settings
  await p.click(p.byText('Connect', '.start-chat button'));
  const box = $('.app-settings');
  ok('Connect opens the settings at the chats', !!box && active() === box.querySelector('.set-chat button'), active()?.outerHTML.slice(0, 80));
  const row = name => $$('.set-chat').find(x => x.textContent.includes(name));
  ok('what is not there cannot be connected', row('Codex').textContent.includes('Not found on this computer') && !row('Codex').querySelector('button'));
  p.answers.connect = async () => { await wait(20); return { error: 'Claude Code’s settings file could not be read. Nothing was changed.' }; };
  await p.click(row('Claude Code').querySelector('button'));
  ok('meanwhile it says so', row('Claude Code').textContent.includes('Connecting…'));
  await p.settle(60);
  ok('a failure is told as it is', row('Claude Code').querySelector('[role=alert]')?.textContent.includes('Nothing was changed') && row('Claude Code').textContent.includes('Not connected'));
  p.answers.connect = () => { p.app = { ...p.app, chats: { ...p.app.chats, claudeCode: 'connected' } }; return { message: 'Start a new Claude Code session to use it.' }; };
  await p.click(row('Claude Code').querySelector('button'));
  await p.settle(40);
  ok('connected: the state and the next step', row('Claude Code').textContent.includes('Connected') && row('Claude Code').textContent.includes('Start a new Claude Code session') && !row('Claude Code').querySelector('button'));
  ok('T3 Code is explained', box.textContent.includes('T3 Code works through the Claude Code or Codex'));
  await chats({ node: false });
  ok('Node.js missing: why, where to get it, check again', box.textContent.includes('Node.js, version 18') && $$('.set-chat button').every(b => b.disabled));
  await p.click(p.byText('Get Node.js'));
  ok('its page opens in the browser', p.asked('openExternal').pop().url === 'https://nodejs.org/en/download');
  p.app = { ...p.app, chats: { ...p.app.chats, node: true } };
  await p.click(p.byText('Check again'));
  await p.settle();
  ok('found after checking again', !$('.node-missing'));

  await p.click(p.byText('Light'));
  await p.settle();
  ok('the theme: at once, and kept', w.document.documentElement.className === 'light' && p.asked('setSetting').pop().value === 'light' && w.localStorage.getItem('pen.uiTheme') === 'light');
  p.answers.setSetting = () => ({ error: 'The disk is full.' });
  await p.click(p.byText('Dark'));
  await p.settle();
  ok('kept or not is said', box.textContent.includes('The theme will be forgotten when you close the app. The disk is full.'));
  await p.click(p.byText('Zooms'));
  await p.click(p.byText('Instant'));
  ok('movement is the editor’s own setting', m.zoomSettings().wheelZooms === true && m.zoomSettings().classic === true && p.byText('Zooms').getAttribute('aria-pressed') === 'true');
  const perf = m.useStore.getState().perfMode;
  await p.click($('.app-settings .check-row, .app-settings [role=checkbox]') ?? $('.app-settings input[type=checkbox]'));
  ok('performance mode too', m.useStore.getState().perfMode === !perf);
  ok('the version', box.textContent.includes('Superpencil 3.0.0'));
  await p.click(p.byText('Releases on GitHub'));
  ok('releases open in the browser', p.asked('openExternal').pop().url.endsWith('/Superpencil/releases'));
  await p.key('Escape');
  ok('Escape closes the settings', !$('.app-settings'));

  // empty, and the end
  p.app = { ...p.app, recents: [] };
  await p.act(async () => { await m.refreshAppState(); await wait(); });
  ok('nothing yet: what to do, and the example', $('.first')?.textContent.includes('No designs yet') && !!$('.first-example img') && !$('.start-find'));
  ok('nothing was fetched and nothing went wrong', p.fetched.length === 0 && p.errors.length === 0, [p.fetched, p.errors]);
}

if (part === 'first') {
  const sheet = paper();
  const p = await openPage({ app: appState({ recents: [recent('a.spen', 1)] }), ctx2d: sheet.ctx });
  const { $, $$, w, m } = p;
  p.answers.connect = a => { p.app = { ...p.app, chats: { ...p.app.chats, claudeCode: 'connected' } }; return { message: 'Start a new session.' }; };
  const stage = () => m.stageInfo();
  // main.tsx starts the film before the editor is there.
  m.playFilm('dark');
  await p.mount();
  await p.settle(150);
  ok('the film plays before the editor is ready', stage().phase === 'film' && stage().clock > 0.05 && sheet.seen.fills > 2 && !$('.intro'));
  ok('Skip is there from the start', $('.film-skip')?.textContent === 'Skip');
  p.say({ type: 'start', state: p.app });
  await p.settle(60);
  ok('ready: the film goes on, the start page waits under it', stage().phase === 'film' && !!$('.start') && !$('.intro'));
  await p.key('Shift');
  ok('Shift alone skips nothing', stage().phase === 'film');
  const e = await p.key('a');
  await p.until(() => $('.intro'));
  ok('any other key goes to the first step, and does nothing else', stage().phase === 'stage' && $('.intro') && e.defaultPrevented && !$('.film-skip') && w.localStorage.getItem('pen.intro') === '1');
  const title = () => $('.scene:not(.gone) h1').textContent;
  ok('first step, its title has the focus', title() === 'This is your canvas' && active().tagName === 'H1');

  // the canvas
  const lure = () => $('.lure'), tasks = () => $$('.tasks li').map(x => x.className.includes('done'));
  ok('three things to try, none done', same(tasks(), [false, false, false]));
  await p.pointer(lure(), 'pointerdown', 100, 100);
  ok('held', lure().className.includes('held'));
  await p.pointer(lure(), 'pointermove', 120, 100);
  ok('far from its place nothing snaps', !$('.guides'));
  // from (0, 236) to (286, 76) at the zoom of a window without a size, 0.4
  await p.pointer(lure(), 'pointermove', 100 + 270 * 0.4, 100 - 150 * 0.4);
  ok('near its place: guides', !!$('.guides'));
  await p.pointer(lure(), 'pointerup', 208, 40);
  await p.until(() => tasks()[0]);
  ok('let go there, it hangs, with sparks', tasks()[0] && $('.tag.alive') && lure().style.transform.includes('286px, 76px') && stage().effects >= 2, [tasks(), stage()]);
  const wheel = o => p.act(async () => { $('.play').dispatchEvent(Object.assign(new w.WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 100, clientX: 10, clientY: 10, ...o }))); await wait(60); });
  await wheel({});
  ok('the wheel moves', same(tasks(), [true, false, true]) && /translate\(.*-?\d/.test($('.play-world').style.transform));
  await wheel({ ctrlKey: true, deltaY: -100 });
  ok('Ctrl and the wheel zoom', same(tasks(), [true, true, true]));
  await p.click(p.byText('Wheel zooms'));
  ok('the choice is the real setting, and the words follow', m.zoomSettings().wheelZooms && $('.tasks').textContent.includes('Turn the wheel to zoom'));
  await p.click(p.byText('Wheel moves'));

  // sound
  const sound = () => $('.intro-top .icon-btn');
  await p.click(sound());
  ok('sound off is kept', p.app.settings.sound === false && sound().getAttribute('aria-label') === 'Turn sound on');

  // the theme
  $('.scene:not(.gone) h1').focus();
  await p.key('Enter');
  ok('Enter: the next step; the one before leaves', title() === 'Dark or light' && !!$('.scene.gone[inert]') && $('.pen-line').getAttribute('aria-label') === 'Step 2 of 4: Theme');
  await p.settle(300);
  ok('then it is gone', !$('.scene.gone') && $$('.scene').length === 1);
  await p.settle(700);
  const clips = sheet.seen.clips;
  await p.click($('.tile.light'), { clientX: 700, clientY: 300 });
  ok('light: the stage is flooded, the setting is set', stage().effects === 1 && w.document.documentElement.className === 'light' && p.app.settings.theme === 'light' && $('.tile.light').getAttribute('aria-pressed') === 'true', stage());
  await p.settle(200);
  ok('drawn as a circle that grows', sheet.seen.clips > clips);
  await p.settle(1200);
  ok('afterwards the canvas rests', !stage().running && stage().effects === 0, stage());
  await p.click(p.byText('Back'));
  ok('Back', title() === 'This is your canvas');
  await p.click(p.byText('Next'));
  await p.click(p.byText('Next'));

  // chats
  ok('chats, as they are', title() === 'Bring your AI chat' && $$('.chat-node').length === 3 && $$('.chat-node button').length === 2 && stage().links === 0);
  await p.settle(900);
  await p.click($('.chat-node button'));
  await p.until(() => stage().links === 1);
  ok('connected: a line is drawn to it', stage().links === 1 && !$('.chat-node.lit'));
  await p.until(() => $('.chat-node.lit'), 2500);
  ok('it lights up when the line lands', !!$('.chat-node.connected.lit') && $('.chat-node.lit').textContent.includes('Start a new session.'));
  p.app = { ...p.app, chats: { ...p.app.chats, node: false } };
  await p.act(async () => { await m.refreshAppState(); await wait(20); });
  await p.until(() => stage().links === 0);
  ok('Node.js missing: said here too, nothing pretends to work', !!$('.scene .node-missing') && stage().links === 0 && $$('.chat-node button').every(b => b.disabled), [stage().links, !!$('.scene .node-missing'), $$('.chat-node button').map(b => b.disabled)]);
  p.app = { ...p.app, chats: { ...p.app.chats, node: true } };
  await p.act(async () => { await m.refreshAppState(); await wait(20); });

  // the last step
  await p.click(p.byText('Next'));
  ok('the last step', title() === 'Make something' && $$('.start-card').length === 3 && !!p.byText('Go to the start page'));
  await p.click(p.byText('New design', '.start-card'));
  ok('a closed dialog changes nothing', p.asked('newDesign').length === 1 && !!$('.intro') && p.app.settings.onboarded === undefined);
  p.answers.openDesign = () => ({ error: 'That file is not a design.' });
  await p.click(p.byText('Open a design', '.start-card'));
  await p.settle();
  ok('a problem is said beside the buttons', $('.intro-problem')?.textContent === 'That file is not a design.');
  const flown = [];
  w.Element.prototype.animate = function () { flown.push(this); return {}; };
  await p.click(p.byText('Go to the start page'));
  await p.until(() => !$('.intro'));
  ok('the end: remembered, and the start page flies together', p.app.settings.onboarded === true && flown.length === $$('[data-piece]').length && flown.length > 6, flown.length);
  await p.settle(700);
  ok('the canvas is gone, the first design has the focus', !$('.app-stage') && stage().phase === 'off' && !stage().running && active() === $('.frame-open'), active()?.className);

  // again, and out with Escape
  await p.act(async () => { m.openSettings(); await wait(); });
  await p.click(p.byText('Show the introduction again'));
  ok('again from the settings: from the film on', stage().phase === 'film' && !$('.app-settings'));
  await p.act(async () => { w.document.body.dispatchEvent(new w.MouseEvent('pointerdown', { bubbles: true, cancelable: true })); await wait(60); });
  await p.until(() => $('.intro'));
  ok('a click skips the film too', !!$('.intro'));
  await p.key('Escape');
  await p.until(() => !$('.intro'));
  ok('Escape leaves the introduction', !$('.intro') && !!$('.start'));
  await p.settle(700);

  // a design arrives in the middle of it
  await p.act(async () => { m.useStage.setState({ replay: true }); await wait(40); });
  await p.act(async () => { p.say({ type: 'load', text: JSON.stringify({ version: '2.25', children: [] }), path: 'C:\\d\\a.spen', fileName: 'a.spen', baseUri: 'http://design.localhost/' }); await wait(60); });
  await p.settle(700);
  ok('a design ends the show at once', !!m.useStore.getState().doc && stage().phase === 'off' && !$('.app-stage') && !$('.intro') && !$('.film-skip'), [stage(), p.errors]);
  ok('nothing went wrong', p.errors.length === 0, p.errors);
}

if (part === 'calm') {
  const sheet = paper();
  const p = await openPage({ app: appState(), calm: true, ctx2d: sheet.ctx });
  const { $, m } = p;
  m.playFilm('dark');
  await p.mount();
  p.say({ type: 'start', state: p.app });
  await p.until(() => $('.intro'), 4000);
  ok('less movement: the title fades and gives way to the introduction', !!$('.intro'));
  await p.click(p.byText('Next'));
  await p.settle(60);
  await p.click($('.tile.dark'), { clientX: 5, clientY: 5 });
  await p.click($('.tile.light'), { clientX: 5, clientY: 5 });
  ok('no flood, no sparks', m.stageInfo().effects === 0 && p.app.settings.theme === 'light');
  let flown = 0;
  p.w.Element.prototype.animate = () => void flown++;
  await p.click(p.byText('Skip'));
  await p.until(() => !$('.intro'));
  ok('Skip: straight to the start page, nothing flies', p.app.settings.onboarded === true && flown === 0 && !!$('.start'));

  // no canvas at all: no show, but everything else
  p.ctx2d = null;
  await p.settle(700);
  p.calm = false;
  await p.act(async () => { m.useStage.setState({ replay: true }); await wait(60); });
  await p.until(() => $('.intro'));
  ok('without a canvas the introduction comes all the same', !!$('.intro'));
  await p.click(p.byText('Skip'));

  // the loading screen
  m.showLoading('Shop.spen');
  ok('the loading screen names the design', !$('#loading').hidden && $('#loading-note').textContent === 'Opening Shop.spen' && $('#loading').getAttribute('aria-label') === 'Opening Shop.spen');
  m.hideLoading();
  ok('it fades', $('#loading').className === 'done');
  await wait(260);
  ok('and is gone', $('#loading').hidden);
  m.loadingFailed('It did not start', 'Because.');
  ok('what went wrong, and Try again', $('#loading-note').textContent.includes('It did not start') && $('#loading-note button').textContent === 'Try again');
  ok('nothing went wrong', p.errors.length === 0, p.errors);
}

if (part === 'film') {
  const { fakePage, load } = await import('./bundle.mjs');
  const { installPath2D, makeCanvas } = await import('./canvas2d.mjs');
  fakePage();
  globalThis.fetch = async f => new Response(fs.readFileSync(f));
  const m = await load('skia/kit.ts', 'app/film.ts'), ck = await m.loadKit();
  installPath2D(ck);
  const font = fs.readFileSync(path.join(path.dirname(me), '..', 'node_modules/@fontsource/inter/files/inter-latin-800-normal.woff2'));
  const { FILM, HITS, SHOW } = m;

  ok('the title is 3.5 to 5 seconds long', m.FILM_LENGTH > 3.5 && m.FILM_LENGTH < 5, m.FILM_LENGTH);
  ok('pauses of 60 to 90 ms, during which the film stands still', HITS.every(([at, rest]) => rest >= 0.06 && rest <= 0.09 && m.filmTime(m.clockAt(at) + rest * 0.2) === at && Math.abs(m.filmTime(m.clockAt(at) + rest * 0.9) - at) < 1e-9));
  let before = -1, forward = true;
  for (let c = 0; c < 5; c += 0.01) { const t = m.filmTime(c); if (t < before) forward = false; before = t; }
  ok('the film never runs backwards, and ends', forward && m.filmTime(m.FILM_LENGTH) >= FILM.end - 1e-9);
  const top = Math.max(...Array.from({ length: 100 }, (_, i) => m.spring(i / 100)));
  ok('springs go a little too far and come to rest', top > 1.05 && top < 1.2 && Math.abs(m.spring(1.5) - 1) < 0.01, top);
  ok('the spring for CSS starts at 0 and ends at 1', /^linear\(0, .*, 1\)$/.test(m.SPRING) && !m.SPRING.includes('NaN'));
  ok('dots stay 18 to 36 px apart at any zoom', [0.05, 0.3, 1, 1.7, 9, 60].every(k => m.dotStep(k) >= 18 && m.dotStep(k) <= 36));

  const W = 480, H = 300;
  const light = px => { let s = 0; for (let i = 0; i < px.length; i += 4) s += 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]; return s / (px.length / 4) / 255; };
  const picture = (draw, w = W, h = H) => { const k = makeCanvas(ck, w, h, font); draw(k.ctx); return k.pixels(); };
  const film = (t, theme) => picture(x => m.drawFilm(x, W, H, t, theme));
  const diff = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]); return s / a.length / 255; };
  for (const theme of ['dark', 'light']) {
    const seen = [];
    for (let t = 0; t <= FILM.end + 1e-6; t += 1 / 30) seen.push(light(film(t, theme)));
    const low = Math.min(...seen), high = Math.max(...seen), jump = Math.max(...seen.slice(1).map((v, i) => Math.abs(v - seen[i])));
    ok(`${theme}: no moment flashes (whole window between ${low.toFixed(2)} and ${high.toFixed(2)}, at most ${jump.toFixed(3)} from one frame to the next)`, high - low < 0.3 && jump < 0.05, seen.map((v, i) => [(i / 30).toFixed(2), +v.toFixed(3)]).filter((_, i) => Math.abs(seen[i] - seen[i - 1]) > 0.02).join(' '));
  }
  ok('the same moment gives the same picture', diff(film(2.6, 'dark'), film(2.6, 'dark')) === 0);
  const beats = [0.1, 0.8, 1.4, 1.9, 2.2, 2.5, 3.2, 3.9];
  ok('something happens in every part of it', beats.slice(1).every((t, i) => diff(film(t, 'dark'), film(beats[i], 'dark')) > 0.0015), beats.slice(1).map((t, i) => +diff(film(t, 'dark'), film(beats[i], 'dark')).toFixed(4)));
  const base = { t: 0, theme: 'dark', at: 0, speed: 0, px: 0, py: 0, effects: [], links: [], view: { x: 0, y: 0, k: 1 } };
  const scene = s => picture(x => m.drawStage(x, W, H, { ...base, ...s }));
  ok('its last picture is the empty stage: no cut', diff(film(FILM.end, 'dark'), scene({})) < 0.012, diff(film(FILM.end, 'dark'), scene({})));
  const flood = age => scene({ t: age, theme: 'light', effects: [{ kind: 'flood', born: 0, x: 100, y: 100, from: 'dark' }] });
  ok('the flood begins in the old theme and ends in the new one', diff(flood(0.001), scene({})) < 0.01 && diff(flood(SHOW.flood - 0.001), scene({ theme: 'light' })) < 0.01 && light(flood(0.3)) > light(scene({})));
  ok('a window as small as the app allows works', light(picture(x => m.drawFilm(x, 640, 480, 2.8, 'dark'), 640, 480)) > 0.02);
  const t0 = performance.now(), n = { ops: 0 };
  const count = new Proxy({}, { get: (o, k) => (k in o ? o[k] : k === 'measureText' ? () => ({ width: 10 }) : /Gradient/.test(String(k)) ? () => ({ addColorStop() {} }) : () => void n.ops++), set: (o, k, v) => ((o[k] = v), true) });
  for (let i = 0; i < 260; i++) m.drawFilm(count, 1920, 1080, (i / 260) * FILM.end, 'dark');
  const ms = (performance.now() - t0) / 260;
  ok(`cheap to work out: ${ms.toFixed(2)} ms and ${Math.round(n.ops / 260)} drawing calls a frame at 1920 × 1080`, ms < 4 && n.ops / 260 < 12000);
}
done();
