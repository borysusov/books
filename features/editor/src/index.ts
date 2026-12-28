// Client components for Edit mode; the Server Action's work is in `@books/editor/server`.
export { EditBar } from './EditBar.tsx';
export { EditableText, Editor, useLatestText } from './Editor.tsx';
export type { DoneResult, SaveInput, SaveResult } from './server.ts';
