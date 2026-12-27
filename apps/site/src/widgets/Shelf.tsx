import type { Book } from '@books/books';
import Link from 'next/link';
import { BookInfo } from '../components/BookInfo';
import { pageAspect, viewerCopies } from '../opening/face';
import { CoverPicture, Opening } from '../opening/Opening';
import { openingPages } from '../opening/phone';
import { releaseBuild } from '../release';
import type { CSSProperties } from 'react';
import { ForgetPositions } from './ForgetPositions';
import { holdRise, keepEarlyTaps, tapOnLift } from './shelf-early';
import { ShelfList } from './ShelfList';

/**
 * The Shelf Widget: each of `books` (the Shelf's, in Shelf order) as its Cover and printed Title, linking to its Book screen (`edit`: its edit Book screen),
 * and ⓘ after the Title opening its Book info.
 * Its links keep the route's Site language, `locale`: a language switch changes no route (LocaleProvider).
 */
export function Shelf({ locale, books, edit }: { locale: string; books: Book[]; edit?: boolean }) {
  if (!books.length) return null;
  return (
    <>
      <ForgetPositions />
      <ShelfList
        className="shelf"
        slugs={books.map((b) => b.slug)}
        // the Pages each Opening shows (#241)
        preload={books.map((b) => {
          const pages = b.pages.slice(0, openingPages(b.pages));
          return {
            aspect: pageAspect(b),
            pages: [b.cover, ...pages].map(viewerCopies),
            crops: [undefined, ...pages.map((p) => p.crops)],
            blurs: [undefined, ...pages.map((p) => p.blurDataURL)],
            bars: [undefined, ...pages.map((p) => p.bars)],
            sides: [undefined, ...pages.map((p) => p.sides)],
          };
        })}
      >
        {books.map(({ id, slug, title, language, cover, titleTranslation, description, spine }, i) => {
          const href = `/${locale}${edit ? '/edit' : ''}/books/${slug}`;
          return (
            <li
              key={id}
              style={{ '--aspect': cover.w / cover.h, '--i': i } as CSSProperties}
              suppressHydrationWarning // the early script's `data-drawn`
            >
              {/* the printed Title, label included, is in the Book language (ADR-0005); <picture> is the Cover object */}
              {/* the whole Book screen ahead of a tap (#197). Under Cache Components that takes `prefetch`; the release
                  build has none, where `prefetch` asks the page's own URL, which a static host answers with HTML and
                  the tap then hangs. There the default reads the screen's static files, and they are all of it. */}
              <Link prefetch={releaseBuild ? undefined : true} href={href} aria-label={title} lang={language}>
                <Opening slug={slug} layered={!edit}>
                  {/* above the fold on the home screen */}
                  <CoverPicture cover={cover} spine={spine} fetchPriority="high" />
                </Opening>
              </Link>
              {/* the Title opens the Book too, but keyboards and screen readers get one stop: the Cover's link; then ⓘ */}
              <div className="shelf-title">
                <Link href={href} prefetch={false} lang={language} tabIndex={-1} aria-hidden>
                  {title}
                </Link>
                <BookInfo
                  book={{ slug, title, language, titleTranslation, description }}
                  edit={edit}
                  // the icon 4 px after the Title, at the start of its press area; the focus ring goes round the icon, as
                  // round the whole area it would touch the Title (#428)
                  className="justify-start pl-[3px] text-muted-foreground hover:bg-transparent focus-visible:outline-none aria-expanded:bg-transparent [&_svg]:size-5 [&_svg]:rounded-full focus-visible:[&_svg]:outline-2 focus-visible:[&_svg]:outline-offset-1 focus-visible:[&_svg]:outline-ring"
                />
              </div>
            </li>
          );
        })}
      </ShelfList>
      {/* right after the list, before the site's code: the Covers rise once their pictures are in, and a tap is
          kept until the site's code is there rather than reloading the page (#384) */}
      <script
        dangerouslySetInnerHTML={{
          __html: `for (const f of [${holdRise.toString()}, ${keepEarlyTaps.toString()}]) f(document.currentScript.previousElementSibling);document.currentScript.previousElementSibling.addEventListener('touchend',${tapOnLift.toString()})`,
        }}
      />
    </>
  );
}
