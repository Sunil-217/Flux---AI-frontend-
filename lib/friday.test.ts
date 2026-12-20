import { describe, expect, it, vi } from 'vitest';
import {
  FRIDAY_TOKEN_KEY,
  FridayClient,
  fridayReducer,
  initialFridayState,
  orbState,
  remoteSocketUrl,
  statusLine,
  type ServerMessage,
} from './friday';

const apply = (msgs: ServerMessage[], start = initialFridayState) =>
  msgs.reduce((s, msg, i) => fridayReducer(s, { type: 'server', msg, now: 1000 + i }), start);

describe('fridayReducer', () => {
  it('welcome restores the state of a task already running', () => {
    const s = apply([
      { type: 'welcome', paired: true, version: 'build 1', state: { running: true, phase: 'acting', text: 'Typing', steps: [{ text: 'Open', state: 'ok' }] } },
    ]);
    expect(s).toMatchObject({ conn: 'ready', running: true, phase: 'acting', version: 'build 1' });
    expect(s.steps).toHaveLength(1);
  });

  it('a finished step replaces the running one with the same text, and only 8 are kept', () => {
    let s = apply([{ type: 'step', text: 'Click OK', state: 'running' }, { type: 'step', text: 'Click OK', state: 'ok' }]);
    expect(s.steps).toEqual([{ text: 'Click OK', state: 'ok' }]);
    s = apply(Array.from({ length: 12 }, (_, i) => ({ type: 'step', text: `s${i}`, state: 'ok' }) as ServerMessage), s);
    expect(s.steps).toHaveLength(8);
  });

  it('logs what Friday said and how the task ended', () => {
    const s = apply([
      { type: 'phase', kind: 'said', text: 'On it' },
      { type: 'phase', kind: 'finished', text: '25 x 4 = 100' },
    ]);
    expect(s.log.map((l) => l.kind)).toEqual(['said', 'done']);
    expect(orbState(s)).toBe('connecting'); // not connected yet
    expect(orbState({ ...s, conn: 'ready' })).toBe('done');
  });

  it('merges spoken words into one "heard" line', () => {
    const s = apply([{ type: 'heard', text: 'open ' }, { type: 'heard', text: 'calculator' }]);
    expect(s.log).toHaveLength(1);
    expect(s.log[0].text).toBe('open calculator');
  });

  it('approval opens and closes, and going offline clears it and the running flag', () => {
    let s = apply([{ type: 'approval', id: 'a1', text: 'Click Send?', ms: 15000 }, { type: 'running', value: true }]);
    expect(s.approval?.id).toBe('a1');
    s = fridayReducer(s, { type: 'conn', status: 'offline' });
    expect(s.approval).toBeNull();
    expect(s.running).toBe(false);
  });

  it('shows what the person should do when Friday is missing', () => {
    expect(statusLine({ ...initialFridayState, conn: 'offline' })).toMatch(/not running/);
    expect(statusLine({ ...initialFridayState, conn: 'pairing' })).toMatch(/allow/i);
  });
});

