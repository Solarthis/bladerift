/**
 * What a player can put down and pick up again, in this browser's localStorage: the arcade and survival run in progress
 * (saved as a fight starts and as it ends), and the choices last made in a lobby. A record this version cannot read, or
 * one that names a hero, arena or bot it does not have, reads as none. The records are kept elsewhere (stats.ts).
 */
import { ARENAS, BotDifficulty, HEROES } from '@bladerift/shared';

export const RUN_KEY = 'bladerift.run';
export const LOBBY_KEY = 'bladerift.lobby';

export type RunDifficulty = 'easy' | 'normal' | 'hard';

/** The ladder itself is drawn again from its seed. */
export interface SavedArcade {
  hero: number;
  difficulty: RunDifficulty;
  seed: number;
  /** 1-based. */
  stage: number;
  /** Continues left. */
  continues: number;
  /** 'lost': the last fight was, and a continue can be spent on it. */
  status: 'playing' | 'lost';
}

export interface SavedSurvival {
  hero: number;
  wins: number;
  /** Health the next fight starts at, as a fraction of full health. */
  startHp: number;
  next: { heroId: number; botLevel: BotDifficulty; arenaId: string };
}

export interface SavedRuns {
  arcade?: SavedArcade;
  survival?: SavedSurvival;
}

export interface LobbyChoices {
  arenaId?: string;
  wins?: number;
  roundTime?: number;
  botLevel?: BotDifficulty;
}

const LEVELS = ['easy', 'normal', 'hard'] as const;
const level = (v: unknown): v is RunDifficulty => (LEVELS as readonly unknown[]).includes(v);
const hero = (v: unknown): v is number => HEROES.some((h) => h.id === v);
const arena = (v: unknown): v is string => ARENAS.some((a) => a.id === v);
const whole = (v: unknown, lo: number, hi: number): v is number => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});

/** The stored object under a key, or an empty one. */
function read(key: string): Record<string, unknown> {
  try {
    const o = rec(JSON.parse(localStorage.getItem(key) ?? 'null'));
    return o.v === 1 ? o : {};
  } catch {
    return {};
  }
}

function write(key: string, value: object) {
  try {
    localStorage.setItem(key, JSON.stringify({ v: 1, ...value }));
  } catch {
    /* blocked: nothing is kept */
  }
}

/** The runs put down: those that still make sense and have a fight behind them (one cut off in its first starts over). */
export function savedRuns(): SavedRuns {
  const o = read(RUN_KEY);
  const a = rec(o.arcade) as unknown as SavedArcade;
  const s = rec(o.survival) as unknown as SavedSurvival;
  const n = rec(s.next) as unknown as SavedSurvival['next'];
  const out: SavedRuns = {};
  if (
    hero(a.hero) && level(a.difficulty) && Number.isInteger(a.seed) && whole(a.stage, 1, 7) && whole(a.continues, 0, 3) &&
    ((a.status === 'playing' && (a.stage > 1 || a.continues < 3)) || (a.status === 'lost' && a.continues > 0))
  ) out.arcade = a;
  if (
    hero(s.hero) && whole(s.wins, 1, 1e6) && typeof s.startHp === 'number' && s.startHp > 0 && s.startHp <= 1 &&
    hero(n.heroId) && level(n.botLevel) && arena(n.arenaId)
  ) out.survival = s;
  return out;
}

/** Keeps a run as it stands now; undefined: it is over. */
export function keepRun<K extends keyof SavedRuns>(kind: K, run: SavedRuns[K] | undefined) {
  write(RUN_KEY, { ...savedRuns(), [kind]: run });
}

/** The choices last made in a lobby; one never made, or unknown here, is left out. */
export function lobbyChoices(): LobbyChoices {
  const o = read(LOBBY_KEY);
  const out: LobbyChoices = {};
  if (arena(o.arenaId)) out.arenaId = o.arenaId;
  if (whole(o.wins, 1, 3)) out.wins = o.wins;
  if (o.roundTime === 90 || o.roundTime === 120 || o.roundTime === 180) out.roundTime = o.roundTime;
  if (level(o.botLevel)) out.botLevel = o.botLevel;
  return out;
}

export function keepLobbyChoice(choice: LobbyChoices) {
  write(LOBBY_KEY, { ...lobbyChoices(), ...choice });
}
