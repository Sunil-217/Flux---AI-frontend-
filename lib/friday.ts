/**
 * Friday — protocol, state and client for the local companion app.
 *
 * Friday runs on the user's own PC (it operates the mouse, keyboard and screen, which a web page cannot do).
 * It exposes a WebSocket on 127.0.0.1 only. The first time this page connects, the person at the PC must click
 * Allow in a dialog; Friday then issues a token that is kept in localStorage and presented on later visits.
 *
 * On a phone, tablet, Mac or another computer the same protocol travels through the Flux server to a PC the user
 * linked to their account (backend/app/api/routes/friday.py). The PC still checks every new phone itself.
 *
 * Everything below is plain TypeScript with no React so it can be unit-tested without a browser.
 */

const FRIDAY_URL = process.env.NEXT_PUBLIC_FRIDAY_URL || 'ws://127.0.0.1:8765';
export const FRIDAY_TOKEN_KEY = 'close_ai_friday_token';

type ConnStatus = 'connecting' | 'offline' | 'pairing' | 'denied' | 'need_code' | 'ready';
type StepState = 'running' | 'ok' | 'failed' | 'skipped';
export type OrbState = 'idle' | 'connecting' | 'listening' | 'thinking' | 'acting' | 'done' | 'error';

interface FridayStep {
  text: string;
  state: StepState;
}

interface FridayApproval {
  id: string;
  text: string;
  ms: number;
  /** Date.now() when it arrived, so the UI can count down. */
  at: number;
}

interface LogEntry {
  kind: 'task' | 'said' | 'done' | 'stopped' | 'you' | 'info';
  text: string;
  at: number;
}

export interface FridayState {
  conn: ConnStatus;
  version: string;
  phase: string;
  text: string;
  caption: string;
  steps: FridayStep[];
  log: LogEntry[];
  approval: FridayApproval | null;
  running: boolean;
  paused: boolean;
  voice: boolean;
  error: string | null;
  /** When we last asked Windows to start Friday (friday:// link), or null. */
  launchedAt: number | null;
}

export const initialFridayState: FridayState = {
  conn: 'connecting',
  version: '',
  phase: 'idle',
  text: '',
  caption: '',
  steps: [],
  log: [],
  approval: null,
  running: false,
  paused: false,
  voice: false,
  error: null,
  launchedAt: null,
};

// ---- messages from Friday --------------------------------------------------------------------
export type ServerMessage =
  | { type: 'welcome'; paired: boolean; token?: string; version: string; state: Partial<WireState> }
  | { type: 'pair_pending' }
  | { type: 'pair_denied' }
  | { type: 'need_code' }
  | { type: 'relay_ready' }
  | { type: 'pc_offline' }
  | { type: 'relay_error'; message: string }
  | { type: 'phase'; kind: string; text: string }
  | { type: 'caption'; text: string }
  | { type: 'heard'; text: string }
  | { type: 'step'; text: string; state: StepState }
  | { type: 'approval'; id: string; text: string; ms: number }
  | { type: 'approval_closed' }
  | { type: 'running'; value: boolean }
  | { type: 'paused'; value: boolean }
  | { type: 'voice'; value: boolean }
  | { type: 'error'; message: string }
  | { type: 'pong' };

interface WireState {
  running: boolean;
  paused: boolean;
  voice: boolean;
  phase: string;
  text: string;
  caption: string;
  steps: FridayStep[];
  approval: { id: string; text: string; ms: number } | null;
}

export type ClientMessage =
  | { type: 'auth'; token: string; device_id: number }
  | { type: 'hello'; token?: string; code?: string }
  | { type: 'task'; text: string }
  | { type: 'stop' }
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'voice'; on: boolean }
  | { type: 'approve'; id: string; allow: boolean }
  | { type: 'ping' };

export type Action =
  | { type: 'server'; msg: ServerMessage; now?: number }
  | { type: 'conn'; status: ConnStatus }
  | { type: 'local_task'; text: string; now?: number }
  | { type: 'clear_error' }
  | { type: 'reset' }
  | { type: 'launched'; now?: number };

const MAX_LOG = 60;
const YOU_MERGE_MS = 4000;

