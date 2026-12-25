// Match-flow regression check (dev server only: it reads window.__room and window.bladerift).
//   node tools/flowcheck.mjs [--url=http://localhost:5173/] [--only=rematch,back]
// Every way a match starts, stops, waits and ends, and the screens around it:
//   gate      no FIGHT before both fighters can be seen, and a match loads its own arena only
//   outro     the pause button pressed in the pause after the K.O. does not freeze the rematch
//   rematch   Rematch still starts a match once the room has gone back to its lobby (15 s after the end)
//   timer     a match left after its K.O. does not end the next one
//   cancel    Cancel while creating or joining an online match stays cancelled (the servers are mocked in the page)
//   hold      a hidden page and a phone held upright stop a local match; Keep fighting carries it on
//   resets    five Training resets leave one HUD loop running
//   back      Escape and the browser's Back: one step back on every screen, the pause card in a match
//   run       an arcade run survives a reload
//   buzz      vibration switched off is silent
//   xmas      ?xmas=1 dresses the title and an arena without an error; ?xmas=0 fetches nothing of it
import { chromium } from 'playwright';

const arg = (k, d) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1] ?? d;
const url = arg('url', 'http://localhost:5173/');
const only = arg('only', '').split(',').filter(Boolean);
const DESKTOP = { viewport: { width: 1280, height: 800 } };
const PHONE = { viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
/** A made-up online server: every request to it is answered in the page (see mockOnline). */
const ONLINE = 'http://online.invalid';

const browser = await chromium.launch({ args: ['--use-gl=angle', '--enable-unsafe-swiftshader', '--mute-audio'] });
let fail = 0;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Runs one check on a page of its own (`init` runs in it first, with `arg`). A page error fails it, and so does a step that never comes. */
async function block(name, device, fn, init, arg) {
  if (only.length && !only.includes(name)) return;
  const check = (ok, label) => {
    if (!ok) fail++;
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${label}`);
  };
  const ctx = await browser.newContext({ ...device, serviceWorkers: 'block' });
  // nothing leaves this machine
  await ctx.route((u) => u.origin !== new URL(url).origin && /^https?:$/.test(u.protocol), (r) => r.abort());
  if (init) await ctx.addInitScript(init, arg);
  const p = await ctx.newPage();
  p.setDefaultTimeout(20_000);
  const errs = [];
  p.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  p.on('console', (m) => m.type() === 'error' && errs.push(m.text().slice(0, 200)));
  try {
    await fn(p, check, errs);
  } catch (e) {
    check(false, `did not complete: ${String(e?.message ?? e).split('\n')[0]}`);
  }
  check(!errs.length, `no errors on the page${errs.length ? `: ${[...new Set(errs)].join(' | ')}` : ''}`);
  await ctx.close();
}

const screen = (p) => p.evaluate(() => document.body.dataset.screen);
const onScreen = (p, s, timeout) => p.waitForFunction((s) => document.body.dataset.screen === s, s, { timeout });
const card = (p) => p.evaluate(() => !!document.querySelector('.modal'));
const ticks = (p) => p.evaluate(() => window.__room.world.tick);
/** How far the match's own clock moves in `ms`. */
const ran = async (p, ms) => {
  const t = await ticks(p);
  await wait(ms);
  return (await ticks(p)) - t;
};
async function title(p, query = '') {
  await p.goto(url + query);
  await p.waitForFunction(() => window.bladerift && document.body.dataset.screen === 'title');
}
const fighting = (p) => p.waitForFunction(() => window.__room?.world?.phase === 'fight', null, { timeout: 60_000 });
async function practice(p, query) {
  await title(p, query);
  await p.click('[data-act="practice"]');
  await p.click('[data-act="start"]');
  await fighting(p);
}
/** Ends the match now, the first seat winning; its results come 3.2 s later. */
const endMatch = (p) => p.evaluate(() => window.__room.world.forfeit(1));

await block('gate', DESKTOP, async (p, check) => {
  let open = () => {};
  const gate = new Promise((r) => (open = r));
  await p.route('**/atlas.png*', async (r) => {
    await gate;
    await r.continue().catch(() => {});
  });
  const arenas = new Set();
  p.on('request', (r) => {
    const m = /\/art\/(?:wall|floor|p)-([a-z]+)\./.exec(r.url());
    if (m) arenas.add(m[1]);
  });
  await title(p);
  await p.click('[data-act="practice"]');
  await p.click('[data-act="start"]');
  await onScreen(p, 'game');
  // (the VS card and the longest intro are over well before this)
  await wait(9000);
  const phase = await p.evaluate(() => window.__room.world.phase);
  check(phase === 'intro', `the round waits for fighters still downloading (phase ${phase})`);
  check(await p.isVisible('.fight-wait'), 'the wait is said on screen');
  open();
  await fighting(p);
  check(!(await p.isVisible('.fight-wait')), 'the fight begins once they are in');
  check([...arenas].join() === 'hall', `only the arena played is downloaded (${[...arenas].join(', ')})`);
});

await block('outro', DESKTOP, async (p, check) => {
  await practice(p);
  await endMatch(p);
  await wait(600);
  await p.click('.hud-menu');
  await onScreen(p, 'results');
  check(!(await card(p)), 'the results come up without the pause card');
  await p.click('[data-act="rematch"]');
  await onScreen(p, 'game');
  await wait(3000);
  const n = await ran(p, 1500);
  check(n > 30, `the rematch runs after a pause in the K.O. pause (${n} ticks in 1.5 s)`);
});

await block('rematch', DESKTOP, async (p, check) => {
  await practice(p);
  await endMatch(p);
  await onScreen(p, 'results');
  await p.waitForFunction(() => window.__room.phase === 'lobby', null, { timeout: 30_000 });
  await wait(500);
  check((await screen(p)) === 'results', 'the results stay up when the room goes back to its lobby');
  await p.click('[data-act="rematch"]');
  await onScreen(p, 'game', 8000).catch(() => {});
  check((await screen(p)) === 'game', 'a late Rematch starts a match');
});

/** The results' delay (App.ts), stretched for this check so that a slow machine too has the next match up before it ends. */
const STRETCHED = 12_000;
await block('timer', DESKTOP, async (p, check) => {
  await practice(p);
  await endMatch(p);
  await p.waitForFunction(() => window.__ends);
  await p.click('.hud-menu');
  await p.click('[data-x="go"]');
  await p.click('[data-act="training"]');
  await onScreen(p, 'game', STRETCHED);
  await p.waitForFunction((ms) => performance.now() - window.__ends > ms, STRETCHED + 1000);
  check((await screen(p)) === 'game', `Training goes on after a match left in its K.O. pause (screen ${await screen(p)})`);
}, (stretched) => {
  const { setTimeout } = window;
  window.setTimeout = (fn, ms, ...a) => {
    if (ms !== 3200) return setTimeout(fn, ms, ...a);
    window.__ends = performance.now();
    return setTimeout(fn, stretched, ...a);
  };
}, STRETCHED);

/** The online server and the direct link's signalling, both slow, both in the page. */
async function mockOnline(p) {
  await p.route('**/p2p.php*', async (r) => {
    await wait(1500);
    await r.fulfill({ json: { host: false } }).catch(() => {});
  });
  await p.route(`${ONLINE}/**`, async (r) => {
    await wait(1200);
    const json = r.request().method() === 'POST' ? { code: 'ABCD', hostKey: 'k', v: 1 } : { code: 'ABCD', players: 1, max: 2, phase: 'lobby', v: 1 };
    await r.fulfill({ headers: { 'access-control-allow-origin': '*' }, json }).catch(() => {});
  });
  await p.routeWebSocket(/online\.invalid/, () => {});
}
await block('cancel', DESKTOP, async (p, check) => {
  await mockOnline(p);
  for (const how of ['create', 'join']) {
    await title(p, `?online=${ONLINE}`);
    await p.click('[data-act="online"]');
    if (how === 'join') await p.fill('#code', 'ABCD');
    await p.click(`[data-act="${how}"]`);
    await onScreen(p, 'connecting');
    await wait(300);
    await p.click('.center-msg [data-act="leave"]');
    const seen = new Set();
    for (let i = 0; i < 20; i++) {
      await wait(250);
      seen.add(await screen(p));
    }
    const { sessions, room } = await p.evaluate(() => ({ sessions: window.bladerift.sessions.length, room: new URL(location.href).searchParams.get('room') }));
    check([...seen].join() === 'title' && !sessions && !room, `Cancel while ${how === 'join' ? 'joining' : 'creating'} stays cancelled (${[...seen].join(', ')}; ${sessions} sessions)`);
  }
});

await block('hold', PHONE, async (p, check) => {
  await practice(p);
  const hide = (on) =>
    p.evaluate((on) => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => on });
      document.dispatchEvent(new Event('visibilitychange'));
    }, on);
  await hide(true);
  await wait(100);
  let n = await ran(p, 1500);
  check(n <= 2, `a hidden page holds the match (${n} ticks in 1.5 s)`);
  await hide(false);
  check(await card(p), 'the pause card is up when the player is back');
  await p.click('[data-x="stay"]');
  n = await ran(p, 1000);
  check(n > 20, `Keep fighting carries it on (${n} ticks in 1 s)`);
  await p.setViewportSize({ width: 390, height: 844 });
  await wait(1200);
  n = await ran(p, 1500);
  check(n <= 2, `a phone held upright holds the match (${n} ticks in 1.5 s)`);
}, () => {
  // (the first tap of a match goes fullscreen, and a fullscreen window cannot be turned here)
  delete Element.prototype.requestFullscreen;
});

await block('resets', DESKTOP, async (p, check) => {
  await title(p);
  await p.click('[data-act="training"]');
  await fighting(p);
  await p.evaluate(() => {
    const hud = Object.getPrototypeOf(window.bladerift.hud);
    const { update } = hud;
    window.__updates = 0;
    hud.update = function (...a) {
      window.__updates++;
      return update.apply(this, a);
    };
  });
  await p.click('.tr-tab');
  for (let i = 0; i < 5; i++) {
    await p.click('[data-act="reset"]');
    await wait(800);
  }
  const per = await p.evaluate(() => new Promise((done) => {
    let frames = 0;
    const from = window.__updates;
    const next = () => (++frames > 30 ? done((window.__updates - from) / 30) : requestAnimationFrame(next));
    requestAnimationFrame(next);
  }));
  check(per > 0.5 && per < 1.2, `one HUD update a frame after five resets (${per.toFixed(2)})`);
});

await block('back', DESKTOP, async (p, check) => {
  await title(p, `?online=${ONLINE}`);
  const steps = { fighter: 'fighter', arcade: 'modes', survival: 'modes', practice: 'lobby', online: 'online', howto: 'howto', records: 'records', settings: 'settings' };
  const stuck = [];
  for (const [act, to] of Object.entries(steps)) {
    for (const [how, press] of [['Escape', () => p.keyboard.press('Escape')], ['Back', () => p.evaluate(() => history.back())]]) {
      await p.click(`[data-act="${act}"]`);
      await onScreen(p, to);
      await wait(150);
      await press();
      await wait(250);
      if ((await screen(p)) === 'title') continue;
      stuck.push(`${how} on ${act}`);
      await title(p, `?online=${ONLINE}`);
    }
  }
  check(!stuck.length, `Escape and Back lead from every menu to the title${stuck.length ? ` (not: ${stuck.join(', ')})` : ''}`);
  await practice(p);
  await p.keyboard.press('Escape');
  await wait(250);
  check(await card(p), 'Escape in a match opens the pause card');
  await p.keyboard.press('Escape');
  await wait(250);
  check((await screen(p)) === 'game' && !(await card(p)), 'Escape on the card goes back to the match');
  await p.evaluate(() => history.back());
  await wait(1000);
  check(new URL(p.url()).origin === new URL(url).origin && (await screen(p)) === 'game' && (await card(p)), "the browser's Back in a match opens the pause card");
});

await block('run', DESKTOP, async (p, check) => {
  await title(p);
  await p.click('[data-act="arcade"]');
  await p.click('[data-diff="normal"]');
  await p.click('[data-act="fight"]');
  await fighting(p);
  await endMatch(p);
  await onScreen(p, 'modes');
  await title(p);
  const label = await p.textContent('[data-act="arcade"]');
  check(/Continue arcade.*2/.test(label), `the title offers the run after a reload ("${label}")`);
  await p.click('[data-act="arcade"]');
  const next = await p.textContent('[data-act="fight"]');
  check(/stage 2/i.test(next), `it goes on where it was ("${next.trim()}")`);
});

await block('buzz', PHONE, async (p, check) => {
  for (const on of [true, false]) {
    await title(p);
    await p.evaluate(async (on) => (await import('/src/ui/prefs.ts')).setPref('haptics', on), on);
    await p.click('[data-act="training"]');
    await fighting(p);
    await wait(500);
    await p.evaluate(() => (window.__buzz = 0));
    for (let i = 0; i < 4; i++) {
      await p.tap('.touch .tb-a');
      await wait(250);
    }
    const n = await p.evaluate(() => window.__buzz);
    // (with it on the taps must buzz, or the silence proves nothing)
    check(on ? n > 0 : n === 0, `vibration ${on ? 'on' : 'off'}: ${n} calls`);
  }
}, () => {
  window.__buzz = 0;
  navigator.vibrate = () => !!++window.__buzz;
});

const XMAS = /\/season\/(?!season\.ts)/;
await block('xmas', DESKTOP, async (p, check) => {
  const asked = [];
  p.on('request', (r) => XMAS.test(r.url()) && asked.push(r.url()));
  const dressed = () => p.evaluate(() => window.bladerift.game.textures.getTextureKeys().filter((k) => k.endsWith('-x')));
  await practice(p, '?xmas=0');
  check(!asked.length && !(await dressed()).length, `?xmas=0 fetches nothing of the theme (${asked.length} requests)`);
  await title(p, '?xmas=1');
  await p.waitForSelector('.x-sky', { state: 'attached' });
  check(true, '?xmas=1 dresses the title');
  await p.click('[data-act="practice"]');
  await p.click('[data-act="start"]');
  await fighting(p);
  const keys = await dressed();
  check(keys.length > 0, `?xmas=1 dresses the arena (${keys.join(', ')})`);
});

await browser.close();
console.log(fail ? `${fail} check(s) failed` : 'all flow checks passed');
process.exit(fail ? 1 : 0);
