// The app's page (app.html). This file is small on purpose: something is on screen first, then the editor is fetched.
// On the very first run that something is the title sequence, which starts here and waits for nobody; the editor loads
// underneath. If loading goes wrong, the loading screen says so instead of staying there.
import titleFont from '@fontsource/inter/files/inter-latin-800-normal.woff2?url';
import { loadingFailed } from './Loading';
import { SEEN, closeStage, playFilm } from './stage';

/** After the first paint. A window that is not shown gets no animation frames, so a short wait is enough as well. */
const painted = () =>
  new Promise<void>(done => {
    const t = setTimeout(done, 120);
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        clearTimeout(t);
        done();
      }),
    );
  });

function firstRun() {
  try {
    if (localStorage.getItem(SEEN)) return;
  } catch {
    return; // nothing is remembered here: every start would be the first
  }
  const face = new FontFace('Superpencil Title', `url(${titleFont})`, { weight: '800' });
  face.load().then(f => document.fonts.add(f), () => undefined);
  document.getElementById('loading')!.hidden = true;
  document.documentElement.classList.remove('first'); // from here on it is the loading screen like any other time
  playFilm(document.documentElement.classList.contains('light') ? 'light' : 'dark');
}

firstRun();
void painted()
  .then(() => import('./boot'))
  .then(m => m.boot())
  .catch(e => {
    console.error(e);
    closeStage(false);
    loadingFailed('Superpencil could not start', e instanceof Error ? e.message : String(e));
  });
