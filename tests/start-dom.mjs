// The app's own screens: start page, introduction, settings, loading screen and the film (src/app), in a
// simulated page (jsdom) with Rust played by the script. No browser and no app is started. Each part has a page of its own.
// Usage: node start-dom.mjs [start | projects | updates | first | calm | sound | sums]
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { checker } from './bundle.mjs';
import { appState, fakeAudio, fakeGl, openPage, recent, wait } from './apppage.mjs';

const part = process.argv[2], me = fileURLToPath(import.meta.url);
if (!part) {
  // Side by side, each part's lines together.
  const run = part => new Promise(end => { let said = ''; const c = spawn(process.execPath, [me, part]); for (const o of [c.stdout, c.stderr]) o.on('data', d => (said += d)); c.on('close', code => (process.stdout.write(`${part}\n${said}`), end(code))); });
  const all = await Promise.all(['start', 'projects', 'updates', 'first', 'calm', 'sound', 'sums'].map(run));
  process.exit(all.some(Boolean) ? 1 : 0);
}
const { ok, same, done } = checker();
const active = () => document.activeElement;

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
  ok('name without ending, .pen is said, folder, when', $$('.frame-name')[0].textContent === 'shop' && $$('.frame-name')[1].textContent === 'old.pen' && $('.frame-dir').textContent === '…\\Designs\\Harbour' && $$('.frame-when')[0].textContent === '30 min ago' && ($$('.frame-when')[1].textContent === 'Yesterday') === (new Date(Date.now() - 30 * 3.6e6).getDate() === new Date(Date.now() - 24 * 3.6e6).getDate()), $$('.frame-when').slice(0, 2).map(x => x.textContent));

  // pictures
  ok('no picture is asked for before its card is near', p.asked('recentPicture').length === 0 && watched.length === 9, watched.length);
  let running = 0, most = 0;
  p.answers.recentPicture = async a => { most = Math.max(most, ++running); await wait(10); running--; return a.path.endsWith('shop.spen') ? 'data:image/png;base64,AAAA' : null; };
  await p.act(async () => { watched.slice(0, 4).forEach(x => x.see()); await wait(100); });
  ok('then one after the other', p.asked('recentPicture').length === 4 && most === 1, [p.asked('recentPicture').length, most]);
  ok('the picture is shown, without one the mark', $$('.frame-picture')[0].querySelector('img')?.src.startsWith('data:') && !!$$('.frame-picture')[1].querySelector('.app-mark'));

  // the shapes
  const places = () => $$('.frame').map(f => ['left', 'top', 'width', 'height'].map(k => parseFloat(f.style[k])));
  const before = places();
  const img = $$('.frame-picture img')[0];
  Object.defineProperty(img, 'naturalWidth', { value: 600 }), Object.defineProperty(img, 'naturalHeight', { value: 600 });
  await p.act(async () => { img.dispatchEvent(new w.Event('load')); await wait(); });
  ok('a design lies there in its own shape, once its picture is known', Math.abs(places()[0][2] / (places()[0][3] - 26) - 1) < 0.01 && before[0][2] / (before[0][3] - 26) > 1.5, [before[0], places()[0]]);
  ok('and it is remembered', JSON.parse(w.localStorage.getItem('pen.shapes'))['C:\\Designs\\Harbour\\shop.spen'] === 1);
  const at = places();
  ok('none lies on another', at.every((a, i) => at.every((b, j) => i === j || a[0] + a[2] <= b[0] + 1 || b[0] + b[2] <= a[0] + 1 || a[1] + a[3] <= b[1] + 1 || b[1] + b[3] <= a[1] + 1)), at);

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
  await p.key('k', { ctrlKey: true });
  ok('Ctrl K goes to the search', active() === $('.start-find input'));
  const find = $('.start-find input');
  await p.type(find, 'old quests');
  ok('search looks at names and folders', same($$('.frame-name').map(x => x.textContent), ['old.pen']));
  await p.type(find, 'zzz');
  ok('nothing found is said, with a way back', $('.start-none')?.textContent.includes('Nothing matches “zzz”'));
  find.focus();
  await p.key('Escape');
  ok('Escape empties the search', find.value === '' && $$('.frame').length === 9);
  await p.type(find, 'screen-3');
  await p.key('Enter');
  ok('Enter in the search opens the first', p.asked('openDesign').pop()?.path.endsWith('screen-3.spen'));
  await p.type(find, '');

  // opening
  p.answers.openDesign = async () => { await wait(560); return { ok: true }; };
  const opening = p.click($$('.frame-open')[0]);
  await wait(200);
  ok('it goes into the design first: no loading screen for a quick one', !m.useLoading.getState().opening);
  await wait(300);
  ok('a design that takes a moment: its name on the loading screen', m.useLoading.getState().opening === 'shop.spen');
  await opening;
  await p.settle(100);
  p.answers.openDesign = a => (a.path ? { error: 'The file is not there any more.' } : { cancelled: true });
  await p.click($$('.frame-open')[1]);
  await p.settle(200);
  ok('one that cannot be opened: why, and no loading screen', $('[role=alert]')?.textContent.includes('old.pen was not opened. The file is not there any more.') && !m.useLoading.getState().opening, $('[role=alert]')?.textContent);

  // new
  ok('something new is a project', !!p.byText('New project') && !p.byText('New design'));
  await p.click(p.byText('Open the example'));
  const ex = p.asked('newDesign').pop();
  ok('the example goes where the user says, and needs no other file', ex.name === 'Tackle shop' && JSON.parse(ex.text).children.length > 2 && !/"url":\s*"(?!data:)/.test(ex.text));
  await p.click(p.byText('Open a design…'));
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
  // the looks of a theme
  const look = name => $$('.look-pick').find(b => b.textContent === name), chosen = () => $$('.look-pick[aria-pressed=true]').map(b => b.textContent).join();
  const page = () => [w.document.documentElement.className, w.document.documentElement.dataset.look].join();
  ok('dark and light looks to choose from, one is chosen', $$('.look-pick').length === 12 && chosen() === 'Daylight' && page() === 'light,daylight', [chosen(), page()]);
  await p.click(look('Cream'));
  await p.settle();
  const said = p.asked('setSetting').pop();
  ok('a look: at once, and kept, also for the next start', page() === 'light,cream' && chosen() === 'Cream' && said.key === 'looks' && same(said.value, { light: 'cream' }) && w.localStorage.getItem('pen.looks') === '{"light":"cream"}', [page(), chosen(), said]);
  await p.click(look('Midnight'));
  await p.settle();
  ok('a dark one brings the dark theme with it', page() === 'dark,midnight' && chosen() === 'Midnight' && same(p.app.settings.looks, { light: 'cream', dark: 'midnight' }) && p.app.settings.theme === 'dark', [page(), p.app.settings]);
  await p.click(p.byText('Light'));
  await p.settle();
  ok('each theme remembers its own', page() === 'light,cream');
  await p.click(p.byText('Like the system'));
  await p.settle();
  ok('like the system: one of each', chosen() === 'Midnight,Cream' && page() === 'dark,midnight', [chosen(), page()]);
  await p.click(look('Rose'));
  await p.settle();
  ok('and choosing one leaves it with the system', chosen() === 'Midnight,Rose' && page() === 'dark,midnight' && p.app.settings.theme === 'system');
  await p.click(p.byText('Light'));
  await p.settle();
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
  ok('nothing yet: what to do, and the example', $('.first')?.textContent.includes('Your first project') && $$('.first-screen').length === 1 && !!$('.first-example img') && !$('.start-find input') && !!$('.start-find [aria-label=Settings]'));
  await p.click($('.first-screen'));
  ok('it asks for the first project', !!$('.project-form'));
  await p.key('Escape');
  await p.click($('.first-example'));
  ok('and the example', p.asked('newDesign').pop().name === 'Tackle shop');
  ok('nothing was fetched and nothing went wrong', p.fetched.length === 0 && p.errors.length === 0, [p.fetched, p.errors]);
}

