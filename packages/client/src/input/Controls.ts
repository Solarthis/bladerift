/**
 * Fighter input: keyboard (one player, or two sharing a keyboard), gamepads and touch (floating joystick + a thumb
 * cluster of nine tiles: two attacks, skill, jump, roll, block, stance, heal and the Rift Art). Each local fighter reads one
 * InputSource per tick.
 *
 * The player prefs that shape input (read defensively, see controlPrefs()): `keys` (a solo keyboard remap), `touchScale`,
 * `touchOpacity` and `leftHanded` (the touch layout). Call refreshControls() after a Settings change so a match in
 * progress picks it up.
 */
import { Btn } from '@bladerift/shared';
import { buzz, prefs } from '../ui/prefs';

export interface Intent {
  moveX: number;
  moveY: number;
  buttons: number;
}

export type KeyScheme = 'solo' | 'p1' | 'p2';

export interface KeyMap {
  left: string[];
  right: string[];
  down: string[];
  jump: string[];
  a: string[];
  b: string[];
  skill: string[];
  roll: string[];
  heal: string[];
  special: string[];
  block: string[];
  stance: string[];
}

/** A keyboard remap: per solo action, the KeyboardEvent.code values that replace its default keys (up to four). */
export type KeyOverrides = Partial<Record<keyof KeyMap, string[]>>;

export const KEYMAPS: Record<KeyScheme, KeyMap> = {
  solo: {
    left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'], down: ['KeyS', 'ArrowDown'], jump: ['KeyW', 'ArrowUp', 'Space'],
    a: ['KeyJ', 'KeyZ'], b: ['KeyK', 'KeyX'], skill: ['KeyL', 'KeyC'], roll: ['ShiftLeft', 'ShiftRight', 'KeyI'], heal: ['KeyH', 'KeyQ'],
    special: ['KeyU', 'KeyV', 'KeyE'], block: ['KeyO', 'KeyF'], stance: ['KeyR', 'KeyB'],
  },
  p1: {
    left: ['KeyA'], right: ['KeyD'], down: ['KeyS'], jump: ['KeyW'], a: ['KeyF'], b: ['KeyG'], skill: ['KeyH'], roll: ['ShiftLeft'], heal: ['KeyR'],
    special: ['KeyT'], block: ['KeyY'], stance: ['KeyE'],
  },
  p2: {
    left: ['ArrowLeft'], right: ['ArrowRight'], down: ['ArrowDown'], jump: ['ArrowUp'], a: ['Comma', 'Numpad1'], b: ['Period', 'Numpad2'],
    skill: ['Slash', 'Numpad3'], roll: ['ShiftRight', 'Numpad0'], heal: ['Quote', 'NumpadAdd'],
    special: ['Backslash', 'Numpad4', 'Enter'], block: ['Semicolon', 'Numpad5'], stance: ['KeyL', 'Numpad6'],
  },
};

/** Human-readable key names for the how-to screen. */
export const KEY_LABEL: Record<KeyScheme, Record<keyof KeyMap, string>> = {
  solo: { left: 'A / ←', right: 'D / →', down: 'S / ↓', jump: 'W / ↑ / Space', a: 'J', b: 'K', skill: 'L', roll: 'Shift', heal: 'H', special: 'U / E', block: 'O / F', stance: 'R / B' },
  p1: { left: 'A', right: 'D', down: 'S', jump: 'W', a: 'F', b: 'G', skill: 'H', roll: 'Left Shift', heal: 'R', special: 'T', block: 'Y', stance: 'E' },
  p2: { left: '←', right: '→', down: '↓', jump: '↑', a: ', or Num 1', b: '. or Num 2', skill: '/ or Num 3', roll: 'Right Shift / Num 0', heal: "' or Num +", special: '\\ / Num 4 / Enter', block: '; / Num 5', stance: 'L / Num 6' },
};

/** Every key a fighter uses: none of them may scroll the page or press a focused button during a duel. */
const GAME_KEYS = new Set<string>(Object.values(KEYMAPS).flatMap((m) => Object.values(m).flat()));

const CODE_NAME: Record<string, string> = {
  ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Space: 'Space', ShiftLeft: 'Left Shift', ShiftRight: 'Right Shift',
  ControlLeft: 'Left Ctrl', ControlRight: 'Right Ctrl', AltLeft: 'Left Alt', AltRight: 'Right Alt', Enter: 'Enter', NumpadEnter: 'Num Enter',
  NumpadAdd: 'Num +', NumpadSubtract: 'Num -', NumpadMultiply: 'Num *', NumpadDivide: 'Num /', NumpadDecimal: 'Num .', Comma: ',',
  Period: '.', Slash: '/', Backslash: '\\', Quote: "'", Semicolon: ';', BracketLeft: '[', BracketRight: ']', Minus: '-', Equal: '=',
  Backquote: '`', Tab: 'Tab', Backspace: 'Backspace',
};

