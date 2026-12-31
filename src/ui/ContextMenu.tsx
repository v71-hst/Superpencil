// The right-click menu, on the canvas and on layer rows. It acts on the selection (a right-click on a layer that is
// not selected selects it first, as in other design tools). Everything in it also has a shortcut or a panel button;
// the menu is where you find them, plus the things that had no other way in: copying a layer's id or name, copying
// it as SVG, and pasting where you clicked.
import React, { useSyncExternalStore } from 'react';
import { makeAutoLayout, tidyUp } from '../editor/tidy';
import { askAbout } from '../editor/comments';
import { openRenameMany } from '../editor/rename';
import { selectedInstances } from '../editor/swap';
import { canBecomePath, canHaveShape, openPlayground, shapeToPath } from '../editor/playground';
import { recipeOf } from '../model/shape';
import {
  ArrowDownToLine,
  ArrowUpToLine,
  ArrowRightLeft,
  ClipboardPaste,
  Component,
  Copy,
  Eye,
  EyeOff,
  Frame,
  Group,
  LayoutGrid,
  SquareDashed,
  Hash,
  MessageSquare,
  Pencil,
  Scissors,
  Shapes,
  Spline,
  CopyPlus,
  Trash2,
  Type,
  Ungroup,
  Unlink,
  ZoomIn,
  FileCode,
  MousePointerClick,
  Image as ImageIcon,
  Paintbrush,
  Share,
} from 'lucide-react';
import { Menu, type MenuItem } from './common';
import { keySource, useStore } from '../editor/store';
import { showPanel } from '../editor/chromeSpace';
import { currentTree } from '../editor/tree';
import {
  clientToWorld,
  copySelection,
  deleteSelection,
  detachInstance,
  duplicateSelection,
  goToComponent,
  groupSelection,
  paste,
  reorder,
  selectAll,
  toggleComponent,
  ungroupSelection,
  zoomToFit,
  zoomToKeys,
  setLayersHidden,
} from '../editor/ops';
import { writeClipboard } from '../editor/crossCopy';
import { copyAsPng, copyStyle, MATCH_LABEL, matchKinds, pasteStyle, selectMatching } from '../editor/layerTools';
import { nodeToSvg } from '../export/svg';
import { setFrameStatus, sharedStatus, statusTargets } from '../editor/frameStatus';

/** Status of top-level frames (frameStatus.ts): up to date, out of date, or none. For a layer inside one: its screen. */
function statusItems(sel: string[]): MenuItem[] {
  const targets = statusTargets(sel);
  if (!targets.length) return [];
  const now = sharedStatus(targets);
  const dot = (c: string) => <span className={'status-dot ' + c} />;
  // A layer inside a screen marks the screen: say so in the heading.
  const own = targets.length === sel.length && sel.every(k => targets.includes(k));
  return [
    { sep: true },
    { heading: own ? 'Status' : targets.length > 1 ? 'Status of their screens' : 'Status of the screen' },
    { label: 'Up to date', icon: dot('current'), kbd: 'Alt+G', checked: now === 'current', onClick: () => setFrameStatus(targets, 'current') },
    { label: 'Out of date', icon: dot('outdated'), kbd: 'Alt+R', checked: now === 'outdated', onClick: () => setFrameStatus(targets, 'outdated') },
    { label: 'Clear status', disabled: now === null, onClick: () => setFrameStatus(targets, null) },
  ];
}

type Open = { x: number; y: number; where: 'canvas' | 'layers' } | null;
let open: Open = null;
const listeners = new Set<() => void>();
const set = (v: Open) => {
  open = v;
  listeners.forEach(l => l());
};

/** Opens the menu at a screen point. */
export function openContextMenu(x: number, y: number, where: 'canvas' | 'layers') {
  set({ x, y, where });
}

export async function copyText(text: string, what: string) {
  try {
    await writeClipboard(text);
    useStore.getState().notify(`Copied ${what}`);
  } catch {
    useStore.getState().notify(`Could not copy ${what}`);
  }
}

