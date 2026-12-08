/**
 * Direct play (WebRTC): two players near each other (the same town, the same Wi-Fi) are far closer to each other than
 * to the online server, so an online match first tries a direct link between the two devices. The host's page runs
 * the match itself (the same Room the server runs) and the guest talks to it over two data channels: `fast`
 * (unordered, a couple of retransmits: snapshots, inputs, pings) and `rel` (reliable, ordered: lobby, match start and
 * end, chat, kicks). The handshake goes through a tiny signalling script on the game site (public/p2p.php). When no
 * direct path exists (strict carrier NATs), the guest falls back to the online server as before.
 */
import { Msg, Room, RoomSocket } from '@bladerift/shared';
import type { Transport } from './transport';

// (Cloudflare answers from Georgetown, ~5 ms from Guyana; Google from Miami, ~60 ms)
const ICE: RTCIceServer[] = [{ urls: 'stun:stun.cloudflare.com:3478' }, { urls: 'stun:stun.l.google.com:19302' }];
/** The control frame the host sends before it closes the link on purpose: [CLOSE, code lo, code hi, ...reason]. */
const CLOSE = 255;
/** The host's go-ahead on an upgrade link: it is moving the match here, so the guest may leave the server room. */
const GO = 254;
/** How long one signalling call may wait at the script for news (each call costs ~0.7 s on its own). */
const LONG_POLL_MS = 4000;
const FAST = new Set<number>([Msg.Snapshot, Msg.Input, Msg.Ping, Msg.Pong]);
const SIGNAL = 'p2p.php';

