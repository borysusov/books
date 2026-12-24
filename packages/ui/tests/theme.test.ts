import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

const src = new URL('../src/', import.meta.url);
const css = readFileSync(new URL('styles/globals.css', src), 'utf8');

function token(name: string): string {
  const hex = css.match(new RegExp(`--${name}:\\s*(#[0-9a-f]{6});`, 'i'))?.[1];
  if (!hex) throw new Error(`--${name} is not a #rrggbb colour in globals.css`);
  return hex;
}

/** WCAG 2.x contrast ratio of two #rrggbb colours. */
function contrast(a: string, b: string): number {
  const luminance = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** #rrggbb `colour` at `opacity` over `background`, as a browser draws it. */
function over(colour: string, background: string, opacity: number): string {
  const [a, b] = [colour, background].map((hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))) as [
    number[],
    number[],
  ];
  const mixed = a.map((c, i) => Math.round(c * opacity + b[i]! * (1 - opacity)));
  return `#${mixed.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

describe('contrast', () => {
  test('matches the WCAG reference values', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(over('#0071e3', '#ffffff', 0.5)).toBe('#80b8f1'); // the ring before #436, half see-through
    expect(contrast('#767676', '#ffffff')).toBeCloseTo(4.54, 2); // the lightest grey that passes AA on white
  });

  // text token on the background it is drawn on, as the components pair them
  test.each([
    ['foreground', 'background'],
    ['card-foreground', 'card'],
    ['popover-foreground', 'popover'],
    ['primary-foreground', 'primary'],
    ['primary', 'background'], // link button
    ['secondary-foreground', 'secondary'],
    ['muted-foreground', 'background'],
    ['muted-foreground', 'muted'],
    ['accent-foreground', 'accent'], // focused menu item
    ['destructive', 'background'],
    ['success', 'background'],
    ['destructive', 'secondary'], // destructive button
    ['destructive', 'accent'], // focused destructive menu item
  ])('--%s on --%s is at least 4.5:1', (text, background) => {
    expect(contrast(token(text), token(background))).toBeGreaterThanOrEqual(4.5);
  });

  // on what a focused control lies on: the site, a box or menu, a focused menu item
  test('every focus ring, as drawn, is at least 3:1 and 2 to 3 px wide', () => {
    const [, width, colour] = css.match(/:focus-visible \{\s*outline: (\d+)px solid var\(--([\w-]+)\);/) ?? [];
    expect(Number(width)).toBeGreaterThanOrEqual(2);
    expect(Number(width)).toBeLessThanOrEqual(3);
    const rings: [where: string, colour: string, opacity: number][] = [['globals.css', colour!, 1]];
    for (const file of readdirSync(new URL('components/', src))) {
      const source = readFileSync(new URL(`components/${file}`, src), 'utf8');
      // a component's own ring; a part in the colour of its text (`outline-current`) names no token
      for (const [, name, percent] of source.matchAll(
        /focus(?:-visible)?:(?:\[[^\]]*\]:)?(?:ring|outline|border)-([a-z-]+)(?:\/(\d+))?/g,
      ))
        if (css.includes(`--${name}: #`)) rings.push([file, name!, Number(percent ?? 100) / 100]);
    }
    for (const [where, name, opacity] of rings)
      for (const background of ['background', 'popover', 'accent']) {
        const drawn = over(token(name), token(background), opacity);
        expect(contrast(drawn, token(background)), `${where}: --${name} on --${background}`).toBeGreaterThanOrEqual(3);
      }
  });

  test.each(['control', 'primary', 'ring'])('--%s, a control, on --background is at least 3:1', (control) => {
    expect(contrast(token(control), token('background'))).toBeGreaterThanOrEqual(3);
  });
});

test('light only: no dark theme and no dark: utilities', () => {
  expect(css).not.toMatch(/\.dark\b|prefers-color-scheme/);
  for (const file of readdirSync(new URL('components/', src))) {
    expect(readFileSync(new URL(`components/${file}`, src), 'utf8'), file).not.toMatch(/\bdark:/);
  }
});