if (part === 'projects') {
  const base = 'C:\\Users\\Kim\\Documents\\Superpencil', dir = `${base}\\Pier`;
  const inside = [recent('shop.spen', 1, { dir }), recent('boat.spen', 9, { dir })].map(r => ({ ...r, path: `${dir}\\${r.name}` }));
  const pier = { path: dir, name: 'Pier menus', game: 'Deep Water', description: 'Wood and rope.', t: Date.now() - 3.6e6, exists: true, count: 2, newest: inside[0] };
  const gone = { path: 'D:\\Old', name: 'Old', game: '', description: '', t: 5, exists: false, count: 0, newest: null };
  const p = await openPage({ app: appState({ settings: { onboarded: true }, projects: [pier, gone], recents: [recent('loose.spen', 3), inside[0]] }), agent: 'Windows NT' });
  const { $, $$, w, m } = p;
  p.answers.openProject = a => (a.path ? { ...pier, designs: inside } : { cancelled: true });
  p.answers.project = a => (a.path === dir ? { ...pier, designs: inside } : { ...a, designs: [] });
  p.answers.saveProject = p.answers.revealProject = p.answers.forgetProject = () => true;
  m.installFrame();
  await p.mount();
  p.say({ type: 'start', state: p.app });
  await p.until(() => $('.start'));
  await p.settle(40);
  const title = () => $('.start-title h2').textContent;
  ok('projects first, then recent designs', title() === 'Projects' && $$('.project').length === 2 && $('.start-part')?.textContent === 'Recent designs' && $$('.frame').length === 2);
  ok('a card says what it is', /Pier menusDeep Water2 designs · /.test($('.project').textContent), $('.project').textContent);
  ok('the last one is chosen', active() === $('.project-open'));
  ok('a folder that is gone cannot be opened, only taken off', $('.project.missing').textContent.includes('Moved or deleted') && !$('.project.missing .frame-open'));
  await p.click($('.project.missing .frame-forget'));
  ok('off the list', p.asked('forgetProject').pop().path === 'D:\\Old' && $$('.project').length === 1);
  ok('the window is moved from behind the controls', $('.start > .win-strip').hasAttribute('data-tauri-drag-region') && w.getComputedStyle($('.win-strip')).position === 'absolute');

  await p.click($('.project-open'));
  await p.settle(40);
  ok('a project: its name, game, description, and its own designs', title() === 'Pier menus' && $('.start-title').textContent.includes('Deep Water') && $('.project-about p').textContent === 'Wood and rope.' && same($$('.frame-name').map(x => x.textContent), ['shop', 'boat']) && !$('.project'), $$('.frame-name').map(x => x.textContent));
  ok('a design cannot be taken off here: it is a file', !$('.frame-forget'));
  await p.click(p.byText('New design'));
  ok('New design: offered in the project', p.asked('newDesign').pop().dir === dir && p.asked('newDesign').pop().name === 'Untitled');
  await p.click(p.byText('Phone'));
  const phone = p.asked('newDesign').pop(), doc = JSON.parse(phone.text);
  ok('a screen: one frame of that size, in the project', phone.dir === dir && phone.name === 'Phone screen' && doc.children.length === 1 && doc.children[0].width === 874 && doc.children[0].robloxDevice === 'iphone-16-pro');
  await p.click(p.byText('Show the folder'));
  ok('its folder', p.asked('revealProject').pop().path === dir);

  // what it says
  await p.click(p.byText('Edit details'));
  const field = i => $$('.project-form :is(input, textarea)')[i];
  ok('its details to change', field(0).value === 'Pier menus' && field(1).value === 'Deep Water' && field(2).value === 'Wood and rope.' && active() === field(0) && !p.byText('Change', '.project-form button'));
  await p.type(field(1), 'Deep Water 2');
  p.answers.saveProject = () => ({ error: 'The disk is full.' });
  const submit = () => p.act(async () => { $('.project-form').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true })); await wait(40); });
  await submit();
  ok('not saved: why, and nothing is lost', $('.project-form [role=alert]')?.textContent === 'The disk is full.' && field(1).value === 'Deep Water 2');
  p.answers.saveProject = () => true;
  await submit();
  ok('saved', !$('.project-form') && p.asked('saveProject').pop().game === 'Deep Water 2' && $('.start-title').textContent.includes('Deep Water 2'));
  await p.key('Escape', {}, w.document.body);
  ok('Escape: all projects', title() === 'Projects' && $$('.project').length === 1);

  // a new one
  await p.act(async () => { w.dispatchEvent(new w.Event('pen-new')); await wait(20); });
  ok('Ctrl+N: a new project, and where it goes', $('.project-form')?.getAttribute('aria-label') === 'New project' && $('.project-place span').textContent === base && p.byText('Create project').disabled);
  p.answers.pickFolder = () => ({ path: 'E:\\Games' });
  await p.click(p.byText('Change'));
  await p.settle();
  ok('another place', $('.project-place span').textContent === 'E:\\Games' && p.asked('pickFolder').pop().at === base);
  p.answers.newProject = a => ({ path: `${a.at}\\${a.name}`, name: a.name, game: a.game, description: a.description, t: 0, exists: true, count: 0, newest: null, designs: [] });
  await p.type(field(0), ' Trading ');
  await p.type(field(2), 'Two sides.');
  await submit();
  const made = p.asked('newProject').pop();
  ok('it is made and opens, with screens to start on', made.name === 'Trading' && made.at === 'E:\\Games' && made.description === 'Two sides.' && title() === 'Trading' && $$('.first-screen').length === 3);
  await p.click($('.first-screen.tablet'));
  ok('an empty screen: a design with it, in there', p.asked('newDesign').pop().dir === 'E:\\Games\\Trading' && JSON.parse(p.asked('newDesign').pop().text).children[0].robloxDevice === 'ipad-10');
  await p.click(p.byText('All projects'));
  ok('and it is in the list', same($$('.project b').map(x => x.textContent), ['Trading', 'Pier menus']));
  await p.type($('.start-find input'), 'deep');
  ok('search finds the game too', same($$('.project b').map(x => x.textContent), ['Pier menus']) && !$('.start-none'));
  await p.type($('.start-find input'), '');

  // which project a design is in
  ok('a design knows its project', m.projectOf(inside[0].path)?.name === 'Pier menus' && m.projectOf('c:/users/kim/documents/superpencil/pier/a/b.spen')?.name === 'Pier menus' && !m.projectOf(`${dir} 2\\x.spen`) && !m.projectOf(undefined));
  p.answers.project = () => ({ error: `${dir} is not there any more.` });
  await p.act(async () => { w.localStorage.setItem('pen.showProject', JSON.stringify({ project: dir, t: Date.now() })); w.dispatchEvent(new w.StorageEvent('storage', { key: 'pen.showProject', newValue: 'x' })); await wait(); });
  await p.settle(40);
  ok('asked for by another window, but gone: said, and back to all', $('[role=alert]')?.textContent.includes('not there any more') && title() === 'Projects' && !w.localStorage.getItem('pen.showProject'));
  ok('nothing went wrong', p.fetched.length === 0 && p.errors.length === 0, [p.fetched, p.errors]);
}

