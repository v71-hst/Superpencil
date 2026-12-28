// Renaming many layers at once: a pattern such as "Slot #" becomes Slot 1, Slot 2, Slot 3 in reading order. Only names
// and boxes here, so it runs in node (tests/rename-unit.mjs); src/ui/RenameMany.tsx is the dialog.

export type NameBox = { key: string; name: string; x: number; y: number; w: number; h: number };

/** Left to right, then down: layers whose middles are within half of the lower one's height share a line. */
export function readingOrder<T extends { x: number; y: number; w: number; h: number }>(boxes: T[]): T[] {
  const left = [...boxes].sort((a, b) => a.y + a.h / 2 - (b.y + b.h / 2));
  const out: T[] = [];
  while (left.length) {
    const first = left[0];
    const mid = first.y + first.h / 2;
    const line = left.filter(b => b === first || Math.abs(b.y + b.h / 2 - mid) < Math.max(1, Math.min(b.h, first.h) / 2));
    for (const b of line) left.splice(left.indexOf(b), 1);
    out.push(...line.sort((a, b) => a.x - b.x));
  }
  return out;
}

/**
 * The new names, in the order given. "#" is the number ("##" pads it to 01, 02), "{name}" the name the layer has now.
 * A pattern without "#" gives every layer the same name, which is allowed (icons called "Icon" are fine).
 */
export function renamed(names: string[], pattern: string, start = 1): string[] {
  return names.map((name, i) =>
    pattern
      .split('{name}')
      .map(part => part.replace(/#+/g, h => { const n = start + i; return (n < 0 ? '-' : '') + String(Math.abs(n)).padStart(h.length, '0'); }))
      .join(name)
      .trim(),
  );
}

/** A first pattern to offer: what the names share at the start, without its number ("Slot 3", "Slot 12": "Slot #"). */
export function suggestPattern(names: string[]): string {
  const stem = (s: string) => s.replace(/[\s_-]*(copy)?[\s_-]*\d*\s*$/i, '');
  const stems = names.map(stem);
  const same = stems.length > 0 && !!stems[0] && stems.every(s => s.toLowerCase() === stems[0].toLowerCase());
  return `${same ? stems[0].replace(/#/g, '') : 'Layer'} #`;
}
