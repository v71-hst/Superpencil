// The design skills served by the MCP server (design_skills, and as MCP prompts). Each one is a
// Markdown file in this folder, bundled as text (esbuild --loader:.md=text). get_guide stays the format reference;
// these say how to design well with it.
import accessibility from './accessibility.md';
import appScreens from './app-screens.md';
import board from './board.md';
import charts from './charts.md';
import colors from './colors.md';
import dataTables from './data-tables.md';
import decks from './decks.md';
import flowMap from './flow-map.md';
import gameUi from './game-ui.md';
import generative from './generative.md';
import importCleanup from './import-cleanup.md';
import interfaceSkill from './interface.md';
import interfaceReview from './interface-review.md';
import kit from './kit.md';
import landing from './landing.md';
import layout from './layout.md';
import mobile from './mobile.md';
import polish from './polish.md';
import responsive from './responsive.md';
import robloxUi from './roblox-ui.md';
import toCode from './to-code.md';
import tokens from './tokens.md';
import transitions from './transitions.md';
import transitionsDev from './transitions-dev.md';
import typography from './typography.md';
import ui from './ui.md';
import unAi from './un-ai.md';
import unslop from './unslop.md';
import vectorArt from './vector-art.md';
import writing from './writing.md';

export type DesignSkill = { name: string; title: string; when: string; text: string };