if (part === 'updates') {
  const at = 'https://github.com/v71-hst/Superpencil/releases/';
  const release = (tag, files, o = {}) => ({ tag_name: tag, draft: false, prerelease: false, html_url: `${at}tag/${tag}`, assets: files.map(name => ({ name, browser_download_url: `${at}download/${tag}/${name}` })), ...o });
  const all = v => [`Superpencil_${v}_x64-setup.exe`, `Superpencil_${v}_aarch64.dmg`, `Superpencil_${v}_x64.dmg`, `Superpencil_${v}_amd64.AppImage`, `Superpencil_${v}_amd64.deb`];
  const list = [release('v3.0.2', all('3.0.2')), release('app-v3.10.0', all('3.10.0')), release('v3.9.0', all('3.9.0')), release('v3.11.0', ['superpen.vsix', 'Superpencil_3.11.0_mine_setup.exe']), release('v4.0.0', all('4.0.0'), { prerelease: true }), release('v5.0.0-beta', all('5.0.0'))];
  const p = await openPage({ app: appState({ settings: { onboarded: true } }) });
  const { $, w, m } = p;
  let answer = () => new Response(JSON.stringify(list));
  p.releases = () => answer();
  const card = () => $('.update-card'), stored = () => JSON.parse(w.localStorage.getItem('pen.update') ?? 'null');

  const me = { version: '3.0.0', platform: 'windows', arch: 'x86_64' };
  ok('the highest version counts, as numbers, if it has an installer for this computer', m.newest(list, me)?.version === '3.10.0' && m.newest(list, me).file === `${at}download/app-v3.10.0/Superpencil_3.10.0_x64-setup.exe`, m.newest(list, me));
  ok('each computer its own file', same([['macos', 'aarch64'], ['macos', 'x86_64'], ['linux', 'x86_64']].map(([platform, arch]) => m.newest(list, { ...me, platform, arch }).file.split('_').slice(2).join('_')), ['aarch64.dmg', 'x64.dmg', 'amd64.AppImage']));
  ok('nothing newer, nothing said', m.newest(list, { ...me, version: '3.10.0' }) === null && m.newest([], me) === null && m.newest({ message: 'rate limit' }, me) === null);
  ok('only files of our own releases', m.newest([{ ...list[0], assets: [{ name: 'a_x64-setup.exe', browser_download_url: 'https://elsewhere.example/a_x64-setup.exe' }] }], me) === null);

  await p.mount();
  p.say({ type: 'start', state: p.app });
  await p.until(() => $('.start'));
  ok('the start comes first', !card() && p.asks.length === 0);
  await p.until(() => card(), 12_000);
  ok('then it says so, once asked', card().textContent.includes('Superpencil 3.10.0 is out') && card().textContent.includes('You have 3.0.0') && p.asks.length === 1 && stored().update.version === '3.10.0');
  await p.click(p.byText('What’s new'));
  ok('what is new opens in the browser', p.asked('openExternal').pop().url === `${at}tag/app-v3.10.0` && !!card());
  await p.click(p.byText('Not now'));
  ok('Not now: it is gone, and nothing was downloaded', !card() && !p.asked('openExternal').some(x => /download/.test(x.url)));
  const again = (o, s = {}) => p.act(async () => { w.localStorage.setItem('pen.update', JSON.stringify({ ...stored(), ...o })); w.dispatchEvent(new w.StorageEvent('storage', { key: 'pen.update' })); if (Object.keys(s).length) { p.app = { ...p.app, ...s }; await m.refreshAppState(); } await wait(20); });
  await again({ update: { ...stored().update, version: '3.11.0' } });
  ok('something newer still is said', card()?.textContent.includes('3.11.0'));
  await again({ update: { ...stored().update, version: '3.10.0' }, quiet: { version: '3.10.0', until: Date.now() - 1 } });
  ok('after a while again', !!card());
  await p.click(p.byText('Download'));
  ok('a computer it cannot install on: the installer, in the browser', p.asked('openExternal').pop().url === `${at}download/app-v3.10.0/Superpencil_3.10.0_x64-setup.exe` && p.asked('update').length === 0);

  // the app does it
  await again({}, { updatesItself: true });
  let end;
  p.answers.update = () => new Promise(yes => (end = yes));
  const bar = () => $('.update-card [role=progressbar]')?.getAttribute('aria-valuenow');
  ok('it says what will happen', card().textContent.includes('The app restarts, and your designs open again.') && !p.byText('Download'));
  await p.click(p.byText('Update now'));
  ok('Update now: that version, and how far it is', p.asked('update').pop().version === '3.10.0' && bar() === '0' && card().textContent.includes('Updating to 3.10.0') && !card().querySelector('button'));
  await p.act(async () => { p.say({ type: 'updating', step: { done: 0.42 } }); await wait(20); });
  ok('the download moves', bar() === '42' && card().textContent.includes('Downloading… 42%'));
  await p.act(async () => { p.say({ type: 'updating', step: { done: 1 } }); await wait(20); });
  ok('then it says that the app closes', card().textContent.includes('closes for a moment and opens again'));
  await p.act(async () => { p.say({ type: 'updating', step: null }); end({ cancelled: true }); await wait(30); });
  ok('a design was kept open: nothing is forced, and it can be pressed again', !!p.byText('Update now') && !bar());
  p.answers.update = () => ({ error: 'GitHub cannot be reached. Is this computer offline?' });
  await p.click(p.byText('Update now'));
  await p.settle();
  ok('it did not work: why, again, or by hand', card().textContent.includes('The update did not work') && card().textContent.includes('Is this computer offline?') && !!p.byText('Try again') && !!p.byText('Download it yourself'), card().textContent);
  p.answers.update = () => ({ ok: true });
  await p.click(p.byText('Try again'));
  await p.settle();
  ok('it worked: on its way until the app is closed', bar() !== undefined && !card().textContent.includes('offline'));
  await p.act(async () => { p.say({ type: 'updating', step: null }); await wait(20); });
  await again({}, { version: '3.10.0' });
  ok('and not any more once it is installed', !card());
  await again({}, { version: '3.0.0' });

  await p.act(async () => { m.openSettings(); await wait(20); });
  const box = $('.app-settings');
  ok('the settings have it too', box.textContent.includes('Superpencil 3.10.0 is out') && !!p.byText('Update now', '.app-settings button') && box.textContent.includes('The app restarts'));
  const row = [...box.querySelectorAll('.check-row')].find(x => x.textContent.includes('new version'));
  await p.click(row.matches('[role=checkbox]') ? row : row.querySelector('input, [role=checkbox]') ?? row);
  await p.settle();
  ok('it can be turned off', p.asked('setSetting').pop().key === 'updates' && p.asked('setSetting').pop().value === false && !card());
  await again({ update: null });
  answer = () => { throw new Error('offline'); };
  await p.click(p.byText('Check now'));
  await p.settle();
  ok('GitHub not reached: said when asked', box.textContent.includes('GitHub could not be reached'));
  answer = () => new Response(JSON.stringify([release('v3.0.0', all('3.0.0'))]));
  await p.click(p.byText('Check now'));
  await p.settle();
  ok('nothing newer', box.textContent.includes('You have the newest version.'));
  const asks = p.asks.length;
  p.answers.ownUpdate = () => ({ version: '3.2.0' });
  await again({}, { own: true });
  await p.click(p.byText('Check now'));
  await p.settle();
  ok('the owner\'s copy asks its folder, not GitHub, and updates the same way', p.asks.length === asks && box.textContent.includes('Superpencil 3.2.0 is out') && !!p.byText('Update now', '.app-settings button'), box.textContent);
  ok('nothing went wrong', p.fetched.length === 0 && p.errors.length === 0, [p.fetched, p.errors]);
}