/** A KeyboardEvent.code as a short key name for the how-to screen ('KeyW' is W, 'Numpad3' is Num 3). */
export function codeLabel(code: string): string {
  if (CODE_NAME[code]) return CODE_NAME[code];
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit[0-9]$/.test(code)) return code.slice(5);
  if (/^Numpad[0-9]$/.test(code)) return `Num ${code.slice(6)}`;
  return code;
}

// ---------------------------------------------------------------- prefs

/** The control prefs, with defaults. */
export interface ControlPrefs {
  keys: KeyOverrides;
  /** Touch buttons and stick size, 0.6..1.6 (1 = the layout in hud.css). */
  touchScale: number;
  /** Touch button opacity, 0.2..1 (0.9 = the layout in hud.css). */
  touchOpacity: number;
  /** The stick on the right and the buttons on the left. */
  leftHanded: boolean;
}

const DEFAULT_TOUCH_OPACITY = 0.9;
const CODE = /^[A-Za-z0-9]{1,20}$/;

/** Only well-formed remaps survive: a known action, one to four plain key codes, no duplicates. Anything else is dropped. */
function parseKeys(v: unknown): KeyOverrides {
  const out: KeyOverrides = {};
  if (!v || typeof v !== 'object') return out;
  const rec = v as Record<string, unknown>;
  for (const action of Object.keys(KEYMAPS.solo) as (keyof KeyMap)[]) {
    const raw = rec[action];
    const arr: unknown[] = typeof raw === 'string' ? [raw] : Array.isArray(raw) ? raw : [];
    const codes = Array.from(new Set(arr.filter((c): c is string => typeof c === 'string' && CODE.test(c)))).slice(0, 4);
    if (codes.length) out[action] = codes;
  }
  return out;
}

/** The control prefs, read defensively: a missing, junk or out-of-range value falls back to its default. */
export function controlPrefs(): ControlPrefs {
  let p: Record<string, unknown> = {};
  try {
    p = (prefs() as unknown as Record<string, unknown>) ?? {};
  } catch {
    /* unreadable prefs: the defaults */
  }
  const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d);
  return {
    keys: parseKeys(p.keys),
    touchScale: num(p.touchScale, 0.6, 1.6, 1),
    touchOpacity: num(p.touchOpacity, 0.2, 1, DEFAULT_TOUCH_OPACITY),
    leftHanded: p.leftHanded === true,
  };
}

/** The solo bindings with a remap merged over the defaults: an action the remap names uses its new keys only. */
function soloWith(keys: KeyOverrides): KeyMap {
  const m: KeyMap = { ...KEYMAPS.solo };
  const taken = new Set<string>();
  for (const action of Object.keys(keys) as (keyof KeyMap)[]) {
    const codes = keys[action];
    if (codes) {
      m[action] = codes;
      for (const c of codes) taken.add(c);
    }
  }
  // (an action left on its defaults gives up a key the player remapped to something else: a new default never doubles up)
  for (const action of Object.keys(m) as (keyof KeyMap)[]) if (!keys[action]) m[action] = m[action].filter((c) => !taken.has(c));
  return m;
}

/** The bindings in use now: the defaults with the solo remap merged over them (kept in sync by loadKeys()). */
let active: Record<KeyScheme, KeyMap> = KEYMAPS;

function loadKeys() {
  active = { ...KEYMAPS, solo: soloWith(controlPrefs().keys) };
  GAME_KEYS.clear();
  for (const m of Object.values(active)) for (const codes of Object.values(m)) for (const c of codes) GAME_KEYS.add(c);
}

/** The bindings a scheme uses now (the solo remap included). */
export function keyBindings(scheme: KeyScheme): KeyMap {
  return active[scheme];
}

/** How-to labels for a scheme. A remapped solo action is named from its key codes; the rest keep the hand-written names. */
export function keyLabels(scheme: KeyScheme): Record<keyof KeyMap, string> {
  const labels = { ...KEY_LABEL[scheme] };
  if (scheme !== 'solo') return labels;
  const remap = controlPrefs().keys;
  const m = soloWith(remap);
  for (const action of Object.keys(remap) as (keyof KeyMap)[]) labels[action] = m[action].map(codeLabel).join(' / ');
  return labels;
}

/**
 * Re-read the control prefs and apply them: the solo keyboard remap, and every touch layout on screen (size, opacity,
 * handedness). Call after a Settings change; a match in progress picks the change up at once.
 */
export function refreshControls() {
  loadKeys();
  for (const t of liveTouch) t.refresh();
}

/** The touch controls are mirrored (stick on the right): the HUD's side-of-screen maths must follow (see GameScene). */
export const touchLeftHanded = () => controlPrefs().leftHanded;

// ---------------------------------------------------------------- keyboard, pads, merge