function pushLog(log: LogEntry[], entry: LogEntry): LogEntry[] {
  return [...log, entry].slice(-MAX_LOG);
}

export function fridayReducer(state: FridayState, action: Action): FridayState {
  switch (action.type) {
    case 'conn':
      if (action.status === 'ready') return { ...state, conn: 'ready', error: null };
      // A dropped connection means whatever was running is no longer visible to us.
      return {
        ...state,
        conn: action.status,
        approval: null,
        ...(action.status === 'offline' ? { running: false, voice: false, phase: 'idle', paused: false } : {}),
      };
    case 'clear_error':
      return { ...state, error: null };
    case 'reset':
      return initialFridayState;
    case 'launched':
      return { ...state, launchedAt: action.now ?? Date.now() };
    case 'local_task':
      return { ...state, caption: '', log: pushLog(state.log, { kind: 'task', text: action.text, at: action.now ?? Date.now() }) };
    case 'server':
      return reduceServer(state, action.msg, action.now ?? Date.now());
  }
}

function reduceServer(s: FridayState, m: ServerMessage, now: number): FridayState {
  switch (m.type) {
    case 'welcome': {
      const w = m.state ?? {};
      return {
        ...s,
        conn: 'ready',
        error: null,
        version: m.version,
        running: !!w.running,
        paused: !!w.paused,
        voice: !!w.voice,
        phase: w.phase ?? 'idle',
        text: w.text ?? '',
        caption: w.caption ?? '',
        steps: Array.isArray(w.steps) ? w.steps : [],
        approval: w.approval ? { ...w.approval, at: now } : null,
      };
    }
    case 'pair_pending':
      return { ...s, conn: 'pairing' };
    case 'pair_denied':
      return { ...s, conn: 'denied' };
    case 'need_code':
      return { ...s, conn: 'need_code' };
    case 'relay_error':
      return { ...s, error: m.message };
    case 'relay_ready':
    case 'pc_offline':
      return s; // the connection status says it
    case 'phase': {
      let log = s.log;
      let caption = s.caption;
      let steps = s.steps;
      if (m.kind === 'said' && m.text) log = pushLog(log, { kind: 'said', text: m.text, at: now });
      else if (m.kind === 'finished') log = pushLog(log, { kind: 'done', text: m.text || 'Done.', at: now });
      else if (m.kind === 'failed') log = pushLog(log, { kind: 'stopped', text: m.text || 'Stopped.', at: now });
      else if (m.kind === 'idle') log = pushLog(log, { kind: 'stopped', text: 'Stopped by you', at: now });
      if (m.kind === 'connecting' && !m.text) {
        steps = [];
        caption = '';
      }
      if (m.kind === 'said' && m.text) caption = m.text;
      if (m.kind === 'said') return { ...s, log, caption }; // speech doesn't change what Friday is doing
      return { ...s, phase: m.kind, text: m.text, log, caption, steps };
    }
    case 'caption':
      return { ...s, caption: (s.caption + m.text).slice(-300) };
    case 'heard': {
      const last = s.log[s.log.length - 1];
      if (last && last.kind === 'you' && now - last.at < YOU_MERGE_MS) {
        const merged = { ...last, text: (last.text + m.text).slice(-300), at: now };
        return { ...s, log: [...s.log.slice(0, -1), merged] };
      }
      return { ...s, log: pushLog(s.log, { kind: 'you', text: m.text, at: now }) };
    }
    case 'step': {
      const steps = s.steps.slice();
      const last = steps[steps.length - 1];
      if (m.state !== 'running' && last && last.text === m.text && last.state === 'running') {
        steps[steps.length - 1] = { text: m.text, state: m.state };
      } else {
        steps.push({ text: m.text, state: m.state });
      }
      return { ...s, steps: steps.slice(-8) };
    }
    case 'approval':
      return { ...s, approval: { id: m.id, text: m.text, ms: m.ms, at: now } };
    case 'approval_closed':
      return { ...s, approval: null };
    case 'running':
      return m.value
        ? { ...s, running: true }
        : { ...s, running: false, voice: false, approval: null };
    case 'paused':
      return { ...s, paused: m.value };
    case 'voice':
      return { ...s, voice: m.value };
    case 'error':
      return { ...s, error: m.message };
    case 'pong':
      return s;
  }
}

