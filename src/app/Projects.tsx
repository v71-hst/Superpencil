// Projects: a folder of designs with a name, the game it is for and a description (app/core/src/projects.rs keeps them in
// that folder). Their cards on the start page, and the dialog that makes one or changes what it says.
import React, { useEffect, useRef, useState } from 'react';
import { Folder, X } from 'lucide-react';
import { keepFocus } from './Settings';
import { newProject, pickFolder, saveProject, useAppState, type AskedProject } from './state';

const said = (e: unknown) => (e instanceof Error ? e.message : String(e));
export const designCount = (n: number) => `${n} ${n === 1 ? 'design' : 'designs'}`;

export function ProjectDialog() {
  const asked = useAppState(s => s.projectDialog);
  return asked ? <Dialog key={asked.edit?.path ?? ''} asked={asked} /> : null;
}

function Dialog({ asked }: { asked: AskedProject }) {
  const { edit, done } = asked;
  const usual = useAppState(s => s.state?.projectsFolder ?? '');
  const [name, setName] = useState(edit?.name ?? '');
  const [game, setGame] = useState(edit?.game ?? '');
  const [description, setDescription] = useState(edit?.description ?? '');
  const [at, setAt] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const first = useRef<HTMLInputElement>(null);
  const close = () => useAppState.setState({ projectDialog: null });

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    first.current?.focus();
    first.current?.select();
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      e.preventDefault();
      close();
    };
    window.addEventListener('keydown', key, true);
    return () => {
      window.removeEventListener('keydown', key, true);
      before?.focus?.();
    };
  }, []);

  const act = async (what: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setProblem('');
    try {
      await what();
    } catch (e) {
      setProblem(said(e));
    }
    setBusy(false);
  };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return void first.current?.focus();
    void act(async () => {
      const says = { name: name.trim(), game: game.trim(), description: description.trim() };
      const p = edit ? await saveProject(edit.path, says) : await newProject({ ...says, ...(at ? { at } : {}) });
      close();
      done?.(p);
    });
  };
  const folder = at || usual;
  return (
    <div className="modal-backdrop" onPointerDown={e => e.target === e.currentTarget && !name && close()}>
      <form className="modal project-form" role="dialog" aria-modal="true" aria-label={edit ? 'Project details' : 'New project'} onKeyDown={keepFocus} onSubmit={submit}>
        <div className="modal-head">
          {edit ? 'Project details' : 'New project'}
          <button type="button" className="icon-btn" aria-label="Close" onClick={close}>
            <X />
          </button>
        </div>
        <div className="modal-body">
          <label>
            Name
            <input ref={first} value={name} maxLength={120} placeholder="Shop remake" onChange={e => setName(e.target.value)} />
          </label>
          <label>
            Game
            <input value={game} maxLength={120} placeholder="What it is for" onChange={e => setGame(e.target.value)} />
          </label>
          <label>
            Description
            <textarea value={description} maxLength={4000} rows={4} placeholder="Style, colours, who plays it. AI chats read this too." onChange={e => setDescription(e.target.value)} />
          </label>
          <div className="project-place">
            <Folder />
            <span title={edit?.path ?? folder}>{edit?.path ?? folder}</span>
            {!edit && (
              <button type="button" className="app-link" disabled={busy} onClick={() => act(async () => setAt((await pickFolder(folder)) ?? at))}>
                Change
              </button>
            )}
          </div>
          {problem && (
            <p className="chat-answer bad" role="alert">
              {problem}
            </p>
          )}
          <div className="project-end">
            <button type="button" className="app-btn" onClick={close}>
              Cancel
            </button>
            <button type="submit" className="app-btn primary" disabled={busy || !name.trim()}>
              {edit ? 'Save' : 'Create project'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
