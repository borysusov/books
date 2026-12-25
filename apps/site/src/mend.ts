/**
 * Asks again for a file of the site that failed to load, past the browser's memory of it (#453): a file missing for the
 * seconds a Release goes out is sent as "not found" with the long cache time of the file itself, as Workers' `_headers`
 * go by path, so a browser would not ask again for a year. Asked at once, then after 3 s and 10 s. The good answer takes
 * the bad one's place: a picture then shows, and where the page's own code or styles failed, which cannot start late, it
 * loads once more. Code that comes later is asked for again by Next itself; only if that fails too does the page load
 * once more. At most one reload a minute, should the code fail for another reason.
 *
 * The first script of each release page (`addMend` in scripts/release.mjs), as it must listen before anything can fail.
 * Self-contained, as it is sent as its own source: it reads nothing from its module.
 */
export function mendMissing(): void {
  const ours = /^\/(_next\/static|books)\//;
  const asked = new Set<string>();
  /** The page's own elements, from its HTML. */
  let own: Set<EventTarget> | undefined;
  document.addEventListener(
    'readystatechange',
    () => (own ??= new Set(document.querySelectorAll('script[src], link[rel=stylesheet]'))),
  );
  let waiting = 0;
  let code = false;
  const reload = () => {
    if (waiting || !code) return;
    try {
      const last = Number(sessionStorage.getItem('mended') ?? 0);
      if (Date.now() - last < 60_000) return;
      sessionStorage.setItem('mended', String(Date.now()));
    } catch {
      return; // no storage: nothing would stop a second reload
    }
    location.reload();
  };
  /** The file past the cache, read to its end, or it is not kept; still missing, again after each of `waits`, ms. */
  const ask = async (url: string, waits: number[]): Promise<boolean> => {
    const answer = await fetch(url, { cache: 'reload' }).catch(() => null);
    if (answer?.ok)
      return answer.blob().then(
        () => true,
        () => false,
      );
    const [wait, ...left] = waits;
    if (wait === undefined) return false;
    await new Promise((go) => setTimeout(go, wait));
    return ask(url, left);
  };
  const mend = async (url: string, then?: () => void) => {
    if (!ours.test(url.replace(location.origin, '')) || asked.has(url)) return;
    asked.add(url);
    waiting++;
    const there = await ask(url, [3000, 10_000]);
    waiting--;
    if (there) then?.();
    reload();
  };
  window.addEventListener(
    'error',
    (e) => {
      const el = e.target;
      if (el instanceof HTMLImageElement)
        void mend(el.currentSrc || el.src, () => {
          if (el.srcset) el.srcset = `${el.srcset}`;
          else el.src = `${el.src}`;
        });
      else if (el instanceof HTMLScriptElement || (el instanceof HTMLLinkElement && el.rel === 'stylesheet')) {
        const url = el instanceof HTMLScriptElement ? el.src : el.href;
        if (!own || own.has(el)) void mend(url, () => (code = true));
        else if (asked.has(url)) {
          code = true; // Next's own second try failed too
          reload();
        } else void mend(url);
      }
    },
    true, // these errors do not bubble
  );
  // a font has no element, and its event no address: the next page has it
  document.fonts?.addEventListener('loadingerror', () => {
    for (const file of performance.getEntriesByType('resource') as PerformanceResourceTiming[])
      if (file.name.endsWith('.woff2') && file.responseStatus >= 400) void mend(file.name);
  });
}
