// The last look before a Release goes live (#503, ADR-0009 "What the finished-build check sees"): `pnpm release` opens the
// very folder it is about to upload, with the real Books and settings, in a browser at phone and desktop size, and
// uploads it only if every Book opens and its End card shows the contact address. The other tests build with settings
// and Books of their own, so none of them sees what is missing here.
// `node scripts/finished-build.mjs` checks the build in apps/site/out by itself.
// It prints Books by Shelf position: never the address, a slug or a Title.
import { referencedKeys } from '@books/books';
import { openStore, readPublished, shelfBooks } from '@books/books/node';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { booksStore, contactEmail } from './books-store.mjs';
import { nameless, SIZES } from './frames-options.mjs';
import { staticServer } from './static-serve.mjs';

const WAIT = 15_000; // ms for a screen or a Turn
const MOST_TURNS = 200; // for a Book that never gets to its End card

/** Where the Book screen says which Page is open, which changes with every Turn: a phone tells only a screen reader. */
const COUNTER = '.book-counter, .phone-turns p';
const NEXT = '.book-turns button:last-of-type, .phone-turns button:last-of-type';
const CARD = '.end-card[aria-hidden=false]';

/**
 * What is wrong for a Visitor with an End card's contact `links` (`contactLinks`), when `email` is the address to write
 * to; nothing = []. It never says an address.
 */
export function wrongContact(links, email) {
  if (!links.length) return ['the End card has no contact address'];
  if (links.length > 1) return [`the End card has ${links.length} contact links`];
  const [{ href, text, shown }] = links;
  return [
    text !== email && 'the End card has another address',
    !href.startsWith(`mailto:${email}?subject=`) && 'the contact link writes to another address',
    !shown && 'the contact address is on the End card, but does not show',
  ].filter(Boolean);
}

/** The open End card's contact links: where each goes, the address it has, and whether that shows and takes a press. */
const contactLinks = (page) =>
  page.locator(CARD).evaluate((card) =>
    [...card.querySelectorAll('a[href^="mailto:"]')].map((link) => {
      const address = link.querySelector('.end-email');
      const box = address?.getBoundingClientRect();
      const onTop = box && document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      const visible = address?.checkVisibility({ opacityProperty: true, visibilityProperty: true });
      return { href: link.getAttribute('href'), text: address?.textContent, shown: !!visible && link.contains(onTop) };
    }),
  );

/** Opens Book `i` by a press on its Cover on the Shelf, Turns to its End card, and says what is wrong there. */
async function look(page, base, i, email) {
  await page.goto(`${base}/en`);
  await page.locator('.shelf li').nth(i).locator('a').first().click();
  await page.waitForURL('**/en/books/*');
  await page.locator(`:is(${NEXT}):not([aria-disabled=true]):visible`).waitFor(); // it can be Turned
  for (let turns = 0; !(await page.locator(CARD).count()); turns++) {
    if (turns === MOST_TURNS) return ['the End card never comes'];
    const before = await page.locator(`:is(${COUNTER}):visible`).textContent();
    await page.keyboard.press('ArrowRight'); // on a phone too: two quick taps in one place are not two Turns
    await page.waitForFunction(
      ([counter, was]) =>
        [...document.querySelectorAll(counter)].some((c) => c.checkVisibility() && c.textContent !== was),
      [COUNTER, before],
    );
  }
  return wrongContact(await contactLinks(page), email);
}

/** How many of the published Books' files, by their `keys` in the public store, the build in `out` lacks. */
export const lostFiles = (out, keys) => [...keys].filter((key) => !existsSync(join(out, key))).length;

/** An error without the real Books and the address: its first line only. */
const said = (e, email) => nameless(String(e?.message ?? e)).replaceAll(email, '…');

/**
 * Throws unless the build in `out`, served as Workers serves it, shows every Book of `store` and, on each End card, the
 * address `email`, at phone and desktop size.
 */
export async function checkBuild({ out, store, email }) {
  const { content } = openStore(store);
  const books = (await shelfBooks(content)).length;
  if (!books) throw new Error('The finished build was not checked: the store has no published Book.');
  // by the store's own list: a browser asks only for some, and shows a blur for one that is missing
  const lost = lostFiles(out, referencedKeys(await readPublished(content)));
  if (lost) throw new Error(`${lost} pictures of the Books are not in the build. Nothing was uploaded.`);
  const { chromium } = createRequire(import.meta.url)('@playwright/test');
  const server = staticServer(out).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  let browser;
  let bad = 0;
  const report = (size, what, wrong) => {
    if (wrong.length) bad++;
    console.log(`  ${size}, ${what}: ${wrong.join('; ') || 'OK'}`);
  };
  try {
    browser = await chromium.launch({ args: ['--use-angle=metal', '--ignore-gpu-blocklist'] });
    const checkSize = async ([size, screen]) => {
      // reduced motion: a Turn is there at once
      const context = await browser.newContext({ ...screen, reducedMotion: 'reduce' });
      context.setDefaultTimeout(WAIT);
      const page = await context.newPage();
      try {
        await page.goto(`${base}/en`);
        const shown = await page.locator('.shelf li').count();
        if (shown !== books) report(size, 'the Shelf', [`it has ${shown} Books, not ${books}`]);
      } catch (e) {
        report(size, 'the Shelf', [said(e, email)]);
      }
      for (let i = 0; i < books; i++)
        report(size, `Book ${i + 1}`, await look(page, base, i, email).catch((e) => [said(e, email)]));
    };
    console.log('Looking at the finished build…');
    await Promise.all(Object.entries(SIZES).map(checkSize));
  } finally {
    await browser?.close();
    server.close();
    server.closeAllConnections();
  }
  if (bad) throw new Error('The finished build is not right for a Visitor: see above. Nothing was uploaded.');
}

if (import.meta.main) {
  const site = resolve(import.meta.dirname, '..');
  await checkBuild({ out: join(site, 'out'), store: resolve(site, booksStore()), email: contactEmail() }).catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
}
