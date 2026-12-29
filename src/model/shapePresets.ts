// The shape library of SVG Playground: 38 recipes to start from. Each is a box with a recipe (model/shape.ts); the size
// is only what it is made at, the recipe works at any other.

export type ShapePreset = { id: string; name: string; group: ShapeGroup; w: number; h: number; shape: string; /** Other words it is found by. */ words: string };
export type ShapeGroup = 'bars' | 'bubbles' | 'tabs' | 'tickets' | 'buttons' | 'badges' | 'panels';

export const SHAPE_GROUPS: { id: ShapeGroup; name: string; short: string }[] = [
  { id: 'bars', name: 'Bars & notches', short: 'Bars' },
  { id: 'bubbles', name: 'Bubbles & tooltips', short: 'Bubbles' },
  { id: 'tabs', name: 'Tabs & folders', short: 'Tabs' },
  { id: 'tickets', name: 'Tickets & tags', short: 'Tickets' },
  { id: 'buttons', name: 'Buttons & inputs', short: 'Buttons' },
  { id: 'badges', name: 'Badges & ribbons', short: 'Badges' },
  { id: 'panels', name: 'Panels & sections', short: 'Panels' },
];

const p = (id: string, name: string, group: ShapeGroup, w: number, h: number, shape: string, words = ''): ShapePreset => ({ id, name, group, w, h, shape, words });

