import Phaser from 'phaser';
import QRCode from 'qrcode';
import {
  ARENAS, BotBrain, BotDifficulty, classOf, DEFAULT_LOADOUT, FIGHTER, GameEvent, getArena, hasCrescent, heroClass, HERO_COUNT, heroOf, Loadout, LobbyStateMsg, MatchEndMsg,
  HeroDef, isRanged, RIFT, Room, sanitizeLoadout, SKILLS, slotFor, weaponLookOf, WEAPONS,
} from '@bladerift/shared';
import { BootScene } from '../game/BootScene';
import { GameScene, LocalPlayer } from '../game/GameScene';
import { FramePacer, installPacer } from '../game/pacing';
import { connectedPads, controlPrefs, GamepadSource, InputSource, isTouchDevice, keyLabels, KEY_LABEL, KeyboardSource, KeyScheme, MergedSource, PAD_LABELS, refreshControls, TouchSource } from '../input/Controls';
import { onPadConnection, onPadPress, pressBack, setPause, startPadNav } from '../input/PadNav';
import { Profile, Session } from '../net/Session';
import { localRoom } from '../net/transport';
import { attachGuest, dialHost, DirectLink, directRoom, HostListener } from '../net/p2p';
import {
  checkOnlineRoom, createOnlineRoom, hostedMatch, inviteLink, normalizeCode, onlineAvailable, onlineRoomExists, rememberHostedMatch, wsUrlFor,
} from '../net/online';
import { sfx } from '../audio/Sfx';
import { music } from '../audio/Music';
import { announcer } from '../audio/Announcer';
import { samples } from '../audio/Samples';
import { applyPrefsToDocument, enterFullscreen, prefs, Prefs } from './prefs';
import { Hud } from './Hud';
import { colorOf, css } from './colors';
import { checkForUpdate, CURRENT_RELEASE, updateReady } from '../update';
import { crestIcon, heroArtIcon, heroStanceIcon, heroWeaponIcon, skillIcon } from './icons';
import { startTitleShowcase } from './titleShowcase';
import { heroDrawable, prefetchHeroSprites } from '../render/spriteFighter';
import { arenaFiles, prefetchArena } from '../render/arenaArt';
import { startPrebake, stopPrebake } from '../render/prebake';
import { atlasLoading, heroesOnDevice, warmDevice } from '../render/atlasStore';
import { measureViewport, setViewport, viewH, viewW } from './viewport';
import { mountHeroSelect } from './heroSelect';
import { mountSettings } from './settingsScreen';
import { showVsSplash } from './vsSplash';
import { ArcadeRun, arcadeSummary, ArcadeStage, renderLadder, renderRunOver, renderSurvival, RunDifficulty, SurvivalFight, SurvivalRun, survivalSummary } from './modes';
import { keepLobbyChoice, keepRun, lobbyChoices, savedRuns } from './runStore';
import { hasPlayed, recordMatch, renderStats } from './stats';
import { DummyMode, mountTraining, Training } from './training';
import { showMoveList } from './moveList';
import { mountKeyStrip, wantsKeyStrip } from './keyStrip';
import { dress } from '../season/season';

/**
 * Screens. `game` hides the menus (the match runs under #ui); `modes` is a run's own screens (the arcade ladder, the
 * survival stage, the run-over card) drawn straight into #ui; `records` is the stats screen, drawn the same way.
 */
type Screen = 'title' | 'fighter' | 'online' | 'lobby' | 'game' | 'results' | 'settings' | 'howto' | 'connecting' | 'modes' | 'records';

/** The music track each menu screen plays (game and the run/record screens keep the current track or set their own). */
const TRACK: Partial<Record<Screen, 'title' | 'select' | 'results'>> = {
  title: 'title', howto: 'title', settings: 'title', records: 'title', online: 'title', connecting: 'title', modes: 'title',
  fighter: 'select', lobby: 'select', results: 'results',
};

/** Everything a match needs to start as a private practice room (the arcade, survival and training fights). */
interface FightOpts {
  arenaId: string;
  botLevel: BotDifficulty;
  /** The bot's hero (a HEROES id); unset: a random one. */
  botHero?: number;
  training?: boolean;
  infiniteRift?: boolean;
  /** Survival: each seat's health at the start (absolute points; 0 or less, or unset: full). */
  carryHp?: boolean;
  startHp?: number[];
  /** The mode name shown on the VS card. */
  label?: string;
}

/** Training menu state that outlives a match restart (the menu keeps its choices). */
interface TrainState {
  level: DummyMode;
  infinite: boolean;
  arena: string;
}

/** Per-match counters for the records. */
interface MatchStat {
  startedAt: number;
  bestCombo: number;
  perfects: number;
  /** The local fighter has been hit since the round started (a perfect round has none). */
  tookDamage: boolean;
}

const PROFILE_KEYS = ['bladerift.profile', 'bladerift.profile2'];
const NAMES = ['Ronin', 'Vesper', 'Kael', 'Isolde', 'Marrow', 'Tamsin', 'Corvin', 'Wren'];

/** Hero portrait card (240x320, framed): assets/art/h-00.jpg .. h-13.jpg. */
const heroPortrait = (h: HeroDef) => `assets/art/h-${String(h.portrait).padStart(2, '0')}.jpg`;

function loadProfile(i: number): Profile {
  let p: Partial<Profile> = {};
  try {
    p = JSON.parse(localStorage.getItem(PROFILE_KEYS[i]) ?? '{}') ?? {};
  } catch {
    /* blocked */
  }
  const rnd = Math.floor(Math.random() * NAMES.length);
  return {
    name: typeof p.name === 'string' && p.name ? p.name.slice(0, 16) : i ? 'Player 2' : NAMES[rnd],
    color: typeof p.color === 'number' ? p.color : i ? 1 : 0,
    look: { ...{ accent: i ? 1 : 0, skin: 0, head: 0, face: 0, back: 0, outfit: 0, hair: 0, thrust: 0, flame: 0, hairCol: 0 }, ...(p.look ?? {}) },
    load: sanitizeLoadout(p.load ?? (i ? { weapons: [2, 6], skill: 1, cls: 4 } : DEFAULT_LOADOUT)),
  };
}

