'use server';
import { signOut } from '@books/auth';
import type { SaveInput } from '@books/editor';
import { discard, publish, saveText } from '@books/editor/server';
import { hasLocale } from 'next-intl';
import { updateTag } from 'next/cache';
import { content } from '../../../books';
import { routing } from '../../../i18n/routing';

/** Autosave of one piece of Owner text to the Draft; `saveText` checks the Owner's session and the input. */
export async function saveDraftText(input: SaveInput) {
  return saveText(content, input);
}

/** Publish; `publish` checks the session. `updateTag`, not `revalidateTag`: the next Visitor gets the new text, not a stale page. */
export async function publishDraft() {
  const result = await publish(content);
  if (result === 'ok') updateTag('published');
  return result;
}

/** Discard changes; `discard` checks the session. */
export async function discardDraft() {
  return discard(content);
}

/** Sign out: clears the session, then the public home screen in `locale` (checked here: it comes from the client). */
export async function signOutOwner(locale: string) {
  await signOut(hasLocale(routing.locales, locale) ? `/${locale}` : '/');
}
