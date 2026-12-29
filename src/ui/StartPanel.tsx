// The design panel when nothing is selected: instead of an empty space it says where you are and lists what you can
// do next, each with its shortcut, so a new user never has to guess where to start.
import React from 'react';
import { ChevronRight, Compass, Component, FileDown, Frame, Keyboard, Palette, PanelRight, PenLine, Search, Shapes, SlidersHorizontal, Smartphone, Type } from 'lucide-react';
import { useStore } from '../editor/store';
import { showPanel } from '../editor/chromeSpace';
import { setDesignPanel } from '../editor/designPanel';
import { docIndex } from '../model/doc';
import { ROBLOX_DEVICES, createRobloxScreen } from '../editor/robloxScreens';
import { openQuickSwitcher } from './QuickSwitcher';
import { importImage } from './Chrome';
import { startTour } from './Tour';
import { openPlayground } from '../editor/playground';
import { useMenu, type MenuItem } from './common';

function Row({ icon, label, meta, more, onClick }: { icon: React.ReactNode; label: string; meta?: string; more?: boolean; onClick: (e: React.MouseEvent) => void }) {
  return (
    <button className="rp-row" onClick={onClick}>
      {icon}
      <span className="label">{label}</span>
      {meta && <span className="meta">{meta}</span>}
      {more && <ChevronRight className="chev" />}
    </button>
  );
}

/** The contents only: RightPanel draws the panel around them. */
export function StartPanel() {
  const file = useStore(s => s.file);
  const doc = useStore(s => s.doc);
  const menu = useMenu();
  const setTool = (tool: any) => useStore.setState({ tool });
  const anchorOf = (e: React.MouseEvent) => (e.currentTarget as HTMLElement).getBoundingClientRect();
  // The document's index is kept up to date by the layer tree on every edit: no walk over the layers here.
  const components = doc ? docIndex(doc).components.length : 0;
  const variables = Object.keys(doc?.variables ?? {}).length;

  const devices = (e: React.MouseEvent) =>
    menu.open({
      anchor: anchorOf(e),
      align: 'right',
      items: (['Phone', 'Tablet', 'Computer', 'Console'] as const).flatMap((g, gi): MenuItem[] => [
        ...(gi ? [{ sep: true as const }] : []),
        ...ROBLOX_DEVICES.filter(d => d.group === g).map(d => ({ label: d.name, kbd: `${d.w}×${d.h}`, onClick: () => createRobloxScreen(d.id) })),
      ]),
    });
  const imports = (e: React.MouseEvent) =>
    menu.open({
      anchor: anchorOf(e),
      align: 'right',
      items: [
        { label: 'A picture or SVG…', onClick: () => void importImage() },
        { label: 'A web page or HTML…', onClick: () => useStore.setState({ modal: 'importHtml' }) },
        { label: 'A Figma file…', onClick: () => useStore.setState({ modal: 'importFigma' }) },
      ],
    });

  return (
    <>
      <div className="rp-head">
        <div className="rp-titles">
          <div className="rp-kicker">{file?.name ?? 'This design'}</div>
          <div className="rp-name">Nothing selected</div>
        </div>
        <button className="icon-btn" title="Hide this panel (Ctrl+Shift+\)" onClick={() => setDesignPanel(false)}>
          <PanelRight />
        </button>
      </div>
      <div className="right-scroll">
        <div className="rp-help">Click a layer to change it, or start something here.</div>

        <div className="rp-heading">Make something</div>
        <div className="rp-list">
          <Row icon={<Frame />} label="Draw a screen" meta="F" onClick={() => setTool('frame')} />
          <Row icon={<Type />} label="Write text" meta="T" onClick={() => setTool('text')} />
          <Row icon={<PenLine />} label="Ask your AI to draw it" meta="Shift+P" onClick={() => setTool('aipen')} />
          <Row icon={<Shapes />} label="Make a shape" meta="SVG Playground" onClick={() => openPlayground()} />
          <Row icon={<Smartphone />} label="Roblox screen" meta="Phone, PC…" more onClick={devices} />
          <Row icon={<FileDown />} label="Import" meta="Picture, Figma, web" more onClick={imports} />
        </div>

        <div className="rp-heading">In this file</div>
        <div className="rp-list">
          <Row icon={<Component />} label="Components" meta={String(components)} more onClick={() => useStore.setState(s => ({ ...showPanel(s, 'left', true), leftTab: 'components' }))} />
          <Row icon={<Palette />} label="Colours and type" meta={String(variables)} more onClick={() => useStore.setState({ modal: 'variables' })} />
          <Row icon={<Search />} label="Find and replace" meta="Ctrl+F" onClick={() => useStore.setState({ modal: 'find' })} />
        </div>

        <div className="rp-list">
          <Row icon={<Search />} label="Go to anything" meta="Ctrl+P" onClick={openQuickSwitcher} />
          <Row icon={<Compass />} label="Show me around" meta="1 minute" onClick={startTour} />
          <Row icon={<Keyboard />} label="Every shortcut" meta="Ctrl+/" onClick={() => useStore.setState({ modal: 'shortcuts' })} />
          <Row icon={<SlidersHorizontal />} label="Settings" onClick={() => useStore.setState({ modal: 'settings' })} />
        </div>
      </div>
      {menu.node}
    </>
  );
}
