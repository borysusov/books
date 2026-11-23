// Tuning panel: plain DOM, <input type="range"> controls, presets, comparison tools.
import { DEFAULTS, GROUPS, sanitize, type Params, type TurnController } from '@books/page-curl';
import { isImage, isVideo } from './files';

type Rec = { t: number; type: 'down' | 'move' | 'up' | 'cancel'; x: number; y: number };
type Opts = {
  params: Params;
  onChange(key: keyof Params): void;
  scrub(u: number): void;
  next(): void;
  prev(): void;
  record(on: boolean): Rec[] | null;
  replay(events: Rec[]): void;
  setSource(s: 'placeholders' | 'images'): void;
  stats(): string;
  debug(): Record<string, string>;
};

const REC_STORE = 'poc.recording.v1';
function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  Object.assign(e, props);
  e.append(...kids);
  return e;
}
const h3 = (t: string) => el('h3', { textContent: t });

export function buildPanel(o: Opts) {
  const root = document.getElementById('panel')!;
  const p = o.params;
  const inputs = new Map<keyof Params, () => void>();

  // --- status
  const stat = el('div', { className: 'stat' });
  root.append(h3('Status'), stat);

  // --- navigation and layout
  const layoutSel = el('select', {}, el('option', { value: 'single', textContent: 'single (iPhone)' }), el('option', { value: 'spread', textContent: 'spread (two pages)' }));
  layoutSel.value = p.layout;
  layoutSel.onchange = () => {
    p.layout = layoutSel.value as Params['layout'];
    o.onChange('layout');
  };
  inputs.set('layout', () => (layoutSel.value = p.layout));
  const areaSel = el('select', {}, el('option', { value: 'page', textContent: 'curl the page' }), el('option', { value: 'screen', textContent: 'curl the whole screen' }));
  areaSel.value = p.curlArea;
  areaSel.onchange = () => {
    p.curlArea = areaSel.value as Params['curlArea'];
    o.onChange('curlArea');
  };
  inputs.set('curlArea', () => (areaSel.value = p.curlArea));
  const srcSel = el('select', {}, el('option', { value: 'placeholders', textContent: 'placeholder pages' }), el('option', { value: 'images', textContent: 'your images (public/pages)' }));
  srcSel.onchange = () => o.setSource(srcSel.value as 'placeholders' | 'images');
  srcSel.hidden = true;
  root.append(
    h3('Book'),
    el('div', { className: 'btns' }, el('button', { textContent: '◀ prev', onclick: o.prev }), el('button', { textContent: 'next ▶', onclick: o.next }), layoutSel, areaSel, srcSel),
  );

  // --- slow motion, freeze & scrub
  const speeds = [5, 4, 3, 2.5, 2, 1, 0.5, 0.25, 0.1];
  const speedBtns = speeds.map((s) =>
    el('button', {
      textContent: `${s}×`,
      onclick: () => {
        p.timeScale = s;
        o.onChange('timeScale');
        sync();
      },
    }),
  );
  const freeze = el('input', { type: 'checkbox' });
  freeze.onchange = () => {
    p.freeze = freeze.checked;
    o.onChange('freeze');
  };
  const scrub = el('input', { type: 'range', min: '0', max: '1', step: '0.001', value: '0' });
  const scrubOut = el('output', { textContent: '—' });
  scrub.oninput = () => {
    if (!p.freeze) {
      p.freeze = true;
      freeze.checked = true;
      o.onChange('freeze');
    }
    o.scrub(Number(scrub.value));
  };
  root.append(
    h3('Speed · freeze · scrub'),
    el('div', { className: 'btns' }, ...speedBtns),
    el('label', { className: 'chk' }, freeze, 'freeze on release'),
    el('div', { className: 'row' }, el('span', { textContent: 'turn progress' }), scrub, scrubOut),
  );

  // --- record & replay
  let events: Rec[] = [];
  try {
    events = JSON.parse(localStorage.getItem(REC_STORE) ?? '[]') as Rec[];
  } catch {
    events = [];
  }
  const recInfo = el('span', { className: 'stat' });
  const recBtn = el('button', { textContent: '● record' });
  let recOn = false;
  recBtn.onclick = () => {
    recOn = !recOn;
    const got = o.record(recOn);
    if (!recOn && got) {
      events = got;
      try {
        localStorage.setItem(REC_STORE, JSON.stringify(events));
      } catch {
        /* ignore */
      }
    }
    sync();
  };
  root.append(
    h3('Record · replay a drag'),
    el('div', { className: 'btns' }, recBtn, el('button', { textContent: '▶ replay', onclick: () => o.replay(events) }), recInfo),
  );

  // --- parameters
  for (const g of GROUPS) {
    root.append(h3(g.title));
    for (const r of g.ranges) {
      const input = el('input', { type: 'range', min: String(r.min), max: String(r.max), step: String(r.step) });
      const out = el('output');
      const set = () => {
        input.value = String(p[r.key]);
        out.textContent = String(Number(p[r.key].toFixed(4)));
      };
      input.oninput = () => {
        p[r.key] = Number(input.value);
        out.textContent = String(Number(p[r.key].toFixed(4)));
        o.onChange(r.key);
      };
      set();
      inputs.set(r.key, set);
      root.append(el('div', { className: 'row' }, el('span', { textContent: r.label }), input, out));
    }
    for (const c of g.checks ?? []) {
      const input = el('input', { type: 'checkbox' });
      input.checked = p[c.key];
      input.onchange = () => {
        p[c.key] = input.checked;
        o.onChange(c.key);
      };
      inputs.set(c.key, () => (input.checked = p[c.key]));
      root.append(el('label', { className: 'chk' }, input, c.label));
    }
  }

  // --- presets
  const ta = el('textarea', { placeholder: 'paste a preset JSON here and press import' });
  const file = el('input', { type: 'file', accept: 'application/json' });
  file.hidden = true;
  const apply = (obj: unknown) => {
    const next = sanitize(obj);
    const prevLayout = p.layout;
    Object.assign(p, next);
    for (const s of inputs.values()) s();
    if (prevLayout !== p.layout) o.onChange('layout');
    o.onChange('mesh');
    sync();
  };
  file.onchange = async () => {
    const f = file.files?.[0];
    if (f) apply(JSON.parse(await f.text()));
    file.value = '';
  };
  root.append(
    h3('Presets'),
    el(
      'div',
      { className: 'btns' },
      el('button', { textContent: 'reset to default', onclick: () => apply(DEFAULTS) }),
      el('button', {
        textContent: 'export JSON',
        onclick: () => {
          const json = JSON.stringify(p, null, 2);
          ta.value = json;
          void navigator.clipboard?.writeText(json).catch(() => {});
          const a = el('a', { href: URL.createObjectURL(new Blob([json], { type: 'application/json' })), download: 'curl-preset.json' });
          a.click();
          URL.revokeObjectURL(a.href);
        },
      }),
      el('button', { textContent: 'import file', onclick: () => file.click() }),
      el('button', {
        textContent: 'import text',
        onclick: () => {
          try {
            apply(JSON.parse(ta.value));
          } catch {
            ta.value = 'invalid JSON';
          }
        },
      }),
      file,
    ),
    ta,
  );

  // --- reference media
  const refPane = document.getElementById('ref')!;
  const overlay = document.getElementById('overlay')!;
  function setReference(urls: string[]) {
    const media = urls.filter((u) => isVideo(u) || isImage(u));
    if (!media.length) {
      root.append(h3('Reference'), el('div', { className: 'stat', textContent: 'poc/public/reference/ is empty' }));
      return;
    }
    refPane.hidden = false;
    const pick = el('select', {}, ...media.map((u) => el('option', { value: u, textContent: decodeURIComponent(u.split('/').pop()!) })));
    const holder = el('div');
    const time = el('input', { type: 'range', min: '0', max: '1', step: '0.001', value: '0' });
    const timeOut = el('output');
    const ov = el('input', { type: 'checkbox' });
    const opacity = el('input', { type: 'range', min: '0', max: '1', step: '0.01', value: '0.5' });
    const scale = el('input', { type: 'range', min: '0.5', max: '2', step: '0.005', value: '1' });
    const dx = el('input', { type: 'range', min: '-0.5', max: '0.5', step: '0.002', value: '0' });
    const dy = el('input', { type: 'range', min: '-0.5', max: '0.5', step: '0.002', value: '0' });
    let node: HTMLVideoElement | HTMLImageElement | null = null;
    const place = () => {
      if (!node) return;
      const target = ov.checked ? overlay : holder;
      if (node.parentElement !== target) target.append(node);
      overlay.hidden = !ov.checked;
      node.style.opacity = ov.checked ? opacity.value : '1';
      node.style.transform = ov.checked ? `translate(calc(-50% + ${Number(dx.value) * 100}%), calc(-50% + ${Number(dy.value) * 100}%)) scale(${scale.value})` : '';
    };
    const load = () => {
      node?.remove();
      const u = pick.value;
      if (isVideo(u)) {
        const v = el('video', { src: u, muted: true, playsInline: true, preload: 'auto' });
        v.onloadedmetadata = () => {
          time.max = String(v.duration);
          time.step = String(1 / 240);
        };
        node = v;
      } else node = el('img', { src: u });
      place();
    };
    time.oninput = () => {
      if (node instanceof HTMLVideoElement) node.currentTime = Number(time.value);
      timeOut.textContent = Number(time.value).toFixed(3);
    };
    const step = (k: number) => () => {
      if (node instanceof HTMLVideoElement) {
        node.currentTime = Math.max(0, node.currentTime + k / 60);
        time.value = String(node.currentTime);
        timeOut.textContent = node.currentTime.toFixed(3);
      } else {
        pick.selectedIndex = Math.min(media.length - 1, Math.max(0, pick.selectedIndex + k));
        load();
      }
    };
    pick.onchange = load;
    for (const i of [ov, opacity, scale, dx, dy]) i.oninput = place;
    ov.onchange = place;
    const play = el('button', {
      textContent: '▶/❚❚',
      onclick: () => {
        if (node instanceof HTMLVideoElement) void (node.paused ? node.play() : node.pause());
      },
    });
    refPane.append(
      h3('Reference'),
      pick,
      holder,
      el('div', { className: 'btns' }, el('button', { textContent: '◀ frame', onclick: step(-1) }), play, el('button', { textContent: 'frame ▶', onclick: step(1) })),
      el('div', { className: 'row' }, el('span', { textContent: 'time s' }), time, timeOut),
      el('label', { className: 'chk' }, ov, 'overlay on the page'),
      el('div', { className: 'row' }, el('span', { textContent: 'opacity' }), opacity, el('span')),
      el('div', { className: 'row' }, el('span', { textContent: 'scale' }), scale, el('span')),
      el('div', { className: 'row' }, el('span', { textContent: 'offset x' }), dx, el('span')),
      el('div', { className: 'row' }, el('span', { textContent: 'offset y' }), dy, el('span')),
    );
    load();
  }

  function sync() {
    speedBtns.forEach((b, i) => b.classList.toggle('on', p.timeScale === speeds[i]));
    recBtn.classList.toggle('on', recOn);
    recBtn.textContent = recOn ? '■ stop' : '● record';
    recInfo.textContent = events.length ? `${events.length} events, ${((events[events.length - 1]?.t ?? 0) / 1000).toFixed(2)} s` : 'none';
    freeze.checked = p.freeze;
  }
  sync();

  let lastStat = 0;
  return {
    onFrame(book: TurnController) {
      const now = performance.now();
      if (now - lastStat < 100) return;
      lastStat = now;
      const d = o.debug();
      stat.textContent = `${o.stats()}\n${d.canvas}\n${d.page}`;
      const pr = book.progress();
      scrubOut.textContent = pr === null ? '—' : pr.toFixed(3);
      if (pr !== null && document.activeElement !== scrub) scrub.value = String(pr);
    },
    setSources(hasReal: boolean, current: 'placeholders' | 'images') {
      srcSel.hidden = !hasReal;
      srcSel.value = current;
    },
    setReference,
  };
}
