/** Loads `fonts` (CSS `font` values) for `text`: true once they are in, false when one fails or it takes over a second. */
export const loadFont = (fonts: string[], text: string) =>
  Promise.race([
    Promise.all(fonts.map((font) => document.fonts.load(font, text))).then(
      () => true,
      () => false,
    ),
    new Promise<boolean>((resolve) => setTimeout(resolve, 1000, false)),
  ]);
