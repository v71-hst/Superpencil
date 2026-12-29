// Fonts for the Roblox export: which design fonts Roblox has, and how large its text is.
//
// Roblox's TextSize is the height of a whole line, a design's fontSize is the font's em: the same number gives smaller
// text in Roblox (Inter 22 comes out as if it were 18). Measured in Studio in December 2026 (TextService:GetTextBounds
// Async, 16 families against the real font files): TextSize = fontSize x the font's own line height, within 1%, and
// always a whole number (Studio cuts off the rest) of 100 at most.
//
// The names were checked in Studio too (TextService:GetFamilyInfoAsync). A family is either built in
// (rbxasset://fonts/families/<file>.json) or an asset of Roblox's Creator Store.

/** What a design may call it -> built-in file name, or the asset id of a store family. */
const FAMILIES: Record<string, string | number> = {
  'accanthis adf std': 'AccanthisADFStd', 'amatic sc': 'AmaticSC', arial: 'Arimo', arimo: 'Arimo', helvetica: 'Arimo', balthazar: 'Balthazar', bangers: 'Bangers',
  'builder extended': 'BuilderExtended', 'builder mono': 'BuilderMono', 'builder sans': 'BuilderSans', 'comic neue': 'ComicNeueAngular', 'comic neue angular': 'ComicNeueAngular',
  creepster: 'Creepster', 'denk one': 'DenkOne', fondamento: 'Fondamento', 'fredoka one': 'FredokaOne', fredoka: 'FredokaOne', gotham: 'Montserrat', 'gotham ssm': 'Montserrat',
  'grenze gotisch': 'GrenzeGotisch', guru: 'Guru', 'highway gothic': 'HighwayGothic', inconsolata: 'Inconsolata', 'indie flower': 'IndieFlower', 'josefin sans': 'JosefinSans',
  jura: 'Jura', kalam: 'Kalam', 'luckiest guy': 'LuckiestGuy', merriweather: 'Merriweather', michroma: 'Michroma', montserrat: 'Montserrat', nunito: 'Nunito', oswald: 'Oswald',
  'patrick hand': 'PatrickHand', 'permanent marker': 'PermanentMarker', 'press start 2p': 'PressStart2P', roboto: 'Roboto', 'roboto condensed': 'RobotoCondensed',
  'roboto mono': 'RobotoMono', 'roman antique': 'RomanAntique', sarpanch: 'Sarpanch', 'source sans pro': 'SourceSansPro', 'source sans 3': 'SourceSansPro',
  'special elite': 'SpecialElite', 'titillium web': 'TitilliumWeb', ubuntu: 'Ubuntu', zekton: 'Zekton',
  inter: 12187365364, 'open sans': 11598121416, lato: 11598289817, rubik: 12187365977, 'work sans': 12187373327, kanit: 12187373592, 'noto sans': 12187370747,
  'roboto slab': 12187368625, mukta: 12187365559, silkscreen: 12187371840, rye: 12187372175, audiowide: 12187360881, 'hind siliguri': 12187361378, sono: 12187362578,
  'nothing you could do': 12187367901, 'noto serif sc': 12187376739,
};
const SUBSTITUTE = 'BuilderSans';
/** Store families by their address, for text people read. */
export const ASSET_FONTS: Record<string, string> = Object.fromEntries(Object.entries(FAMILIES).filter(([, f]) => typeof f === 'number').map(([name, f]) => [`rbxassetid://${f}`, name.replace(/\b[a-z]/g, c => c.toUpperCase())]));

/** Line height of a font at size 1, from the font files Roblox uses (its Source Sans and Ubuntu are older versions). */
const LINE: Record<string, number> = {
  Inter: 1.21, Montserrat: 1.219, Nunito: 1.364, Roboto: 1.172, Oswald: 1.482, FredokaOne: 1.21, LuckiestGuy: 1, Bangers: 1.064, TitilliumWeb: 1.521, Ubuntu: 1.149,
  SourceSansPro: 1.257, 'open sans': 1.362, inter: 1.21, lato: 1.2, rubik: 1.185, 'work sans': 1.173, kanit: 1.495, BuilderSans: 1.2,
};

export type RobloxFont = { family: string; /** Not a font Roblox has: another one is used. */ substitute: boolean; /** TextSize for a fontSize of 1, when known. */ line?: number };

const clean = (name: string) => name.trim().toLowerCase().replace(/\s+/g, ' ');
/** "BuilderSans" and "Builder Sans" are the same font. */
const compact = new Map(Object.keys(FAMILIES).map(k => [k.replace(/ /g, ''), k]));

export function robloxFont(design: string): RobloxFont {
  const name = clean(design);
  const key = Object.hasOwn(FAMILIES, name) ? name : compact.get(name.replace(/ /g, ''));
  if (!key) return { family: `rbxasset://fonts/families/${SUBSTITUTE}.json`, substitute: true, line: LINE[SUBSTITUTE] };
  const f = FAMILIES[key];
  return { family: typeof f === 'number' ? `rbxassetid://${f}` : `rbxasset://fonts/families/${f}.json`, substitute: false, line: LINE[typeof f === 'number' ? key : f] };
}

const WEIGHTS: [number, string][] = [[100, 'Thin'], [200, 'ExtraLight'], [300, 'Light'], [400, 'Regular'], [500, 'Medium'], [600, 'SemiBold'], [700, 'Bold'], [800, 'ExtraBold'], [900, 'Heavy']];
export function robloxWeight(v: unknown): { name: string; value: number } {
  const n = v === 'bold' ? 700 : v === undefined || v === 'normal' ? 400 : Number(v) || 400;
  const w = WEIGHTS[Math.max(0, Math.min(8, Math.round(n / 100) - 1))];
  return { name: w[1], value: w[0] };
}
