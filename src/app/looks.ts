// The looks of the app's dark and light theme. Their colours are in looks.css; the page's own colour is also in app.html,
// for the loading screen. A new one needs an entry here, a rule in looks.css and a line in app.html (tests/looks.mjs).
export type Mode = 'dark' | 'light';
export type Looks = Partial<Record<Mode, string>>;

/** The first of each is what the app looks like until the user chooses. */
export const LOOKS: Record<Mode, { id: string; name: string }[]> = {
  dark: [
    { id: 'graphite', name: 'Graphite' },
    { id: 'black', name: 'Black' },
    { id: 'midnight', name: 'Midnight' },
    { id: 'forest', name: 'Forest' },
    { id: 'cocoa', name: 'Cocoa' },
    { id: 'plum', name: 'Plum' },
  ],
  light: [
    { id: 'daylight', name: 'Daylight' },
    { id: 'white', name: 'White' },
    { id: 'cream', name: 'Cream' },
    { id: 'sage', name: 'Sage' },
    { id: 'sky', name: 'Sky' },
    { id: 'rose', name: 'Rose' },
  ],
};

/** Kept on this computer as well as in the settings: theme.js (vite.app.config.ts) sets it before anything is drawn. */
export const LOOKS_KEY = 'pen.looks';

export function storedLooks(): Looks {
  try {
    return JSON.parse(localStorage.getItem(LOOKS_KEY) ?? '{}') ?? {};
  } catch {
    return {};
  }
}

/** The look of that theme; one this version does not know (chosen in a newer one) is the first. */
export const lookOf = (mode: Mode, looks: Looks | undefined): string => (LOOKS[mode].find(l => l.id === looks?.[mode]) ?? LOOKS[mode][0]).id;