if (part === 'first') {
  const gl = fakeGl();
  const p = await openPage({ app: appState({ recents: [recent('a.spen', 1)] }), gl });
  const { $, $$, w, m } = p;
  const stage = () => m.stageInfo(), drawn = () => gl.drawn[gl.drawn.length - 1] ?? {};
  // main.tsx starts the film before the editor is there.
  m.playFilm();
  await p.mount();
  await p.settle(150);
  ok('the film plays before the editor is ready', stage().phase === 'film' && stage().clock > 0.05 && drawn().at > 0.05 && !$('.intro'), stage());
  ok('its name and its button are real ones', $('.film-name').getAttribute('aria-label') === 'Superpencil' && $('.film-start').textContent === 'Start' && active() === $('.film-start'));
  await p.key('Shift');
  ok('Shift alone skips nothing', stage().clock < 2);
  const e = await p.key('a');
  ok('any other key goes to the end, and does nothing else', stage().clock === 5 && stage().phase === 'film' && e.defaultPrevented);
  await p.settle(60);
  ok('there it waits, name and word to be read', stage().phase === 'film' && $('.film-name span').style.transform === 'translateY(0%)' && $('.film-start span').style.opacity === '1' && drawn().at === 5, [$('.film-name span').style.transform, $('.film-start span').style.opacity, drawn()]);
  await p.click($('.film-start'));
  ok('Start before the editor is there: it says so and waits', stage().phase === 'film' && $('.film-start').textContent === 'One moment…' && !$('.intro'));
  p.say({ type: 'start', state: p.app });
  await p.until(() => $('.intro'));
  ok('then the first step comes by itself', stage().phase === 'stage' && !!$('.start') && w.localStorage.getItem('pen.intro') === '1');
  const title = () => $('.step:not(.gone) h1').textContent, count = () => $('.intro-count').textContent;
  ok('first step, its title has the focus', title() === 'Dark or light' && count() === '1 of 3' && active().tagName === 'H1');

  // dark or light
  await p.until(() => stage().split > 0.49, 3000);
  ok('the paint runs in and stops half way', stage().split > 0.49 && stage().split <= 0.5 && $('.room.light').style.clipPath.startsWith('path("M'), [stage(), $('.room.light').style.clipPath?.slice(0, 40)]);
  await p.until(() => !$('.film-name'));
  ok('what is left of the film is gone', !$('.film') && !!$('.app-stage'));
  await p.pointer(w.document.body, 'pointermove', 640, 300);
  await p.settle(120);
  ok('the edge leans towards the pointer', gl.drawn.some(d => d.split && Math.abs(d.lean[0]) > 0.5));
  await p.click(p.byText('Light', '.pill button'));
  ok('Light: the setting is set, the words in the corners follow', w.document.documentElement.className === 'light' && p.app.settings.theme === 'light' && p.byText('Light', '.pill button').getAttribute('aria-pressed') === 'true' && $('.intro').dataset.paint === 'light');
  await p.until(() => stage().split === 1);
  ok('and the paint runs over all of it', stage().split === 1);
  await p.settle(100);
  ok('then it rests', !stage().running, stage());
  await p.click(p.byText('Like Windows'));
  await p.until(() => stage().split === 0);
  ok('Like Windows: what the system says', p.app.settings.theme === 'system' && w.document.documentElement.className === 'dark' && stage().split === 0);

  // sound
  const sound = () => $('.intro-top .icon-btn');
  await p.click(sound());
  ok('sound off is kept', p.app.settings.sound === false && sound().getAttribute('aria-label') === 'Turn sound on');

  // chats
  $('.step:not(.gone) h1').focus();
  await p.key('Enter');
  ok('Enter: the next step; the one before leaves', title() === 'Let yourAI chat in' && count() === '2 of 3' && !!$('.step.gone[inert]'), title());
  await p.until(() => !$('.step.gone'));
  ok('then it is gone', $$('.step').length === 1 && !$('.room'));
  const row = name => $$('.chat-row').find(r => r.querySelector('b').textContent === name);
  ok('chats, as they are', $$('.chat-row').length === 4 && $$('.chat-row button').length === 2 && row('Codex').textContent.includes('Not on this computer') && row('T3 Code').textContent.includes('Needs Claude Code or Codex') && stage().covers.every(c => c === 0));
  p.answers.connect = async () => { await wait(300); return { error: 'Its settings file could not be read. Nothing was changed.' }; };
  const trying = p.click(row('Claude Code').querySelector('button'));
  await wait(200);
  ok('while it connects, the paint reaches for it', row('Claude Code').textContent.includes('Connecting…') && stage().arms[0] > 0.05 && stage().covers[0] === 0, stage().arms);
  await trying;
  await p.until(() => stage().arms[0] === 0);
  ok('it fails: the paint goes back, the row says why', stage().arms[0] === 0 && row('Claude Code').querySelector('[role=alert]').textContent.includes('Nothing was changed') && !$('.chat-row.painted'));
  p.answers.connect = () => { p.app = { ...p.app, chats: { ...p.app.chats, claudeCode: 'connected' } }; return { message: 'Start a new session.' }; };
  await p.click(row('Claude Code').querySelector('button'));
  await p.until(() => $$('.chat-row.painted').length === 2, 4000);
  ok('connected: covered, and T3 Code through it', row('Claude Code').className.includes('painted') && row('T3 Code').textContent.includes('Works through Claude Code') && row('T3 Code').className.includes('painted') && row('Claude Code').textContent.includes('Start a new session.'));
  await p.until(() => stage().covers[1] === 1);
  ok('the second by paint running down from the first', stage().arms[1] === 0 && drawn().drip[3] === 1, [stage().arms, drawn().drip]);
  p.app = { ...p.app, chats: { ...p.app.chats, node: false } };
  await p.act(async () => { await m.refreshAppState(); await wait(20); });
  await p.until(() => stage().covers.every(c => c === 0));
  ok('Node.js missing: said here too, nothing pretends to work', !!$('.step .node-missing') && stage().covers.every(c => c === 0) && !$('.chat-row button') && !$('.chat-row.painted') && row('Claude Code').textContent.includes('Needs Node.js'));
  p.app = { ...p.app, chats: { ...p.app.chats, node: true } };
  await p.act(async () => { await m.refreshAppState(); await wait(20); });

  // the canvas
  await p.click(p.byText('Next'));
  await p.until(() => !$('.step.gone'));
  const full = () => $$('.key').map(k => k.className.includes('painted')), world = () => $('.play-world').style.transform;
  ok('the last step: two keys to try', title() === 'Grab thecanvas' && $$('.key').length === 2 && same(full(), [false, false]) && $$('.key')[1].textContent === 'Ctrl' && !!p.byText('Start designing'));
  // The words slide in from 26 px below: the paint goes where they will be, not where they are.
  $$('.key').forEach((k, i) => {
    for (const [name, value] of Object.entries({ offsetParent: null, offsetLeft: 80, offsetTop: 500 + i * 130, offsetWidth: 300, offsetHeight: 90 })) Object.defineProperty(k, name, { value, configurable: true });
    k.getBoundingClientRect = () => new w.DOMRect(80, 526 + i * 130, 300, 90);
  });
  await p.act(async () => { w.dispatchEvent(new w.Event('resize')); await wait(60); });
  const unit = Math.min(innerWidth / 1600, innerHeight / 1000);
  ok('the paint of the keys lies under their words', same([...(drawn().key ?? [])].flat(2).map(v => Math.round(v * unit)), [230, 545, 150, 45, 230, 675, 150, 45]), drawn().key);
  await p.pointer($('.intro'), 'pointerdown', 100, 100);
  await p.pointer(w, 'pointermove', 200, 100);
  await p.pointer(w, 'pointerup', 200, 100);
  ok('dragging alone moves nothing: Space shakes its head', !world().includes('100px') && !!$('.key .again'), world());
  const space = type => p.act(async () => { w.document.body.dispatchEvent(new w.KeyboardEvent(type, { code: 'Space', key: ' ', bubbles: true, cancelable: true })); await wait(5); });
  await space('keydown');
  ok('Space: a hand', $('.intro').className.includes('grab'));
  await p.pointer($('.intro'), 'pointerdown', 100, 100);
  await p.pointer(w, 'pointermove', 300, 160);
  ok('it moves with the pointer, and the key fills', world().startsWith('translate(200px, 60px)') && stage().fills.length === 2 && !full()[0], world());
  await p.pointer(w, 'pointermove', 20, 160);
  await p.pointer(w, 'pointerup', 20, 160);
  await space('keyup');
  ok('after a while it is full', full()[0] && !$('.intro').className.includes('grab'));
  const wheel = o => p.act(async () => { $('.intro').dispatchEvent(Object.assign(new w.WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 100, clientX: 10, clientY: 10, ...o }))); await wait(60); });
  await wheel({});
  ok('the wheel alone moves, as on the real canvas', !full()[1] && stage().fills[1] === 0);
  for (let i = 0; i < 12 && !full()[1]; i++) await wheel({ ctrlKey: true, deltaY: -100 });
  ok('Ctrl and the wheel zoom, and its key fills', full()[1] && /scale\([1-9]\.\d/.test(world()), world());
  await p.act(async () => { m.setZoomSettings({ wheelZooms: true }); await wait(); });
  ok('for those whose wheel zooms the key says so', $$('.key')[1].textContent === 'Wheel');
  await p.act(async () => { m.setZoomSettings({ wheelZooms: false }); await wait(); });
  await p.click(p.byText('Back'));
  ok('Back', title() === 'Let yourAI chat in');
  await p.click(p.byText('Next'));

  // the end
  const flown = [];
  w.Element.prototype.animate = function () { flown.push(this); return {}; };
  await p.click(p.byText('Start designing'));
  await p.until(() => !$('.intro'));
  ok('the end: remembered, and the start page puts itself together', p.app.settings.onboarded === true && flown.length === $$('[data-piece]').length && flown.length === 3, flown.length);
  await p.until(() => !$('.app-stage'), 6000);
  await p.settle(60);
  // Focus moves to the first design once the introduction has left (320 ms after Start designing), which can be after
  // the paint is gone: wait for it rather than for a fixed time.
  await p.until(() => active() === $('.frame-open'), 2000);
  ok('the paint is gone, the first design has the focus', !$('.app-stage') && stage().phase === 'off' && !stage().running && active() === $('.frame-open'), active()?.className);

  // the film alone
  await p.click(p.byText('Watch the intro'));
  ok('Watch the intro: the film from its beginning', stage().phase === 'film' && stage().clock < 1 && !$('.intro'));
  await p.act(async () => { w.document.body.dispatchEvent(new w.MouseEvent('pointerdown', { bubbles: true, cancelable: true })); await wait(40); });
  ok('a click goes to its end too', stage().clock === 5);
  await p.click($('.film-start'));
  await p.until(() => $('.intro'));
  ok('and the whole introduction comes after it', title() === 'Dark or light' && count() === '1 of 3');
  await p.click(p.byText('Skip'));
  await p.until(() => !$('.intro'));
  ok('then the start page again', !!$('.start') && stage().phase === 'off');
  await p.until(() => !$('.app-stage'));

  // all of it again, and out with Escape
  await p.act(async () => { m.openSettings(); await wait(); });
  await p.click(p.byText('Show the introduction again'));
  ok('again from the settings: from the film on', stage().phase === 'film' && !$('.app-settings'));
  await p.key('x');
  await p.click($('.film-start'));
  await p.until(() => $('.intro'));
  ok('with the steps after it', title() === 'Dark or light');
  await p.key('Escape');
  await p.until(() => !$('.intro'));
  ok('Escape leaves the introduction', !$('.intro') && !!$('.start'));
  await p.until(() => !$('.app-stage'));

  // a design arrives in the middle of it
  await p.act(async () => { m.useStage.setState({ replay: true }); await wait(40); });
  await p.act(async () => { p.say({ type: 'load', text: JSON.stringify({ version: '2.25', children: [] }), path: 'C:\\d\\a.spen', fileName: 'a.spen', baseUri: 'http://design.localhost/' }); await wait(60); });
  await p.settle(800);
  ok('a design ends the show at once', !!m.useStore.getState().doc && stage().phase === 'off' && !$('.app-stage') && !$('.intro') && !$('.film'), [stage(), p.errors]);
  ok('nothing went wrong', p.errors.length === 0, p.errors);
}