function skill(name: string, md: string): DesignSkill {
  const text = md.replace(/\r\n/g, '\n').trim();
  return {
    name,
    title: text.match(/^# (.+)$/m)?.[1] ?? name,
    when: (text.match(/^> Use when: ([\s\S]+?)\n\n/m)?.[1] ?? '').replace(/\s*\n>?\s*/g, ' '),
    text,
  };
}

// In the order a design is usually made: decide, build, finish. Then the skills for one kind of work (a landing page,
// a phone app, a deck...) and for one technique (components, tokens, vectors, code...).
export const SKILLS: DesignSkill[] = [
  // Craft: apply to every design.
  skill('un-ai', unAi),
  skill('interface', interfaceSkill),
  skill('layout', layout),
  skill('typography', typography),
  skill('colors', colors),
  skill('ui', ui),
  skill('writing', writing),
  skill('transitions', transitions),
  skill('transitions-dev', transitionsDev),
  skill('accessibility', accessibility),
  skill('unslop', unslop),
  skill('polish', polish),
  skill('interface-review', interfaceReview),
  // What is being made.
  skill('landing', landing),
  skill('mobile', mobile),
  skill('app-screens', appScreens),
  skill('decks', decks),
  skill('game-ui', gameUi),
  skill('roblox-ui', robloxUi),
  skill('data-tables', dataTables),
  skill('charts', charts),
  skill('board', board),
  skill('flow-map', flowMap),
  // How it is made.
  skill('kit', kit),
  skill('tokens', tokens),
  skill('responsive', responsive),
  skill('vector-art', vectorArt),
  skill('generative', generative),
  skill('import-cleanup', importCleanup),
  skill('to-code', toCode),
];

const ALIASES: Record<string, string> = {
  unai: 'un-ai', 'un-ai': 'un-ai', 'less-ai': 'un-ai',
  slop: 'unslop', deslop: 'unslop', 'de-slop': 'unslop', 'un-slop': 'unslop', 'ai-slop': 'unslop', 'anti-slop': 'unslop',
  unslopify: 'unslop', unslopping: 'unslop',
  a11y: 'accessibility', color: 'colors', colour: 'colors', colours: 'colors',
  type: 'typography', fonts: 'typography', copy: 'writing', 'ux-writing': 'writing', text: 'writing',
  review: 'interface-review', critique: 'interface-review', audit: 'interface-review',
  motion: 'transitions', animation: 'transitions', 'dev-transitions': 'transitions-dev', handoff: 'transitions-dev',
  spacing: 'layout', ux: 'interface',
  'landing-page': 'landing', marketing: 'landing', website: 'landing', homepage: 'landing', pricing: 'landing',
  'mobile-app': 'mobile', phone: 'mobile', ios: 'mobile', android: 'mobile',
  'web-app': 'app-screens', app: 'app-screens', dashboard: 'app-screens', admin: 'app-screens', saas: 'app-screens',
  slides: 'decks', deck: 'decks', presentation: 'decks', pitch: 'decks',
  roblox: 'roblox-ui',
  game: 'game-ui', games: 'game-ui', hud: 'game-ui', 'game-hud': 'game-ui', shop: 'game-ui', inventory: 'game-ui', loadout: 'game-ui',
  table: 'data-tables', tables: 'data-tables', leaderboard: 'data-tables',
  chart: 'charts', graphs: 'charts', dataviz: 'charts', 'data-viz': 'charts',
  whiteboard: 'board', research: 'board', plan: 'board', planning: 'board', moodboard: 'board', compare: 'board',
  sitemap: 'flow-map', flow: 'flow-map', flows: 'flow-map', 'user-flow': 'flow-map', prototype: 'flow-map',
  components: 'kit', 'design-system': 'kit', library: 'kit', 'component-kit': 'kit',
  variables: 'tokens', themes: 'tokens', theme: 'tokens', 'design-tokens': 'tokens', 'dark-mode': 'tokens',
  breakpoints: 'responsive', reflow: 'responsive',
  vector: 'vector-art', logo: 'vector-art', icons: 'vector-art', illustration: 'vector-art', 'ai-pen': 'vector-art', svg: 'vector-art',
  scripts: 'generative', shaders: 'generative', shader: 'generative', glsl: 'generative', 'scripts-and-shaders': 'generative',
  import: 'import-cleanup', cleanup: 'import-cleanup', figma: 'import-cleanup', tidy: 'import-cleanup',
  code: 'to-code', html: 'to-code', css: 'to-code', tailwind: 'to-code', react: 'to-code', 'design-to-code': 'to-code',
};

export function findSkill(name: string): DesignSkill | undefined {
  const key = name.trim().toLowerCase().replace(/^better[\s_-]+/, '').replace(/[\s_]+/g, '-');
  return SKILLS.find(s => s.name === key) ?? SKILLS.find(s => s.name === ALIASES[key]);
}

export const SKILL_INDEX = `# Design skills (Superpencil)

Short, specific guides for designing well in a .spen / .pen file. Load the ones that fit the task with
design_skills (several names in one call) BEFORE you design, and follow their "Check before you finish" lists.
get_guide is the format reference; these are about quality.

${SKILLS.map(s => `- ${s.name} (${s.title}): use when ${s.when}`).join('\n')}

Which to load:
- A new screen, page or flow from nothing: un-ai, interface, layout, typography, colors, ui, writing, plus the one
  that names what you are making: landing (marketing and product pages), mobile (phone apps), app-screens (web and
  desktop apps, dashboards), decks (slides), game-ui (HUDs, shops, inventories, menus), plus roblox-ui for Roblox.
- Adding to or changing an existing design: layout, ui, plus typography / colors / writing for what you touch.
  Match the file's own variables and components first.
- A table, leaderboard or comparison grid: data-tables. Any chart, ring or stat tile: charts.
- Components, a shared library, "make this reusable": kit. Variables, themes, dark mode: tokens.
- Phone and tablet versions of a page, breakpoints: responsive.
- A logo, icon, illustration or AI Pen drawing: vector-art. Scripts or shaders: generative.
- After import_figma or import_html, or a file of loose, unnamed layers: import-cleanup.
- Research, comparing options, planning, mood boards, briefs: board (lay information out; do not design an app
  about the topic). Site maps, user flows, wiring a prototype: flow-map.
- Turning a design into HTML, CSS, React or Tailwind, or keeping code and design in step: to-code.
- "Unslop this", "make it look less AI / less generic", or a screen an AI just made: unslop (plus game-ui for a game).
  It changes a copy, in order. "Make it look better" for a screen that is already designed: polish.
- Finishing, or "polish this": polish, accessibility.
- "Review / critique / audit this": interface-review (it calls on the others).
- Anything that moves, or a prototype: transitions; handing motion to code (CSS, Roblox): transitions-dev.
- Game UI (HUDs, menus, shops): game-ui first (sizes and layouts measured from shipped games); roblox-ui for Roblox.

The user's own brand, references and instructions always win over a skill's defaults.`;