function items(o: NonNullable<Open>): MenuItem[] {
  const s = useStore.getState();
  const tree = currentTree();
  const sel = s.selection.filter(k => tree?.byKey.has(k));
  const nodes = sel.map(k => tree!.byKey.get(k)!);
  const one = nodes.length === 1 ? nodes[0] : null;
  const real = sel.filter(k => keySource(k).kind === 'real');
  const world = clientToWorld(o.x, o.y);
  const pasteHere: MenuItem[] = o.where === 'canvas' ? [{ label: 'Paste here', icon: <MousePointerClick />, onClick: () => void paste({ x: Math.round(world.x), y: Math.round(world.y) }) }] : [];

  if (!nodes.length) {
    return [
      { label: 'Paste', icon: <ClipboardPaste />, kbd: 'Ctrl+V', onClick: () => void paste() },
      ...pasteHere,
      { label: 'Paste in place', kbd: 'Ctrl+Shift+V', onClick: () => void paste(undefined, 'inPlace') },
      { sep: true },
      { label: 'Select all', kbd: 'Ctrl+A', onClick: selectAll },
      { label: 'Zoom to fit', icon: <ZoomIn />, kbd: 'Shift+1', onClick: () => zoomToFit() },
    ];
  }

  // What the selection's ids are, for scripts, MCP prompts and the Roblox side: real ids, and instance children's
  // full paths ("instance/child") which apply_operations accepts.
  const ids = sel.join(', ');
  const names = nodes.map(n => n.props.name ?? n.type).join(', ');
  const hidden = nodes.every(n => n.props.enabled === false);
  const isInstance = !!one?.instanceOf && keySource(one.key).kind === 'real';
  const instances = selectedInstances();
  const isComponent = !!one && one.props.reusable === true;
  const canGroup = real.length >= 1;

  const copySvg = async () => {
    try {
      const { dataUrl } = await nodeToSvg(one!.key);
      const comma = dataUrl.indexOf(',');
      const body = dataUrl.slice(comma + 1);
      const svg = dataUrl.slice(0, comma).includes(';base64') ? new TextDecoder().decode(Uint8Array.from(atob(body), c => c.charCodeAt(0))) : decodeURIComponent(body);
      await copyText(svg, 'SVG');
    } catch (e) {
      useStore.getState().notify(`Could not make an SVG: ${e instanceof Error ? e.message : e}`);
    }
  };
  // The many ways to copy live in one submenu, so the menu stays short.
  const copyAs: MenuItem[] = [
    { label: nodes.length > 1 ? 'Node IDs' : 'Node ID', icon: <Hash />, onClick: () => void copyText(ids, nodes.length > 1 ? 'node IDs' : `node ID ${ids}`) },
    { label: nodes.length > 1 ? 'Names' : 'Name', icon: <Type />, onClick: () => void copyText(names, nodes.length > 1 ? 'names' : `"${names}"`) },
    { label: 'PNG picture', icon: <ImageIcon />, disabled: !one, onClick: () => void copyAsPng() },
    { label: 'SVG code', icon: <FileCode />, disabled: !one, onClick: () => void copySvg() },
    { sep: true },
    { label: 'Style only', icon: <Paintbrush />, kbd: 'Ctrl+Alt+C', disabled: !one, onClick: () => void copyStyle() },
  ];
  const matching = one ? matchKinds(one) : [];

  const out: MenuItem[] = [
    { heading: nodes.length > 1 ? `${nodes.length} layers` : names },
    { label: `Ask Claude to change ${nodes.length > 1 ? 'these' : 'this'}…`, icon: <MessageSquare />, onClick: () => askAbout(sel) },
    { sep: true },
    { label: 'Cut', icon: <Scissors />, kbd: 'Ctrl+X', disabled: !real.length, onClick: () => void copySelection(true) },
    { label: 'Copy', icon: <Copy />, kbd: 'Ctrl+C', onClick: () => void copySelection() },
    { label: 'Copy as', icon: <Share />, items: copyAs },
    { label: 'Paste', icon: <ClipboardPaste />, kbd: 'Ctrl+V', onClick: () => void paste() },
    ...pasteHere,
    {
      label: 'Paste more ways',
      items: [
        { label: 'Paste in place', kbd: 'Ctrl+Shift+V', onClick: () => void paste(undefined, 'inPlace') },
        { label: 'Replace with clipboard', disabled: !real.length, onClick: () => void paste(undefined, 'replace') },
        { label: 'Paste style', kbd: 'Ctrl+Alt+V', onClick: () => void pasteStyle() },
      ],
    },
    { label: 'Duplicate', icon: <CopyPlus />, kbd: 'Ctrl+D', disabled: !real.length, onClick: duplicateSelection },
    { sep: true },
    ...(matching.length
      ? [{ label: 'Select the same', icon: <MousePointerClick />, items: matching.map(k => ({ label: MATCH_LABEL[k], icon: k === 'instances' ? <Component /> : undefined, onClick: () => selectMatching(k) })) } as MenuItem]
      : []),
    { label: 'Bring to front', icon: <ArrowUpToLine />, kbd: 'Ctrl+Shift+]', disabled: !real.length, onClick: () => reorder('front') },
    { label: 'Send to back', icon: <ArrowDownToLine />, kbd: 'Ctrl+Shift+[', disabled: !real.length, onClick: () => reorder('back') },
    { sep: true },
    ...(nodes.length > 1
      ? ([
          { label: 'Tidy up', icon: <LayoutGrid />, kbd: 'Ctrl+Alt+T', onClick: () => tidyUp() },
          { label: 'Make auto layout', icon: <SquareDashed />, kbd: 'Shift+A', disabled: !canGroup, onClick: makeAutoLayout },
        ] as MenuItem[])
      : []),
    { label: 'Group', icon: <Group />, kbd: 'Ctrl+G', disabled: !canGroup, onClick: () => groupSelection() },
    { label: 'Frame selection', icon: <Frame />, kbd: 'Ctrl+Alt+G', disabled: !canGroup, onClick: () => groupSelection(true) },
    { label: 'Ungroup', icon: <Ungroup />, kbd: 'Ctrl+Shift+G', disabled: !nodes.some(n => n.type === 'group' || n.type === 'frame'), onClick: ungroupSelection },
  ];
  if (one && keySource(one.key).kind === 'real') {
    out.push({ sep: true });
    if (isInstance) {
      out.push({ label: 'Swap component…', icon: <ArrowRightLeft />, onClick: () => useStore.setState({ modal: 'swap' }) });
      out.push({ label: 'Go to main component', icon: <Component />, onClick: () => goToComponent(one.key) });
      out.push({ label: 'Detach instance', icon: <Unlink />, onClick: () => detachInstance(one.key) });
    } else {
      out.push({ label: isComponent ? 'Remove component' : 'Create component', icon: <Component />, kbd: 'Ctrl+Alt+K', onClick: toggleComponent });
      if (canHaveShape(one)) out.push({ label: recipeOf(one.type, one.props) ? 'Edit in SVG Playground' : 'Give it a shape…', icon: <Shapes />, onClick: () => openPlayground(one.key) });
      if (canBecomePath(one.key)) out.push({ label: 'Turn into points', icon: <Spline />, onClick: () => shapeToPath(one.key) });
    }
  }
  if (!one && instances.length) out.push({ sep: true }, { label: `Swap ${instances.length === 1 ? 'the component' : `${instances.length} components`}…`, icon: <ArrowRightLeft />, onClick: () => useStore.setState({ modal: 'swap' }) });
  out.push(
    { sep: true },
    {
      label: hidden ? 'Show' : 'Hide',
      icon: hidden ? <Eye /> : <EyeOff />,
      kbd: 'Ctrl+Shift+H',
      disabled: !sel.length,
      onClick: () => setLayersHidden(sel, !hidden),
    },
    ...statusItems(sel),
    {
      label: one ? 'Rename' : 'Rename them all…',
      icon: <Pencil />,
      kbd: 'Ctrl+R',
      disabled: one ? keySource(one.key).kind !== 'real' : real.length < 2,
      onClick: () => {
        if (!one) return void openRenameMany();
        // The layers panel renames in place; open it if it is not on screen.
        useStore.setState(s => ({ ...showPanel(s, 'left', true), leftTab: 'layers' }));
        setTimeout(() => document.querySelector<HTMLElement>(`[data-row="${CSS.escape(one!.key)}"]`)?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })), 50);
      },
    },
    { label: 'Zoom to it', icon: <ZoomIn />, kbd: 'Shift+2', onClick: () => zoomToKeys(sel, 8) },
    { sep: true },
    { label: 'Delete', icon: <Trash2 />, kbd: 'Del', disabled: !real.length, onClick: deleteSelection },
  );
  return out;
}

export function ContextMenuHost() {
  const o = useSyncExternalStore(
    l => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => open,
  );
  if (!o) return null;
  return <Menu anchor={new DOMRect(o.x, o.y, 0, 0)} items={items(o)} onClose={() => set(null)} placement="below" />;
}