function saveProfile(i: number, p: Profile) {
  try {
    localStorage.setItem(PROFILE_KEYS[i], JSON.stringify(p));
  } catch {
    /* blocked */
  }
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Held intro (App.holdLocal): ticks left on it (the READY call), and the match tick after which it is never held. */
const INTRO_HOLD_LEFT = 40;
const INTRO_HOLD_MAX = 2400;
/** Waiting for the stage and the fighters after the VS card: when to look again, say so, and give up (ms). */
const GATE_POLL = 100;
const GATE_NOTE = 300;
const GATE_MAX = 30_000;

export class App {
  private ui = document.getElementById('ui')!;
  private screen: Screen = 'title';
  private game: Phaser.Game | null = null;
  private booted = false;
  /** Runs the match near 60 steps a second whatever the screen's rate (Settings: high refresh rate runs them all). */
  private pacer = new FramePacer();
  /** The background download of the other heroes and arenas has been started (once per page). */
  private warmed = false;
  private profiles: [Profile, Profile] = [loadProfile(0), loadProfile(1)];
  /** Which profile the fighter screen edits, and where it returns. */
  private editing = 0;
  private editBack: Screen = 'title';
  private sessions: Session[] = [];
  private room: Room | null = null;
  private mode: 'online' | 'lan' | 'practice' | 'local' = 'practice';
  /** Set when this page is served by a LAN host (packages/server): its same-origin socket and the Wi-Fi join address. */
  private lan: { ws: string; join: string } | null = null;
  private hud: Hud | null = null;
  private touch: TouchSource | null = null;
  private inputs: LocalPlayer[] = [];
  private code = '';
  /** In a direct (peer-to-peer) match, and the host's listener for guests who link straight here. */
  private direct = false;
  private listener: HostListener | null = null;
  private lastEnd: MatchEndMsg | null = null;
  private onlineMsg = '';
  /** The code last tried, kept in the field when it did not work. */
  private typed = '';
  /** A key of a real keyboard has been pressed on this page. */
  private keys = false;
  private toastTimer = 0;
  /** The hero select (the fighter screen) and the settings screen, while they are shown. */
  private heroSel: { destroy(): void } | null = null;
  private settingsUi: { destroy(): void } | null = null;
  /** The training overlay and its menu state. It stays mounted across match restarts (see mountTrainingUi). */
  private training: Training | null = null;
  private trainingEl: HTMLElement | null = null;
  private train: TrainState = { level: 'dummy-stand', infinite: false, arena: 'hall' };
  /** A training match is the one running (its own overlay, no results screen, no records). */
  private trainingOn = false;
  /** The arcade or survival run in progress (its screens go between the fights), and which kind it is. */
  private run: ArcadeRun | SurvivalRun | null = null;
  private runKind: 'arcade' | 'survival' | null = null;
  /** A run's fight is on and undecided: leaving it now counts as a loss. */
  private runFight = false;
  /** The match in progress: its label on the VS card, and its counters. */
  private label = 'Practice';
  private stat: MatchStat = { startedAt: 0, bestCombo: 0, perfects: 0, tookDamage: false };
  /** The K.O. has faded the HUD and the touch controls; the next round's intro brings them back. */
  private koHidden = false;
  /** A local match holds still (its room skips ticks, its frame loop sleeps) while a card is over it (see setHold). */
  private localHold = false;
  /** The match has not had its first tap yet (see enterFullscreen). */
  private askFull = false;
  /** The pause between a match's end and its results screen. */
  private endTimer = 0;
  /** Counts the connection attempts, so one the player cancelled stops at its next answer (see joinOnline). */
  private attempt = 0;
  /** The local match whose fight is on screen (loaded, VS card gone): its intro may run out (see openFight, holdLocal). */
  private seenWorld: Room['world'] = null;
  /** Takes the key strip away (ui/keyStrip.ts). */
  private dropKeyStrip = () => {};
  /** Off the title the browser's history holds one entry of ours, so its Back comes to us (see trackBack). */
  private trail = false;
  /** The next popstate is ours: the title gave that entry back. */
  private ownPop = false;
  /** Takes the Christmas theme off the screen shown (season/season.ts). */
  private undress = () => {};

  /** An update may reload the page now: nothing is being set up, played or read that a reload would lose. */
  get canReload() {
    return ['title', 'settings', 'howto', 'records'].includes(this.screen) && !document.querySelector('.modal, .ml-overlay');
  }

  /** Nothing the player waits for is downloading. */
  get settled() {
    return this.booted && !atlasLoading() && !this.ui.querySelector('.fight-wait');
  }

  start() {
    this.fit();
    addEventListener('resize', () => this.fit(true));
    window.visualViewport?.addEventListener('resize', () => this.fit(true));
    // the page is put away (a call, another tab): a local match waits for the player; back again, its held picture is redrawn
    document.addEventListener('visibilitychange', () => (document.hidden ? this.pauseIfLocal() : this.redrawHeld()));
    setInterval(() => this.fit(), 1000);
    // a newer release finished downloading: the Update buttons say so (the title's shows only then)
    window.addEventListener('bladerift:update-ready', () => {
      this.ui.querySelectorAll<HTMLElement>('.update-btn').forEach((b) => {
        b.classList.add('ready');
        b.hidden = false;
        if (!b.dataset.busy) b.textContent = 'Update ready';
      });
    });
    // the first tap or key unlocks every audio channel (browsers need a gesture); volumes follow the settings
    const unlock = () => {
      sfx.unlock();
      music.unlock();
      announcer.unlock();
      this.applyVolumes();
    };
    document.addEventListener('pointerdown', unlock, { capture: true });
    // the first tap of a match on a phone takes the whole screen (as the finger lifts: only then does the browser allow it)
    document.addEventListener('pointerup', () => {
      if (this.screen !== 'game' || !this.askFull) return;
      this.askFull = false;
      enterFullscreen();
    }, { capture: true });
    document.addEventListener('keydown', (e) => {
      unlock();
      // (a phone's on-screen keyboard names no key code)
      if (e.isTrusted && e.code) this.keys = true;
    }, { capture: true });
    // controllers: menus, pause, and a toast when one is plugged in or out (see PadNav)
    onPadPress(unlock);
    setPause(() => {
      if (this.screen === 'game' && this.hud) this.openPause();
    });
    onPadConnection((pad, on) => {
      const n = on ? connectedPads().length : 0;
      this.toast(on ? `Controller connected${n > 1 ? ` (player ${n})` : ''}` : 'Controller disconnected');
      // a local match holds still when a controller drops out, so nobody is left defenceless
      if (!on) this.pauseIfLocal();
    });
    startPadNav();
    // Escape and the browser's Back do what a controller's B does (each open panel answers its own Escape first)
    addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && e.isTrusted && !e.defaultPrevented && this.screen !== 'fighter' && this.goBack()) e.preventDefault();
    });
    addEventListener('popstate', () => this.onPopState());
    sfx.volume = prefs().volume;
    this.applyVolumes();
    this.bootPhaser();
    const room = new URL(location.href).searchParams.get('room');
    if (room && onlineAvailable()) {
      this.mode = 'online';
      this.show('online');
      void this.joinOnline(normalizeCode(room));
    } else this.show('title');
    void this.probeLanHost();
  }

  /**
   * A LAN host serves /api/info on the same origin. If it answers, this page IS that host's client: offer the Wi-Fi
   * duel over a same-origin socket (the host console's ?host= link joins at once, with the host key).
   */
  private async probeLanHost() {
    if (import.meta.env.DEV) return;
    try {
      const r = await fetch('/api/info', { cache: 'no-store' });
      const info = r.ok && r.headers.get('content-type')?.includes('json') ? await r.json() : null;
      if (!info || typeof info.v !== 'number') return;
      const addr = Array.isArray(info.lan) && typeof info.lan[0] === 'string' ? info.lan[0] : location.hostname;
      this.lan = { ws: `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`, join: `${location.protocol}//${addr}:${info.port ?? location.port}` };
      const hostKey = new URL(location.href).searchParams.get('host') ?? undefined;
      if (hostKey && this.screen === 'title') this.connectLan(hostKey);
      else if (this.screen === 'title') this.show('title');
    } catch {
      /* not a LAN host: the public site */
    }
  }

  private connectLan(hostKey?: string) {
    if (!this.lan) return;
    this.leave(true);
    this.mode = 'lan';
    this.code = '';
    const s = new Session({ kind: 'ws', url: this.lan.ws }, this.profiles[0], hostKey);
    this.sessions = [s];
    this.wire(s);
    s.on('status', (st) => {
      if (st === 'closed' && this.screen !== 'title') {
        this.leave(true);
        this.show('title');
        this.toast('Disconnected from the Wi-Fi host.');
      }
    });
    s.connect();
    this.show('connecting');
  }

  private fit(resized = false) {
    const v = measureViewport();
    if (v.w !== viewW() || v.h !== viewH()) resized = true;
    setViewport(v.w, v.h, v.top);
    const upright = v.h > v.w && isTouchDevice();
    // (upright, the "turn your device" cover hides the fight)
    if (document.body.classList.toggle('portrait', upright)) this.pauseIfLocal();
    if (resized) this.redrawHeld();
  }

  private bootPhaser() {
    this.game = new Phaser.Game({
      type: Phaser.AUTO,
      parent: 'game',
      backgroundColor: '#0d0a14',
      scale: { mode: Phaser.Scale.RESIZE, width: viewW(), height: viewH() },
      render: { antialias: true, roundPixels: false, powerPreference: 'high-performance' },
      scene: [BootScene, GameScene],
      input: { keyboard: false, gamepad: false },
      audio: { noAudio: true },
    });
    this.pacer.full = prefs().highRefresh;
    installPacer(this.game.loop, this.pacer);
    this.game.events.once('booted', () => {
      this.booted = true;
      // (a match asked for meanwhile starts within this very frame: startGameView)
      this.game!.events.once('postrender', () => this.screen !== 'game' && this.rest());
    });
  }

  // ------------------------------------------------------------------ back

  /** One step back: the open card or panel closes, a match opens its pause card, a menu goes where its Back button goes. */
  private goBack(): boolean {
    if (this.screen === 'game' && this.hud && !this.ui.querySelector('.modal, .ml-overlay')) {
      this.openPause();
      return true;
    }
    return pressBack();
  }

  /** Every screen but the title keeps one history entry of ours over the page's own; the title gives it back. */
  private trackBack() {
    const away = this.screen !== 'title';
    if (away === this.trail) return;
    this.trail = away;
    // (the page's own entry may lack the ?room= of the match being played)
    if (away) history.pushState(null, '', this.mode === 'online' && this.code && this.sessions.length ? inviteLink(this.code) : undefined);
    else {
      this.ownPop = true;
      history.back();
    }
  }

  private onPopState() {
    const ours = this.ownPop;
    this.ownPop = false;
    // the browser's Back took our entry: do what Escape does, and unless that led to the title put the entry back
    if (!ours && this.trail) {
      this.trail = false;
      this.goBack();
      this.trackBack();
    }
    // (an invite link's code goes with the match it was for)
    if (this.screen === 'title' && new URL(location.href).searchParams.has('room')) history.replaceState(null, '', location.pathname);
  }

  // ------------------------------------------------------------------ screens

  private show(s: Screen) {
    this.teardown(s);
    this.screen = s;
    document.body.dataset.screen = s;
    this.trackBack();
    const track = TRACK[s];
    if (track) music.play(track);
    // (the match, the run screens and the records draw their own content: see startGameView, showModes, records)
    if (s === 'game' || s === 'modes' || s === 'records') {
      this.ui.innerHTML = '';
      return;
    }
    // panels marked data-keep keep their scroll position across a re-render (hero picks redraw the screen)
    const keep = new Map<string, [number, number]>();
    this.ui.querySelectorAll<HTMLElement>('[data-keep]').forEach((el) => keep.set(el.dataset.keep!, [el.scrollLeft, el.scrollTop]));
    this.ui.innerHTML = `<div class="screen screen-${s}">${this.render(s)}</div>`;
    this.bind(this.ui.firstElementChild as HTMLElement);
    // the title screen's face-off of two live heroes
    const tl = this.ui.querySelector<HTMLCanvasElement>('canvas.title-hero.left');
    const tr = this.ui.querySelector<HTMLCanvasElement>('canvas.title-hero.right');
    if (tl && tr) startTitleShowcase(tl, tr, this.profiles[0].load.hero);
    // (a win is one by a player on this device: a spectator's results stay plain)
    const won = s === 'results' && this.sessions.some((x) => x.selfId === this.lastEnd?.winnerId);
    if (s === 'title' || won) this.undress = dress(this.ui.firstElementChild as HTMLElement, won ? 'win' : 'title');
    // a player who has finished a match here is one to stay: the other heroes and arenas come onto the device
    if (tl && tr && !this.warmed && hasPlayed()) {
      const arenas = ARENAS.flatMap((a) => arenaFiles(a.theme).map(([, url]) => url));
      this.warmed = warmDevice(this.profiles.map((p) => p.load.hero), arenas);
    }
    this.ui.querySelectorAll<HTMLElement>('[data-keep]').forEach((el) => {
      const v = keep.get(el.dataset.keep!);
      if (v) [el.scrollLeft, el.scrollTop] = v;
    });
  }

  /**
   * Draws a run screen (the difficulty pick, the ladder, the survival stage, the run-over card) straight into #ui. It
   * takes the same teardown as show(); `track` is the music for it.
   */
  private showModes(draw: (root: HTMLElement) => void, track: 'title' | 'results' = 'title') {
    this.teardown('modes');
    this.screen = 'modes';
    document.body.dataset.screen = 'modes';
    this.trackBack();
    music.play(track);
    this.ui.innerHTML = '';
    draw(this.ui);
  }

  /** Leaving a screen: its mounted widgets go (the hero select and settings listen for keys; training is a menu). */
  private teardown(next: Screen) {
    this.undress();
    if (this.screen === 'fighter') {
      this.heroSel?.destroy();
      this.heroSel = null;
    }
    // (the settings may also be up over a match: openSettingsOver)
    this.settingsUi?.destroy();
    this.settingsUi = null;
    if (next !== 'game') {
      if (this.training) this.dropTraining();
      this.trainingOn = false;
    }
  }

  /** Applies the channel volumes (Settings: master x channel) to the music, the sample pack and the announcer. */
  private applyVolumes(p: Prefs = prefs()) {
    music.setVolume(p.volume * p.musicVol);
    // (the sfx master gain already carries p.volume: Sfx routes the samples through it)
    samples.setVolume(p.sfxVol);
    announcer.setVolume(p.volume * p.voiceVol);
  }

  private render(s: Screen): string {
    switch (s) {
      case 'title': {
        const hero = heroOf(this.profiles[0].load.hero);
        const { arcade, survival } = savedRuns();
        return `<div class="title-bg" aria-hidden="true"><div class="title-art"></div><div class="title-rift"></div>${'<i class="ember"></i>'.repeat(14)}</div>
        <canvas class="title-hero left" aria-hidden="true"></canvas><canvas class="title-hero right" aria-hidden="true"></canvas>
        <div class="title-wrap">
          ${/\/bladerift\//.test(location.pathname) ? '<a class="arcade-back" href="../" aria-label="Back to all games">‹ All games</a>' : ''}
          <button class="update-btn ready" data-act="update"${updateReady() ? '' : ' hidden'}>Update ready</button>
          <div class="logo"><span>BLADE</span><span>RIFT</span></div>
          <div class="tag">One rift. Two fighters. Pick your blades.</div>
          <div class="menu">
            <button class="menu-hero" data-act="fighter"><img src="${heroPortrait(hero)}" alt=""><span><b>${esc(hero.name)}</b><small>${esc(classOf(hero.cls).name)}</small></span><em>Change hero</em></button>
            <button class="primary" data-act="arcade">${arcade ? `Continue arcade<small>Stage ${arcade.stage} of 7</small>` : 'Arcade'}</button>
            <div class="menu-row">
              ${this.lan ? '<button data-act="lan">Wi&#8209;Fi duel</button>' : ''}
              ${onlineAvailable() ? '<button data-act="online">Play online</button>' : ''}
              <button data-act="practice">Practice</button>
            </div>
            <div class="menu-row"><button data-act="survival">Survival${survival ? `<small>Fight ${survival.wins + 1}</small>` : ''}</button><button data-act="training">Training</button><button data-act="local">2 players</button></div>
            <div class="menu-row quiet"><button data-act="howto">How to play</button><button data-act="records">Records</button><button data-act="settings">Settings</button></div>
          </div>
          <div class="credit">Effects &amp; animation: PixelFX (MIT) · build ${esc(String(import.meta.env.VITE_RELEASE ?? 'dev'))}</div>
        </div>`;
      }
      case 'fighter':
        return `<div class="hsel-host"></div>`;
      case 'online':
        return `${this.header('Play online')}
          <div class="card online-card">
            <button class="big primary" data-act="create">Create a match</button>
            <div class="or">or join a friend</div>
            <div class="join-row"><input id="code" maxlength="12" placeholder="CODE" autocomplete="off" autocapitalize="characters" spellcheck="false" value="${esc(this.typed)}"><button data-act="join">Join</button></div>
            <div class="msg">${esc(this.onlineMsg)}</div>
          </div>`;
      case 'connecting':
        return `<div class="center-msg"><div class="spinner"></div><div>${esc(this.onlineMsg || 'Connecting…')}</div><button data-act="leave">Cancel</button></div>`;
      case 'lobby':
        return this.renderLobby();
      case 'results':
        return this.renderResults();
      case 'settings':
        return `<div class="settings-host"></div>`;
      case 'howto':
        return this.renderHowto();
      default:
        return '';
    }
  }

  /** The Update button: install a newer release now (the page reloads), or say it is already the latest. */
  private async updateGame(btn: HTMLElement) {
    if (btn.dataset.busy) return;
    btn.dataset.busy = '1';
    btn.textContent = 'Checking…';
    const r = await checkForUpdate();
    if (r === 'reloading') {
      btn.textContent = 'Updating…';
      return;
    }
    btn.textContent = r === 'offline' ? 'Offline: try later' : 'Up to date ✓';
    window.setTimeout(() => {
      delete btn.dataset.busy;
      if (btn.isConnected) btn.textContent = updateReady() ? 'Update ready' : 'Update game';
    }, 2500);
  }

  /** A screen header: back button, title, and an optional tool button after the title (the lobby's Move list). */
  private header(title: string, back = 'back', tool = '') {
    return `<div class="hdr"><button class="back" data-act="${back}" aria-label="Back">‹</button><h2>${esc(title)}</h2>${tool}</div>`;
  }

  private renderLobby() {
    const s = this.sessions[0];
    const l = s?.lobby;
    if (!s || !l) return `<div class="center-msg"><div class="spinner"></div>Waiting for the host…</div>`;
    // (two players on one device: either local session may hold host)
    const host = this.sessions.some((x) => x.isHost);
    // the seated heroes' sprite atlases and the arena download while the lobby is open, so the duel starts with them
    for (const r of s.roster.values()) if (r.seat >= 0) prefetchHeroSprites(r.load.hero, this.game?.textures);
    prefetchArena(getArena(l.settings.arenaId).theme);
    const seatCard = (seat: number) => {
      const r = [...s.roster.values()].find((x) => x.seat === seat);
      const isMe = this.sessions.some((x) => x.selfId === r?.id);
      if (!r) {
        const takeSide = (this.mode === 'online' || this.mode === 'lan') && !this.sessions.some((x) => s.roster.get(x.selfId)?.seat === seat) ? `<button class="small" data-seat="${seat}">Take this side</button>` : '';
        // the bot's hero is drawn when the duel starts, so its card is a mystery card the size of a player's
        if (l.bot) {
          const lvl = l.botLevel.charAt(0).toUpperCase() + l.botLevel.slice(1);
          return `<div class="seat bot-seat" style="--c:#7a6a96">
            <div class="seat-art"><div class="bot-mystery" aria-hidden="true"><span>?</span></div><span class="seat-no">CPU</span></div>
            <div class="seat-info">
              <b class="seat-name">Bot</b>
              <div class="seat-hero"><span class="seat-hname">Mystery hero</span><small>drawn when the duel starts</small></div>
              <div class="seat-meta"><span class="bot-lvl">${esc(lvl)} bot</span></div>${takeSide}
            </div></div>`;
        }
        return `<div class="seat empty"><div class="seat-empty">Waiting for a challenger…</div>${takeSide}</div>`;
      }
      const gear = `<img src="${heroWeaponIcon(r.load.hero ?? 0)}" title="${weaponLookOf(r.load.hero ?? 0).name}">` + `<img src="${skillIcon(r.load.skill)}" title="${SKILLS[r.load.skill].name}">`;
      const which = this.sessions.findIndex((x) => x.selfId === r.id);
      const hero = heroOf(r.load.hero);
      return `<div class="seat" style="--c:${css(colorOf(r.color))}">
        <div class="seat-art"><img class="seat-port" src="${heroPortrait(hero)}" alt="${esc(hero.name)}"><span class="seat-no">P${seat + 1}</span></div>
        <div class="seat-info">
          <b class="seat-name">${esc(r.name)}${r.host ? ' <i class="crown" title="Host">★</i>' : ''}</b>
          <div class="seat-hero"><span class="seat-hname">${esc(hero.name)}</span><small>${esc(hero.epithet)}</small></div>
          <div class="seat-meta"><div class="seat-class"><img src="${crestIcon(classOf(r.load.cls).id)}" alt="">${esc(classOf(r.load.cls).name)}</div><div class="gear">${gear}</div></div>
          ${isMe ? `<button class="small" data-act="gear" data-who="${which}">Change hero</button>` : r.ping ? `<span class="ping">${r.ping} ms</span>` : ''}
        </div></div>`;
    };
    const watchers = [...s.roster.values()].filter((r) => r.seat < 0);
    const arenaCards = ARENAS.map((a) => `<button class="arena ${l.settings.arenaId === a.id ? 'on' : ''}" ${host ? `data-arena="${a.id}"` : 'disabled'}><img src="assets/art/wall-${a.theme}-s.jpg" alt=""><span>${a.name}</span></button>`).join('');
    const opt = (k: string, v: number, label: string, cur: number) => `<button class="seg ${cur === v ? 'on' : ''}" ${host ? `data-set="${k}" data-v="${v}"` : 'disabled'}>${label}</button>`;
    // the current arena's name (the chips only show a thumbnail and a short label)
    const arenaName = ARENAS.find((a) => a.id === l.settings.arenaId)?.name ?? '';
    const codeBox = this.mode === 'online' ? `<div class="code-box"><div><small>Match code</small><b>${esc(this.code)}</b></div><img id="qr" alt="QR code"><button class="small" data-act="share">Share link</button></div>` : '';
    const lanBox = this.mode === 'lan' && this.lan ? `<div class="code-box"><div><small>Join on this Wi&#8209;Fi</small><b class="lan-addr">${esc(this.lan.join.replace(/^https?:\/\//, ''))}</b></div></div>` : '';
    const title = this.mode === 'online' ? 'Duel lobby' : this.mode === 'lan' ? 'Wi‑Fi duel' : this.mode === 'local' ? 'Two players' : 'Practice';
    const botRow = this.mode !== 'local' ? `<div class="opt opt-bot"><span>Bot</span>${host ? `<button class="seg tog ${l.bot ? 'on' : ''}" data-act="bot">${l.bot ? 'On' : 'Off'}</button>` : `<span class="seg-val">${l.bot ? 'On' : 'Off'}</span>`}
      <div class="segs ${l.bot ? '' : 'off'}">${(['easy', 'normal', 'hard'] as const).map((lv) => `<button class="seg ${l.botLevel === lv ? 'on' : ''}" ${host ? `data-level="${lv}"` : 'disabled'}>${lv}</button>`).join('')}</div></div>` : '';
    return `${this.header(title, 'leave', '<button class="small hdr-tool" data-act="movelist">Move list</button>')}
      <div class="lobby">
        <div class="lobby-stage">
          <div class="seats">${seatCard(0)}<div class="vs"><span>VS</span></div>${seatCard(1)}</div>
          ${watchers.length ? `<div class="watchers">Watching: ${watchers.map((w) => esc(w.name)).join(', ')}</div>` : ''}
          ${codeBox}${lanBox}
        </div>
        <div class="card lobby-opts">
          <div class="opt-h">Arena <b>${esc(arenaName)}</b></div>
          <div class="arenas">${arenaCards}</div>
          <div class="opt"><span>Rounds to win</span><div class="segs">${opt('wins', 1, '1', l.settings.wins)}${opt('wins', 2, '2', l.settings.wins)}${opt('wins', 3, '3', l.settings.wins)}</div></div>
          <div class="opt"><span>Round time</span><div class="segs">${opt('roundTime', 90, '90s', l.settings.roundTime)}${opt('roundTime', 120, '120s', l.settings.roundTime)}${opt('roundTime', 180, '180s', l.settings.roundTime)}</div></div>
          ${botRow}
          <div class="lobby-go">${host ? `<button class="big primary" data-act="start">Fight!</button>` : `<div class="wait">The host starts the duel.</div>`}</div>
        </div>
      </div>`;
  }

  private renderResults() {
    const m = this.lastEnd;
    const s = this.sessions[0];
    if (!m || !s) return '';
    const row = (seat: number) => {
      const r = m.rows.find((x) => x.seat === seat);
      const e = r ? s.roster.get(r.id) : undefined;
      const port = e ? `<img class="res-port" src="${heroPortrait(heroOf(e.load.hero))}" alt="">` : '';
      return `<div class="res-side ${m.winner === seat ? 'won' : ''}" style="--c:${css(colorOf(e?.color ?? 0))}">${port}<div class="res-body"><b>${esc(e?.name ?? '—')}</b>
        <div class="big-num">${m.wins[seat]}</div><small>rounds</small><div>${r?.dealt ?? 0} damage · ${r?.hits ?? 0} hits</div></div></div>`;
    };
    const winner = s.roster.get(m.winnerId)?.name ?? 'Winner';
    // one player on this device who fought: the result is theirs (spectators and two players read a name)
    const mine = this.sessions.length === 1 && m.rows.some((r) => r.id === s.selfId);
    const won = m.winnerId === s.selfId;
    const { bestCombo, perfects } = this.stat;
    const best = [bestCombo > 2 ? `Best combo: ${bestCombo} hits` : '', perfects ? `Perfect round${perfects > 1 ? ` ×${perfects}` : ''}` : ''].filter(Boolean);
    return `<div class="results"><h1${mine && !won ? ' class="lost"' : ''}>${mine ? (won ? 'Victory' : 'Defeat') : `${esc(winner)} wins!`}</h1>${mine ? `<div class="res-sub">${esc(winner)} wins</div>` : ''}<div class="res-row">${row(0)}<div class="vs"><span>VS</span></div>${row(1)}</div>
      ${mine && best.length ? `<div class="res-best">${best.map((b) => `<span>${b}</span>`).join('')}</div>` : ''}
      <div class="row res-acts">${this.sessions.some((x) => x.isHost) ? `<button class="big primary" data-act="rematch">Rematch</button>` : ''}<button class="big" data-act="toLobby">Lobby</button><button class="big" data-act="leave">Main menu</button></div></div>`;
  }

  private renderHowto() {
    // (the solo column names the player's own keys when they were remapped in Settings)
    const k = { ...KEY_LABEL, solo: keyLabels('solo') };
    const row = (label: string, key: keyof (typeof k)['solo']) => `<tr><td>${label}</td><td>${k.solo[key]}</td><td>${k.p1[key]}</td><td>${k.p2[key]}</td></tr>`;
    return `${this.header('How to play')}
      <div class="howto">
      <div class="card howto-keys">
        <h3>Controls</h3>
        <table><tr><th></th><th>Keyboard</th><th>Player 1</th><th>Player 2</th></tr>
          ${row('Move', 'left')}${row('Jump (again in the air)', 'jump')}${row('Light attack (combo; an air combo in the air)', 'a')}${row('Heavy attack · plunge in the air', 'b')}${row('Skill', 'skill')}${row('Roll / air dash', 'roll')}${row('Heal flask', 'heal')}${row('Block · perfect block (parry)', 'block')}${row('Stance (second weapon)', 'stance')}${row('Rift Art', 'special')}
        </table>
        <p class="howto-pad">Phone: ${controlPrefs().leftHanded ? 'joystick on the right, buttons on the left' : 'joystick on the left, buttons on the right'}.</p>
        <h3 class="howto-sub">Controller</h3>
        <table><tr><th></th><th>Xbox</th><th>PlayStation</th></tr>
          ${PAD_LABELS.map(([what, xb, ps]) => `<tr><td>${what}</td><td>${xb}</td><td>${ps}</td></tr>`).join('')}
        </table>
        <p class="howto-pad">Menus: d-pad or left stick to move, A (Cross) to pick, B (Circle) to go back, LB / RB to change tabs. Two players on one device: the first controller connected is player 1, the second is player 2.</p>
      </div>
      <div class="card howto-rules" data-keep="howto">
        <h3>How to win</h3>
        <p>Knock your opponent out to win the round. Win the number of rounds set in the lobby (1, 2 or 3) to take the match. If time runs out, more health wins.</p>
        <p><b>Stance:</b> every hero carries a <b>second weapon</b> with a moveset of its own, for the range the first one handles worst. Press <b>Stance</b> to switch, on the ground or in the air: Gilgamesh draws his golden Kingsblade from a portal for close work, Cú Chulainn throws barbed darts from afar, Dumas fences with a musketeer's rapier, Humbaba breathes fire, the Pale Rider's shadow strikes for her. Light and Heavy then use that weapon until you switch back; the tile shows the weapon you would switch to. Each hero's move list has its second stance.</p>
        <p><b>Block and perfect block:</b> hold <b>Block</b> (or <b>down</b> on the ground) to guard against hits from the side you face: you take a little chip damage, and guard breakers, unblockable moves and Rift Arts get through. Press <b>Block just before</b> a hit lands for a <b>perfect block</b>: it parries <b>any</b> attack, from any side and even in the air, Rift Arts included. You take nothing, a melee attacker is staggered so you can punish, and an ordinary shot flies straight back at whoever fired it (unblockable shots and Rift Art volleys are turned aside). The timing is tight (about 1/8 s): pressing again within 3/4 s only guards, and a perfect block that catches nothing costs a little Rift gauge, so guessing has a price. Throws still beat a block. Swinging a melee weapon into a shot cuts it out of the air, so you can fight your way in against archers and casters.</p>
        <p><b>Classes and Rift Arts:</b> every hero fights with its own weapon, special, dodge and Rift Art. The Rift gauge under your health fills slowly on its own and fast when you hit or get hit; when it glows, unleash the Art. The Assassin's <b>Flash Step</b> even works while you are being comboed.</p>
        <ul>
          <li><b>Combos:</b> keep pressing a weapon button to chain its strikes.</li>
          <li><b>Hold</b> the Lance to charge a lunge, the Bow for a heavy shot, the Shield to block. Block just before a hit to <b>parry</b>.</li>
          <li><b>Launcher:</b> down + light on the ground pops them high into the air; jump after them and keep hitting.</li>
          <li><b>Air combo:</b> tap light attack while jumping or falling: two quick swings and a finisher that knocks them down. Your swings slow your fall, and a foe you juggle floats with you; land to start a new one.</li>
          <li><b>Down + attack</b> in the air: a plunging strike that bounces you off a hit. <b>Down + jump</b>: drop through a ledge. <b>Down</b> in the air falls fast; on the ground it crouches under high swings.</li>
          <li><b>Walls and ledges:</b> slide down a wall and jump off it; grab a ledge and jump to climb. <b>Roll in the air</b> to dash. A hit that lands can be cancelled into a jump.</li>
          <li>Rolling makes you untouchable for a moment. One heal flask per round, and a hit while drinking spills it.</li>
          <li><b>Heat:</b> ranged heroes (bow, staff, Gilgamesh's Gate) build heat with every shot. About five quick shots overheat the weapon, which then needs about 1.5 s to cool (the strip under your health bar shows it).</li>
        </ul>
      </div>
      </div>`;
  }

  // ------------------------------------------------------------------ binding

  private bind(root: HTMLElement) {
    root.querySelectorAll<HTMLElement>('[data-act]').forEach((el) =>
      el.addEventListener('click', () => {
        sfx.play('uiClick');
        this.act(el.dataset.act!, el);
      }),
    );
    // (mounted after the generic binding above, so their own buttons are not bound twice)
    if (this.screen === 'fighter') this.mountHeroSelect(root);
    if (this.screen === 'lobby') this.bindLobby(root);
    if (this.screen === 'settings') this.mountSettingsUi(root);
    if (this.screen === 'online') {
      const inp = root.querySelector<HTMLInputElement>('#code');
      inp?.addEventListener('keydown', (e) => e.key === 'Enter' && this.act('join', inp));
      // (a code that did not work: typing replaces it)
      if (this.typed) inp?.select();
    }
  }

  /** The fighter screen: the hero select (its own state; the callbacks save each change to the profile being edited). */
  private mountHeroSelect(root: HTMLElement) {
    const host = root.querySelector<HTMLElement>('.hsel-host');
    if (!host) return;
    const p = this.profiles[this.editing];
    this.heroSel = mountHeroSelect(host, {
      hero: p.load.hero,
      color: p.color,
      name: p.name,
      onHero: (id) => {
        p.load = sanitizeLoadout({ ...p.load, hero: id });
        sfx.play('uiClick');
        saveProfile(this.editing, p);
        this.sendProfile(this.editing);
      },
      onColor: (i) => {
        p.color = i;
        sfx.play('uiClick');
        saveProfile(this.editing, p);
        this.sendProfile(this.editing);
      },
      onName: (name) => {
        p.name = name;
        saveProfile(this.editing, p);
      },
      onMoves: (id) => showMoveList(this.ui, id, () => {}),
      onDone: () => this.act('back', host),
      onCursor: () => sfx.play('uiHover'),
    });
  }

  /** The settings screen: every change applies live (volumes, touch layout, key remap) and is saved by the prefs. */
  private mountSettingsUi(root: HTMLElement) {
    const host = root.querySelector<HTMLElement>('.settings-host');
    if (!host) return;
    this.settingsUi = this.settingsIn(host, () => this.show('title'), () => {
      const b = host.querySelector<HTMLElement>('.update-btn');
      if (b) this.act('update', b);
    });
  }

  private settingsIn(host: HTMLElement, onBack: () => void, onUpdate?: () => void) {
    return mountSettings(host, {
      version: CURRENT_RELEASE,
      onChange: (p) => {
        sfx.volume = p.volume;
        this.applyVolumes(p);
        this.pacer.full = p.highRefresh;
        refreshControls();
        applyPrefsToDocument();
      },
      onBack,
      onUpdate,
    });
  }

  private bindLobby(root: HTMLElement) {
    // host settings go through the host session (either local player may hold it on one device)
    const s = this.hostSession();
    const set = (settings: { arenaId?: string; wins?: number; roundTime?: number }) => {
      keepLobbyChoice(settings);
      s.lobbyCmd({ op: 'settings', settings });
    };
    root.querySelectorAll<HTMLElement>('[data-arena]').forEach((el) => el.addEventListener('click', () => set({ arenaId: el.dataset.arena })));
    root.querySelectorAll<HTMLElement>('[data-set]').forEach((el) => el.addEventListener('click', () => set({ [el.dataset.set!]: Number(el.dataset.v) })));
    root.querySelectorAll<HTMLElement>('[data-level]').forEach((el) => el.addEventListener('click', () => {
      const level = el.dataset.level as 'easy';
      keepLobbyChoice({ botLevel: level });
      s.lobbyCmd({ op: 'botLevel', level });
    }));
    root.querySelectorAll<HTMLElement>('[data-seat]').forEach((el) => el.addEventListener('click', () => s.lobbyCmd({ op: 'seat', seat: Number(el.dataset.seat) })));
    const qr = root.querySelector<HTMLImageElement>('#qr');
    if (qr && this.code) void QRCode.toDataURL(inviteLink(this.code), { margin: 1, width: 160, color: { dark: '#0d0a14', light: '#f4ead8' } }).then((u) => (qr.src = u));
  }

  /** Tells the lobby this player is in (if any) the hero, name and colours now chosen: a host may start at any moment. */
  private sendProfile(i: number) {
    const s = this.sessions[i];
    if (!s?.lobby) return;
    const { name, color, look, load } = this.profiles[i];
    s.lobbyCmd({ op: 'loadout', load });
    s.lobbyCmd({ op: 'rename', name, color, look });
  }

  private act(a: string, el: HTMLElement) {
    switch (a) {
      case 'back':
        if (this.screen === 'fighter') {
          // a loadout change goes to the lobby
          this.sendProfile(this.editing);
          this.show(this.editBack);
        } else this.show('title');
        break;
      case 'fighter':
        this.editing = 0;
        this.editBack = 'title';
        this.show('fighter');
        break;
      case 'gear':
        this.editing = Number(el.dataset.who ?? 0);
        this.editBack = 'lobby';
        this.show('fighter');
        break;
      case 'settings':
      case 'howto':
        this.show(a);
        break;
      case 'records':
        this.show('records');
        renderStats(this.ui, () => this.show('title'));
        break;
      case 'movelist':
        showMoveList(this.ui, this.profiles[0].load.hero, () => {});
        break;
      case 'arcade':
        this.openArcade();
        break;
      case 'survival':
        this.openSurvival();
        break;
      case 'training':
        this.startTraining();
        break;
      case 'update':
        void this.updateGame(el);
        break;
      case 'online':
        this.mode = 'online';
        this.onlineMsg = this.typed = '';
        this.show('online');
        break;
      case 'create':
        void this.createOnline();
        break;
      case 'join': {
        this.typed = (this.ui.querySelector<HTMLInputElement>('#code')?.value ?? '').trim();
        const code = normalizeCode(this.typed);
        if (code.length !== 4) {
          this.onlineMsg = 'Codes have 4 letters.';
          this.show('online');
        } else void this.joinOnline(code);
        break;
      }
      case 'lan':
        this.connectLan();
        break;
      case 'practice':
        this.startLocal('practice');
        break;
      case 'local':
        if (isTouchDevice() && !this.keys && !connectedPads().length)
          void this.ask('Two players, one device', 'This needs a keyboard or two controllers. Connect them to this device, press any button, and try again.', [['stay', 'OK', 'big primary']]);
        else this.startLocal('local');
        break;
      case 'bot':
        this.hostSession()?.lobbyCmd({ op: 'bot', on: !this.sessions[0].lobby?.bot });
        break;
      case 'start':
        this.hostSession()?.lobbyCmd({ op: 'start' });
        break;
      case 'rematch':
        // (the room goes back to its lobby 15 s after the match and then only takes a start; it ignores the other one)
        this.hostSession()?.lobbyCmd({ op: 'rematch' });
        this.hostSession()?.lobbyCmd({ op: 'start' });
        break;
      case 'toLobby':
        this.hostSession()?.lobbyCmd({ op: 'toLobby' });
        this.show('lobby');
        break;
      case 'share': {
        const link = inviteLink(this.code);
        if (navigator.share) void navigator.share({ title: 'Bladerift duel', text: `Duel me in Bladerift! Code ${this.code}`, url: link }).catch(() => {});
        else void navigator.clipboard?.writeText(link).then(() => this.toast('Link copied'));
        break;
      }
      case 'leave':
        this.leave();
        break;
    }
  }

  // ------------------------------------------------------------------ connections

  private startLocal(kind: 'practice' | 'local') {
    this.leave(true);
    this.mode = kind;
    this.room = localRoom(kind === 'practice' ? 'Practice' : 'Same device');
    this.holdLocal(this.room);
    // the lobby opens on the choices made last time
    const { botLevel, ...settings } = lobbyChoices();
    this.room.settings = { ...this.room.settings, ...settings };
    if (botLevel) this.room.botLevel = botLevel;
    const a = new Session({ kind: 'local', room: this.room, owns: true }, this.profiles[0]);
    this.sessions = [a];
    if (kind === 'practice') this.room.botOn = true;
    void this.drawFoe();
    this.wire(a);
    a.connect();
    if (kind === 'local') {
      const b = new Session({ kind: 'local', room: this.room, owns: false }, this.profiles[1]);
      this.sessions.push(b);
      b.on('match', () => this.maybeStartGame());
      b.on('lobby', () => this.screen === 'lobby' && this.show('lobby'));
      setTimeout(() => b.connect(), 30);
    }
    this.show('lobby');
  }

  private async createOnline() {
    const n = ++this.attempt;
    this.onlineMsg = 'Creating a match…';
    this.show('connecting');
    try {
      const r = await createOnlineRoom();
      if (n !== this.attempt) return;
      rememberHostedMatch(r.code, r.hostKey);
      this.connectOnline(r.code, r.hostKey);
    } catch (e) {
      if (n !== this.attempt) return;
      this.onlineMsg = (e as Error).message;
      this.show('online');
    }
  }

  private async joinOnline(code: string) {
    const n = ++this.attempt;
    this.typed = code;
    this.onlineMsg = 'Finding the match…';
    this.show('connecting');
    const mine = hostedMatch();
    if (mine?.code !== code) {
      // a direct link to the host first: no server in between (a host already in a direct match is only reachable so)
      this.onlineMsg = 'Linking straight to your friend…';
      this.show('connecting');
      const link = await dialHost(code);
      if (n !== this.attempt) return link?.pc.close();
      if (link) return this.connectDirectGuest(code, link);
    }
    this.onlineMsg = 'Joining through the online server…';
    this.show('connecting');
    try {
      await checkOnlineRoom(code);
      if (n !== this.attempt) return;
      this.connectOnline(code, mine?.code === code ? mine.hostKey : undefined);
    } catch (e) {
      if (n !== this.attempt) return;
      this.onlineMsg = (e as { status?: number }).status === 404 ? `No match with the code ${code}.` : (e as Error).message;
      this.show('online');
    }
  }

  /** The guest's side of a direct match: the host's page runs it, this session talks to it over the link. */
  private connectDirectGuest(code: string, link: DirectLink, resume = '', tries = 0) {
    this.leave(true);
    this.mode = 'online';
    this.code = code;
    this.direct = true;
    const s = new Session({ kind: 'rtc', link }, this.profiles[0]);
    // (a re-link presents the seat token, so the host gives this player its fighter back)
    if (resume) s.resumeToken = resume;
    this.sessions = [s];
    this.wire(s);
    s.on('status', (st) => {
      if (st !== 'closed' || this.screen === 'title' || this.sessions[0] !== s) return;
      // the link dropped: dial the host again (it keeps listening and keeps the seat for a while)
      if (tries < 3 && s.resumeToken) {
        const token = s.resumeToken;
        this.onlineMsg = 'Link lost: reconnecting to your friend…';
        this.show('connecting');
        const n = this.attempt;
        void dialHost(code).then((l) => {
          if (n !== this.attempt) return l?.pc.close();
          if (l) return this.connectDirectGuest(code, l, token, tries + 1);
          this.onlineMsg = 'The direct link to the host was lost.';
          this.leave(true);
          this.show('online');
        });
        return;
      }
      this.onlineMsg = 'The direct link to the host was lost.';
      this.leave(true);
      this.show('online');
    });
    s.connect();
    history.replaceState(null, '', inviteLink(code));
    if (!resume) this.toast('Direct link: no server in between');
    else {
      this.onlineMsg = '';
      this.toast('Reconnected to your friend');
    }
  }

  /**
   * A guest reached this host directly: the match moves into this page (the same Room the server runs) and the server
   * room is left. The listener stays on, so the guest (or anyone with the code) can link again after a drop.
   */
  private goDirectHost(code: string, link: DirectLink) {
    // already running the direct match: a re-link (or a spectator) joins it; the listener keeps going
    if (this.room && this.direct) {
      attachGuest(this.room, link);
      return;
    }
    const profile = this.profiles[0];
    this.leave(true);
    this.mode = 'online';
    this.code = code;
    this.direct = true;
    const room = directRoom(code);
    this.room = room;
    const s = new Session({ kind: 'local', room, owns: true }, profile);
    this.sessions = [s];
    this.wire(s);
    s.connect();
    // (the host's own Hello first, so it takes the first seat and host rights)
    setTimeout(() => attachGuest(room, link), 60);
    this.listener = new HostListener(code, (l) => this.goDirectHost(code, l), 3000);
    this.toast('Your friend linked straight to you: no server lag');
    this.show('lobby');
  }

  private connectOnline(code: string, hostKey?: string) {
    this.leave(true);
    this.mode = 'online';
    this.code = code;
    const s = new Session({ kind: 'ws', url: wsUrlFor(code) }, this.profiles[0], hostKey, () => onlineRoomExists(code));
    this.sessions = [s];
    this.wire(s);
    s.on('status', (st) => {
      if (st === 'closed' && this.screen !== 'title') {
        this.onlineMsg = this.onlineMsg || 'Disconnected.';
        this.leave(true);
        this.show('online');
      }
    });
    s.connect();
    history.replaceState(null, '', inviteLink(code));
    // the host also listens for a guest who can link straight to this device, but only while it waits alone in the
    // lobby: once a guest sits down through the server (or a match runs) nobody may pull it out by dialling the code
    if (hostKey) {
      const listen = (l: LobbyStateMsg | null) => {
        if (this.direct || this.sessions[0] !== s) return;
        const alone = !l || (l.phase === 'lobby' && l.roster.length <= 1);
        if (alone && !this.listener) this.listener = new HostListener(code, (link) => this.goDirectHost(code, link));
        else if (!alone && this.listener) {
          this.listener.stop();
          this.listener = null;
        }
      };
      listen(null);
      s.on('lobby', listen);
    }
  }

  private wire(s: Session) {
    s.on('lobby', (l: LobbyStateMsg) => {
      if (l.phase === 'lobby' && (this.screen === 'connecting' || this.screen === 'lobby' || this.screen === 'game')) {
        if (this.screen === 'game') this.endGameView();
        this.show('lobby');
      }
    });
    s.on('match', () => this.maybeStartGame());
    s.on('end', (m: MatchEndMsg) => {
      this.lastEnd = m;
      this.onMatchOver(m, s);
      void this.drawFoe();
      clearTimeout(this.endTimer);
      this.endTimer = window.setTimeout(() => {
        if (this.screen === 'game' && this.sessions[0] === s) {
          this.endGameView();
          // a run's fight goes to the run's own screens; any other match to the results
          if (this.runKind) this.afterRunFight();
          else this.show('results');
        }
      }, 3200);
    });
    s.on('notice', (n) => {
      this.onlineMsg = n.text;
      this.toast(n.text);
    });
  }

  private maybeStartGame() {
    // every local session must have its match before the scene starts
    if (!this.sessions.every((s) => s.game)) return;
    if (this.screen === 'game') this.endGameView();
    this.startGameView();
  }

  private startGameView() {
    if (!this.game) return;
    const lead = this.sessions[0];
    const go = () => {
      // (cancelled while the game was still starting)
      if (this.sessions[0] !== lead) return;
      // both fighters' atlases onto the GPU now: they finish while the VS card is up
      const g0 = this.sessions[0]?.game;
      if (g0) for (const f of g0.fighters(performance.now())) prefetchHeroSprites(f.hero, this.game!.textures);
      this.show('game');
      clearTimeout(this.endTimer);
      this.stat = { startedAt: performance.now(), bestCombo: 0, perfects: 0, tookDamage: false };
      this.koHidden = false;
      this.askFull = true;
      if (this.trainingOn) this.mountTrainingUi();
      else this.dropTraining();
      const inputs: LocalPlayer[] = [];
      // (two players: the first controller connected is player 1's, the second player 2's; one player: any controller)
      const pads = (n: number | 'any') => new GamepadSource(n);
      if (this.mode === 'local') {
        inputs.push({ session: this.sessions[0], input: new MergedSource([new KeyboardSource('p1'), pads(0)]) });
        inputs.push({ session: this.sessions[1], input: new MergedSource([new KeyboardSource('p2'), pads(1)]) });
      } else {
        const me = this.sessions[0];
        const seat = me.roster.get(me.selfId)?.seat ?? -1;
        if (seat >= 0) {
          const src: (KeyboardSource | GamepadSource | TouchSource)[] = [new KeyboardSource('solo' as KeyScheme), pads('any')];
          if (isTouchDevice()) {
            this.touch = new TouchSource(this.ui);
            this.touch.setFaded(this.koHidden);
            src.push(this.touch);
          }
          const input: InputSource = new MergedSource(src);
          // (training reads the local input once per tick: the input column and the frame counts)
          inputs.push({ session: me, input: this.training ? this.tapInput(input) : input });
        }
      }
      this.inputs = inputs;
      const hud = (this.hud = new Hud(this.ui));
      this.hud.onMenu = () => this.openPause();
      this.dropKeyStrip();
      if (inputs.length === 1 && !isTouchDevice() && wantsKeyStrip(this.trainingOn)) this.dropKeyStrip = mountKeyStrip(this.ui.querySelector<HTMLElement>('.hud')!);
      stopPrebake();
      this.wakeLoop();
      const scene = this.game!.scene.getScene('game') as GameScene;
      scene.ready = false;
      this.game!.scene.start('game', { players: inputs, primary: this.sessions[0] });
      scene.onEvent = (e) => {
        this.hud?.onEvent(e, this.sessions[0].roster, this.sessions[0].game!);
        this.onFightEvent(e);
      };
      let last = performance.now();
      const loop = () => {
        // (a training reset builds the next HUD in the same frame: this loop ends with its own)
        if (this.hud !== hud) return;
        const now = performance.now();
        const g = this.localHold ? null : this.sessions[0]?.game;
        if (g) {
          this.hud.update(g, this.sessions[0].roster, this.sessions[0].rtt, (now - last) / 1000);
          // the next round's intro brings the HUD and the touch controls back (the K.O. banners run first)
          if (this.koHidden && g.phase === 'intro') this.fadeHud(false);
          if (this.touch) {
            const f = g.fighters(now).find((x) => x.self);
            if (f) {
              this.touch.show({
                aIcon: heroStanceIcon(f.hero, f.stance), bIcon: heroStanceIcon(f.hero, f.stance), stanceIcon: heroStanceIcon(f.hero, f.stance ? 0 : 1),
                skillIcon: skillIcon(f.skill), artIcon: heroArtIcon(f.hero),
                skillCd: f.skillCd / ((SKILLS[f.skill]?.cooldown ?? 1) * heroClass({ cls: f.cls, hero: f.hero }).skillCd), rollCd: f.rollCd / 40, flask: f.flask, rift: f.rift / RIFT.max,
                // (the Sun Crescent's cooldown sweeps the heavy button only: B still cleaves meanwhile)
                // (an overheated shooter sweeps both attack tiles only while that weapon is in hand)
                reload: f.reload && !hasCrescent(f) && isRanged(WEAPONS[f.weapons[slotFor(0, f.stance)]] ?? WEAPONS[0]) ? (f.heat - FIGHTER.heatReady) / (FIGHTER.heatMax - FIGHTER.heatReady) : 0,
                crescent: f.reload && hasCrescent(f) && !f.stance ? (f.heat - FIGHTER.heatReady) / (FIGHTER.crescentHeat - FIGHTER.heatReady) : 0,
              });
            }
          }
        }
        last = now;
        requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);
      // the VS card (training has no match start to announce)
      if (!this.trainingOn) this.vsSplash();
      else this.openFight();
    };
    if (this.booted) return go();
    this.game.events.once('booted', go);
    this.onlineMsg = 'Loading…';
    this.show('connecting');
    this.onlineMsg = '';
  }

  /**
   * The match has the screen: the intro may run out into the fight once the stage is built and both fighters can be drawn,
   * and a slow download is said on screen. An online match cannot be held, so there it is only said.
   */
  private openFight() {
    const lead = this.sessions[0];
    const world = this.room?.world ?? null;
    const scene = this.game!.scene.getScene('game') as GameScene;
    const t0 = performance.now();
    let note: HTMLElement | null = null;
    const look = () => {
      const g = lead?.game;
      if (this.screen !== 'game' || this.sessions[0] !== lead || !g) return;
      const waited = performance.now() - t0;
      const heroes = g.fighters(performance.now()).map((f) => f.hero);
      const textures = this.game!.textures;
      for (const h of heroes) if (!heroDrawable(h)) prefetchHeroSprites(h, textures);
      if ((scene.ready && heroes.length > 1 && heroes.every(heroDrawable)) || waited > GATE_MAX) {
        note?.remove();
        this.seenWorld = world;
        return;
      }
      if (!note && waited >= GATE_NOTE) {
        note = document.createElement('div');
        note.className = 'fight-wait';
        note.setAttribute('role', 'status');
        note.innerHTML = '<span class="spinner"></span>Loading fighters';
        this.ui.appendChild(note);
      }
      window.setTimeout(look, GATE_POLL);
    };
    look();
  }

  /** Per-event hooks of the running match: the HUD's K.O. slow-mo and result words, the training readout, the counters. */
  private onFightEvent(e: GameEvent) {
    const s = this.sessions[0];
    const me = s?.selfId ?? -1;
    const mySeat = s?.roster.get(me)?.seat ?? -1;
    switch (e.t) {
      case 'fight':
        this.stat.tookDamage = false;
        this.fadeHud(false);
        break;
      case 'round': {
        // the K.O. slow-mo fades the HUD (its banners stay up) until the next round's intro. The result words (PERFECT,
        // DOUBLE K.O., TIME OVER) belong to the K.O. sequence in the scene, so the DOM does not draw them again.
        if (e.why === 0) this.fadeHud(true);
        if (!this.trainingOn) this.dropKeyStrip();
        if (e.winner === mySeat && !this.stat.tookDamage && e.why === 0) this.stat.perfects++;
        break;
      }
      case 'hit':
        if (e.v === me) this.stat.tookDamage = true;
        // (burning ticks are not combo hits: the sim numbers them 0)
        if (e.a !== me || e.v === me || e.n === 0) break;
        this.stat.bestCombo = Math.max(this.stat.bestCombo, e.n);
        // (the training overlay's damage, combo, hits and best readout)
        if (this.trainingOn) this.training?.setHit({ damage: e.amt, combo: e.n });
        break;
      default:
        break;
    }
  }

  /** Passes every read of a local input source to the training overlay (one read per sim tick). */
  private tapInput(src: InputSource): InputSource {
    return {
      read: () => {
        const i = src.read();
        this.training?.pushInput(i.buttons, i.moveX, i.moveY);
        return i;
      },
      destroy: () => src.destroy(),
    };
  }

  /** Mounts the training overlay once. A restart re-attaches the same one, so its menu keeps the choices made. */
  private mountTrainingUi() {
    if (this.training && this.trainingEl) {
      this.ui.appendChild(this.trainingEl);
      return;
    }
    this.training = mountTraining(this.ui, {
      onDummy: (mode) => this.setDummy(mode),
      onInfiniteRift: (on) => this.setInfinite(on),
      onReset: () => this.restartTraining(),
      onMoveList: () => this.openMoveList(),
    });
    this.trainingEl = this.ui.lastElementChild as HTMLElement;
  }

  private dropTraining() {
    this.training?.destroy();
    this.training = null;
    this.trainingEl = null;
  }

  /** The dummy's behaviour changes live: the bot gets a brain at the new level (no restart). */
  private setDummy(mode: DummyMode) {
    this.train.level = mode;
    const r = this.room;
    if (!r) return;
    r.botLevel = mode;
    if (r.bot) r.bot.brain = new BotBrain(r.bot.id, r.bot.id * 7919, mode);
  }

  /** The Rift gauge stays full while on (the running match reads its own copy of the settings each tick). */
  private setInfinite(on: boolean) {
    this.train.infinite = on;
    const r = this.room;
    if (!r) return;
    r.settings.infiniteRift = on;
    if (r.world) r.world.settings.infiniteRift = on;
  }

  /** Reset: the same training match again, both fighters back at their start (the readout starts from zero). */
  private restartTraining() {
    this.training?.reset();
    this.startFight({ arenaId: this.train.arena, botLevel: this.train.level, training: true, infiniteRift: this.train.infinite, label: 'Training' });
  }

  private startTraining() {
    this.dropRun();
    this.train = { level: 'dummy-stand', infinite: false, arena: 'hall' };
    this.startFight({ arenaId: this.train.arena, botLevel: this.train.level, training: true, infiniteRift: false, label: 'Training' });
  }

  /**
   * Starts a private practice match (the arcade ladder, survival and training fights): a room of its own with the bot in
   * the second seat, the match begins at once and skips the lobby.
   */
  private startFight(o: FightOpts) {
    this.leave(true);
    // (the previous match's view is ended by leave; the lobby listener only acts on the lobby screens, so wait on this one)
    this.screen = 'modes';
    this.mode = 'practice';
    this.trainingOn = !!o.training;
    this.label = o.label ?? 'Practice';
    const room = localRoom('Practice');
    this.room = room;
    this.holdLocal(room);
    room.settings = {
      ...room.settings,
      arenaId: o.arenaId,
      training: !!o.training,
      infiniteRift: !!o.infiniteRift,
      botHero: o.botHero,
      carryHp: !!o.carryHp,
      startHp: o.startHp,
    };
    room.botOn = true;
    room.botLevel = o.botLevel;
    const a = new Session({ kind: 'local', room, owns: true }, { ...this.profiles[0], load: this.runLoad() });
    this.sessions = [a];
    this.wire(a);
    a.connect();
    // the local transport opens on the next microtask: then the duel starts, the way the lobby's Fight button starts it
    queueMicrotask(() => a.lobbyCmd({ op: 'start' }));
  }

  /** The difficulty pick of the arcade ladder: the bots step down (easy) or up (hard) the whole ladder. */
  private drawDifficulty(root: HTMLElement) {
    const opts: { id: RunDifficulty; name: string; blurb: string }[] = [
      { id: 'easy', name: 'Easy', blurb: 'Every opponent one step softer' },
      { id: 'normal', name: 'Normal', blurb: 'The ladder as designed' },
      { id: 'hard', name: 'Hard', blurb: 'Every opponent one step harder' },
    ];
    root.innerHTML = `<div class="screen modes-screen md-pick">
      <div class="md-wrap">
        <header class="md-hdr">
          <button class="md-back" data-x="back" type="button">Back</button>
          <div class="md-title"><h2>Arcade</h2><span class="md-sub">Seven fights up the tower, the last one a boss. Three continues.</span></div>
        </header>
        <div class="md-pick-list">
          ${opts.map((o) => `<button class="big md-pick-btn" data-diff="${o.id}" type="button"><b>${o.name}</b><small>${o.blurb}</small></button>`).join('')}
        </div>
      </div>
    </div>`;
    root.querySelector<HTMLElement>('[data-x="back"]')?.addEventListener('click', () => this.show('title'));
    root.querySelectorAll<HTMLElement>('[data-diff]').forEach((el) =>
      el.addEventListener('click', () => {
        sfx.play('uiClick');
        this.startArcade(el.dataset.diff as RunDifficulty);
      }),
    );
  }

  /** The loadout this device fights with: a run keeps the hero it began with. */
  private runLoad(): Loadout {
    const { load } = this.profiles[0];
    return this.run ? sanitizeLoadout({ ...load, hero: this.run.playerHero }) : load;
  }

  /** Arcade on the title: the ladder put down last time, or the difficulty pick of a new one. */
  private openArcade() {
    const saved = savedRuns().arcade;
    if (!saved) return this.showModes((root) => this.drawDifficulty(root));
    this.runKind = 'arcade';
    this.run = ArcadeRun.restore(saved);
    this.showLadder();
  }

  private startArcade(diff: RunDifficulty) {
    this.runKind = 'arcade';
    this.run = new ArcadeRun(this.profiles[0].load.hero, diff, (Math.random() * 1e9) | 0);
    this.showLadder();
  }

  private showLadder() {
    const run = this.run;
    if (!(run instanceof ArcadeRun)) return;
    this.fetchAhead(run.current());
    this.showModes((root) => renderLadder(root, run, { fight: (stage) => this.fightArcade(stage), back: () => this.leave(), end: () => void this.askEndRun() }));
  }

  /**
   * Picks the practice bot's hero ahead of its duel (the card stays a mystery), so it downloads while the lobby or the
   * results are up. Before the first finished match it is one already on the device: the title's rival, as a rule.
   */
  private async drawFoe() {
    const room = this.room;
    if (!room || this.mode !== 'practice' || this.runKind || this.trainingOn) return;
    const near = hasPlayed() ? [] : (await heroesOnDevice()).filter((h) => h !== this.profiles[0].load.hero);
    const from = near.length ? near : Array.from({ length: HERO_COUNT }, (_, h) => h);
    const foe = from[Math.floor(Math.random() * from.length)];
    room.settings.botHero = foe;
    prefetchHeroSprites(foe, this.game?.textures);
  }

  /** The next fight of a run downloads while its screen is up: both fighters and the arena. */
  private fetchAhead(next: { heroId: number; arenaId: string }) {
    for (const h of [this.runLoad().hero, next.heroId]) prefetchHeroSprites(h, this.game?.textures);
    prefetchArena(getArena(next.arenaId).theme);
  }

  private fightArcade(stage: ArcadeStage) {
    this.keepRun();
    this.runFight = true;
    this.startFight({
      arenaId: stage.arenaId,
      botLevel: stage.botLevel,
      botHero: stage.heroId,
      label: `Arcade ${stage.stage}/${stage.total}${stage.boss ? ' · Boss' : ''}`,
    });
  }

  /** Survival on the title: the run put down last time, or a new one. */
  private openSurvival() {
    const saved = savedRuns().survival;
    if (!saved) return this.startSurvival();
    this.runKind = 'survival';
    this.run = SurvivalRun.restore(saved, (Math.random() * 1e9) | 0);
    this.showSurvival();
  }

  private startSurvival() {
    this.runKind = 'survival';
    this.run = new SurvivalRun(this.profiles[0].load.hero, (Math.random() * 1e9) | 0);
    this.showSurvival();
  }

  private showSurvival() {
    const run = this.run;
    if (!(run instanceof SurvivalRun)) return;
    this.fetchAhead(run.current());
    this.showModes((root) => renderSurvival(root, run, { fight: (f) => this.fightSurvival(f), back: () => this.leave(), end: () => void this.askEndRun() }));
  }

  private fightSurvival(f: SurvivalFight) {
    // the run's health is a fraction of full health; the room takes absolute points
    const hp = Math.round(f.startHp * heroClass(this.runLoad()).hp);
    this.keepRun();
    this.runFight = true;
    this.startFight({
      arenaId: f.arenaId,
      botLevel: f.botLevel,
      botHero: f.heroId,
      carryHp: true,
      startHp: [hp, -1],
      label: `Survival · Fight ${f.fight}`,
    });
  }

  /** A run's fight has ended and is recorded: the run's next screen, or its end card. */
  private afterRunFight() {
    const run = this.run;
    if (run instanceof ArcadeRun) {
      if (!run.done()) return this.showLadder();
      const cleared = run.cleared();
      this.showRunOver(
        { title: cleared ? 'Ladder cleared' : 'Defeated', stats: arcadeSummary(run), tone: cleared ? 'win' : 'lose', retryLabel: 'New run' },
        () => this.startArcade(run.difficulty),
      );
    } else if (run instanceof SurvivalRun) {
      if (!run.done()) return this.showSurvival();
      this.showRunOver({ title: 'Run over', stats: survivalSummary(run), tone: 'lose', retryLabel: 'New run' }, () => this.startSurvival());
    } else this.show('title');
  }

  private showRunOver(opts: { title: string; stats: string[]; tone: 'win' | 'lose'; retryLabel: string }, retry: () => void) {
    this.showModes((root) => renderRunOver(root, opts, retry, () => this.leave()), 'results');
    if (opts.tone === 'win') this.undress = dress(this.ui.firstElementChild as HTMLElement, 'win');
  }

  /** Saves the run in progress as it stands; one that is over is forgotten (its records are its own). */
  private keepRun() {
    const { run } = this;
    if (run instanceof ArcadeRun) keepRun('arcade', run.done() ? undefined : run.save());
    else if (run instanceof SurvivalRun) keepRun('survival', run.done() ? undefined : run.save());
  }

  /** Puts the run down: it waits, saved, on the title. */
  private dropRun() {
    this.run = null;
    this.runKind = null;
    this.runFight = false;
  }

  /** End run: the one way to give a run up, so it asks first. */
  private async askEndRun() {
    const { run } = this;
    const x = await this.ask('End this run?', run instanceof ArcadeRun ? 'The stage you reached goes into your records.' : 'Your streak goes into your records.', [['stay', 'Keep the run', 'big primary'], ['end', 'End run', 'danger']]);
    if (x !== 'end' || !run || this.run !== run) return;
    run.quit();
    this.keepRun();
    this.leave();
  }

  /** A match ended, as the local seat saw it: the records, the run's result, the victory track. */
  private onMatchOver(m: MatchEndMsg, s: Session) {
    if (this.trainingOn) return;
    const me = s.roster.get(s.selfId);
    const seat = me?.seat ?? -1;
    // a spectator has no seat to record
    if (!me || seat < 0) return;
    const won = m.winnerId === s.selfId;
    const foe = [...s.roster.values()].find((r) => r.seat >= 0 && r.seat !== seat);
    recordMatch({
      hero: me.load.hero,
      foeHero: foe?.load.hero ?? me.load.hero,
      won,
      roundsWon: m.wins[seat] ?? 0,
      roundsLost: m.wins[1 - seat] ?? 0,
      perfects: this.stat.perfects,
      bestCombo: this.stat.bestCombo,
      seconds: (performance.now() - this.stat.startedAt) / 1000,
      mode: this.runKind ?? this.mode,
    });
    const run = this.run;
    this.runFight = false;
    if (run instanceof ArcadeRun) run.recordResult(won);
    else if (run instanceof SurvivalRun) run.recordResult(won, this.survivalHp(seat, me.load));
    this.keepRun();
    music.play('victory');
  }

  /** The local fighter's health when a survival fight ended, as a fraction of full health (the room keeps it). */
  private survivalHp(seat: number, load: Loadout): number {
    const left = this.room?.settings.startHp?.[seat];
    if (left === undefined || left < 0) return 0;
    return Math.min(1, left / heroClass(load).hp);
  }

  /** The VS card as the match starts: both heroes, names, arena and mode. Presentation only; it takes no input. */
  private vsSplash(tries = 0) {
    const s = this.sessions[0];
    const g = s?.game;
    if (!s || !g || this.screen !== 'game') return;
    const fs = g.fighters(performance.now());
    const mine = fs.find((f) => f.self) ?? fs[0];
    const theirs = fs.find((f) => f !== mine) ?? fs[1];
    // both fighters appear with the first world snapshot: wait a little for them
    if (!mine || !theirs) {
      if (tries < 40) window.setTimeout(() => this.vsSplash(tries + 1), 50);
      else this.openFight();
      return;
    }
    const seat = s.roster.get(s.selfId)?.seat ?? -1;
    const me = s.roster.get(s.selfId);
    const foe = [...s.roster.values()].find((r) => r.seat >= 0 && r.seat !== seat);
    const arena = ARENAS.find((a) => a.id === s.lobby?.settings.arenaId)?.name ?? 'Arena';
    const modeLabel = this.runKind ? this.label : this.mode === 'practice' ? 'Practice' : this.mode === 'local' ? 'Two players' : undefined;
    void showVsSplash(this.ui, {
      p1: { heroId: mine.hero, playerName: me?.name ?? this.profiles[0].name, color: css(colorOf(me?.color ?? this.profiles[0].color)) },
      p2: { heroId: theirs.hero, playerName: foe?.name ?? (this.mode === 'practice' ? 'Bot' : 'Opponent'), color: css(colorOf(foe?.color ?? 1)) },
      arenaName: arena,
      modeLabel,
    }).then(() => this.sessions[0] === s && this.openFight());
  }

  private endGameView() {
    this.localHold = false;
    this.game?.scene.stop('game');
    this.rest();
    this.dropKeyStrip();
    this.hud?.destroy();
    this.hud = null;
    this.touch?.destroy();
    this.touch = null;
    for (const p of this.inputs) p.input.destroy();
    this.inputs = [];
  }

  /** Fades the HUD and the touch controls together: the K.O. fades them, the next round's intro brings them back. */
  private fadeHud(on: boolean) {
    this.koHidden = on;
    this.hud?.setHidden(on);
    this.touch?.setFaded(on);
  }

  /**
   * A local room (practice, arcade, survival, training, same device) runs its own tick loop. Its tick is skipped while an
   * in-match overlay is open (see localHold), so the bot and the clock wait for the player. Online rooms are not wrapped.
   */
  private holdLocal(room: Room) {
    const step = room.tick.bind(room);
    room.tick = () => {
      if (this.localHold) return;
      const w = room.world;
      // no FIGHT while the match is still loading or behind the VS card (40 s at most, should the card never come)
      if (w && w !== this.seenWorld && w.tick < INTRO_HOLD_MAX) w.holdIntro(INTRO_HOLD_LEFT);
      step();
    };
  }

  /** No match on screen: the frame loop sleeps (nothing of the canvas shows behind a menu), and effects are baked ahead. */
  private rest() {
    this.game?.loop.sleep();
    if (this.game) startPrebake(this.game.scene.getScene('boot'));
  }

  /** The frame loop runs again, with no time owed and the canvas at the window's size. */
  private wakeLoop() {
    const g = this.game!;
    if (g.loop.running) return;
    g.scale.dirty = true;
    g.loop.resetDelta();
    // (wake() steps once before it returns)
    g.loop.wake();
  }

  /**
   * Holds the local match still, or lets it go on: the room skips its ticks and the frame loop sleeps, so nothing moves,
   * no press queues up and a paused phone stays cool. Only this device's own match can wait: online ones run on.
   */
  private setHold(on: boolean) {
    if (on === this.localHold || (on && !this.isLocalMatch())) return;
    this.localHold = on;
    if (on) return this.game!.loop.sleep();
    // (whatever was pressed over the card is dropped)
    for (const p of this.inputs) p.input.read();
    (this.game!.scene.getScene('game') as GameScene).resync();
    this.wakeLoop();
  }

  /** The match runs in this page for this device alone (practice, runs, training, two players). */
  private isLocalMatch() {
    return !!this.room && !this.direct && this.mode !== 'online';
  }

  /** The window changed under a held match: draw one frame at the new size. */
  private redrawHeld() {
    const g = this.game;
    if (!g || !this.localHold) return;
    // (after Phaser's own resize listener, which clears the canvas)
    requestAnimationFrame(() => {
      if (!this.localHold) return;
      g.events.once('postrender', () => this.localHold && g.loop.sleep());
      this.wakeLoop();
    });
  }

  /** Opens the pause card over a local match the player can no longer see or control. */
  private pauseIfLocal() {
    if (this.screen !== 'game' || !this.hud || !this.isLocalMatch() || this.ui.querySelector('.modal, .ml-overlay')) return;
    this.openPause();
  }

  /** The move list opened from the training menu: the local match holds still until it closes. */
  private openMoveList() {
    this.setHold(true);
    showMoveList(this.ui, this.profiles[0].load.hero, () => this.setHold(false));
  }

  /** The pause card. A local match holds still while it is up; the move list and the settings open over it and return to it. */
  private openPause() {
    this.setHold(true);
    const held = this.localHold;
    const el = document.createElement('div');
    el.className = 'modal pause';
    el.innerHTML = `<div class="card" role="dialog" aria-modal="true" aria-label="${held ? 'Paused' : 'Menu'}"><h3>${held ? 'Paused' : 'Menu'}</h3>${held ? '' : '<p>The match keeps running.</p>'}
      <button data-x="stay" class="big primary">Keep fighting</button>
      <div class="pause-row"><button data-x="moves">Move list</button><button data-x="settings">Settings</button></div>
      <button data-x="go" class="danger">Leave match${this.runFight ? '<small>Counts as a loss</small>' : ''}</button></div>`;
    this.ui.appendChild(el);
    el.querySelector<HTMLElement>('[data-x="stay"]')!.focus({ preventScroll: true });
    el.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-x]');
      if (!b) return;
      sfx.play('uiClick');
      switch (b.dataset.x) {
        case 'moves':
          showMoveList(this.ui, this.runLoad().hero, () => {});
          break;
        case 'settings':
          this.openSettingsOver(b);
          break;
        case 'go':
          this.leaveMatch();
          break;
        default:
          el.remove();
          this.setHold(false);
      }
    });
  }

  /** Leave match: a run's fight counts as lost and the run goes on from its own screen; any other match goes to the title. */
  private leaveMatch() {
    const { run } = this;
    if (!run) return this.leave();
    if (this.runFight) run.recordResult(false);
    this.runFight = false;
    this.keepRun();
    this.leave(true);
    this.afterRunFight();
  }

  /** A small card over a menu. Resolves with the button pressed; 'stay' is also what Back and Escape press. */
  private ask(title: string, text: string, buttons: [id: string, label: string, cls: string][]): Promise<string> {
    const el = document.createElement('div');
    el.className = 'modal pause';
    el.innerHTML = `<div class="card" role="dialog" aria-modal="true" aria-label="${esc(title)}"><h3>${esc(title)}</h3><p>${esc(text)}</p>
      ${buttons.map(([id, label, cls]) => `<button data-x="${id}" class="${cls}">${esc(label)}</button>`).join('')}</div>`;
    this.ui.appendChild(el);
    const from = document.activeElement;
    el.querySelector<HTMLElement>('[data-x]')!.focus({ preventScroll: true });
    return new Promise((done) =>
      el.addEventListener('click', (e) => {
        const x = (e.target as HTMLElement).dataset.x;
        if (!x) return;
        sfx.play('uiClick');
        el.remove();
        if (from instanceof HTMLElement) from.focus({ preventScroll: true });
        done(x);
      }),
    );
  }

  /** Settings over the pause card. */
  private openSettingsOver(from: HTMLElement) {
    const el = document.createElement('div');
    el.className = 'modal pause-settings';
    this.ui.appendChild(el);
    this.settingsUi = this.settingsIn(el, () => {
      this.settingsUi?.destroy();
      this.settingsUi = null;
      el.remove();
      from.focus({ preventScroll: true });
    });
    el.querySelector<HTMLElement>('.back')?.focus({ preventScroll: true });
  }

  private leave(silent = false) {
    // (a silent leave starts another match at once, so a run in progress carries on; a real one puts it down)
    if (!silent) this.dropRun();
    this.attempt++;
    clearTimeout(this.endTimer);
    if (this.screen === 'game') this.endGameView();
    this.listener?.stop();
    this.listener = null;
    this.direct = false;
    for (const s of this.sessions) s.close();
    this.sessions = [];
    this.room = null;
    if (this.mode === 'online' && !silent) history.replaceState(null, '', location.pathname);
    if (!silent) this.show('title');
  }

  /** The local session that is host (two players on one device may have either). */
  private hostSession() {
    return this.sessions.find((x) => x.isHost) ?? this.sessions[0];
  }

  private toast(text: string) {
    let el = document.querySelector<HTMLElement>('.toast');
    if (!el) {
      el = document.createElement('div');
      el.className = 'toast';
      document.body.appendChild(el);
    }
    el.textContent = text;
    el.classList.add('on');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => el!.classList.remove('on'), 2600);
  }
}