class FakeSocket {
  readyState = 1;
  sent: string[] = [];
  onopen: ((e: unknown) => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onclose: ((e: unknown) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  send(d: string) { this.sent.push(d); }
  close() { this.readyState = 3; }
}

function mem() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
}

describe('FridayClient', () => {
  it('sends hello without a token first, stores the token it is given, and reuses it', () => {
    const storage = mem();
    const socks: FakeSocket[] = [];
    const conns: string[] = [];
    const make = () => new FakeSocket();
    const client = new FridayClient({
      onMessage: () => {}, onConn: (s) => conns.push(s), storage,
      createSocket: () => { const s = make(); socks.push(s); return s; },
    });
    client.connect();
    socks[0].onopen?.({});
    expect(JSON.parse(socks[0].sent[0])).toEqual({ type: 'hello' });
    socks[0].onmessage?.({ data: JSON.stringify({ type: 'pair_pending' }) });
    socks[0].onmessage?.({ data: JSON.stringify({ type: 'welcome', paired: true, token: 'tok', version: 'v', state: {} }) });
    expect(storage.getItem(FRIDAY_TOKEN_KEY)).toBe('tok');
    expect(conns).toEqual(['connecting', 'pairing', 'ready']);
    expect(client.send({ type: 'stop' })).toBe(true);

    client.close();
    client.connect();
    socks[1].onopen?.({});
    expect(JSON.parse(socks[1].sent[0])).toEqual({ type: 'hello', token: 'tok' });
    client.close();
  });

  it('retries after a drop but never after the PC said no', () => {
    vi.useFakeTimers();
    const socks: FakeSocket[] = [];
    const conns: string[] = [];
    const client = new FridayClient({
      onMessage: () => {}, onConn: (s) => conns.push(s), storage: mem(),
      createSocket: () => { const s = new FakeSocket(); socks.push(s); return s; },
    });
    client.connect();
    socks[0].onclose?.({});
    expect(conns.at(-1)).toBe('offline');
    vi.advanceTimersByTime(1100);
    expect(socks).toHaveLength(2);
    socks[1].onmessage?.({ data: JSON.stringify({ type: 'pair_denied' }) });
    socks[1].onclose?.({});
    vi.advanceTimersByTime(20000);
    expect(socks).toHaveLength(2);
    expect(conns.at(-1)).toBe('denied');
    client.close();
    vi.useRealTimers();
  });

  it('ignores garbage from the socket', () => {
    const onMessage = vi.fn();
    const s = new FakeSocket();
    const client = new FridayClient({ onMessage, onConn: () => {}, storage: mem(), createSocket: () => s });
    client.connect();
    s.onmessage?.({ data: 'not json' });
    s.onmessage?.({ data: JSON.stringify({ nope: 1 }) });
    s.onmessage?.({ data: new ArrayBuffer(2) });
    expect(onMessage).not.toHaveBeenCalled();
    client.close();
  });

  it('reaches a linked PC: login first, then the code, then the token that PC issued', () => {
    const storage = mem();
    const socks: FakeSocket[] = [];
    const open = (code?: string) => {
      const client = new FridayClient({
        onMessage: () => {}, onConn: () => {}, storage, remote: { deviceId: 7, code, auth: () => 'jwt' },
        createSocket: () => { const s = new FakeSocket(); socks.push(s); return s; },
      });
      client.connect();
      const s = socks[socks.length - 1];
      s.onopen?.({});
      expect(s.sent.map((x) => JSON.parse(x))).toEqual([{ type: 'auth', token: 'jwt', device_id: 7 }]);
      s.onmessage?.({ data: '{"type":"relay_ready"}' });
      return { client, s, hello: JSON.parse(s.sent[1]) };
    };
    const first = open('ABCD2345');
    expect(first.hello).toEqual({ type: 'hello', code: 'ABCD2345' });
    first.s.onmessage?.({ data: JSON.stringify({ type: 'welcome', paired: true, token: 'pc-tok', version: 'v', state: {} }) });
    first.client.close();
    expect(storage.getItem(FRIDAY_TOKEN_KEY)).toBeNull(); // never mixed up with this computer's own Friday
    const second = open();
    expect(second.hello).toEqual({ type: 'hello', token: 'pc-tok' });
    second.client.close();
  });

  it('asks for a code instead of retrying when the PC does not know this phone', () => {
    vi.useFakeTimers();
    const storage = mem();
    const socks: FakeSocket[] = [];
    const conns: string[] = [];
    const client = new FridayClient({
      onMessage: () => {}, onConn: (s) => conns.push(s), storage, remote: { deviceId: 7, auth: () => 'jwt' },
      createSocket: () => { const s = new FakeSocket(); socks.push(s); return s; },
    });
    client.connect();
    socks[0].onmessage?.({ data: '{"type":"need_code"}' });
    socks[0].onclose?.({});
    vi.advanceTimersByTime(20000);
    client.wake();
    expect(socks).toHaveLength(1);
    expect(conns.at(-1)).toBe('need_code');
    client.close();
    vi.useRealTimers();
  });

  it('builds the server address from the API address', () => {
    expect(remoteSocketUrl('https://api.example/')).toBe('wss://api.example/friday/remote');
    expect(remoteSocketUrl('http://127.0.0.1:8000')).toBe('ws://127.0.0.1:8000/friday/remote');
  });
});