/** Which animation the cloud shows. */
export function orbState(s: FridayState): OrbState {
  if (s.conn === 'connecting' || s.conn === 'pairing' || isStarting(s, Date.now())) return 'connecting';
  if (s.conn !== 'ready') return 'idle';
  if (s.paused) return 'idle';
  switch (s.phase) {
    case 'connecting':
      return 'connecting';
    case 'listening':
      return 'listening';
    case 'thinking':
      return 'thinking';
    case 'acting':
      return 'acting';
    case 'finished':
      return 'done';
    case 'failed':
      return 'error';
    default:
      return 'idle';
  }
}

const START_WAIT_MS = 25000;

/** True while Windows is starting Friday after a friday:// link and we are still waiting for it to answer. */
export function isStarting(s: FridayState, now: number): boolean {
  return s.conn === 'offline' && s.launchedAt !== null && now - s.launchedAt < START_WAIT_MS;
}

/** Asks Windows to start Friday in the background. Needs Friday to have been run once so the link is registered. */
export function launchFriday(): void {
  if (typeof document === 'undefined') return;
  const f = document.createElement('iframe');
  f.style.display = 'none';
  f.src = 'friday://start';
  document.body.appendChild(f);
  setTimeout(() => f.remove(), 3000);
}

/** `pcName` is set when Friday is on another computer, reached through the Flux server. */
export function statusLine(s: FridayState, now: number = Date.now(), pcName?: string): string {
  if (isStarting(s, now)) return 'Starting Friday…';
  switch (s.conn) {
    case 'connecting':
      return 'Connecting to Friday…';
    case 'offline':
      return pcName ? `${pcName} is not reachable` : 'Friday is not running on this PC';
    case 'need_code':
      return 'Link this device with a code';
    case 'pairing':
      return 'Click Allow in the Friday window on your PC (check the taskbar)…';
    case 'denied':
      return 'Not allowed on the PC';
    case 'ready':
      break;
  }
  if (s.paused) return 'Paused';
  switch (s.phase) {
    case 'connecting':
      return s.text || 'Connecting…';
    case 'thinking':
      return 'Thinking…';
    case 'listening':
      return 'Listening…';
    case 'acting':
      return s.text || 'Working…';
    case 'finished':
      return s.running ? 'Done · listening' : 'Done';
    case 'failed':
      return 'Stopped';
    default:
      if (s.running) return 'Ready';
      return pcName ? `Ready on ${pcName}` : 'Ready · say “Friday” or type a task';
  }
}

// ---- the WebSocket client -----------------------------------------------------------------------
type WS = {
  readyState: number;
  send(data: string): void;
  close(): void;
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onclose: ((ev: unknown) => void) | null;
  onerror: ((ev: unknown) => void) | null;
};

/** A linked PC reached through the Flux server instead of this computer's own Friday. */
export interface RemoteTarget {
  deviceId: number;
  /** The one-time code from the PC, when this device was just linked. */
  code?: string;
}

const REMOTE_TOKEN_KEY = 'close_ai_friday_remote:';

export function remoteSocketUrl(apiBase: string): string {
  return `${apiBase.replace(/\/+$/, '').replace(/^http/, 'ws')}/friday/remote`;
}

export function forgetRemoteToken(deviceId: number): void {
  try {
    window.localStorage.removeItem(REMOTE_TOKEN_KEY + deviceId);
  } catch {
    /* private mode */
  }
}

export interface ClientOptions {
  url?: string;
  remote?: RemoteTarget & { auth: () => string | null };
  onMessage: (m: ServerMessage) => void;
  onConn: (s: ConnStatus) => void;
  /** Injected in tests. */
  createSocket?: (url: string) => WS;
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
}

export class FridayClient {
  private ws: WS | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private attempt = 0;
  private closed = true;
  private denied = false;
  private readonly opts: ClientOptions;

  constructor(opts: ClientOptions) {
    this.opts = opts;
  }

