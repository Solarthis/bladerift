/**
 * Gamepad menus: every screen built from HTML buttons is driven with a controller. One polling loop for the page reads
 * every connected pad (any pad drives the menus):
 *   d-pad / left stick  moves the focus to the nearest control that way (held, it repeats); at the edge it scrolls
 *   right stick         scrolls the panel
 *   A                   presses the focused control (a range input steps with left / right instead)
 *   B                   back: the panel's own Escape handling first, then its Back / Close / Keep fighting button
 *                       (the Escape key and the browser's Back press the same button: see pressBack)
 *   Start               in a match: pause (see setPause); on a card in a match: resume; in menus: as A
 *   LB / RB             the previous / next tab where a screen has tabs (Settings)
 *
 * The focus ring shows while a pad is the last thing used (body.pad-nav, styles.css). A screen that reads the pad itself
 * (the hero select) marks its root data-pad-own, and the menu loop leaves it alone. A press is edge-triggered: a button
 * already held when a screen opens (the A that opened it) does nothing there.
 */
import { connectedPads, PAD, swallowPadButtons } from './Controls';

type Key = 'up' | 'down' | 'left' | 'right' | 'a' | 'b' | 'start' | 'lb' | 'rb';
const DIRS = ['up', 'down', 'left', 'right'] as const;
type Dir = (typeof DIRS)[number];

/** Held, a direction repeats: the first repeat after FIRST_MS, then every NEXT_MS. */
const FIRST_MS = 380;
const NEXT_MS = 120;
/** A stick push past this reads as a direction (menus only; the fighter has its own dead zone). */
const STICK = 0.5;
/** Right-stick scrolling: px per frame at a full push. */
const SCROLL = 18;

/** The panels that sit over a screen, the topmost of which takes the pad (the leave card, the move list). */
const OVERLAY = '.modal, .ml-overlay, [aria-modal="true"]';
/** What the pad can focus. */
const FOCUSABLE = 'button, a[href], input:not([type="hidden"]), select, textarea, [tabindex]:not([tabindex="-1"])';
/** B presses the first of these in the active panel (Close, Keep fighting, Back arrows, Cancel, the way out of a result). */
const BACK =
  '[data-ml-close], [data-x="stay"], .hdr .back, .hsel-back, [data-act="back"], .md-back, [data-act="close"], .center-msg [data-act="leave"], .res-acts [data-act="leave"], .md-over [data-act="menu"]';

export type PadListener = (key: Key) => void;

let pauseHandler: (() => void) | null = null;
let connectHandler: ((pad: Gamepad, connected: boolean) => void) | null = null;
const listeners = new Set<PadListener>();

/** Start in a match (no card up) calls this: the app opens its pause / leave card. */
export function setPause(fn: (() => void) | null) {
  pauseHandler = fn;
}

/** A pad plugged in or out (for a toast, or to pause a local match whose player lost their controller). */
export function onPadConnection(fn: ((pad: Gamepad, connected: boolean) => void) | null) {
  connectHandler = fn;
}

