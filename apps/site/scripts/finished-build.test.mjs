import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { lostFiles, wrongContact } from './finished-build.mjs';

// The check of the finished build (#503) judges what its browser reads off an End card

const email = 'contact@example.com';
const right = { href: `mailto:${email}?subject=Book`, text: email, shown: true };

describe('wrongContact', () => {
  it('has nothing against the address, shown, as a link that writes to it', () => {
    expect(wrongContact([right], email)).toEqual([]);
  });

  it.each([
    ['no contact row', [], /no contact address/],
    ['two of them', [right, right], /2 contact links/],
    ['another address', [{ ...right, text: 'other@example.com' }], /has another address/],
    ['a link to another address', [{ ...right, href: 'mailto:other@example.com?subject=Book' }], /writes to another/],
    ['a link to a longer address', [{ ...right, href: `mailto:${email}.au?subject=Book` }], /writes to another/],
    ['a row that does not show', [{ ...right, shown: false }], /does not show/],
    ['a link with no address in it', [{ ...right, text: undefined, shown: false }], /has another address/],
  ])('finds %s, and says no address', (_, links, message) => {
    const wrong = wrongContact(links, email).join('; ');
    expect(wrong).toMatch(message);
    expect(wrong).not.toContain('@');
  });
});

describe('lostFiles', () => {
  it('counts the Books’ files that the build lacks', () => {
    const out = mkdtempSync(join(tmpdir(), 'finished-build-'));
    mkdirSync(join(out, 'books/example'), { recursive: true });
    writeFileSync(join(out, 'books/example/cover.webp'), 'webp');
    expect(lostFiles(out, new Set(['books/example/cover.webp']))).toBe(0);
    expect(lostFiles(out, new Set(['books/example/cover.webp', 'books/example/back.webp']))).toBe(1);
  });
});
