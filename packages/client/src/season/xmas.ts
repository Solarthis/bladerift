/**
 * The Christmas theme, loaded only in its season (see season.ts). Each export dresses a screen just drawn and returns
 * what takes it all off again. Vector shapes painted here: no asset to download. With reduced motion nothing moves.
 */
import { sfx } from '../audio/Sfx';
import { prefs } from '../ui/prefs';
import { Lane, Santa, teamHeight } from './santa';
import { snowfall } from './snow';
import { garland, garlandDrop, logoSnow } from './xmasTitle';
import './xmas.css';

/** The arenas' part of the theme. */
export { dressed, snowfall as stageSnow } from './xmasArena';

const stillness = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** One flake for this many square px, at most 120 (half of that on Low graphics). */
const flakes = (w: number, h: number, each: number) => Math.round(Math.min(120, (w * h) / each) * (prefs().quality === 'low' ? 0.5 : 1));

/** Santa's first pass over the title, then the pause between two. */
const FIRST_MS = 2500;
const PAUSE_MS = [40_000, 60_000] as const;
const REDRAW_MS = 200;

/** title-key.jpg: its size, how `.title-art` places it (cover, centred, 35 % down), and the moon painted on it. */
const PICTURE = { w: 1600, h: 900, down: 0.35, moon: { x: 0.181 * 1600, y: 0.345 * 900, r: 0.043 * 1600 } };

/** The still pieces as last drawn, for a title of `size`: coming back to it hangs the same ones. */
let made: { size: string; garland: HTMLElement; caps: HTMLElement } | null = null;

/** The layer the snow and Santa are in, the size of its screen. */
function skyLayer(...inside: HTMLElement[]): HTMLElement {
  const sky = document.createElement('div');
  sky.className = 'x-sky';
  sky.setAttribute('aria-hidden', 'true');
  sky.append(...inside);
  return sky;
}

/** Where the painted moon is on the title now (the picture drifts slowly), in px of the screen. */
function moonOn(art: HTMLElement) {
  const W = art.offsetWidth;
  const H = art.offsetHeight;
  const s = Math.max(W / PICTURE.w, H / PICTURE.h);
  const x = (W - PICTURE.w * s) / 2 + PICTURE.moon.x * s;
  const y = (H - PICTURE.h * s) * PICTURE.down + PICTURE.moon.y * s;
  // (the drift scales and moves the picture about its middle)
  const at = new DOMMatrix(getComputedStyle(art).transform).transformPoint({ x: x - W / 2, y: y - H / 2 });
  return { x: art.offsetLeft + W / 2 + at.x, y: art.offsetTop + H / 2 + at.y, r: PICTURE.moon.r * s };
}

/** Santa's lane over the title: level past the moon, then up between the garland and the logo. */
function titleLane(root: HTMLElement, art: HTMLElement, logo: HTMLElement): { lane: Lane; moonAt: number } {
  const w = root.clientWidth;
  const moon = moonOn(art);
  const team = Math.round(clamp(moon.r * 3.4, 150, 300));
  const over = (garlandDrop(root.clientHeight) + logo.getBoundingClientRect().top - root.getBoundingClientRect().top) / 2;
  // (an upright screen crops the moon away: then he crosses the open sky over the logo)
  const seen = moon.x - moon.r > 0;
  const span = w + team * 2;
  const at = (p: number) => {
    const x = span * p - team;
    const t = seen ? clamp((x - moon.x) / (w * 0.48 - moon.x), 0, 1) : 1;
    return [x, moon.y + (over - moon.y) * t * t * (3 - 2 * t) + Math.sin(p * 22) * 3] as const;
  };
  return { lane: { w: team, at }, moonAt: ((seen ? moon.x : w / 2) + team) / span };
}

/** The title: garland, snow on the logo, snowfall, and Santa crossing the moon now and then (tap him for gifts). */
export function title(root: HTMLElement): () => void {
  const art = root.querySelector<HTMLElement>('.title-art');
  const logo = root.querySelector<HTMLElement>('.logo');
  if (!art || !logo) return () => {};
  const still = stillness();
  const snow = still ? null : snowfall();
  const sky = snow ? skyLayer(snow.el) : skyLayer();
  const santa = new Santa(sky);
  root.classList.add('x-title');
  root.querySelector('.title-bg')?.after(sky);
  let hung: typeof made = null;
  let timer = 0;
  let over = false;

  const unhang = () => {
    hung?.garland.remove();
    hung?.caps.remove();
  };
  const draw = () => {
    const w = root.clientWidth;
    const h = root.clientHeight;
    const size = `${w}x${h}`;
    if (over || hung?.size === size) return;
    unhang();
    hung = made = made?.size === size ? made : { size, garland: garland(w, h), caps: logoSnow(logo) };
    root.append(hung.garland);
    logo.prepend(hung.caps);
    snow?.fit(w, h, flakes(w, h, 4200));
    // (a flight under way keeps the old size's lane: it ends here, and the next one takes the new)
    santa.land();
    if (still) {
      const { lane, moonAt } = titleLane(root, art, logo);
      santa.park(lane, moonAt);
    }
  };
  const resized = new ResizeObserver(() => {
    clearTimeout(timer);
    timer = window.setTimeout(draw, REDRAW_MS);
  });
  // (the letters are read off the page and the snow on them is kept, so nothing is drawn before their font is in)
  const begin = () => {
    draw();
    if (!over) resized.observe(root);
  };
  const css = getComputedStyle(logo);
  void document.fonts.load(`${css.fontSize} ${css.fontFamily}`, logo.textContent ?? '').then(begin, begin);

  let next = 0;
  const fly = () => {
    if (!document.hidden) santa.fly(titleLane(root, art, logo).lane);
    next = window.setTimeout(fly, PAUSE_MS[0] + Math.random() * (PAUSE_MS[1] - PAUSE_MS[0]));
  };
  if (!still) next = window.setTimeout(fly, FIRST_MS);

  const tap = (e: PointerEvent) => {
    if ((e.target as Element).closest('button, a') || !santa.hit(e.clientX, e.clientY)) return;
    sfx.play('bells');
    santa.dropGifts();
  };
  root.addEventListener('pointerdown', tap);

  return () => {
    over = true;
    resized.disconnect();
    clearTimeout(timer);
    clearTimeout(next);
    root.removeEventListener('pointerdown', tap);
    santa.land();
    snow?.stop();
    sky.remove();
    unhang();
    root.classList.remove('x-title');
  };
}

/** After a win: light snow behind the cards, and Santa flies once across the sky over them. */
export function win(root: HTMLElement): () => void {
  if (stillness()) return () => {};
  const w = root.clientWidth;
  const h = root.clientHeight;
  const cards = root.querySelector('.results h1, .md-over-card')?.getBoundingClientRect().top ?? 0;
  const team = Math.round(clamp(w * 0.2, 150, 280));
  const y = Math.max(teamHeight(team) * 0.6, (cards - root.getBoundingClientRect().top) / 2);
  const snow = snowfall();
  snow.fit(w, h, flakes(w, h, 9000));
  const sky = skyLayer(snow.el);
  root.classList.add('x-win');
  root.prepend(sky);
  const santa = new Santa(sky);
  santa.fly({ w: team, at: (p) => [(w + team * 2) * p - team, y - Math.sin(p * Math.PI) * h * 0.015 + Math.sin(p * 22) * 3] });
  return () => {
    santa.land();
    snow.stop();
    sky.remove();
    root.classList.remove('x-win');
  };
}