/** Every new button press on any pad, before the menu acts on it (the VS card skips on any press). Returns the unsubscribe. */
export function onPadPress(fn: PadListener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

const visible = (el: HTMLElement) => {
  if (el.hidden || el.closest('[hidden], [inert]')) return false;
  if ((el as HTMLButtonElement).disabled) return false;
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return false;
  const st = getComputedStyle(el);
  return st.visibility !== 'hidden' && st.display !== 'none' && st.pointerEvents !== 'none' && Number(st.opacity) > 0.05;
};

/** The panel the pad works in: the topmost overlay, or the screen (null in a match with nothing over it). */
function scope(): HTMLElement | null {
  const overlays = [...document.querySelectorAll<HTMLElement>(OVERLAY)].filter((o) => o.isConnected && o.getClientRects().length);
  if (overlays.length) return overlays[overlays.length - 1];
  if (document.body.dataset.screen === 'game') return null;
  return document.getElementById('ui') ?? document.body;
}

const focusables = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(visible);

function focus(el: HTMLElement) {
  try {
    el.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
  } catch {
    el.focus();
  }
  el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

/** The control the cursor lands on first: the screen's primary action, else the first control. */
function initial(root: HTMLElement): HTMLElement | null {
  const all = focusables(root);
  return all.find((e) => e.matches('.primary, [autofocus]')) ?? all.find((e) => !e.matches('.back, .md-back, .md-end')) ?? all[0] ?? null;
}

/** The focused control inside the panel, if any. */
function current(root: HTMLElement): HTMLElement | null {
  const a = document.activeElement;
  return a instanceof HTMLElement && a !== document.body && root.contains(a) && visible(a) ? a : null;
}

/** The nearest control from `from` in a direction: mostly along it, a little off it. Exported for the tests. */
export function nearest(from: DOMRect, dir: Dir, cands: { el: HTMLElement; r: DOMRect }[]): HTMLElement | null {
  const cx = from.left + from.width / 2;
  const cy = from.top + from.height / 2;
  let best: HTMLElement | null = null;
  let bestScore = Infinity;
  for (const { el, r } of cands) {
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    // along the direction, measured edge to edge so a wide button next to a narrow one still counts as "that way"
    const along = dir === 'right' ? r.left - from.right : dir === 'left' ? from.left - r.right : dir === 'down' ? r.top - from.bottom : from.top - r.bottom;
    const centre = dir === 'right' ? x - cx : dir === 'left' ? cx - x : dir === 'down' ? y - cy : cy - y;
    if (centre <= 4 || along < -Math.min(r.width, r.height, from.width, from.height) / 2) continue;
    // off the line: zero while the two overlap across the direction
    const off =
      dir === 'left' || dir === 'right'
        ? Math.max(0, Math.max(r.top, from.top) - Math.min(r.bottom, from.bottom))
        : Math.max(0, Math.max(r.left, from.left) - Math.min(r.right, from.right));
    const score = Math.max(0, along) + off * 3 + Math.abs(dir === 'left' || dir === 'right' ? y - cy : x - cx) * 0.3;
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }
  return best;
}

/** The scrollable box around an element (or the panel), for scrolling past the last control. */
function scroller(el: HTMLElement | null, root: HTMLElement): HTMLElement | null {
  for (let n: HTMLElement | null = el ?? root; n; n = n.parentElement) {
    const st = getComputedStyle(n);
    if (/(auto|scroll)/.test(st.overflowY + st.overflowX) && (n.scrollHeight > n.clientHeight + 1 || n.scrollWidth > n.clientWidth + 1)) return n;
    if (n === root) break;
  }
  // (a panel whose own children scroll: the first of them that can)
  return [...root.querySelectorAll<HTMLElement>('*')].find((n) => {
    const st = getComputedStyle(n);
    return /(auto|scroll)/.test(st.overflowY) && n.scrollHeight > n.clientHeight + 1;
  }) ?? null;
}

function move(root: HTMLElement, dir: Dir) {
  const cur = current(root);
  if (!cur) {
    const first = initial(root);
    if (first) focus(first);
    return;
  }
  // a slider steps with left / right
  if (cur instanceof HTMLInputElement && cur.type === 'range' && (dir === 'left' || dir === 'right')) {
    if (dir === 'left') cur.stepDown();
    else cur.stepUp();
    cur.dispatchEvent(new Event('input', { bubbles: true }));
    cur.dispatchEvent(new Event('change', { bubbles: true }));
    return;
  }
  const from = cur.getBoundingClientRect();
  const cands = focusables(root)
    .filter((e) => e !== cur)
    .map((el) => ({ el, r: el.getBoundingClientRect() }));
  const next = nearest(from, dir, cands);
  if (next) {
    focus(next);
    return;
  }
  // nothing further that way: scroll the panel instead (a long how-to or move list)
  const box = scroller(cur, root);
  if (!box) return;
  const d = dir === 'up' || dir === 'left' ? -120 : 120;
  if (dir === 'up' || dir === 'down') box.scrollBy({ top: d, behavior: 'smooth' });
  else box.scrollBy({ left: d, behavior: 'smooth' });
}

function press(root: HTMLElement) {
  const cur = current(root);
  if (!cur) {
    const first = initial(root);
    if (first) focus(first);
    return;
  }
  if (cur instanceof HTMLInputElement && (cur.type === 'text' || cur.type === 'search' || cur.type === '')) {
    // a text box: A submits it as Enter does
    cur.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
    return;
  }
  if (cur instanceof HTMLInputElement && cur.type === 'range') return;
  swallowPadButtons();
  cur.click();
}

/** B: the panel's own Escape first (the move list, a key being rebound), then its Back / Close button. Exported for the tests. */
export function padBack(root: HTMLElement) {
  // consume B first: an overlay that handles Escape itself (the move list) resumes the
  // match at once, and a still-held B must not then read as a roll
  swallowPadButtons();
  const target = document.activeElement instanceof HTMLElement ? document.activeElement : document.body;
  const down = new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true });
  target.dispatchEvent(down);
  target.dispatchEvent(new KeyboardEvent('keyup', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
  if (down.defaultPrevented || !root.isConnected) return;
  pressBack(root);
}

/** Presses the panel's way back. False: there is none here (the title, or a match with nothing over it). */
export function pressBack(root = scope()): boolean {
  const btn = root && [...root.querySelectorAll<HTMLElement>(BACK)].find(visible);
  btn?.click();
  return !!btn;
}

/** Tab stays on the open card or panel: past its last control comes its first. With none open it goes its own way. */
export function keepFocus(e: KeyboardEvent) {
  const root = scope();
  if (!root?.matches(OVERLAY)) return;
  const all = focusables(root);
  const at = all.indexOf(document.activeElement as HTMLElement);
  if (at >= 0 && at !== (e.shiftKey ? 0 : all.length - 1)) return;
  e.preventDefault();
  const next = all.at(e.shiftKey ? -1 : 0);
  if (next) focus(next);
}

/** LB / RB: the neighbouring tab. */
function tab(root: HTMLElement, step: -1 | 1) {
  const tabs = [...root.querySelectorAll<HTMLElement>('[role="tab"], [data-tab]')].filter(visible);
  if (tabs.length < 2) return;
  let i = tabs.findIndex((t) => t.getAttribute('aria-selected') === 'true' || t.classList.contains('on'));
  if (i < 0) i = 0;
  const next = tabs[(i + step + tabs.length) % tabs.length];
  const id = next.dataset.tab;
  next.click();
  // the tabs repaint on click: put the focus on the new one so the ring stays where the player is
  const again = id ? root.querySelector<HTMLElement>(`[data-tab="${id}"]`) : next;
  if (again) focus(again);
}

function act(key: Key) {
  for (const fn of listeners) fn(key);
  const root = scope();
  if (!root) {
    // a match with nothing over it: Start pauses
    if (key === 'start') {
      swallowPadButtons();
      pauseHandler?.();
    }
    return;
  }
  if (root.closest('[data-pad-own]') || root.querySelector('[data-pad-own]')) return;
  const inMatch = document.body.dataset.screen === 'game';
  if ((DIRS as readonly string[]).includes(key)) move(root, key as Dir);
  else if (key === 'a') press(root);
  else if (key === 'b' || (key === 'start' && inMatch)) padBack(root);
  else if (key === 'start') press(root);
  else if (key === 'lb') tab(root, -1);
  else if (key === 'rb') tab(root, 1);
}

let started = false;

/** Start the menu loop (once per page). */
export function startPadNav() {
  if (started || typeof window === 'undefined') return;
  started = true;
  const seen: Partial<Record<Key, boolean>> = {};
  const again: Partial<Record<Key, number>> = {};
  let primed = false;

  addEventListener('gamepadconnected', (e) => connectHandler?.((e as GamepadEvent).gamepad, true));
  addEventListener('gamepaddisconnected', (e) => connectHandler?.((e as GamepadEvent).gamepad, false));
  // a mouse, a finger or a key takes over from the pad: the ring goes until the pad is used again
  const off = () => document.body.classList.remove('pad-nav');
  addEventListener('pointerdown', off, true);
  addEventListener('keydown', (e) => e.isTrusted && off(), true);

  const loop = (now: number) => {
    requestAnimationFrame(loop);
    if (document.visibilityState === 'hidden') return;
    const pads = connectedPads();
    if (!pads.length) {
      for (const k of Object.keys(seen) as Key[]) seen[k] = false;
      return;
    }
    const btn = (i: number) => pads.some((p) => !!p.buttons[i]?.pressed);
    const axis = (i: number) => {
      let v = 0;
      for (const p of pads) if (Math.abs(p.axes[i] ?? 0) > Math.abs(v)) v = p.axes[i] ?? 0;
      return v;
    };
    const input: Record<Key, boolean> = {
      up: btn(PAD.up) || axis(1) < -STICK,
      down: btn(PAD.down) || axis(1) > STICK,
      left: btn(PAD.left) || axis(0) < -STICK,
      right: btn(PAD.right) || axis(0) > STICK,
      a: btn(PAD.a),
      b: btn(PAD.b),
      start: btn(PAD.start),
      lb: btn(PAD.lb),
      rb: btn(PAD.rb),
    };
    // the first frame only records what is held: a button already down when the page (or a pad) appears does nothing
    if (!primed) {
      primed = true;
      for (const k of Object.keys(input) as Key[]) seen[k] = input[k];
      return;
    }
    const root = scope();
    const used = (Object.keys(input) as Key[]).some((k) => input[k]);
    if (used && root) document.body.classList.add('pad-nav');
    // the right stick scrolls the panel under the cursor
    const ry = axis(3);
    if (root && Math.abs(ry) > 0.3 && !root.querySelector('[data-pad-own]')) scroller(current(root), root)?.scrollBy({ top: ry * SCROLL });
    for (const k of Object.keys(input) as Key[]) {
      if (!input[k]) {
        seen[k] = false;
        continue;
      }
      const dir = (DIRS as readonly string[]).includes(k);
      if (!seen[k]) {
        seen[k] = true;
        again[k] = now + FIRST_MS;
        act(k);
      } else if (dir && now >= (again[k] ?? 0)) {
        again[k] = now + NEXT_MS;
        // (in a match the stick is the fighter's: only a card over it repeats)
        act(k);
      }
    }
    // a pad in use and a new screen with no cursor: the cursor lands on its first control
    if (root && document.body.classList.contains('pad-nav') && !current(root) && !root.querySelector('[data-pad-own]')) {
      const first = initial(root);
      if (first) focus(first);
    }
  };
  requestAnimationFrame(loop);
}