const held = new Set<string>();
let keysBound = false;
function bindKeys() {
  if (keysBound) return;
  keysBound = true;
  addEventListener('keydown', (e) => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    held.add(e.code);
    if (document.body.dataset.screen === 'game' && GAME_KEYS.has(e.code)) {
      e.preventDefault();
      // a focused button would take Enter or Space as a click (the pause button, say)
      const a = document.activeElement;
      if (a instanceof HTMLButtonElement) a.blur();
    }
  });
  addEventListener('keyup', (e) => {
    held.delete(e.code);
    if (document.body.dataset.screen === 'game' && GAME_KEYS.has(e.code)) e.preventDefault();
  });
  addEventListener('blur', () => held.clear());
}

const any = (codes: string[]) => codes.some((c) => held.has(c));

export interface InputSource {
  read(): Intent;
  destroy(): void;
}

export class KeyboardSource implements InputSource {
  constructor(readonly scheme: KeyScheme) {
    bindKeys();
    // a new source takes the prefs as they stand now (a remap may have changed since the last match)
    loadKeys();
  }
  read(): Intent {
    const m = active[this.scheme];
    let b = 0;
    if (any(m.jump)) b |= Btn.Jump;
    if (any(m.a)) b |= Btn.A;
    if (any(m.b)) b |= Btn.B;
    if (any(m.skill)) b |= Btn.Skill;
    if (any(m.roll)) b |= Btn.Roll;
    if (any(m.heal)) b |= Btn.Heal;
    if (any(m.special)) b |= Btn.Special;
    if (any(m.block)) b |= Btn.Block;
    if (any(m.stance)) b |= Btn.Stance;
    return { moveX: (any(m.right) ? 1 : 0) - (any(m.left) ? 1 : 0), moveY: any(m.down) ? 1 : 0, buttons: b };
  }
  destroy() {}
}

// ---------------------------------------------------------------- gamepads

/**
 * Gamepads use the browser's standard mapping (Xbox names; PlayStation in brackets):
 *   A (Cross) jump, X (Square) light, Y (Triangle) heavy, B (Circle) roll, RB (R1) skill, LB (L1) heal, LT (L2) block,
 *   RT (R2) Rift Art, right-stick click or View / Back (Share) stance. Left stick or d-pad moves, down crouches / plunges.
 *   Start (Options) pauses a match. In menus the d-pad or left stick moves the cursor, A confirms, B goes back (see PadNav).
 */
export const PAD = {
  a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, lt: 6, rt: 7, view: 8, start: 9, ls: 10, rs: 11, up: 12, down: 13, left: 14, right: 15,
} as const;

/** The gamepad layout for the how-to and settings screens: [action, Xbox button, PlayStation button]. */
export const PAD_LABELS: [string, string, string][] = [
  ['Move · crouch', 'Left stick / D-pad', 'Left stick / D-pad'],
  ['Jump', 'A', 'Cross'],
  ['Light attack', 'X', 'Square'],
  ['Heavy attack', 'Y', 'Triangle'],
  ['Roll / air dash', 'B', 'Circle'],
  ['Skill', 'RB', 'R1'],
  ['Heal flask', 'LB', 'L1'],
  ['Block · perfect block', 'LT', 'L2'],
  ['Rift Art', 'RT', 'R2'],
  ['Stance', 'R3 / View', 'R3 / Share'],
  ['Pause', 'Start', 'Options'],
];

/** The connected gamepads, in the order the browser numbered them (the first is player 1's). */
export function connectedPads(): Gamepad[] {
  let all: (Gamepad | null)[] = [];
  try {
    all = typeof navigator.getGamepads === 'function' ? Array.from(navigator.getGamepads()) : [];
  } catch {
    // (a page without the gamepad permission throws)
  }
  return all.filter((p): p is Gamepad => !!p && p.connected).sort((a, b) => a.index - b.index);
}

/** Buttons a menu press already used (pad index to button numbers): the fighter ignores them until they are released, so
 * the A that pressed Keep fighting or Fight! never lands as a jump. */
const swallowed = new Map<number, Set<number>>();

/** Every button held now on any pad is the menu's: no fighter reads it until it is let go. */
export function swallowPadButtons() {
  for (const p of connectedPads()) {
    const held = new Set<number>();
    p.buttons.forEach((b, i) => b.pressed && held.add(i));
    if (held.size) swallowed.set(p.index, held);
  }
}

/** The left stick's dead zone (radial) and the push that reads as a full run; past the dead zone a push is a walk that
 * grows to a run, as on the touch stick. */
const PAD_DEAD = 0.25;
const PAD_FULL = 0.85;
const PAD_WALK = 0.35;
/** The down push that crouches, plunges and drops through a ledge (the sim reads down past 0.5). */
const PAD_DOWN = 0.5;

