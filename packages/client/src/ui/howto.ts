/**
 * How to play: the controls of the device in hand (Touch, Keyboard or Controller, one tab each) beside the five things a
 * new player needs. Before "More", which swaps the five for the long rules, it all fits one phone screen.
 */
import type { Loadout } from '@bladerift/shared';
import { controlPrefs, KEY_LABEL, keyLabels, PAD_LABELS } from '../input/Controls';
import { FIGHT_ACTIONS } from './keyStrip';
import { heroArtIcon, heroWeaponIcon, skillIcon, stanceWeaponIcon } from './icons';
import './howto.css';

export type HowtoTab = 'touch' | 'keys' | 'pad';

const TABS: [HowtoTab, string][] = [['touch', 'Touch'], ['keys', 'Keyboard'], ['pad', 'Controller']];

/** The touch cluster as the match lays it out: what each tile does, and its picture for a hero. */
const TILES: [name: string, line: string, art: (l: Loadout) => string][] = [
  ['Stance', 'your second weapon', (l) => stanceWeaponIcon(l.hero)],
  ['Rift Art', 'when the tile glows', (l) => heroArtIcon(l.hero)],
  ['Heal', 'one flask a round', () => 'assets/art/i-heal.jpg'],
  ['Block', 'hold, or tap to parry', () => 'assets/art/i-block.jpg'],
  ['Jump', 'again in the air', () => 'assets/art/i-jump.jpg'],
  ['Heavy', 'in the air: a plunge', (l) => heroWeaponIcon(l.hero)],
  ['Dodge', 'untouchable, briefly', () => 'assets/art/i-roll.jpg'],
  ['Skill', "your hero's special", (l) => skillIcon(l.skill)],
  ['Light', 'tap again to chain', (l) => heroWeaponIcon(l.hero)],
];
const LINES = new Map(TILES.map(([name, line]) => [name, line]));

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function touch(load: Loadout): string {
  const left = controlPrefs().leftHanded;
  return `<div class="hw-touch${left ? ' lh' : ''}">
      <div class="hw-grid" aria-hidden="true">${TILES.map(([name, , art]) => `<span class="${name === 'Heavy' ? 'hot' : ''}" style="background-image:url(${art(load)})"><b>${name}</b></span>`).join('')}</div>
      <ul class="hw-list"><li><b>Stick</b> down to crouch</li>${['Light', 'Heavy', 'Skill', 'Jump', 'Dodge', 'Block', 'Stance', 'Heal', 'Rift Art'].map((n) => `<li><b>${n}</b> ${LINES.get(n)}</li>`).join('')}</ul>
    </div>`;
}

function keys(two: boolean): string {
  const move = (k: Record<string, string>) => `${k.left} · ${k.right}`;
  const swap = `<button class="small hw-swap" data-hw="two">${two ? 'One player' : 'Two players'}</button>`;
  if (two) {
    const { p1, p2 } = KEY_LABEL;
    const row = (name: string, a: string, b: string) => `<tr><td>${name}</td><td>${esc(a)}</td><td>${esc(b)}</td></tr>`;
    return `<table><tr><th></th><th>Player 1</th><th>Player 2</th></tr>${row('Move', move(p1), move(p2))}${row('Crouch', p1.down, p2.down)}${FIGHT_ACTIONS.map(([name, a]) => row(name, p1[a], p2[a])).join('')}</table>${swap}`;
  }
  // (the player's own keys, when they were changed in Settings)
  const k = keyLabels('solo');
  const row = (name: string, key: string, line: string) => `<tr><td>${name}</td><td><b>${esc(key)}</b></td><td>${line}</td></tr>`;
  return `<table>${row('Move', move(k), '')}${row('Crouch', k.down, 'guards too')}${FIGHT_ACTIONS.map(([name, a]) => row(name, k[a], name === 'Rift Art' ? 'when the gauge glows' : LINES.get(name)!)).join('')}</table>${swap}`;
}

