import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FridayHere, hereLine, parseHeard, type HereDeps } from './fridayHere';
import type { SpeechRecognizer } from './speech';

class Rec implements SpeechRecognizer {
  static all: Rec[] = [];
  lang = ''; continuous = false; interimResults = false; live = false;
  onresult: SpeechRecognizer['onresult'] = null;
  onend: SpeechRecognizer['onend'] = null;
  onerror: SpeechRecognizer['onerror'] = null;
  constructor() { Rec.all.push(this); }
  start() { this.live = true; }
  stop() { this.live = false; this.onend?.(); }
  abort() { this.live = false; }
  hear(text: string, isFinal = true, index = 0) {
    const results = Array.from({ length: index + 1 }, () => ({ 0: { transcript: text }, isFinal }));
    this.onresult?.({ results });
  }
}
const mic = () => Rec.all.filter((r) => r.live);
const flush = () => vi.advanceTimersByTimeAsync(0);

function setup(over: Partial<HereDeps> = {}) {
  const deps = {
    command: vi.fn(async () => ({ say: 'Okay.', action: null })) as HereDeps['command'],
    speak: vi.fn(() => ({ done: Promise.resolve(), cancel: () => {} })),
    open: vi.fn(() => true),
    recognizer: () => Rec,
    continuous: true,
    explain: () => 'No connection',
    ...over,
  };
  const f = new FridayHere(deps);
  f.setMic(true);
  f.setEnabled(true);
  return { f, deps };
}

beforeEach(() => { Rec.all = []; vi.useFakeTimers(); });
afterEach(() => vi.useRealTimers());

describe('the wake word', () => {
  it.each([
    ['Friday', true, ''],
    ['hey Friday, open YouTube', true, 'open YouTube'],
    ['ஃப்ரைடே யூடியூப் ஓபன் பண்ணு', true, 'யூடியூப் ஓபன் பண்ணு'],
    ['பிரைடே', true, ''],
    ['फ्राइडे यूट्यूब खोलो', true, 'यूट्यूब खोलो'],
    ['see you on Friday', false, 'see you on Friday'],
    ['Fridays are nice', false, 'Fridays are nice'],
  ])('%s', (text, woke, rest) => expect(parseHeard(text)).toEqual({ woke, rest }));
});

describe('Friday on this device', () => {
  it('ignores talk that is not for it', async () => {
    const { f, deps } = setup();
    mic()[0].hear('what is for dinner');
    await flush();
    expect(deps.command).not.toHaveBeenCalled();
    expect(f.getState().heard).toBe('');
  });

  it('runs a request said in one breath and opens the app here', async () => {
    const { f, deps } = setup({ command: vi.fn(async () => ({ say: 'Playing.', action: { type: 'open' as const, url: 'https://y/', label: 'YouTube' } })) });
    mic()[0].hear('Friday play Leo songs');
    expect(mic()).toHaveLength(0); // does not listen to itself
    await flush();
    expect(deps.command).toHaveBeenCalledWith('play Leo songs', []);
    expect(deps.open).toHaveBeenCalledWith('https://y/');
    expect(mic()).toHaveLength(1);
    expect(f.getState().phase).toBe('awake'); // a follow-up needs no wake word
  });

  it('wakes, then takes the next sentence, and sleeps again if nothing is said', async () => {
    const { f, deps } = setup();
    mic()[0].hear('Friday');
    expect(f.getState().phase).toBe('awake');
    mic()[0].hear('what time is it', true, 1);
    await flush();
    expect(deps.command).toHaveBeenCalledWith('what time is it', []);
    await vi.advanceTimersByTimeAsync(9000);
    expect(f.getState().phase).toBe('idle');
  });

  it('finishes a sentence itself when the browser never says final, once', async () => {
    const { deps } = setup();
    mic()[0].hear('Friday open maps', false);
    await vi.advanceTimersByTimeAsync(1500);
    expect(deps.command).toHaveBeenCalledTimes(1);
  });

  it('offers a tap when the browser blocks opening', async () => {
    const { f } = setup({ open: () => false, command: async () => ({ say: '', action: { type: 'open', url: 'https://y/', label: 'YouTube' } }) });
    await f.ask('youtube');
    expect(f.getState().tap).toEqual({ url: 'https://y/', label: 'YouTube' });
  });

  it('stop drops an answer that is still on its way', async () => {
    const { f, deps } = setup();
    const p = f.ask('hello');
    f.stop();
    await p;
    expect(deps.speak).not.toHaveBeenCalled();
    expect(f.getState().phase).toBe('idle');
  });

  it('switches the microphone off on "Friday shutdown", when hidden and when blocked', () => {
    const { f } = setup();
    mic()[0].hear('Friday shut down');
    expect(mic()).toHaveLength(0);
    f.wake();
    expect(mic()).toHaveLength(1);
    f.setEnabled(false);
    expect(mic()).toHaveLength(0);
    f.setEnabled(true);
    const r = mic()[0];
    r.onerror?.({ error: 'not-allowed' });
    r.stop();
    vi.advanceTimersByTime(5000);
    expect(mic()).toHaveLength(0);
    expect(f.getState().error).toMatch(/blocked/);
  });

  it('keeps listening when the browser ends a session, but not forever on errors', () => {
    const { f } = setup();
    mic()[0].stop();
    vi.advanceTimersByTime(300);
    expect(mic()).toHaveLength(1);
    for (let i = 0; i < 4; i++) {
      mic()[0].onerror?.({ error: 'network' });
      mic()[0].stop();
      vi.advanceTimersByTime(5000);
    }
    expect(mic()).toHaveLength(0);
    expect(f.getState().error).toMatch(/keeps stopping/);
  });

  it('shows errors, runs a timer, and says what to do', async () => {
    const { f } = setup({ command: async () => { throw new Error('x'); } });
    await f.ask('hi');
    expect(f.getState().error).toBe('No connection');
    const t = setup({ command: async () => ({ say: 'Timer set.', action: { type: 'timer', seconds: 60 } }) });
    await t.f.ask('timer');
    expect(t.f.getState().timerEnds).not.toBeNull();
    vi.advanceTimersByTime(60_000);
    expect(t.f.getState().timerEnds).toBeNull();
    expect(t.deps.speak).toHaveBeenCalledTimes(2);
    expect(hereLine({ ...f.getState(), say: '', mic: true })).toContain('Friday');
  });
});
