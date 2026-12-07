/** Wire protocol version. Bump on any incompatible change to protocol.ts. */
export const PROTOCOL_VERSION = 17;

export const TICK_RATE = 60;
export const DT = 1 / TICK_RATE;
/** Server sends a snapshot every N ticks (60 / 2 = 30 Hz). Local rooms (same device, practice) send every tick. */
export const SNAPSHOT_INTERVAL = 2;
/** Two fighters plus spectators. */
export const MAX_PLAYERS = 8;

/** Fixed-point scale for positions on the wire (quarter-pixel). */
export const POS_SCALE = 4;

export const PHYS = {
  gravity: 1700,
  maxFall: 820,
  runSpeed: 235,
  groundAccel: 2600,
  groundDecel: 3000,
  airAccel: 1700,
  airDecel: 700,
  jumpSpeed: 600,
  airJumpSpeed: 520,
  airJumps: 1,
  /** Releasing jump early cuts the rise (variable jump height). */
  jumpCut: 0.5,
  dropThroughTicks: 14,
  /** Hit-stun knockback friction on the ground (per second). */
  stunFriction: 1400,
  /** Status effects. */
  slowFactor: 0.55,
  /** A jump still counts this many ticks after running off an edge. */
  coyote: 6,
  /** Wall slide: fall speed cap; wall jump: kick away and up; ticks steering back toward the wall is ignored. */
  wallSlide: 150,
  wallJumpX: 340,
  wallJumpY: 600,
  wallLock: 10,
  /** A wall jump is still allowed this long after letting go of the wall. */
  wallCoyote: 7,
  /** Air dash (roll in the air, once per airtime): speed, ticks without gravity, invulnerable ticks, total. */
  dashSpeed: 470,
  dashFloat: 12,
  dashInvuln: 9,
  dashTicks: 15,
  /** Fast fall (down in the air): gravity multiplier and the faster terminal speed. */
  fastFallGravity: 1.8,
  fastFallMax: 1150,
  /** A plunge that hits bounces the attacker back up (pogo). */
  pogo: 560,
  /** Ledge: grab window around a top edge, climb time, and a re-grab cooldown after letting go. */
  ledgeReach: 12,
  climbTicks: 14,
  ledgeCooldown: 16,
  /** A hit that lands can be cancelled into a jump for this many ticks (air combos). */
  confirmTicks: 16,
} as const;

export const FIGHTER = {
  w: 22,
  /** Body box height (feet to top of head); matches the hero rig. */
  h: 52,
  /** Body height while crouching (ducks under high swings). */
  crouchH: 34,
  /** Shoulder height above the feet (the rig root). */
  shoulder: 38,
  maxHp: 1800,
  /** Roll: duration, invulnerable part, speed, cooldown after it ends (ticks / units per second). */
  rollTicks: 22,
  rollInvuln: 16,
  rollSpeed: 400,
  rollCooldown: 40,
  /** Health flask: one per round, drunk over healTicks, heals healAmount (a hit while drinking spends it). */
  healTicks: 48,
  healAmount: 540,
  flasks: 1,
  /** A hit that lands while the defender is still in hit-stun (Act.Stun) continues the combo; any other hit starts a new
   * one. The comboBreak-th hit of a combo grants breakInvuln ticks of invulnerability (the anti-infinite safeguard; Rift
   * Art hits count toward the combo but never trip it). */
  comboBreak: 10,
  breakInvuln: 45,
  /** Combo damage scaling: hit n of a combo deals max(comboScaleMin, 1 - comboScaleStep * (n - 1)) of its damage
   * (100%, 93%, 86% ... down to 40% by the 10th hit, the last before the break). Rift Art hits land in full. */
  comboScaleStep: 0.07,
  comboScaleMin: 0.4,
  /** Knockdown: a hit that launches the defender (kbY > 150) with kbY >= knockdownKbY, stun >= knockdownStun, or from a
   * Rift Art sets `fall`: the defender stays in hit-stun until it lands, then lies in Act.Down for downTicks and rises in
   * Act.GetUp for getUpTicks, invulnerable all along and for wakeInvuln ticks after it is up. */
  knockdownKbY: 240,
  /** The air string: the first airHover air attacks of an airtime hold the fall to airFloat (units/s), and so does a
   * fighter juggled by one while in hit-stun. */
  airHover: 4,
  airFloat: 80,
  /** An air string's swing carries the one it juggles, and the attacker with them, at this share of its knockback. */
  juggleCarry: 0.5,
  knockdownStun: 34,
  downTicks: 32,
  getUpTicks: 12,
  wakeInvuln: 6,
  /** Superpause: when a Rift Art starts, both fighters (and projectiles, strikes, traps, burning, the clock) freeze this
   * many ticks; the caster's Art timeline (and its invulnerability) starts after it. */
  superpause: 45,
  /** A Shield block this young parries; a parried attacker is stunned for parryStun ticks. */
  parryWindow: 10,
  parryStun: 54,
  /** The crouch guard (every hero: hold down on the ground) blocks hits from the front; damage through it is chip x
   * guardChip (the BLOCK button's guard and the Shield's block take plain chip). Parrying is the BLOCK button's (PARRY). */
  guardChip: 1.6,
  /** A melee swing cuts enemy projectiles out of the air from a tick before its hit window to `deflectLate` ticks after. */
  deflectLate: 4,
  /** Ranged heat (ticks of cooling): a shot adds heatShot (a charged shot heatCharged); reaching heatMax overheats the
   * weapon, which fires again once it has cooled to heatReady. About five quick shots in a row, then 1.5 s to cool. */
  heatShot: 45,
  heatCharged: 80,
  heatMax: 120,
  heatReady: 30,
  /** The Sun Crescent sets the heat to this (and locks it until heatReady): 3 s before the next crescent. */
  crescentHeat: 210,
  /** Damage taken through a block, and the blocker's slide back. */
  chip: 0.15,
  blockPush: 170,
  blockSpeed: 70,
  /** Inputs pressed slightly early are remembered this long (ticks). */
  buffer: 10,
  /** A press made while the fighter is busy (mid-swing, dodging, staggered, healing) is kept this long instead, so a tap
   * early in a slow swing still becomes the next swing at the chain point rather than expiring unseen (ticks). */
  bufferBusy: 36,
} as const;

