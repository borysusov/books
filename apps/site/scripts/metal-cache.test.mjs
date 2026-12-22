import { describe, expect, it } from 'vitest';
import { cacheFolder, pidsOf } from './metal-cache.mjs';

const EXE =
  '/Users/x/Library/Caches/ms-playwright/chromium-1/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
const CACHES = '/var/folders/ab/cd/C/';

describe('cacheFolder (#384)', () => {
  it('is the test browser’s own folder', () => {
    expect(cacheFolder(EXE, CACHES)).toBe('/var/folders/ab/cd/C/com.google.chrome.for.testing.helper');
  });

  it('refuses a browser that is not Playwright’s, so the owner’s own are never touched', () => {
    for (const app of ['Google Chrome', 'Brave Browser'])
      expect(() => cacheFolder(`/Applications/${app}.app/Contents/MacOS/${app}`, CACHES)).toThrow('own browser');
  });

  it('refuses a caches folder that is not macOS’s', () => {
    for (const caches of ['', '/', '/Users/x/Library/Caches/'])
      expect(() => cacheFolder(EXE, caches)).toThrow('folder');
  });
});

describe('pidsOf (#384)', () => {
  it('finds the test browser and its helpers, not another browser', () => {
    const app = EXE.slice(0, EXE.indexOf('/Contents'));
    const ps = [
      `  12 ${EXE} --user-data-dir=/tmp/a`,
      `  13 ${app}/Contents/Frameworks/Helper.app/Contents/MacOS/Helper --type=gpu-process`,
      '  14 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      `  15 grep ${EXE}`,
    ].join('\n');
    expect(pidsOf(EXE, ps)).toEqual([12, 13]);
  });
});