if (part === 'calm') {
  const p = await openPage({ app: appState(), calm: true, gl: fakeGl() });
  const { $, m } = p;
  m.playFilm();
  await p.mount();
  p.say({ type: 'start', state: p.app });
  await p.settle(60);
  ok('less movement: the film is its last picture', m.stageInfo().clock === 5 && $('.film-start span').style.opacity === '1' && !$('.intro'));
  await p.click($('.film-start'));
  await p.until(() => $('.intro'));
  await p.settle(60);
  ok('the paint is where it belongs at once', m.stageInfo().split === 0.5, m.stageInfo());
  await p.click(p.byText('Light', '.pill button'));
  ok('also when it is chosen', m.stageInfo().split === 1 && p.app.settings.theme === 'light');
  await p.settle(60);
  ok('and nothing goes on moving', !m.stageInfo().running);
  let flown = 0;
  p.w.Element.prototype.animate = () => void flown++;
  await p.click(p.byText('Skip'));
  await p.until(() => !$('.intro'));
  ok('Skip: straight to the start page, nothing flies', p.app.settings.onboarded === true && flown === 0 && !!$('.start'));

  // nothing to paint with: everything is there all the same
  p.gl = null;
  p.calm = false;
  await p.until(() => !$('.app-stage'));
  await p.act(async () => { m.useStage.setState({ replay: true }); await wait(60); });
  ok('without WebGL the film is a picture with a button', !!$('.film-back.flat') && m.stageInfo().clock === 5 && $('.film-start span').style.opacity === '1');
  await p.click($('.film-start'));
  await p.until(() => $('.intro.flat'));
  await p.until(() => m.stageInfo().split === 0.5);
  ok('the introduction comes too, dark and light half and half', !!$('.intro.flat') && $('.room.light').style.clipPath.startsWith('path("M'));
  await p.click(p.byText('Next'));
  await p.click(p.byText('Connect', '.chat-row button'));
  await p.until(() => $('.chat-row.painted'), 4000);
  ok('a connected chat is marked', !!$('.chat-row.painted'));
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

if (part === 'sound') {
  const audio = fakeAudio();
  let folder = {};
  const p = await openPage({ app: appState(), gl: fakeGl(), audio, agent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' });
  const { $, $$, w, m } = p, html = w.document.documentElement;
  p.answers.sounds = a => Object.fromEntries(Object.entries(folder).map(([n, text]) => [n, a.have[n] === text ? { stamp: text } : { stamp: text, data: Buffer.from(text).toString('base64') }]));
  const heard = () => audio.played.map(x => x.text), since = n => heard().slice(n);

  // the window's own buttons
  m.installFrame();
  m.installFrame();
  ok('three buttons, once, before there is anything else', same($$('.win-buttons button').map(b => b.title), ['Minimize', 'Maximize', 'Close']) && html.dataset.frame === 'own' && $('.win-edge').hasAttribute('data-tauri-drag-region'));
  ok('nothing but the thin edge lies over the page', same($$('body > [data-tauri-drag-region]:not(#loading)').map(e => [e.className, w.getComputedStyle(e).height]), [['win-edge', '10px']]));
  m.playFilm();
  await p.mount();
  ok('over the film they are light', html.dataset.over === 'dark');
  await p.until(() => m.stageInfo().clock > 0.1);
  await p.act(async () => { for (const el of [$('.win-minimize'), $('.film-front .win-strip')]) { el.dispatchEvent(new w.MouseEvent('pointerdown', { bubbles: true, cancelable: true })); el.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true })); } await wait(30); });
  ok('using them or moving the window does not end the film', m.stageInfo().clock < 4 && p.windowCalls.includes('minimize'), [m.stageInfo().clock, p.windowCalls]);
  p.maximized = true;
  w.dispatchEvent(new w.Event('resize'));
  await p.until(() => $('.win-maximize').title === 'Restore');
  ok('maximized: the button takes it back', $('.win-maximize').title === 'Restore' && html.hasAttribute('data-maximized'));

  // the film
  ok('the film is heard from its beginning, without a click', heard()[0] === 'pour', heard());
  await p.until(() => m.stageInfo().clock === 5, 9000);
  await p.settle(40);
  ok('every moment has its sound, in order', same(heard(), ['pour', 'splat', 'gather', 'name', 'drip', 'pop']), heard());
  p.say({ type: 'start', state: p.app });
  await p.settle(60);

  // other sounds, without a new app
  folder = { step: 'my step', start: 'broken' };
  const read = audio.Context.prototype.decodeAudioData;
  audio.Context.prototype.decodeAudioData = async function (d) { if (Buffer.from(d).toString() === 'broken') throw new Error('not a sound'); return read.call(this, d); };
  w.dispatchEvent(new w.Event('focus'));
  await p.until(() => m.swappedSounds().step);
  let n = audio.played.length;
  await p.click($('.film-start'));
  await p.until(() => $('.intro'));
  ok('a file that is no sound: the app\'s own', same(since(n), ['start']), since(n));
  ok('over the paint the buttons are dark', html.dataset.over === 'light');
  n = audio.played.length;
  const next = p.byText('Next');
  await p.act(async () => { next.dispatchEvent(new w.MouseEvent('pointerdown', { bubbles: true })); await wait(); });
  await p.click(next);
  await p.settle(30);
  ok('a button is heard going down, then the sound from the folder', same(since(n), ['tap', 'my step']) && audio.played.at(-1).pitch === 9 / 8, audio.played.slice(n));
  ok('then the buttons have the colour of the theme', html.dataset.over === undefined);
  folder = { step: 'better step' };
  w.dispatchEvent(new w.Event('focus'));
  await p.until(() => m.swappedSounds().step === 'better step');
  ok('what is there already is not sent again', same(p.asked('sounds').at(-1).have, { start: 'broken', step: 'my step' }));
  n = audio.played.length;
  await p.click(p.byText('Next'));
  await p.settle(30);
  ok('changed while the app is open: heard at once', since(n)[0] === 'better step', since(n));
  folder = {};
  w.dispatchEvent(new w.Event('focus'));
  await p.until(() => !m.swappedSounds().step);

  // the keys fill
  await p.until(() => !$('.step.gone'));
  n = audio.played.length;
  for (let i = 0; i < 14 && !$$('.key.painted').length; i++) await p.act(async () => { $('.intro').dispatchEvent(Object.assign(new w.Event('wheel', { bubbles: true, cancelable: true }), { deltaY: -40, deltaMode: 0, deltaX: 0, ctrlKey: true, clientX: 600, clientY: 300 })); await wait(110); });
  await p.settle(30);
  const fills = audio.played.slice(n).filter(x => x.text === 'fill');
  ok('each swallow is higher than the last, then it is full', fills.length > 1 && fills.every((x, i) => !i || x.pitch > fills[i - 1].pitch) && heard().at(-1) === 'full', audio.played.slice(n));

  // off and on
  await p.click($('.intro-top .icon-btn'));
  n = audio.played.length;
  await p.click(p.byText('Back'));
  await p.settle(20);
  ok('off is off', audio.played.length === n && audio.volume === 0);
  await p.click($('.intro-top .icon-btn'));
  await p.click(p.byText('Skip'));
  await p.settle(20);
  ok('on again: the end is heard', heard().at(-1) === 'release' && audio.made === 1 && audio.closed === 0);
  await p.until(() => audio.closed === 1, 6000);
  ok('once it has faded the sound card is let go', audio.closed === 1);

  // a sound that is ready too late begins where the picture is, or not at all
  audio.state = 'suspended';
  m.armSound();
  n = audio.played.length;
  m.play('pop');
  await wait(400);
  ok('a card that needs a click stays silent instead of catching up', audio.played.length === n);
  ok('nothing went wrong', p.errors.length === 0, p.errors);
}