/** One gamepad's fighter input (null: no pad). Exported for the tests. */
export function padIntent(p: Gamepad | null | undefined): Intent {
  if (!p) return { moveX: 0, moveY: 0, buttons: 0 };
  const sw = swallowed.get(p.index);
  const btn = (i: number) => {
    const on = !!p.buttons[i]?.pressed;
    if (sw?.has(i)) {
      if (on) return false;
      sw.delete(i);
    }
    return on;
  };
  const rx = Number.isFinite(p.axes[0]) ? p.axes[0] : 0;
  const ry = Number.isFinite(p.axes[1]) ? p.axes[1] : 0;
  let x = 0;
  let y = 0;
  if (Math.hypot(rx, ry) >= PAD_DEAD) {
    const ax = Math.abs(rx);
    if (ax >= PAD_DEAD * 0.7) x = Math.sign(rx) * Math.min(1, PAD_WALK + ((1 - PAD_WALK) * (ax - PAD_DEAD * 0.7)) / (PAD_FULL - PAD_DEAD * 0.7));
    y = ry > PAD_DOWN ? 1 : 0;
  }
  if (btn(PAD.left)) x = -1;
  if (btn(PAD.right)) x = 1;
  if (btn(PAD.down)) y = 1;
  let b = 0;
  if (btn(PAD.a) || btn(PAD.up)) b |= Btn.Jump;
  if (btn(PAD.x)) b |= Btn.A;
  if (btn(PAD.y)) b |= Btn.B;
  if (btn(PAD.rt)) b |= Btn.Special;
  if (btn(PAD.lt)) b |= Btn.Block;
  if (btn(PAD.rs) || btn(PAD.view)) b |= Btn.Stance;
  if (btn(PAD.rb)) b |= Btn.Skill;
  if (btn(PAD.b)) b |= Btn.Roll;
  if (btn(PAD.lb)) b |= Btn.Heal;
  return { moveX: x, moveY: y, buttons: b };
}

/**
 * A fighter's gamepad. `slot` is which connected pad it reads (0: the first one connected, 1: the second), looked up on
 * every read, so a pad unplugged and plugged back in (whatever number the browser gives it) carries on. 'any' reads every
 * connected pad (one player on the device: any controller plays).
 */
export class GamepadSource implements InputSource {
  constructor(readonly slot: number | 'any') {}
  read(): Intent {
    const pads = connectedPads();
    if (this.slot !== 'any') return padIntent(pads[this.slot]);
    let mx = 0;
    let my = 0;
    let b = 0;
    for (const p of pads) {
      const i = padIntent(p);
      if (Math.abs(i.moveX) > Math.abs(mx)) mx = i.moveX;
      if (i.moveY > my) my = i.moveY;
      b |= i.buttons;
    }
    return { moveX: mx, moveY: my, buttons: b };
  }
  destroy() {}
}

/** Several sources merged (keyboard + gamepad for one player). */
export class MergedSource implements InputSource {
  constructor(private sources: InputSource[]) {}
  read(): Intent {
    let mx = 0;
    let my = 0;
    let b = 0;
    for (const s of this.sources) {
      const i = s.read();
      if (Math.abs(i.moveX) > Math.abs(mx)) mx = i.moveX;
      if (i.moveY > my) my = i.moveY;
      b |= i.buttons;
    }
    return { moveX: mx, moveY: my, buttons: b };
  }
  destroy() {
    for (const s of this.sources) s.destroy();
  }
}

// ---------------------------------------------------------------- touch

export interface TouchButtonState {
  aIcon: string;
  bIcon: string;
  /** The weapon the STANCE tile switches to (its icon). */
  stanceIcon: string;
  skillIcon: string;
  artIcon: string;
  /** Cooldowns 0..1 (1 = just used). */
  skillCd: number;
  rollCd: number;
  /** An overheated ranged weapon cooling (1 = just overheated, 0 = ready): sweeps the attack buttons. */
  reload: number;
  /** The Sun Crescent recharging (1 = just thrown): sweeps the heavy button only. */
  crescent: number;
  flask: number;
  /** Rift gauge 0..1 (1 = the Art is ready). */
  rift: number;
}

// square, framed image tiles (the art carries the meaning; the two attacks share the hero's weapon art, so they carry a
// small caption: the light combo and the heavy strike)
const BUTTONS: { id: string; bit: number; label: string; cls: string }[] = [
  { id: 'a', bit: Btn.A, label: 'Light', cls: 'tb-a' },
  { id: 'b', bit: Btn.B, label: 'Heavy', cls: 'tb-b' },
  { id: 'skill', bit: Btn.Skill, label: '', cls: 'tb-skill' },
  { id: 'jump', bit: Btn.Jump, label: '', cls: 'tb-jump' },
  { id: 'roll', bit: Btn.Roll, label: '', cls: 'tb-roll' },
  { id: 'block', bit: Btn.Block, label: '', cls: 'tb-block' },
  { id: 'stance', bit: Btn.Stance, label: '', cls: 'tb-stance' },
  { id: 'heal', bit: Btn.Heal, label: '', cls: 'tb-heal' },
  { id: 'art', bit: Btn.Special, label: '', cls: 'tb-art' },
];

