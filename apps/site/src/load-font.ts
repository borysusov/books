/** Loads `fonts` (CSS `font` values) for `text`: true once they are in, false when one fails or it takes over `ms`. */
export const loadFont = (fonts: string[], text: string, ms = 1000) =>
  Promise.race([
    Promise.all(fonts.map((font) => document.fonts.load(font, text))).then(
      () => true,
      () => false,
    ),
    new Promise<boolean>((resolve) => setTimeout(resolve, ms, false)),
  ]);
