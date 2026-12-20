/**
 * Friday running in the page itself: on a phone, tablet, Mac, or a PC without the desktop app.
 *
 * It listens with the browser's own speech recognition, waits for "Friday", sends the request to the Flux backend and
 * then answers aloud, or opens the right app on THIS device. No React here, so it can be tested without a browser.
 */
import type { FridayAction, FridayReply } from '@/services/api';
import type { SpeechRecognizer } from '@/lib/speech';
import type { OrbState } from '@/lib/friday';

export type HerePhase = 'idle' | 'awake' | 'thinking' | 'speaking';

export interface HereState {
  phase: HerePhase;
  /** The wake word is on. The microphone itself pauses while Friday thinks, talks, or the page is hidden. */
  mic: boolean;
  heard: string;
  say: string;
  /** Something the browser would not open without a tap. */
  tap: { url: string; label: string } | null;
  timerEnds: number | null;
  error: string | null;
}

export const initialHereState: HereState = { phase: 'idle', mic: false, heard: '', say: '', tap: null, timerEnds: null, error: null };

type Turn = { role: 'user' | 'assistant'; content: string };

export interface HereDeps {
  command: (text: string, history: Turn[]) => Promise<FridayReply>;
  speak: (text: string) => { done: Promise<void>; cancel: () => void };
  /** False when the browser refused (pop-up blocked). */
  open: (url: string) => boolean;
  recognizer: () => (new () => SpeechRecognizer) | null;
  /** Android only returns clean results one sentence at a time. */
  continuous: boolean;
  explain: (e: unknown) => string;
}

const AWAKE_MS = 8000;
const SILENCE_MS = 1400;

// How speech recognition writes "Friday" in English, Tamil and Hindi.
const NAME = '(?:friday|fri day|fryday|ஃ?ப[்ி]ரைடே(?:ய்)?|फ\u093c?्रा(?:इ|य)डे)';
const WAKE = new RegExp(`^(?:(?:hey|hi|hello|ok|okay|ஹே|ஹாய்|ஓகே|हे|ओके)[\\s,]+)?${NAME}(?=$|[\\s,.!?:])[\\s,.!?:]*`, 'iu');
const STOP = /^(?:stop|cancel|never ?mind|go to sleep|shut ?down|turn off|goodbye|bye|நிறுத்து|ஸ்டாப்|रुको|स्टॉप)[\s.!]*$/iu;
const OFF = /^(?:shut ?down|turn off|goodbye)[\s.!]*$/iu;

/** `woke`: the sentence starts with the wake word. `rest`: what follows it, or the whole sentence. */
export function parseHeard(text: string): { woke: boolean; rest: string } {
  const t = text.normalize('NFC').trim();
  const m = WAKE.exec(t);
  return m ? { woke: true, rest: t.slice(m[0].length).trim() } : { woke: false, rest: t };
}