  private get storage() {
    if (this.opts.storage !== undefined) return this.opts.storage;
    return typeof window !== 'undefined' ? window.localStorage : null;
  }

  private get tokenKey(): string {
    return this.opts.remote ? REMOTE_TOKEN_KEY + this.opts.remote.deviceId : FRIDAY_TOKEN_KEY;
  }

  connect(): void {
    this.closed = false;
    this.denied = false;
    this.attempt = 0;
    this.open();
  }

  /** The page is visible again (a phone drops sockets in the background): reconnect now, not after the back-off. */
  wake(): void {
    if (this.closed || this.denied || this.ws) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.attempt = 0;
    this.open();
  }

  close(): void {
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const ws = this.ws;
    this.ws = null;
    if (ws) {
      ws.onclose = ws.onmessage = ws.onerror = ws.onopen = null;
      try {
        ws.close();
      } catch {
        /* already closed */
      }
    }
  }

  send(msg: ClientMessage): boolean {
    if (!this.ws || this.ws.readyState !== 1) return false;
    this.ws.send(JSON.stringify(msg));
    return true;
  }

  forgetToken(): void {
    try {
      this.storage?.removeItem(this.tokenKey);
    } catch {
      /* private mode */
    }
  }

  private hello(ws: WS): void {
    let token: string | undefined;
    try {
      token = this.storage?.getItem(this.tokenKey) ?? undefined;
    } catch {
      token = undefined;
    }
    const code = this.opts.remote?.code;
    ws.send(JSON.stringify({ type: 'hello', ...(token ? { token } : {}), ...(code ? { code } : {}) } satisfies ClientMessage));
  }

  private open(): void {
    if (this.closed) return;
    if (this.attempt === 0) this.opts.onConn('connecting'); // silent retries: no flicker while Friday is away
    const url = this.opts.url ?? FRIDAY_URL;
    let ws: WS;
    try {
      ws = this.opts.createSocket ? this.opts.createSocket(url) : (new WebSocket(url) as unknown as WS);
    } catch {
      this.scheduleRetry();
      return;
    }
    this.ws = ws;
    ws.onopen = () => {
      const remote = this.opts.remote;
      if (remote) {
        // Who we are goes in a message, never in the URL, so it cannot end up in a server log.
        ws.send(JSON.stringify({ type: 'auth', token: remote.auth() ?? '', device_id: remote.deviceId } satisfies ClientMessage));
      } else this.hello(ws);
    };
    ws.onmessage = (ev) => {
      if (typeof ev.data !== 'string') return;
      let msg: ServerMessage;
      try {
        msg = JSON.parse(ev.data) as ServerMessage;
      } catch {
        return;
      }
      if (!msg || typeof msg.type !== 'string') return;
      if (msg.type === 'welcome') {
        this.attempt = 0;
        if (msg.token) {
          try {
            this.storage?.setItem(this.tokenKey, msg.token);
          } catch {
            /* private mode: pairing will be asked again next time */
          }
        }
        this.opts.onConn('ready');
      } else if (msg.type === 'pair_pending') {
        this.opts.onConn('pairing');
      } else if (msg.type === 'pair_denied') {
        this.denied = true;
        this.opts.onConn('denied');
      } else if (msg.type === 'relay_ready') {
        this.hello(ws);
      } else if (msg.type === 'need_code') {
        this.denied = true; // a retry would be refused the same way: the user has to type a code first
        this.forgetToken();
        this.opts.onConn('need_code');
      } else if (msg.type === 'relay_error') {
        this.denied = true;
        this.opts.onConn('offline');
      }
      this.opts.onMessage(msg);
    };
    ws.onclose = () => {
      this.ws = null;
      if (this.closed) return;
      if (this.denied) return; // don't keep asking the person at the PC after a "no"
      this.opts.onConn('offline');
      this.scheduleRetry();
    };
    ws.onerror = () => {
      /* onclose follows */
    };
  }

  private scheduleRetry(): void {
    if (this.closed || this.timer) return;
    const delay = Math.min(1000 * 2 ** this.attempt, 8000);
    this.attempt += 1;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.open();
    }, delay);
  }
}