/** A tile's column on the 3x3 grid, counted from the right as hud.css places it (mirrored when left-handed). */
const COLUMN: Record<string, number> = { a: 0, b: 0, heal: 0, skill: 1, jump: 1, art: 1, roll: 2, block: 2, stance: 2 };

/** The first time a device's Art glows, one hint says how to use it. Kept in localStorage, guarded. */
const HINT_KEY = 'bladerift.hint.artHold.v1';
let hintShownThisPage = false;
function hintSeen(): boolean {
  if (hintShownThisPage) return true;
  try {
    return localStorage.getItem(HINT_KEY) === '1';
  } catch {
    return false;
  }
}
function markHintSeen() {
  hintShownThisPage = true;
  try {
    localStorage.setItem(HINT_KEY, '1');
  } catch {
    // storage blocked: the page-level flag still keeps it to once
  }
}

/** The stick's radius at scale 1 (px). */
const STICK_R = 46;
/** The stick's dead zone, with hysteresis: a resting thumb never creeps the hero along (it must pass STICK_ON to start
 * moving and fall under STICK_OFF to stop), and past it the push is rescaled so a firm push is a full run. */
const STICK_ON = 0.34;
const STICK_OFF = 0.24;
const STICK_FULL = 0.8;
/** The down push that reads as down (the stick's units: 1 = the full radius). */
const DOWN = 0.6;
/** A button pressed or tapped in the last CHORD_MS (ms) reads the stick with the looser thresholds below, so a push down
 * (launcher: down + Light) or forward (throw: forward + Heavy) lands together with the tap, even a frame late. */
const CHORD_MS = 160;
const CHORD_ON = 0.2;
const CHORD_DOWN = 0.3;
/** With a button in the chord, a push past the dead zone reads at least this firm (the sim turns and throws past 0.5). */
const CHORD_FWD = 0.6;

/** A finger that began on `el` (or inside it) is still on the screen. */
const onScreen = (e: TouchEvent, el: HTMLElement) => Array.prototype.some.call(e.touches, (t: Touch) => el.contains(t.target as Node));

/** Every touch layout on screen, so refreshControls() can re-lay them out. */
const liveTouch = new Set<TouchSource>();

/** On-screen controls: a floating joystick on the left half, the thumb cluster on the right (mirrored when left-handed). */
export class TouchSource implements InputSource {
  readonly root: HTMLElement;
  private stick = { id: -1, ox: 0, oy: 0, x: 0, y: 0 };
  /** The stick is past its dead zone (see STICK_ON / STICK_OFF). */
  private moving = false;
  /** The tile each finger on the cluster went down on (pointerId to button). */
  private pressed = new Map<number, (typeof BUTTONS)[number]>();
  /** Buttons pressed since the last read: a tap quicker than a frame (down and up between two reads) still counts once. */
  private tapped = 0;
  /** performance.now() until which the chord thresholds apply (set by each button press, see CHORD_MS). */
  private chordUntil = 0;
  /** The control prefs in use (see refresh()). */
  private scale = 1;
  private opacity = DEFAULT_TOUCH_OPACITY;
  private left = false;
  /** The Art tile glows and the heal flask is empty: their own opacity rules win over the pref. */
  private artReady = false;
  private flaskEmpty = false;
  private zone: HTMLElement;
  private knob: HTMLElement;
  private base: HTMLElement;
  private arrow: HTMLElement;
  private hint: HTMLElement;
  private hintTimer = 0;
  private artWasReady = false;
  private btnEls = new Map<string, HTMLElement>();
  /** Window listeners (see the constructor), removed by destroy(). */
  private offWindow: () => void;

