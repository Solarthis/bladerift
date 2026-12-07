import { describe, expect, it } from 'vitest';
import { BotBrain, HEROES, ROUND, sanitizeLoadout, World } from '../src/index';

function match(a: number, b: number) {
  const w = new World({ arenaId: 'hall', wins: 2, roundTime: 60 });
  const fa = w.addFighter(1, 0, 'A', sanitizeLoadout({ hero: a }));
  const fb = w.addFighter(2, 1, 'B', sanitizeLoadout({ hero: b }), true);
  w.start();
  return { w, fa, fb, bot: new BotBrain(2, 7 + b, 'hard') };
}

describe('round countdown', () => {
  it('no bot acts before FIGHT or in the moment after it, whatever its hero', () => {
    for (let h = 0; h < HEROES.length; h++) {
      const { w, fa, fb, bot } = match(0, h);
      const x = fb.s.x;
      for (let i = 0; i < ROUND.introTicks + ROUND.botGrace - 1; i++) {
        fb.inputs.push(bot.think(w));
        w.step();
        expect(w.projectiles.length, HEROES[h].name).toBe(0);
        expect(fb.s.act, HEROES[h].name).toBe(0);
      }
      expect(w.phase).toBe('fight');
      expect(fb.s.x).toBe(x);
      expect(fa.s.hp).toBe(match(0, h).fa.s.hp);
      let moved = false;
      for (let i = 0; i < 120 && !moved; i++) {
        fb.inputs.push(bot.think(w));
        w.step();
        moved = fb.s.x !== x || fb.s.act !== 0;
      }
      expect(moved, `${HEROES[h].name} fights after it`).toBe(true);
    }
  });

  it('a held intro does not run out, and both fighters are freed on the FIGHT tick', () => {
    const { w, fa, fb } = match(0, 2);
    for (let i = 0; i < 600; i++) {
      w.holdIntro(40);
      w.step();
    }
    expect(w.phase).toBe('intro');
    for (let i = 0; i < 41 && w.phase === 'intro'; i++) w.step();
    expect(w.phase).toBe('fight');
    expect([fa.s.lock, fb.s.lock]).toEqual([0, 0]);
    w.holdIntro(40);
    w.step();
    expect(w.phase).toBe('fight');
  });
});
