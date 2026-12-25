import { expect, type Page } from './test';
import { stored } from './stored';

type Read = { lang: string; text: string };

/** What a screen reader hears of the pictures of a Book, by number: 0 the Cover, 1 the first Page …, `back` the Back cover. */
export const textsOf = (slug: string, pictures: (number | 'back')[], locale: 'ru' | 'be' | 'pl' | 'en' = 'en') => {
  const { cover, pages, backCover, language } = stored(slug);
  return pictures.flatMap((n): Read[] => {
    const { alt, words } = n === 'back' ? backCover! : [cover, ...pages][n]!;
    return [{ lang: locale, text: alt![locale]! }, ...(words ? [{ lang: language, text: words }] : [])];
  });
};

/** The Screen's texts for a screen reader are `texts`, in that order, and they come after the Turn buttons. */
export const expectTexts = async (page: Page, texts: Read[], step?: string) => {
  // `:visible`: Next keeps the Screen before this one mounted, but hidden
  const read = () =>
    page
      .locator('.page-texts:visible p')
      .evaluateAll((els) =>
        els.map((e) => ({ lang: e.closest<HTMLElement>('[lang]')!.lang, text: e.textContent ?? '' })),
      );
  await expect.poll(read, step).toEqual(texts);
  await expect(page.locator(':is(.book-turns, .phone-turns) + .page-texts:visible')).toHaveCount(1);
};