  constructor(parent: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'touch';
    this.root.innerHTML = `<div class="stick-zone"><div class="stick-base">
        <i class="sd sd-u"></i><i class="sd sd-d"></i><i class="sd sd-l"></i><i class="sd sd-r"></i>
        <b class="stick-arrow"></b><div class="stick-knob"></div>
      </div></div>
      <div class="tbuttons">${BUTTONS.map((b) => `<div class="tb ${b.cls}" data-b="${b.id}"><i></i><span>${b.label}</span><em></em></div>`).join('')}</div>
      <div class="touch-hint" role="note">Tap the art tile when it glows</div>`;
    parent.appendChild(this.root);
    this.zone = this.root.querySelector<HTMLElement>('.stick-zone')!;
    this.knob = this.root.querySelector('.stick-knob')!;
    this.base = this.root.querySelector('.stick-base')!;
    this.arrow = this.root.querySelector('.stick-arrow')!;
    this.hint = this.root.querySelector('.touch-hint')!;
    for (const el of this.root.querySelectorAll<HTMLElement>('.tb')) this.btnEls.set(el.dataset.b!, el);
    // the stance tile shows the weapon it switches to; a small swap badge in its corner says what the tile does
    const badge = document.createElement('b');
    badge.className = 'tb-badge';
    badge.style.backgroundImage = 'url(assets/art/i-stance.jpg)';
    this.btnEls.get('stance')!.appendChild(badge);
    const zone = this.zone;
    zone.addEventListener('pointerdown', (e) => {
      // a new thumb on the stick takes it over: a finger whose release never arrived (iOS drops it now and then, e.g. under
      // a system gesture) would otherwise hold the stick at its last push, the hero walking on and facing that way, and
      // shut every later thumb out of the stick
      if (this.stick.id >= 0 && this.stick.id !== e.pointerId) this.endStick(this.stick.id);
      zone.setPointerCapture(e.pointerId);
      this.stick = { id: e.pointerId, ox: e.clientX, oy: e.clientY, x: 0, y: 0 };
      this.base.style.left = e.clientX + 'px';
      this.base.style.top = e.clientY + 'px';
      this.base.style.opacity = String(Math.min(1, this.opacity + 0.1));
      this.base.classList.add('on');
      e.preventDefault();
    });
    zone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.stick.id) return;
      const R = this.radius();
      let dx = e.clientX - this.stick.ox;
      let dy = e.clientY - this.stick.oy;
      const d = Math.hypot(dx, dy);
      if (d > R) {
        // the base follows a thumb that slides past its edge
        this.stick.ox += (dx / d) * (d - R);
        this.stick.oy += (dy / d) * (d - R);
        this.base.style.left = this.stick.ox + 'px';
        this.base.style.top = this.stick.oy + 'px';
        dx = (dx / d) * R;
        dy = (dy / d) * R;
      }
      this.stick.x = dx / R;
      this.stick.y = dy / R;
      // the knob sits in the base, which is scaled as a whole: its own offset is in unscaled px
      this.knob.style.transform = `translate(${dx / this.scale}px, ${dy / this.scale}px)`;
      this.aim(dx, dy);
    });
    const end = (e: PointerEvent) => this.endStick(e.pointerId);
    zone.addEventListener('pointerup', end);
    zone.addEventListener('pointercancel', end);
    zone.addEventListener('lostpointercapture', end);
    // the touch events are the second witness: a touch that began on the stick zone and has left the screen is in no
    // touches list any more, whatever became of its pointer events. No finger left that began on the zone: the stick lets go
    const touchEnd = (e: TouchEvent) => {
      if (!onScreen(e, zone)) this.endStick(this.stick.id);
    };
    zone.addEventListener('touchend', touchEnd);
    zone.addEventListener('touchcancel', touchEnd);
    for (const b of BUTTONS) {
      const el = this.btnEls.get(b.id)!;
      el.addEventListener('pointerdown', (e) => {
        el.setPointerCapture(e.pointerId);
        this.pressed.set(e.pointerId, b);
        this.tapped |= b.bit;
        this.chordUntil = performance.now() + CHORD_MS;
        el.classList.add('down');
        // .down is full opaque; the inline opacity would hide it, so it is set back on release
        el.style.opacity = '1';
        this.ripple(el, e);
        buzz(8);
        e.preventDefault();
      });
      const up = (e: PointerEvent) => this.release(e.pointerId);
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
      // the capture can end without a pointerup reaching the tile: the K.O. fade sets pointer-events: none on it, and
      // the browser may take the touch for a gesture. That finger's release is never seen, so it is let go now
      el.addEventListener('lostpointercapture', up);
      // (and the touch events' witness, as for the stick: no finger left on this tile, nothing holds it)
      const tileEnd = (e: TouchEvent) => {
        if (onScreen(e, el)) return;
        for (const [id, held] of [...this.pressed]) if (held === b) this.release(id);
      };
      el.addEventListener('touchend', tileEnd);
      el.addEventListener('touchcancel', tileEnd);
    }
    // a safety net: a finger lifted anywhere lets go of whatever it held, even if its pointerup went to another element
    const anyUp = (e: PointerEvent) => {
      this.release(e.pointerId);
      this.endStick(e.pointerId);
    };
    // the last finger off the screen: nothing can still be held
    const allUp = (e: TouchEvent) => {
      if (e.touches.length === 0) this.releaseAll();
    };
    // the app hidden (a call, the home gesture, a notification) or the window blurred: no pointerup will come
    const drop = () => this.releaseAll();
    const onVis = () => {
      if (document.visibilityState === 'hidden') this.releaseAll();
    };
    addEventListener('pointerup', anyUp, true);
    addEventListener('pointercancel', anyUp, true);
    addEventListener('touchend', allUp, true);
    addEventListener('touchcancel', allUp, true);
    addEventListener('blur', drop);
    addEventListener('pagehide', drop);
    document.addEventListener('visibilitychange', onVis);
    this.offWindow = () => {
      removeEventListener('pointerup', anyUp, true);
      removeEventListener('pointercancel', anyUp, true);
      removeEventListener('touchend', allUp, true);
      removeEventListener('touchcancel', allUp, true);
      removeEventListener('blur', drop);
      removeEventListener('pagehide', drop);
      document.removeEventListener('visibilitychange', onVis);
    };
    liveTouch.add(this);
    this.refresh();
  }

  /** A finger on the cluster lifted (or lost): its tile pops up unless another finger still holds it. */
  private release(pointerId: number) {
    const b = this.pressed.get(pointerId);
    if (!b) return;
    this.pressed.delete(pointerId);
    if ([...this.pressed.values()].includes(b)) return;
    this.btnEls.get(b.id)!.classList.remove('down');
    this.setRest(b.id);
  }

  /** The stick's finger lifted (or lost): the stick recentres and waits for the next thumb. */
  private endStick(pointerId: number) {
    if (pointerId < 0 || pointerId !== this.stick.id) return;
    this.stick = { id: -1, ox: 0, oy: 0, x: 0, y: 0 };
    this.moving = false;
    this.knob.style.transform = '';
    this.base.classList.remove('on', 'lit-l', 'lit-r', 'lit-d');
    this.base.style.opacity = this.stickRest();
  }

  /** Let go of every finger: nothing reads as held until it is pressed again. */
  releaseAll() {
    for (const id of [...this.pressed.keys()]) this.release(id);
    this.endStick(this.stick.id);
  }

  /**
   * The K.O. fade: faded, the controls show nothing and take no touches (styles.css). Every finger is let go, since a
   * tile under a held thumb stops receiving its events and would otherwise read as held into the next round.
   */
  setFaded(on: boolean) {
    this.root.classList.toggle('faded', on);
    if (on) this.releaseAll();
  }

  /** Re-read the control prefs (size, opacity, handedness) and lay the touch controls out again. */
  refresh() {
    const cp = controlPrefs();
    this.scale = cp.touchScale;
    this.opacity = cp.touchOpacity;
    this.left = cp.leftHanded;
    // a hook for the stylesheet (the hint's pointer and any other side-specific art)
    this.root.classList.toggle('lefty', this.left);
    // hud.css sizes a tile with --tb (and --step follows it); an inline value wins over that rule
    // (capped at 18u, as hud.css caps it, so a large size never pushes the cluster up over the combo counter)
    this.root.style.setProperty('--tb', `min(calc(clamp(56px, calc(var(--u) * 16.5), 74px) * ${this.scale}), calc(var(--u) * 18))`);
    // the stick is scaled as a whole around its centre, which sits on the touch point
    this.base.style.setProperty('scale', String(this.scale));
    // mirror: the stick zone on the right; the cluster and the hint on the left, each tile keeping its row
    this.zone.style.left = this.left ? 'auto' : '';
    this.zone.style.right = this.left ? '0' : '';
    const cluster = this.root.querySelector<HTMLElement>('.tbuttons')!;
    cluster.style.left = this.left ? 'max(6px, env(safe-area-inset-left))' : '';
    cluster.style.right = this.left ? 'auto' : '';
    for (const b of BUTTONS) {
      const el = this.btnEls.get(b.id)!;
      const col = COLUMN[b.id] ?? 0;
      el.style.left = this.left ? (col ? `calc(var(--step) * ${col})` : '0') : '';
      el.style.right = this.left ? 'auto' : '';
      this.setRest(b.id);
    }
    this.hint.style.left = this.left ? 'calc(max(6px, env(safe-area-inset-left)) + var(--step))' : '';
    this.hint.style.right = this.left ? 'auto' : '';
    if (this.stick.id < 0) {
      this.base.style.left = this.left ? 'calc(100% - 18%)' : '';
      this.base.style.opacity = this.stickRest();
    }
  }

  /** The stick's opacity at rest (the base is faint until a thumb lands, as in styles.css at 0.9). */
  private stickRest(): string {
    return String(this.opacity * 0.55);
  }

  /** A tile's opacity at rest: the pref, except the glowing Art (full) and an empty flask (faded by styles.css). */
  private setRest(id: string) {
    const el = this.btnEls.get(id);
    if (!el || el.classList.contains('down')) return;
    const op = id === 'art' && this.artReady ? '' : id === 'heal' && this.flaskEmpty ? '' : String(this.opacity);
    if (el.style.opacity !== op) el.style.opacity = op;
  }

  private radius(): number {
    return STICK_R * this.scale;
  }

  /** A button pressed or tapped within CHORD_MS: a press opens the window, and a button held longer does not keep it open. */
  private chord(): boolean {
    return performance.now() < this.chordUntil;
  }

  /** The joystick shows where it reads: an arrow out to the knob, and the cardinal chevrons it lights. */
  private aim(dx: number, dy: number) {
    const mag = Math.min(1, Math.hypot(dx, dy) / this.radius());
    const deg = (Math.atan2(dy, dx) * 180) / Math.PI + 90;
    this.arrow.style.transform = `rotate(${deg}deg)`;
    this.base.style.setProperty('--mag', mag.toFixed(2));
    const { x, y } = this.stick;
    this.base.classList.toggle('lit-l', x < -STICK_ON);
    this.base.classList.toggle('lit-r', x > STICK_ON);
    this.base.classList.toggle('lit-d', y > (this.chord() ? CHORD_DOWN : DOWN));
  }

  /** A soft ring from the press point, cleared when its animation ends. */
  private ripple(el: HTMLElement, e: PointerEvent) {
    const r = el.getBoundingClientRect();
    const ring = document.createElement('span');
    ring.className = 'tb-ripple';
    ring.style.left = `${e.clientX - r.left}px`;
    ring.style.top = `${e.clientY - r.top}px`;
    el.appendChild(ring);
    setTimeout(() => ring.remove(), 650);
  }

  private maybeHint() {
    if (hintSeen()) return;
    markHintSeen();
    this.hint.classList.add('on');
    window.clearTimeout(this.hintTimer);
    this.hintTimer = window.setTimeout(() => this.hint.classList.remove('on'), 5000);
  }

  read(): Intent {
    let b = this.tapped;
    this.tapped = 0;
    for (const btn of this.pressed.values()) b |= btn.bit;
    const chord = this.chord();
    const ax = Math.abs(this.stick.x);
    this.moving = ax >= (this.moving ? STICK_OFF : chord ? CHORD_ON : STICK_ON);
    // past the dead zone: from a walk at the edge of it to a full run at STICK_FULL (never under the fighter's turn threshold)
    let x = 0;
    if (this.moving) {
      x = Math.sign(this.stick.x) * Math.min(1, 0.35 + (0.65 * Math.max(0, ax - STICK_OFF)) / (STICK_FULL - STICK_OFF));
      // a push with a button in the chord reads firm enough to turn and to throw
      if (chord) x = Math.sign(x) * Math.max(Math.abs(x), CHORD_FWD);
    }
    return { moveX: x, moveY: this.stick.y > (chord ? CHORD_DOWN : DOWN) ? 1 : 0, buttons: b };
  }

  /** Icons, cooldown sweeps and the flask count on the buttons. */
  show(s: TouchButtonState) {
    const set = (id: string, icon: string) => {
      const i = this.btnEls.get(id)!.querySelector('i')!;
      if (i.dataset.icon !== icon) {
        i.dataset.icon = icon;
        i.style.backgroundImage = icon ? `url(${icon})` : '';
      }
    };
    set('a', s.aIcon);
    set('b', s.bIcon);
    set('skill', s.skillIcon);
    set('art', s.artIcon);
    set('jump', 'assets/art/i-jump.jpg');
    set('roll', 'assets/art/i-roll.jpg');
    set('heal', 'assets/art/i-heal.jpg');
    set('block', 'assets/art/i-block.jpg');
    set('stance', s.stanceIcon || 'assets/art/i-stance.jpg');
    // (a hundredth is finer than the eye here, and a write that changes nothing would still restyle the tile)
    const put = (id: string, name: '--cd' | '--fill', v: number) => {
      const el = this.btnEls.get(id)!;
      const val = (Math.ceil(Math.max(0, Math.min(1, v)) * 100) / 100).toFixed(2);
      if (el.style.getPropertyValue(name) !== val) el.style.setProperty(name, val);
    };
    const cd = (id: string, v: number) => put(id, '--cd', v);
    cd('skill', s.skillCd);
    cd('roll', s.rollCd);
    cd('a', s.reload);
    cd('b', Math.max(s.reload, s.crescent));
    // the Art tile fills from the bottom with the gauge and glows when ready
    const art = this.btnEls.get('art')!;
    put('art', '--fill', s.rift);
    const ready = s.rift >= 1;
    if (ready !== this.artWasReady) art.classList.toggle('ready', ready);
    this.artReady = ready;
    this.setRest('art');
    // the readout: the charge while it fills, READY once it glows
    const artLabel = ready ? 'READY' : `${Math.floor(Math.max(0, Math.min(1, s.rift)) * 100)}%`;
    const artEm = art.querySelector('em')!;
    if (artEm.textContent !== artLabel) artEm.textContent = artLabel;
    if (ready && !this.artWasReady) this.maybeHint();
    this.artWasReady = ready;
    const heal = this.btnEls.get('heal')!;
    const flasks = heal.querySelector('em')!;
    if (flasks.textContent !== String(s.flask)) flasks.textContent = String(s.flask);
    if (heal.classList.contains('empty') !== s.flask <= 0) heal.classList.toggle('empty', s.flask <= 0);
    this.flaskEmpty = s.flask <= 0;
    this.setRest('heal');
  }

  destroy() {
    window.clearTimeout(this.hintTimer);
    this.offWindow();
    liveTouch.delete(this);
    this.root.remove();
  }
}

export const isTouchDevice = () => matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;

loadKeys();