if (part === 'sums') {
  const { fakePage, load } = await import('./bundle.mjs');
  fakePage();
  const { FILM, PAINT, SHADERS, clamp, ease, edgeAt, layRows, out, paintedPart } = await load('app/motion.ts', 'app/paint.ts');
  ok('the film is 5 seconds long, its moments in order', FILM.end === 5 && same([FILM.land, FILM.gather, FILM.name, FILM.drop, FILM.button, FILM.word], [FILM.land, FILM.gather, FILM.name, FILM.drop, FILM.button, FILM.word].sort((a, b) => a - b)));
  ok('the name is up before the film ends', FILM.name + 10 * FILM.letter + FILM.rise < FILM.button);
  ok('curves begin at 0 and end at 1', [ease, out].every(f => f(1, 2, 0) === 0 && f(1, 2, 1) === 0 && f(1, 2, 2) === 1 && f(1, 2, 9) === 1) && clamp(-1) === 0);
  ok('nothing in the introduction takes a second', Object.values(PAINT).every(s => s < 1));

  // The edge is worked out twice: here for the page, in the shader for the paint. Both must say the same.
  const glsl = SHADERS.split, line = glsl.match(/float middle\(\) \{ return (.*?); \}[\s\S]*?float edge\(float y\) \{\s*float q = (.*?);\s*return (.*?);/);
  const js = x => x.replace(/\bsin\(/g, 'Math.sin(').replace(/\bexp\(/g, 'Math.exp(').replace(/u_px\.x \/ u_k/g, 'wide').replace(/u_lean\.x/g, 'by').replace(/u_lean\.y/g, 'at').replace(/u_split/g, 'split').replace(/u_wave/g, 'wave');
  const shader = new Function('y', 'wide', 'split', 'wave', 'by', 'at', `const middle = () => ${js(line[1])}; const q = ${js(line[2])}; return ${js(line[3])};`);
  ok('the page and the paint have the same edge', [[0, 0.5, 0], [300, 0.2, 0.3], [700, 0.9, -0.2], [999, 1, 0.1]].every(([y, s, v]) => Math.abs(shader(y, 1600, s, v, 40, 300) - edgeAt(y, 1600, s, v, { by: 40, at: 300 })) < 1e-9));
  const none = { by: 70, at: 500 };
  ok('all dark: no paint to be seen; all light: no dark left, at any shape of window', [700, 1000, 1333, 1600, 3500].every(wide => Array.from({ length: 101 }, (_, i) => i * 10).every(y => edgeAt(y, wide, 0, 0.26, { by: -70, at: y }) > wide + 40 && edgeAt(y, wide, 1, -0.26, none) < -64)));
  ok('the painted part is one closed shape', /^M[\d.-]+ [\d.-]+(L[\d.-]+ [\d.-]+)+Z$/.test(paintedPart(1200, 760, 0.5, 0, none)));
  ok('every shader has a main and no number without its point', Object.values(SHADERS).every(s => s.includes('void main()') && !/[-+*/(,] ?\d+(?![\d.\]])\s*[-+*/),;]/.test(s.replace(/int i = 0; i < 2|i == 0|\[\d\]|1e-5|\/\/.*/g, ''))), Object.entries(SHADERS).map(([k, s]) => [k, s.replace(/int i = 0; i < 2|i == 0|\[\d\]|1e-5|\/\/.*/g, '').match(/.{0,20}[-+*/(,] ?\d+(?![\d.\]])\s*[-+*/),;].{0,10}/)?.[0]]));

  // Rows of designs
  const r = layRows([1.78, 0.78, 1.72, 1, 3], 1168, 441, 260);
  ok('the design: a large one and an upright one in the first row', Math.abs(r.tiles[0].h - 440) < 12 && r.tiles[1].y === r.tiles[0].y && r.tiles[2].y > r.tiles[1].y, r.tiles);
  const rnd = (seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647)(7);
  let bad = 0;
  for (let i = 0; i < 400; i++) {
    const width = 300 + rnd() * 2600, ratios = Array.from({ length: 1 + Math.floor(rnd() * 24) }, () => 0.74 + rnd() * 2.26), { tiles, height } = layRows(ratios, width, 440, 260);
    const ends = tiles.every(t => t.x >= 0 && t.x + t.w <= width + 0.5 && t.y + t.h <= height + 0.5 && t.h > 40);
    const free = tiles.every((a, j) => j === 0 || tiles[j - 1].y !== a.y || tiles[j - 1].x + tiles[j - 1].w <= a.x + 0.01);
    if (tiles.length !== ratios.length || !ends || !free) bad++;
  }
  ok('400 windows and lists: all there, inside, none on another', bad === 0, bad);
  ok('nothing to lay', same(layRows([], 900, 440, 260), { tiles: [], height: 0 }));
}
done();