async function signal<T>(body: Record<string, unknown>): Promise<T> {
  const r = await fetch(SIGNAL, { method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`signal ${r.status}`);
  return (await r.json()) as T;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const randomId = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => (b % 36).toString(36)).join('') + Date.now().toString(36).slice(-4);

/** The local description once every candidate is in (no trickle: one offer, one answer), or after `ms`. */
async function gathered(pc: RTCPeerConnection, ms = 1500): Promise<RTCSessionDescriptionInit> {
  if (pc.iceGatheringState !== 'complete') {
    await new Promise<void>((done) => {
      const t = setTimeout(done, ms);
      // (the public address is the one that matters: a second STUN server that is slow or blocked is not waited for)
      pc.addEventListener('icecandidate', (e) => {
        if (e.candidate?.type === 'srflx') setTimeout(done, 150);
      });
      pc.addEventListener('icegatheringstatechange', () => {
        if (pc.iceGatheringState === 'complete') {
          clearTimeout(t);
          done();
        }
      });
    });
  }
  const d = pc.localDescription!;
  return { type: d.type, sdp: d.sdp };
}

/** Both channels open, or null after `ms`. */
function opened(fast: RTCDataChannel, rel: RTCDataChannel, ms: number): Promise<boolean> {
  return new Promise((done) => {
    const t = setTimeout(() => done(false), ms);
    const check = () => {
      if (fast.readyState === 'open' && rel.readyState === 'open') {
        clearTimeout(t);
        done(true);
      }
    };
    fast.addEventListener('open', check);
    rel.addEventListener('open', check);
    check();
  });
}

export interface DirectLink {
  pc: RTCPeerConnection;
  fast: RTCDataChannel;
  rel: RTCDataChannel;
  /** What the other side sent before anybody listened (a guest's Hello: replayed by attachGuest; a host's GO). */
  early?: Uint8Array[];
}

const supported = () => typeof RTCPeerConnection === 'function' && typeof crypto?.getRandomValues === 'function';

// ---------------------------------------------------------------- guest

/**
 * Try to reach the host of `code` directly (at most `budgetMs`). Resolves the open link, or null (no WebRTC, the host
 * is not listening, or no path between the two networks).
 */
export async function dialHost(code: string, { budgetMs = 15000, gid = randomId() } = {}): Promise<DirectLink | null> {
  if (!supported()) return null;
  const t0 = performance.now();
  const pc = new RTCPeerConnection({ iceServers: ICE });
  const fast = pc.createDataChannel('fast', { ordered: false, maxRetransmits: 2 });
  const rel = pc.createDataChannel('rel', { ordered: true });
  fast.binaryType = rel.binaryType = 'arraybuffer';
  // (the host may speak first: kept until somebody listens)
  const early: Uint8Array[] = [];
  rel.onmessage = (e) => early.length < 32 && early.push(new Uint8Array(e.data as ArrayBuffer));
  const fail = () => {
    pc.close();
    return null;
  };
  try {
    await pc.setLocalDescription(await pc.createOffer());
    const offer = await gathered(pc);
    // (refused at once when nobody listens on this code: an older game, or a host already in a server match)
    await signal({ op: 'offer', code, gid, sdp: offer.sdp });
    let answer = '';
    while (!answer && performance.now() - t0 < budgetMs - 1500) {
      const r = await signal<{ sdp?: string }>({ op: 'poll-answer', code, gid, wait: LONG_POLL_MS });
      answer = r.sdp ?? '';
      if (!answer) await sleep(100);
    }
    if (!answer) return fail();
    await pc.setRemoteDescription({ type: 'answer', sdp: answer });
    const ok = await opened(fast, rel, Math.max(1500, budgetMs - (performance.now() - t0)));
    return ok ? { pc, fast, rel, early } : fail();
  } catch {
    return fail();
  }
}

/** Wait for the host's GO on an upgrade link (false: it did not come, or the link died). */
export function hostSaysGo(link: DirectLink, ms = 4000): Promise<boolean> {
  return new Promise((done) => {
    const end = (ok: boolean) => {
      clearTimeout(t);
      link.rel.onmessage = null;
      done(ok);
    };
    const t = setTimeout(() => end(false), ms);
    link.rel.onmessage = (e) => new Uint8Array(e.data as ArrayBuffer)[0] === GO && end(true);
    if (link.early?.some((d) => d[0] === GO)) end(true);
  });
}

export const sayGo = (link: DirectLink) => link.rel.send(new Uint8Array([GO]));

/** The guest's side of a direct link: the Session's transport. */
export class RtcTransport implements Transport {
  readonly kind = 'rtc';
  onMessage: (data: Uint8Array) => void = () => {};
  onClose: (code: number, reason: string) => void = () => {};
  onOpen: () => void = () => {};
  private lastTick = -1;
  private prevInputs: Uint8Array | null = null;
  private closed = false;
  private lostTimer = 0;

  constructor(private link: DirectLink) {
    const { pc, fast, rel } = link;
    const recv = (e: MessageEvent) => {
      const d = new Uint8Array(e.data as ArrayBuffer);
      if (d[0] === GO) return;
      if (d[0] === CLOSE) {
        const code = d[1] | (d[2] << 8);
        return this.end(code, new TextDecoder().decode(d.subarray(3)));
      }
      // a new match (or the lobby) starts its world's clock again from 0: forget the last match's ticks
      if (d[0] === Msg.MatchStart || d[0] === Msg.LobbyState) this.lastTick = -1;
      // (the fast channel is unordered: a snapshot a little older than one already shown is dropped; a big jump back is
      // a new world, never a late packet)
      if (d[0] === Msg.Snapshot && d.length >= 5) {
        const tick = (d[1] | (d[2] << 8) | (d[3] << 16) | (d[4] << 24)) >>> 0;
        if (tick <= this.lastTick && this.lastTick - tick < 120) return;
        this.lastTick = tick;
      }
      this.onMessage(d);
    };
    fast.onmessage = recv;
    rel.onmessage = recv;
    const lost = () => this.end(1006, 'The direct link to the host was lost.');
    rel.onclose = lost;
    pc.addEventListener('connectionstatechange', () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') lost();
      // a path that went quiet: give it a few seconds to come back before calling it lost
      clearTimeout(this.lostTimer);
      if (pc.connectionState === 'disconnected') this.lostTimer = window.setTimeout(lost, 3500);
    });
    queueMicrotask(() => this.onOpen());
  }

  /** Treat the link as dead now (the Session heard nothing for seconds). */
  drop() {
    this.end(1006, 'The direct link to the host went silent.');
  }

  send(data: Uint8Array) {
    if (this.closed) return;
    if (data[0] === Msg.Input) {
      // inputs ride the lossy channel: each packet repeats the one before (the host drops seqs it already has)
      const prev = this.prevInputs;
      this.prevInputs = data;
      if (prev && prev[1] + data[1] <= 8) {
        const both = new Uint8Array(2 + prev.length - 2 + data.length - 2);
        both[0] = Msg.Input;
        both[1] = prev[1] + data[1];
        both.set(prev.subarray(2), 2);
        both.set(data.subarray(2), prev.length);
        data = both;
      }
    }
    const ch = FAST.has(data[0]) ? this.link.fast : this.link.rel;
    if (ch.readyState === 'open') ch.send(data as Uint8Array<ArrayBuffer>);
  }

  close() {
    this.closed = true;
    try {
      this.link.pc.close();
    } catch {
      /* already gone */
    }
  }

  private end(code: number, reason: string) {
    if (this.closed) return;
    clearTimeout(this.lostTimer);
    this.close();
    this.onClose(code, reason);
  }
}

// ---------------------------------------------------------------- host

const hostKeys = new Map<string, string>();

/**
 * The host listens for a guest who dials its code: answers the offer and, once the link is open, hands it over (the
 * caller seats it in the match this page runs). It keeps listening after that (a dropped guest links again) until
 * `stop()`. Its random key owns the code at the signalling script, so nobody else can take the guests' offers.
 */
export class HostListener {
  private stopped = false;
  private readonly key: string;

