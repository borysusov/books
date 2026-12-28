'use client';

import { localizeElement } from '@books/books';
import { EditableText, type SaveInput } from '@books/editor';
import { Button, CheckIcon, CopyIcon } from '@books/ui';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useEndCardFont, usePastedown, type Pastedown } from '../../../../end-card';
import { ownerLocale } from '../../../../i18n/routing';
import { Picture } from '../../../../opening/Picture';
import { boardColours } from './tone';

/** What the End card shows of a Book. */
export type End = {
  /** The Book's tone (the Cover's main colour); without one, a neutral warm grey. */
  tone: string | undefined;
  /** The Back cover's main colour, the Board's right of the spine (#468); without one it is the tone. */
  backTone: string | undefined;
  /** The band along the Cover's spine: its colour and its width as a share of the Cover's; the Board takes it at the spine (#208). */
  spine?: { colour: string; width: number };
  /** The printed Book's last inside page, the card's background (#424). */
  pastedown?: Pastedown;
  /** The Owners' End card note in every Site language: the card shows the Site language's (or its fallback). */
  notes: Partial<Record<SaveInput['locale'], string>>;
  /** The contact address and the printed Title for the e-mail's subject. */
  contact: { email: string; title: string };
  /** On the edit Book screen: the note is edited in place, in the Site language. */
  edit?: boolean;
};

/** How long the End card says the address is copied, in ms. */
const COPIED_MS = 2000;

/**
 * The End card's contact row (#458): the address, a link that writes an e-mail, and an icon that copies it, as a
 * `mailto:` link does nothing where the browser has no mail app to hand it to, and the page cannot tell (#407).
 * A refused clipboard selects the address instead, ready to be copied by hand.
 */
function Contact({ email, title }: { email: string; title: string }) {
  const t = useTranslations('Book');
  const address = useRef<HTMLSpanElement>(null);
  // presses that copied, 0 once "Address copied" has gone: a second press starts its time again
  const [copied, setCopied] = useState(0);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(0), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copied]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(email); // undefined without https, so inside the try
      setCopied((n) => n + 1);
    } catch {
      setCopied(0);
      if (address.current) getSelection()?.selectAllChildren(address.current);
    }
  };
  return (
    <>
      <div className="end-contact">
        <a
          draggable={false} // a drag on it is no link to drop somewhere
          href={`mailto:${email}?subject=${encodeURIComponent(t('contactSubject', { title }))}`}
          className="end-write"
        >
          <span className="end-invite">{t('contact')}</span> {/* both lines keep their place, so nothing moves */}
          <span className="end-line">
            <span ref={address} className={`end-email ${copied ? 'invisible' : ''}`}>
              {email}
            </span>
            <span aria-hidden className={copied ? undefined : 'invisible'}>
              {t('copied')}
            </span>
          </span>
        </a>
        <Button variant="plain" className="end-copy min-h-0 p-0" aria-label={t('copy')} onClick={() => void copy()}>
          {copied ? (
            <CheckIcon aria-hidden className="size-(--icon)" />
          ) : (
            <CopyIcon aria-hidden className="size-(--icon)" />
          )}
        </Button>
      </div>
      <span role="status" className="sr-only">
        {copied > 0 && t('copied')}
      </span>
    </>
  );
}

/**
 * The End card, shown after the last Preview Page; `hidden` while it is under the Pages, or closed under the Back cover. It is the inside of the
 * printed Book's back cover: the Print PDF's own Pastedown, with the text on a plain white card (#458), in
 * the Board the curl draws round every Page (#73, #154).
 * `drawn`: false while the Book opens, over it.
 * `background`: in place of the Pastedown filling the card (a phone's, PhoneBook.tsx).
 * `still`: a picture of it in the Book's still image (BookStill), with no editable note.
 */
export function EndCard({
  hidden,
  drawn = true,
  still,
  background,
  tone,
  backTone,
  pastedown,
  notes,
  contact,
  edit,
}: End & { hidden?: boolean; drawn?: boolean; still?: boolean; background?: ReactNode }) {
  const t = useTranslations('Book');
  const content = ownerLocale(useLocale());
  const note = localizeElement(notes, content);
  const font = useEndCardFont();
  const image = usePastedown(pastedown);
  const text = useRef<HTMLDivElement>(null);
  // CSS cannot ask whether a box has more in it than shows: on a phone a finger may pan only that one (globals.css)
  useEffect(() => {
    const box = text.current!;
    const resize = new ResizeObserver(() => box.toggleAttribute('data-overflows', box.scrollHeight > box.clientHeight));
    resize.observe(box);
    for (const line of box.children) resize.observe(line); // a box as tall as it may be keeps its size as they grow
    return () => resize.disconnect();
  }, []);
  return (
    // inert: out of the Tab order while it is under the Pages, and once the Book closes on it
    <div
      className={`${still ? 'end-still' : 'end-card'} ${font}`}
      style={
        {
          '--end-board': boardColours({ tone, backTone }).right,
          visibility: drawn ? undefined : 'hidden',
        } as CSSProperties
      }
      aria-hidden={hidden}
      inert={hidden}
    >
      <div
        className="end-page"
        style={pastedown && !background ? { backgroundImage: `url(${pastedown.blur})` } : undefined}
      >
        {background}
        {!background && image && <Picture source={image} className="end-pastedown" />}
        <div ref={text} className="end-text" data-scrolls>
          <h2>{t('endTitle')}</h2>
          <p>{t('endBody')}</p>
          {edit && !still ? (
            <EditableText as="p" field="endNote" locale={content} texts={notes} />
          ) : (
            note && <p lang={note.lang}>{note.text}</p>
          )}
          <Contact {...contact} />
        </div>
      </div>
    </div>
  );
}