/**
 * Block and the perfect block (the BLOCK button: every hero, on the ground or in the air; Act.Guard).
 * - Held, it guards: hits from the front that a guard can stop are blocked for chip damage (FIGHTER.chip), as the Shield
 *   blocks; guard-breakers, unblockables, Rift Arts and hits from behind get through. On the ground the hero can edge
 *   along (FIGHTER.blockSpeed).
 * - A perfect block: for the first `window` ticks after the press, every attack that reaches the hero is parried: swings
 *   and guard-breakers, finishers and plunges, specials, shots of every kind (unblockable and piercing ones included),
 *   blasts, traps, strikes and Rift Arts, from the front, from behind or from above. Only a throw's grab gets through: a
 *   throw beats a parry the way it beats a guard (and a tech breaks the throw).
 * - A parried swing or body blow staggers its attacker for `stun` ticks (a Rift Art caught this way ends there); a parried
 *   shot an ordinary guard could stop flies back at whoever fired it, and any other shot or blast is turned aside. Both
   *   fighters freeze `freeze` ticks; the parrier turns to the blow and the window opens again (the riposte: hits that keep
 *   coming are parried too, and any action cancels it at once). The first parry of a chain fills `rift` of the Rift gauge
 *   (`artRift` for a Rift Art's blow) and sends back an ordinary shot; the rest of a volley is only turned aside.
 * - No mashing: a press opens the window only if the last press was `rearm` or more ticks ago (each press restarts that
 *   count; a parry clears it, so a string of blows can be parried one after another). Any other press just guards. A
 *   window that parries nothing costs `whiffRift` of the Rift gauge, so guessing has a price. The press is buffered only
 *   FIGHTER.buffer ticks (counted through freezes too), never longer.
 */
/**
 * The STANCE button (heroes.ts STANCE_WEAPON, fighter.ts Act.Swap): the hero switches to its other weapon. The change takes
 * `ticks`; the weapon in hand changes at `flip`, and from then on any action cancels the rest. On the ground or in the air.
 */
export const STANCE = { ticks: 16, flip: 6 } as const;

export const PARRY = {
  window: 8,
  rearm: 45,
  whiffRift: 0.05,
  stun: 44,
  freeze: 10,
  rift: 0.06,
  artRift: 0.15,
} as const;

/**
 * Throws: the heavy (B) on the ground with the stick toward a grounded opponent in front and within `range` (a guard does
 * not stop it; a victim in the air, stunned, lying down, rolling, in a Rift Art or invulnerable cannot be grabbed). The
 * grab (`startup` ticks) holds the victim `hold` ticks, frozen; in the first `tech` ticks of the hold a press of LIGHT or
 * HEAVY breaks it: both fighters are pushed apart (`techKb` each, `techStun` ticks of stun, no damage). Otherwise the
 * victim is thrown: `dmg` (class-scaled), `kbX` away and `kbY` up, a knockdown, and the thrower recovers `after` ticks.
 * A whiff recovers `recovery` ticks.
 */
export const THROW = {
  range: 38,
  startup: 5,
  recovery: 24,
  hold: 12,
  tech: 8,
  dmg: 140,
  kbX: 320,
  kbY: 240,
  stun: 40,
  after: 14,
  techKb: 260,
  techStun: 20,
} as const;

/**
 * Hit-stop (hit pause): on a landed hit both fighters freeze (position, velocity, action and status timers held; the
 * knockback starts when it ends) for hitstopFor(dmg, crit, art, blocked) ticks:
 * blocked `block`; a Rift Art hit `art`; otherwise round(base + dmg / perDmg) clamped to [min, max] (dmg = the move's own
 * damage before class and combo scaling: light ~6, medium ~8-9, heavy 12), and a crit max(max, that + 2) up to `crit`.
 * Projectile, skill, trap and Art-effect hits freeze only the defender.
 */
export const HITSTOP = {
  block: 4,
  art: 14,
  base: 4,
  perDmg: 20,
  min: 6,
  max: 12,
  crit: 14,
} as const;

export const ROUND = {
  introTicks: 150,
  /** A bot stands still this long after FIGHT, so a shooter cannot hit you before the call has been seen and heard. */
  botGrace: 45,
  koTicks: 210,
  defaultTime: 120,
  defaultWins: 2,
} as const;
