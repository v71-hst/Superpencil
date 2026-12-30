// The window's own edge on Windows: the app has no title bar of the system (app/desktop/src/app.rs, decorations). Three
// buttons float in the top right corner over everything, loading screen and film included, so a window can always be
// closed; the pages keep that corner free (--win-w, styles in app.html, styles.css and app.css) and draw the pill the
// buttons stand on. Free space along the top moves the window: elements with `data-tauri-drag-region`, which Tauri
// listens for (double click: maximize). Plain DOM, as it is there before React.
const ICONS = {
  minimize: 'M3 8.5h10',
  maximize: 'M4.5 3.5h7a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1z',
  restore: 'M5.5 5.5v-1a1 1 0 0 1 1-1h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-1M4.5 5.5h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1v-5a1 1 0 0 1 1-1z',
  close: 'M4 4l8 8M12 4l-8 8',
};
/** Where the window can be taken hold of. */
export const GRIP = { 'data-tauri-drag-region': '' };

type Act = 'minimize' | 'toggle_maximize' | 'close' | 'is_maximized';
const ask = <T>(what: Act): Promise<T> => (window as any).__TAURI_INTERNALS__.invoke(`plugin:window|${what}`);
const act = (what: Act) => void ask(what).catch(e => console.error('[superpencil]', what, e));

/** The app draws its own title bar here. */
export const framed = () => typeof (window as any).__TAURI_INTERNALS__?.invoke === 'function' && /Windows/.test(navigator.userAgent);

export function installFrame() {
  if (!framed() || document.querySelector('.win-buttons')) return;
  const html = document.documentElement;
  html.dataset.frame = 'own';
  const bar = document.createElement('div');
  bar.className = 'win-buttons';
  bar.setAttribute('role', 'group');
  bar.setAttribute('aria-label', 'Window');
  const button = (name: string, icon: string, what: Act) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.tabIndex = -1; // as in every other window: Alt+Space and Alt+F4 are its keys
    b.className = `win-${what === 'toggle_maximize' ? 'maximize' : what}`;
    b.innerHTML = `<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="${icon}" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    say(b, name);
    // The one that has the focus keeps it, and nothing below hears of the click (the film would end).
    b.addEventListener('pointerdown', e => e.stopPropagation());
    b.addEventListener('mousedown', e => e.preventDefault());
    b.addEventListener('click', () => act(what));
    bar.append(b);
    return b;
  };
  button('Minimize', ICONS.minimize, 'minimize');
  const size = button('Maximize', ICONS.maximize, 'toggle_maximize');
  button('Close', ICONS.close, 'close');
  // A thin strip along the very top works everywhere, dialogs included. Nothing higher can be put here: out here it lies
  // over the whole page (App.tsx is a layer of its own), and the page's top row could not be clicked. Each page marks its
  // own free space instead: `.win-strip` behind the controls, `.tb-space` between the editor's pills.
  const edge = Object.assign(document.createElement('div'), { className: 'win-edge' });
  edge.setAttribute('data-tauri-drag-region', '');
  document.body.append(edge, bar);

  let wait: ReturnType<typeof setTimeout> | undefined;
  const look = () => {
    clearTimeout(wait);
    wait = setTimeout(() => {
      ask<boolean>('is_maximized').then(big => {
        html.toggleAttribute('data-maximized', big);
        say(size, big ? 'Restore' : 'Maximize');
        size.querySelector('path')!.setAttribute('d', big ? ICONS.restore : ICONS.maximize);
      }, () => undefined);
    }, 60);
  };
  look();
  window.addEventListener('resize', look);
}
function say(b: HTMLElement, name: string) {
  b.title = name;
  b.setAttribute('aria-label', name);
}

/** What the buttons lie on where it is not the theme's own colour: the film's black, the paint of the first step. */
export function frameOver(what: 'dark' | 'light' | null) {
  if (what) document.documentElement.dataset.over = what;
  else delete document.documentElement.dataset.over;
}
