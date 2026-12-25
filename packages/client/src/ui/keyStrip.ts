/**
 * The key strip: one quiet line over the pause button that names every key (or controller button) of the fight. Players
 * without a touch screen get it in Training, and through the first round of their first matches on this device.
 */
import { connectedPads, KeyMap, keyLabels, PAD_LABELS } from '../input/Controls';
import { onPadPress } from '../input/PadNav';

/** How many matches on this device have shown the strip. */
const SEEN = 'bladerift.hint.keys.v1';
const MATCHES = 3;

/** The fight's actions as every screen names them, with their place in the key map. */
export const FIGHT_ACTIONS: [string, keyof KeyMap][] = [
  ['Light', 'a'], ['Heavy', 'b'], ['Skill', 'skill'], ['Jump', 'jump'], ['Dodge', 'roll'], ['Block', 'block'], ['Stance', 'stance'],
  ['Heal', 'heal'], ['Rift Art', 'special'],
];

/** A match begins: whether it shows the strip. One of the first few counts itself as shown. */
export function wantsKeyStrip(training: boolean): boolean {
  if (training) return true;
  try {
    const n = Number(localStorage.getItem(SEEN)) || 0;
    if (n >= MATCHES) return false;
    localStorage.setItem(SEEN, String(n + 1));
    return true;
  } catch {
    // storage blocked: it cannot be counted, so it stays away
    return false;
  }
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** The strip, inside the HUD (it fades with it). It follows the device last used. Returns what takes it away. */
export function mountKeyStrip(hud: HTMLElement): () => void {
  const el = document.createElement('div');
  el.className = 'key-strip';
  let pad: boolean | null = null;
  const draw = (onPad: boolean) => {
    if (pad === onPad) return;
    pad = onPad;
    const keys = keyLabels('solo');
    // (a PlayStation controller by its maker's id)
    const col = /054c|sony|dual/i.test(connectedPads()[0]?.id ?? '') ? 2 : 1;
    const item = (key: string, name: string) => `<span><kbd>${esc(key)}</kbd>${name}</span>`;
    el.innerHTML = onPad
      ? FIGHT_ACTIONS.map(([name]) => item(PAD_LABELS.find((p) => p[0] === name)![col], name)).join('')
      : item(`${keys.left.split(' / ')[0]} ${keys.right.split(' / ')[0]}`, 'Move') + FIGHT_ACTIONS.map(([name, a]) => item(keys[a].split(' / ')[0], name)).join('');
  };
  draw(document.body.classList.contains('pad-nav') && connectedPads().length > 0);
  const offPad = onPadPress(() => draw(true));
  const onKey = (e: KeyboardEvent) => e.isTrusted && draw(false);
  addEventListener('keydown', onKey);
  hud.appendChild(el);
  return () => {
    offPad();
    removeEventListener('keydown', onKey);
    el.remove();
  };
}
