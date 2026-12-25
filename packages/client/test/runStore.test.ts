import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ArcadeRun, SurvivalRun } from '../src/ui/modes';
import { keepLobbyChoice, keepRun, LOBBY_KEY, lobbyChoices, RUN_KEY, savedRuns } from '../src/ui/runStore';

vi.mock('../src/ui/stats', () => ({ recordArcade: vi.fn(), recordSurvival: vi.fn() }));
const { recordArcade, recordSurvival } = await import('../src/ui/stats');

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  vi.clearAllMocks();
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });
});

/** A run put down and picked up again, as after a reload. */
const again = (run: ArcadeRun) => {
  keepRun('arcade', run.save());
  return ArcadeRun.restore(savedRuns().arcade!);
};

/** Runs with one fight won. */
const arcade = (hero: number) => {
  const run = new ArcadeRun(hero, 'easy', 4);
  run.recordResult(true);
  return run;
};
const survival = (hero: number) => {
  const run = new SurvivalRun(hero, 4);
  run.recordResult(true, 0.5);
  return run;
};

describe('an arcade run put down', () => {
  it('comes back at its stage, on the same ladder, with its own hero', () => {
    const run = new ArcadeRun(3, 'hard', 12345);
    run.recordResult(true);
    const back = again(run);
    expect(back.ladder).toEqual(run.ladder);
    expect(back.current()).toEqual(run.current());
    expect(back.current().stage).toBe(2);
    expect([back.playerHero, back.difficulty, back.continues]).toEqual([3, 'hard', run.continues]);
  });

  it('keeps a lost fight lost, and the continue it costs', () => {
    const run = new ArcadeRun(0, 'normal', -7);
    run.recordResult(false);
    const back = again(run);
    expect(back.canContinue()).toBe(true);
    back.continueRun();
    expect(back.continues).toBe(run.continues - 1);
    expect(again(back).continues).toBe(back.continues);
  });

  it('records nothing of a run nobody fought, and an ended one once', () => {
    new ArcadeRun(0, 'easy', 1).quit();
    expect(recordArcade).not.toHaveBeenCalled();
    const run = new ArcadeRun(0, 'easy', 1);
    run.recordResult(true);
    run.quit();
    run.quit();
    expect(recordArcade).toHaveBeenCalledOnce();
    expect(recordArcade).toHaveBeenCalledWith(0, false, 2);
  });
});

describe('a survival run put down', () => {
  it('comes back with its streak, its health and the opponent who was waiting', () => {
    const run = new SurvivalRun(2, 99);
    run.recordResult(true, 0.4);
    keepRun('survival', run.save());
    const back = SurvivalRun.restore(savedRuns().survival!, 5);
    expect(back.current()).toEqual(run.current());
    back.recordResult(true, 1);
    expect(back.wins).toBe(2);
    back.recordResult(false, 0);
    expect(recordSurvival).toHaveBeenCalledWith(2, 2);
  });

  it('records nothing of a run nobody fought', () => {
    new SurvivalRun(2, 99).quit();
    expect(recordSurvival).not.toHaveBeenCalled();
  });
});

describe('the store', () => {
  it('keeps the two runs apart and forgets the one that is over', () => {
    keepRun('arcade', arcade(1).save());
    keepRun('survival', survival(1).save());
    expect(Object.keys(savedRuns())).toEqual(['arcade', 'survival']);
    keepRun('arcade', undefined);
    expect(savedRuns().arcade).toBeUndefined();
    expect(savedRuns().survival?.hero).toBe(1);
  });

  it('offers no run back that was cut off in its first fight', () => {
    keepRun('arcade', new ArcadeRun(1, 'hard', 4).save());
    keepRun('survival', new SurvivalRun(1, 4).save());
    expect(savedRuns()).toEqual({});
    const lost = new ArcadeRun(1, 'hard', 4);
    lost.recordResult(false);
    expect(again(lost).canContinue()).toBe(true);
  });

  it('reads damaged data as no run', () => {
    const good = arcade(1).save();
    const surv = survival(1).save();
    const bad: unknown[] = [
      null, 3, 'x', [], { v: 2, arcade: good }, { arcade: good },
      ...[{ hero: 999 }, { difficulty: 'brutal' }, { stage: 0 }, { stage: 8 }, { stage: 1.5 }, { continues: -1 }, { continues: 99 }, { seed: null }, { status: 'cleared' }, { status: 'lost', continues: 0 }].map((x) => ({ v: 1, arcade: { ...good, ...x } })),
      ...[{ hero: '1' }, { wins: -1 }, { startHp: 0 }, { startHp: 1.5 }, { next: null }, { next: { ...surv.next, arenaId: 'nowhere' } }, { next: { ...surv.next, heroId: 999 } }].map((x) => ({ v: 1, survival: { ...surv, ...x } })),
    ];
    for (const b of bad) {
      store.set(RUN_KEY, JSON.stringify(b));
      expect(savedRuns(), JSON.stringify(b)).toEqual({});
    }
    store.set(RUN_KEY, '{"v":1,');
    expect(savedRuns()).toEqual({});
  });

  it('works without storage', () => {
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } });
    keepRun('arcade', arcade(1).save());
    expect(savedRuns()).toEqual({});
    expect(lobbyChoices()).toEqual({});
  });

  it('remembers lobby choices one by one, and drops what it does not know', () => {
    keepLobbyChoice({ botLevel: 'hard' });
    keepLobbyChoice({ wins: 1 });
    expect(lobbyChoices()).toEqual({ botLevel: 'hard', wins: 1 });
    store.set(LOBBY_KEY, JSON.stringify({ v: 1, arenaId: 'nowhere', wins: 9, roundTime: 5, botLevel: 'x' }));
    expect(lobbyChoices()).toEqual({});
  });
});