  constructor(
    private code: string,
    private onGuest: (link: DirectLink, gid: string) => void,
    /** How often to look for a guest's offer (a host already in a direct match only listens for re-links, slowly). */
    private everyMs = 100,
    /** May this dialler link? (Anyone with the code can dial: a host with company in its lobby takes only its guest.) */
    private allow: (gid: string) => boolean = () => true,
  ) {
    // (one key per code for this page: a listener that replaces another is not locked out by its predecessor's claim)
    this.key = hostKeys.get(code) ?? randomId() + randomId();
    hostKeys.set(code, this.key);
    if (supported()) void this.loop();
  }

  stop() {
    this.stopped = true;
  }

  private async loop() {
    while (!this.stopped) {
      const t0 = performance.now();
      let failed = false;
      try {
        const r = await signal<{ gid?: string; sdp?: string }>({ op: 'poll-offer', code: this.code, key: this.key, wait: LONG_POLL_MS });
        if (r.gid && r.sdp && !this.stopped && this.allow(r.gid)) await this.answer(r.gid, r.sdp);
      } catch {
        failed = true; // the signalling script is not reachable: keep trying slowly
      }
      // (a script that does not hold the call, or an error, must not turn this into a tight loop)
      await sleep(failed || performance.now() - t0 < 600 ? Math.max(700, this.everyMs) : this.everyMs);
    }
  }

  private async answer(gid: string, sdp: string) {
    const pc = new RTCPeerConnection({ iceServers: ICE });
    const chans: Record<string, RTCDataChannel> = {};
    const early: Uint8Array[] = [];
    const ready = new Promise<boolean>((done) => {
      const t = setTimeout(() => done(false), 7000);
      pc.ondatachannel = (e) => {
        e.channel.binaryType = 'arraybuffer';
        chans[e.channel.label] = e.channel;
        // (the guest says Hello the moment its side is open, before this page has its room ready)
        e.channel.onmessage = (m) => early.length < 32 && early.push(new Uint8Array(m.data as ArrayBuffer));
        const check = () => {
          if (chans.fast?.readyState === 'open' && chans.rel?.readyState === 'open') {
            clearTimeout(t);
            done(true);
          }
        };
        e.channel.onopen = check;
        // (some engines hand the channel over already open)
        check();
      };
    });
    try {
      await pc.setRemoteDescription({ type: 'offer', sdp });
      await pc.setLocalDescription(await pc.createAnswer());
      const ans = await gathered(pc);
      await signal({ op: 'answer', code: this.code, key: this.key, gid, sdp: ans.sdp });
      if ((await ready) && !this.stopped) {
        this.onGuest({ pc, fast: chans.fast, rel: chans.rel, early }, gid);
        return;
      }
    } catch {
      /* this guest could not be reached: listen on */
    }
    pc.close();
  }
}

/** Seat a guest's direct link in a room running in this page (the host's side of RtcTransport). */
export function attachGuest(room: Room, link: DirectLink) {
  const { pc, fast, rel } = link;
  let open = true;
  const sock: RoomSocket = {
    send(data) {
      if (!open) return;
      const ch = FAST.has(data[0]) ? fast : rel;
      if (ch.readyState === 'open') ch.send(data.slice() as Uint8Array<ArrayBuffer>);
    },
    close(code = 1000, reason = '') {
      if (!open) return;
      open = false;
      const r = new TextEncoder().encode(reason.slice(0, 120));
      const frame = new Uint8Array(3 + r.length);
      frame[0] = CLOSE;
      frame[1] = code & 0xff;
      frame[2] = code >> 8;
      frame.set(r, 3);
      try {
        if (rel.readyState === 'open') rel.send(frame);
      } catch {
        /* closing anyway */
      }
      setTimeout(() => pc.close(), 300);
    },
    get readyState() {
      return open ? 1 : 3;
    },
    get bufferedAmount() {
      return rel.bufferedAmount + fast.bufferedAmount;
    },
  };
  const h = room.attach(sock, 'direct');
  const recv = (e: MessageEvent) => open && h.message(new Uint8Array(e.data as ArrayBuffer));
  fast.onmessage = recv;
  rel.onmessage = recv;
  for (const d of link.early ?? []) h.message(d);
  link.early = [];
  const gone = () => {
    if (!open) return;
    open = false;
    h.close();
  };
  rel.onclose = gone;
  let quiet = 0;
  pc.addEventListener('connectionstatechange', () => {
    if (pc.connectionState === 'failed' || pc.connectionState === 'closed') gone();
    clearTimeout(quiet);
    if (pc.connectionState === 'disconnected') quiet = window.setTimeout(gone, 3500);
  });
}

/** A room for a direct match in the host's page: snapshots every tick, lag compensation for the guest's trip. */
export function directRoom(code: string) {
  const room = new Room('local', `Direct match ${code}`, false, { snapshotInterval: 1, maxRewindSec: 0.35, maxInputsPerSec: 300 });
  if (import.meta.env.DEV) (window as unknown as { __room: Room }).__room = room;
  return room;
}
