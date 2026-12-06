const accents: Record<string, string> = {
  a: 'á',
  e: 'é',
  i: 'í',
  o: 'ó',
  u: 'ú',
  A: 'Á',
  E: 'É',
  I: 'Í',
  O: 'Ó',
  U: 'Ú',
  c: 'ç',
  n: 'ñ',
};

/**
 * Pseudo-localises an ICU message: literal text gets accents and ~50% padding, the whole message is bracketed.
 * Literal text sits at even brace depth (0, and inside plural/select branches); argument syntax, `#` and rich-text
 * tags (`<retry>…</retry>`) are kept.
 */
export function pseudolocalize(message: string): string {
  let depth = 0;
  let letters = 0;
  let tag = false;
  let out = '';
  for (const ch of message) {
    if (ch === '{') depth++;
    if (ch === '}') depth--;
    if (ch === '<') tag = true;
    const literal = !tag && depth % 2 === 0 && ch !== '{' && ch !== '}' && ch !== '#';
    if (ch === '>') tag = false;
    if (literal && /\p{L}/u.test(ch)) letters++;
    out += literal ? (accents[ch] ?? ch) : ch;
  }
  return `[${out} ${'~'.repeat(Math.ceil(letters / 2))}]`;
}

type Messages = { [key: string]: string | Messages };

export function pseudolocalizeAll(messages: Messages): Messages {
  return Object.fromEntries(
    Object.entries(messages).map(([k, v]) => [k, typeof v === 'string' ? pseudolocalize(v) : pseudolocalizeAll(v)]),
  );
}
