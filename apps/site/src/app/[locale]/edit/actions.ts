'use server';
import type { SaveInput } from '@books/editor';
import { saveText } from '@books/editor/server';
import { content } from '../../../books';

/** Autosave of one piece of Owner text to the Draft; `saveText` checks the Owner's session and the input. */
export async function saveDraftText(input: SaveInput) {
  return saveText(content, input);
}