function pad(): string {
  return `<table><tr><th></th><th>Xbox</th><th>PlayStation</th></tr>${PAD_LABELS.map(([what, xb, ps]) => `<tr><td>${what}</td><td>${xb}</td><td>${ps}</td></tr>`).join('')}</table>
    <p class="hw-note">In menus: A or Cross picks, B or Circle goes back, LB and RB change tabs. With two players, the first controller connected is player 1.</p>`;
}

const POINTS = `<ul>
    <li><b>Win</b> the round by knockout, or with more health when time runs out.</li>
    <li><b>Block</b> hits from the front by holding it. Pressed just before a hit, it is a <b>perfect block</b> and parries anything but a throw.</li>
    <li><b>Stance</b> draws your hero's second weapon, with moves of its own.</li>
    <li><b>Skill</b> is your hero's special. With the Rift gauge half full, Rift Art casts a stronger one: the <b>EX</b>.</li>
    <li><b>Rift Art:</b> fight to fill the gauge. When it is full, unleash it.</li>
  </ul>`;

const MORE = `<ul>
    <li><b>Rounds:</b> the lobby sets how many win the match (1, 2 or 3).</li>
    <li><b>Combos:</b> keep pressing Light to chain its strikes. A hit that lands can be cancelled into a jump.</li>
    <li><b>Launcher:</b> down + Light on the ground pops them up; jump after them and keep hitting.</li>
    <li><b>In the air:</b> Light is a quick combo that ends in a knockdown, and your swings slow your fall. Heavy plunges and bounces you off a hit. Dodge dashes. Down falls fast.</li>
    <li><b>Charge:</b> bows, staffs, lances and chains hold Heavy for a stronger strike.</li>
    <li><b>Throw:</b> Heavy with the stick toward a close opponent. It beats a block; the one caught can press Light or Heavy at once to break it.</li>
    <li><b>Block:</b> holding it (or down on the ground) still lets a little damage through, and guard breakers, unblockable moves and Rift Arts beat it.</li>
    <li><b>Perfect block:</b> press Block within about an eighth of a second of the hit, from any side, even in the air. A melee attacker is staggered, and an ordinary shot flies back at whoever fired it. Press again too soon and you only guard; press at nothing and it costs a little Rift gauge.</li>
    <li><b>Shots:</b> a melee swing cuts one out of the air. Bows, staffs and Gilgamesh's Gate heat up with every shot; about five quick ones overheat them for a second and a half.</li>
    <li><b>Stance:</b> switch on the ground or in the air. The tile shows the weapon you would switch to, and the move list has both sets.</li>
    <li><b>Walls and ledges:</b> slide down a wall and jump off it; hang from a ledge and jump to climb. Down + Jump drops through one.</li>
    <li><b>Heal:</b> a hit while you drink spills the flask.</li>
  </ul>`;

/** Paints the screen's tabs (in the header) and its two cards, and keeps them. It opens on the tab of the device in use, with
 * the player's own hero on the tiles. */
export function mountHowto(root: HTMLElement, open: HowtoTab, load: Loadout) {
  let tab = open;
  let two = false;
  let more = false;
  const tabs = root.querySelector<HTMLElement>('.hw-tabs')!;
  const body = root.querySelector<HTMLElement>('.howto')!;
  const paint = () => {
    tabs.innerHTML = TABS.map(([id, label]) => `<button role="tab" data-tab="${id}" class="${id === tab ? 'on' : ''}" aria-selected="${id === tab}">${label}</button>`).join('');
    body.innerHTML = `<div class="card hw-keys">${tab === 'touch' ? touch(load) : tab === 'keys' ? keys(two) : pad()}</div>
      <div class="card hw-rules">${more ? MORE : POINTS}<button class="small hw-more" data-hw="more" aria-expanded="${more}">${more ? 'Less' : 'More'}</button></div>`;
  };
  root.addEventListener('click', (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>('[data-tab], [data-hw]');
    if (!t) return;
    const { hw } = t.dataset;
    if (t.dataset.tab) tab = t.dataset.tab as HowtoTab;
    else if (hw === 'two') two = !two;
    else more = !more;
    paint();
    if (hw) body.querySelector<HTMLElement>(`[data-hw="${hw}"]`)?.focus({ preventScroll: true });
  });
  paint();
}
