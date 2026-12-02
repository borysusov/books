'use client';
import { createContext, use, useRef, useState, type ElementType, type ReactNode } from 'react';
import type { SaveInput, SaveResult } from './server.ts';

type Status = 'idle' | 'saving' | 'saved' | 'error';
/** Queues a save; resolves to whether it reached the Draft. */
type Save = (field: SaveInput['field'], locale: SaveInput['locale'], value: string) => Promise<boolean>;
const EditorContext = createContext<{ save: Save; status: Status } | null>(null);

function useEditor() {
  const editor = use(EditorContext);
  if (!editor) throw new Error('EditableText and EditBar go inside <Editor>');
  return editor;
}

/**
 * Edit mode on a Screen: saves one at a time, each with the Draft's latest ETag, so an Owner's own saves never
 * conflict with each other. `etag` is the ETag the Draft was read with; `action` is the app's Server Action.
 */
export function Editor({ etag, action, children }: { etag: string | null; action: (input: SaveInput) => Promise<SaveResult>; children: ReactNode }) {
  const [status, setStatus] = useState<Status>('idle');
  const latest = useRef(etag);
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  const save: Save = (field, locale, value) => {
    setStatus('saving');
    const job: Promise<boolean> = queue.current.then(async () => {
      const result = await action({ field, locale, value, etag: latest.current }).catch((): SaveResult => ({ error: 'failed' }));
      if ('etag' in result) latest.current = result.etag;
      // the status of the last save only; ponytail: one "error" for every code until the messages ticket (#82)
      if (queue.current === job) setStatus('etag' in result ? 'saved' : 'error');
      return 'etag' in result;
    });
    queue.current = job;
    return job;
  };

  return <EditorContext value={{ save, status }}>{children}</EditorContext>;
}

/**
 * A piece of Owner text, editable where it stands: the element itself becomes `contenteditable="plaintext-only"`,
 * so its font and box stay the same and paste brings in no formatting. Esc or leaving it ends the edit;
 * it saves on leaving and after a second without typing.
 */
export function EditableText({ as: Tag, field, locale, text }: { as: ElementType; field: SaveInput['field']; locale: SaveInput['locale']; text: string }) {
  const { save } = useEditor();
  /** The text in the Draft; null after a failed save, so leaving the field again retries. */
  const saved = useRef<string | null>(text);
  const idle = useRef<ReturnType<typeof setTimeout>>(undefined);

  const commit = (el: HTMLElement) => {
    clearTimeout(idle.current);
    const value = el.innerText.trim();
    if (value === saved.current) return;
    saved.current = value;
    void save(field, locale, value).then((ok) => {
      if (!ok && saved.current === value) saved.current = null;
    });
  };

  return (
    <Tag
      className="editable"
      contentEditable="plaintext-only"
      suppressContentEditableWarning
      onInput={(e: React.FormEvent<HTMLElement>) => {
        const el = e.currentTarget;
        clearTimeout(idle.current);
        idle.current = setTimeout(() => commit(el), 1000);
      }}
      onBlur={(e: React.FocusEvent<HTMLElement>) => commit(e.currentTarget)}
      onKeyDown={(e: React.KeyboardEvent<HTMLElement>) => e.key === 'Escape' && e.currentTarget.blur()}
    >
      {text}
    </Tag>
  );
}

/** The thin bar on every edit Screen: "Edit mode" and the save status; `children` on the right. */
export function EditBar({ labels, children }: { labels: Record<Exclude<Status, 'idle'> | 'title', string>; children?: ReactNode }) {
  const { status } = useEditor();
  return (
    <div className="edit-bar">
      <span>{labels.title}</span>
      <span role="status" className="secondary">
        {status !== 'idle' && labels[status]}
      </span>
      {children}
    </div>
  );
}