export class FridayHere {
  private state = initialHereState;
  private readonly subs = new Set<() => void>();
  private rec: SpeechRecognizer | null = null;
  private lang = 'en-IN';
  private wanted = false; // the user wants the wake word on
  private enabled = false; // Friday mode is open and the page is visible
  private fails = 0;
  private run = 0; // a newer request makes older answers stale
  private history: Turn[] = [];
  private speech: { cancel: () => void } | null = null;
  private restart: ReturnType<typeof setTimeout> | undefined;
  private silence: ReturnType<typeof setTimeout> | undefined;
  private awake: ReturnType<typeof setTimeout> | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly deps: HereDeps) {}

  getState = () => this.state;
  subscribe = (fn: () => void) => {
    this.subs.add(fn);
    return () => void this.subs.delete(fn);
  };
  private set(p: Partial<HereState>) {
    this.state = { ...this.state, ...p };
    this.subs.forEach((f) => f());
  }

  /** Friday mode is showing on this device, or not (closed, hidden, or the desktop app has taken over). */
  setEnabled(on: boolean) {
    if (this.enabled === on) return;
    this.enabled = on;
    if (on) this.listen();
    else {
      this.deafen();
      if (this.state.phase === 'awake') this.set({ phase: 'idle', heard: '' });
    }
  }

  setLang(lang: string) {
    this.lang = lang;
    if (this.rec) {
      this.deafen();
      this.listen();
    }
  }

  setMic(on: boolean) {
    this.wanted = on;
    this.fails = 0;
    this.set({ error: null });
    if (on) this.listen();
    else {
      this.deafen();
      if (this.state.phase === 'awake') this.set({ phase: 'idle', heard: '' });
    }
  }

  /** The Run button, or the wake word: listen for one request. */
  wake() {
    this.stop();
    this.wanted = true;
    this.fails = 0;
    this.set({ error: null, say: '', tap: null });
    if (this.listen()) this.stayAwake();
  }

  /** Stop talking, thinking or waiting. The wake word stays on. */
  stop() {
    this.run += 1;
    this.speech?.cancel();
    this.speech = null;
    clearTimeout(this.awake);
    this.set({ phase: 'idle', heard: '' });
    this.listen();
  }

  clearTimer() {
    clearTimeout(this.timer);
    this.set({ timerEnds: null });
  }

  clearError() {
    this.set({ error: null });
  }

  tapped() {
    this.set({ tap: null });
  }

  dispose() {
    this.enabled = false;
    this.run += 1;
    this.speech?.cancel();
    this.deafen();
    clearTimeout(this.awake);
    clearTimeout(this.timer);
  }

  async ask(text: string): Promise<void> {
    const t = text.trim();
    if (!t) return;
    const id = ++this.run;
    this.speech?.cancel();
    clearTimeout(this.awake);
    this.deafen(); // don't listen to ourselves
    this.set({ phase: 'thinking', heard: t, say: '', tap: null, error: null });
    try {
      const reply = await this.deps.command(t, this.history.slice(-8));
      if (id !== this.run) return;
      this.history = [...this.history, { role: 'user' as const, content: t }, { role: 'assistant' as const, content: reply.say || 'Done.' }].slice(-8);
      if (reply.action) this.act(reply.action);
      this.set({ phase: 'speaking', say: reply.say });
      if (reply.say) await this.say(reply.say);
      if (id !== this.run) return;
      this.set({ phase: 'idle' });
      if (this.listen()) this.stayAwake(); // a follow-up needs no wake word
    } catch (e) {
      if (id !== this.run) return;
      this.set({ phase: 'idle', error: this.deps.explain(e) });
      this.listen();
    }
  }

  private async say(text: string) {
    const s = this.deps.speak(text);
    this.speech = s;
    await s.done;
    if (this.speech === s) this.speech = null;
  }

  private act(a: FridayAction) {
    if (a.type === 'open') {
      if (!this.deps.open(a.url)) this.set({ tap: { url: a.url, label: a.label } });
      return;
    }
    clearTimeout(this.timer);
    this.set({ timerEnds: Date.now() + a.seconds * 1000 });
    this.timer = setTimeout(() => {
      this.set({ timerEnds: null, say: 'Time is up.' });
      this.deafen();
      void this.say('Time is up. Time is up.').then(() => this.listen());
    }, a.seconds * 1000);
  }

  private stayAwake() {
    clearTimeout(this.awake);
    this.set({ phase: 'awake', heard: '' });
    this.awake = setTimeout(() => {
      if (this.state.phase === 'awake') this.set({ phase: 'idle', heard: '' });
    }, AWAKE_MS);
  }

  private onSpeech(text: string, final: boolean) {
    if (this.state.phase !== 'awake' && this.state.phase !== 'idle') return;
    const { woke, rest } = parseHeard(text);
    const awake = this.state.phase === 'awake';
    if (!woke && !awake) return; // not for us: neither shown nor sent
    if (!final) {
      this.stayAwake();
      this.set({ heard: rest });
      return;
    }
    if (STOP.test(rest)) {
      if (OFF.test(rest)) this.setMic(false);
      this.stop();
    } else if (rest) void this.ask(rest);
    else this.stayAwake();
  }

  private deafen() {
    clearTimeout(this.restart);
    clearTimeout(this.silence);
    const r = this.rec;
    this.rec = null;
    if (r) {
      r.onresult = r.onend = r.onerror = null;
      r.abort();
    }
    if (this.state.mic && !this.wanted) this.set({ mic: false });
  }

  /** Turns the microphone on if it should be. False when it cannot be. */
  private listen(): boolean {
    if (!this.enabled || !this.wanted) return false;
    if (this.state.phase === 'thinking' || this.state.phase === 'speaking') return false;
    if (this.rec) return true;
    clearTimeout(this.restart);
    const Recognizer = this.deps.recognizer();
    if (!Recognizer) {
      this.wanted = false;
      this.set({ error: 'This browser has no voice input. Type your request below.' });
      return false;
    }
    const r = new Recognizer();
    let pending = '';
    let used = -1; // index of the last sentence already handled
    const finish = (index: number) => {
      clearTimeout(this.silence);
      const t = pending.trim();
      pending = '';
      used = index;
      if (t) this.onSpeech(t, true);
    };
    r.lang = this.lang;
    r.continuous = this.deps.continuous;
    r.interimResults = true;
    r.onresult = (e) => {
      this.fails = 0;
      const index = e.results.length - 1;
      if (index <= used) return;
      const last = e.results[index];
      pending = last[0].transcript;
      clearTimeout(this.silence);
      if (last.isFinal) finish(index);
      else {
        this.onSpeech(pending, false);
        this.silence = setTimeout(() => finish(index), SILENCE_MS); // some browsers never say "final"
      }
    };
    r.onerror = (e) => {
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed' || e.error === 'audio-capture') {
        this.wanted = false;
        this.set({
          phase: 'idle',
          error:
            e.error === 'audio-capture'
              ? 'No microphone was found. Type your request below.'
              : 'The microphone is blocked. Allow it for this site in the browser settings, then press Run.',
        });
      } else this.fails += 1;
    };
    r.onend = () => {
      if (this.rec !== r) return;
      this.rec = null;
      finish(used); // whatever was still unfinished
      if (this.rec || !this.wanted || !this.enabled) {
        if (!this.rec && !this.wanted) this.set({ mic: false });
        return;
      }
      if (this.fails >= 4) {
        this.wanted = false;
        this.set({ mic: false, phase: 'idle', error: 'Voice input keeps stopping. Check the connection, then press Run.' });
        return;
      }
      this.restart = setTimeout(() => this.listen(), 250 * 2 ** this.fails);
    };
    this.rec = r;
    try {
      r.start();
    } catch {
      this.rec = null;
      return false;
    }
    this.set({ mic: true });
    return true;
  }
}

export function hereOrb(s: HereState): OrbState {
  if (s.phase === 'awake') return 'listening';
  if (s.phase === 'thinking') return 'thinking';
  if (s.phase === 'speaking') return 'acting';
  return s.error ? 'error' : 'idle';
}

export function hereLine(s: HereState): string {
  if (s.phase === 'awake') return s.heard || 'Listening…';
  if (s.phase === 'thinking') return 'Thinking…';
  if (s.say) return s.say;
  return s.mic ? 'Say “Friday” or press Run' : 'Press Run and speak';
}