export const SHAPE_PRESETS: ShapePreset[] = [
  p('notched-bar', 'Notched bar', 'bars', 360, 64, 'corners: round 18\ntop: notch(center, 84, deep 34, smooth 14)', 'bottom tab navigation fab'),
  p('raised-bar', 'Raised bar', 'bars', 360, 64, 'corners: round 18\ntop: bump(center, 84, high 26, smooth 16)', 'bottom navigation hotbar hump'),
  p('double-notch', 'Double notch', 'bars', 360, 64, 'corners: round 18\ntop: notch(30%, 60, deep 24, smooth 12)\ntop: notch(70%, 60, deep 24, smooth 12)', 'two navigation'),
  p('wavy-edge', 'Wavy edge', 'bars', 360, 80, 'corners: sharp\nbottom: wave(60, deep 16)', 'header water curtain'),
  p('drawer-handle', 'Drawer handle', 'bars', 200, 240, 'corners: round 16\nright: bump(center, 60, high 16, smooth 14)', 'side drawer pull panel'),

  p('bubble', 'Bubble', 'bubbles', 240, 90, 'corners: round 18\nbottom: tail(26%, 26, deep 18, lean -12)', 'speech dialogue'),
  p('chat-bubble', 'Chat bubble', 'bubbles', 240, 80, 'corners: round 20\nbottom: tail(start, 24, deep 16, lean -14)', 'speech message received'),
  p('reply-bubble', 'Reply bubble', 'bubbles', 240, 80, 'corners: round 20\nbottom: tail(end, 24, deep 16, lean 14)', 'speech message sent'),
  p('tooltip', 'Tooltip', 'bubbles', 220, 64, 'corners: round 10\nbottom: tail(center, 24, deep 12, round 3)', 'arrow hint popover'),
  p('tooltip-side', 'Tooltip (side)', 'bubbles', 200, 64, 'corners: round 10\nleft: tail(center, 24, deep 12, round 3)', 'arrow hint popover left'),

  p('tab-panel', 'Tab + panel', 'tabs', 300, 150, 'corners: round 14\ntop: tab(start, 108, high 34, round 10, foot 12)', 'menu window header'),
  p('folder', 'Folder', 'tabs', 260, 170, 'corners: round 12\ntop: tab(start, 98, high 22, round 8, foot 10)', 'file inventory'),
  p('side-tab', 'Side tab', 'tabs', 240, 160, 'corners: round 12\nright: tab(20%, 56, high 24, round 8, foot 10)', 'drawer bookmark'),

  p('ticket', 'Ticket', 'tickets', 300, 120, 'corners: round 14\nsides: bite(center, 28)', 'coupon pass reward'),
  p('coupon', 'Coupon', 'tickets', 280, 110, 'corners: round 12\ntop: bite(68%, 24)\nbottom: bite(68%, 24)\nhole: dots(68%, 6, gap 8)', 'voucher ticket code'),
  p('receipt', 'Receipt', 'tickets', 240, 264, 'corners: round 12, round 12, sharp, sharp\nbottom: zigzag(20, deep 9)', 'bill paper torn'),
  p('price-tag', 'Price tag', 'tickets', 200, 72, 'corners: sharp, round 10, round 10, sharp\nleft: point(30)\nhole: circle(12, center, 14)', 'label shop sale'),
  p('stamp', 'Stamp', 'tickets', 200, 236, 'corners: sharp\nall: scallop(12, gap 8)', 'postage perforated'),
  p('punch-card', 'Punch card', 'tickets', 240, 150, 'corners: round 14\nhole: circle(28, 28, 18)\nhole: slot(center, end-30, 160, 16)', 'loyalty card slot'),

  p('squircle', 'Squircle', 'buttons', 120, 120, 'corners: squircle 34', 'app icon tile superellipse'),
  p('pill', 'Pill', 'buttons', 220, 56, 'corners: pill', 'capsule round button'),
  p('pill-bite', 'Pill with bite', 'buttons', 260, 60, 'corners: pill\nbottom: bite(center, 40)', 'capsule avatar slot'),
  p('squircle-button', 'Squircle button', 'buttons', 220, 64, 'corners: squircle 22', 'smooth superellipse'),
  p('skewed-button', 'Skewed button', 'buttons', 250, 58, 'corners: round 8\nskew: 34', 'slanted sport racing parallelogram'),
  p('search-button', 'Search with button', 'buttons', 300, 56, 'corners: pill\nhole: circle(end-28, center, 42)', 'input field round'),

  p('hex-badge', 'Hex badge', 'badges', 200, 80, 'corners: sharp\nsides: point(26)', 'hexagon level rank'),
  p('shield', 'Shield', 'badges', 160, 180, 'corners: round 14, round 14, sharp, sharp\nbottom: point(40)', 'badge crest armor defence'),
  p('ribbon', 'Ribbon', 'badges', 260, 56, 'corners: sharp\nsides: point(20, in)', 'banner title award'),
  p('breadcrumb', 'Breadcrumb', 'badges', 220, 60, 'corners: sharp\nright: point(22)\nleft: point(22, in)', 'step arrow chevron progress'),
  p('step-first', 'Step (first)', 'badges', 220, 60, 'corners: round 10, sharp, sharp, round 10\nright: point(22)', 'breadcrumb arrow chevron progress'),

  p('concave', 'Concave', 'panels', 220, 140, 'corners: concave 22', 'inverted corners plaque frame'),
  p('cut-corners', 'Cut corners', 'panels', 220, 90, 'corners: cut 18, sharp', 'chamfer sci-fi angled hud'),
  p('corner-bite', 'Corner bite', 'panels', 220, 140, 'corners: round 14, concave 30, round 14, round 14', 'close button badge slot'),
  p('sci-fi-panel', 'Sci-fi panel', 'panels', 260, 150, 'corners: cut 18\ntop: tab(center, 66, deep 8, round 3, foot 6, in)', 'hud tech window notch'),
  p('stepped-corners', 'Stepped corners', 'panels', 220, 140, 'corners: step 14', 'pixel retro 8-bit frame'),
  p('wave-header', 'Wave header', 'panels', 360, 120, 'corners: sharp\nbottom: wave(180, deep 28)', 'section curve water'),
  p('slanted-section', 'Slanted section', 'panels', 360, 120, 'corners: sharp\nbottom: slant(34)', 'diagonal header angled'),
  p('phone-screen', 'Phone screen', 'panels', 180, 340, 'corners: squircle 30\ntop: tab(center, 86, deep 20, round 10, foot 8, in)', 'device mockup notch'),
];

export const presetById = (id: string) => SHAPE_PRESETS.find(x => x.id === id);

/** Presets whose name, group or words match what was typed. */
export function findPresets(query: string, group?: ShapeGroup | null): ShapePreset[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return SHAPE_PRESETS.filter(x => {
    if (group && x.group !== group) return false;
    const hay = `${x.name} ${x.id} ${SHAPE_GROUPS.find(g => g.id === x.group)!.name} ${x.words}`.toLowerCase();
    return words.every(w => hay.includes(w));
  });
}
