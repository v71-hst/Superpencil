// The loading screen: the element in app.html. It is there from the first paint; this hides it when there is something
// to show, and brings the same one back, with the design's name, while a design opens.
import { useEffect } from 'react';
import { create } from 'zustand';

/** `opening`: the design that is on its way into this window. `shown`: the start page is on screen. */
export const useLoading = create<{ opening: string | null; shown: boolean }>(() => ({ opening: null, shown: false }));

const screen = () => document.getElementById('loading');
let fading: ReturnType<typeof setTimeout> | undefined;

function say(...parts: (string | Node)[]) {
  document.getElementById('loading-note')?.replaceChildren(...parts);
}

const bold = (text: string) => {
  const b = document.createElement('b');
  b.textContent = text;
  return b;
};

export function showLoading(name?: string) {
  const el = screen();
  if (!el) return;
  clearTimeout(fading);
  el.classList.remove('done');
  el.hidden = false; // from hidden, the drawing starts from the beginning
  el.setAttribute('aria-label', name ? `Opening ${name}` : 'Superpencil is starting');
  if (name) say('Opening ', bold(name));
  else say();
}

export function hideLoading() {
  const el = screen();
  if (!el || el.hidden) return;
  el.classList.add('done');
  clearTimeout(fading);
  fading = setTimeout(() => (el.hidden = true), 220);
}

/** What went wrong, with a way to try again. */
export function loadingFailed(title: string, detail: string) {
  showLoading();
  const again = document.createElement('button');
  again.textContent = 'Try again';
  again.onclick = () => location.reload();
  const why = document.createElement('span');
  why.textContent = detail;
  say(bold(title), document.createElement('br'), why, again);
  screen()?.setAttribute('aria-label', `${title}. ${detail}`);
}

/** The loading screen for as long as this is mounted. */
export function Loading({ name }: { name?: string }) {
  useEffect(() => {
    showLoading(name);
    return hideLoading;
  }, [name]);
  return null;
}
