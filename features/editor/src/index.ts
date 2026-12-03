// Client components for Edit mode; the Server Action's work is in `@books/editor/server`.
export { EditableText, EditBar, Editor, useLatestText } from './Editor.tsx';
export type { DoneResult, SaveInput, SaveResult } from './server.ts';
