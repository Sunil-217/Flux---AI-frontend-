'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { FridayHere, initialHereState } from '@/lib/fridayHere';
import { getRecognizer } from '@/lib/speech';
import { apiError, fridayCommand, ttsSpeak } from '@/services/api';

function langOf(text: string): string {
  if (/[\u0B80-\u0BFF]/.test(text)) return 'ta-IN';
  if (/[\u0900-\u097F]/.test(text)) return 'hi-IN';
  return 'en-IN';
}

/** The device's own voice when it has one for this language (instant), otherwise the server's. */
function speak(text: string): { done: Promise<void>; cancel: () => void } {
  let finish: () => void = () => {};
  const done = new Promise<void>((resolve) => (finish = resolve));
  let cancelled = false;
  let audio: HTMLAudioElement | null = null;
  const lang = langOf(text);
  const synth = typeof window !== 'undefined' ? window.speechSynthesis : undefined;
  const voice = synth?.getVoices().find((v) => v.lang.replace('_', '-').startsWith(lang.slice(0, 2)));
  const timers = [setTimeout(() => finish(), 5000 + text.length * 130)]; // some browsers never report the end

  if (synth && (voice || lang === 'en-IN')) {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang;
    if (voice) u.voice = voice;
    u.onstart = () => clearTimeout(timers[1]);
    u.onend = u.onerror = () => finish();
    timers.push(setTimeout(() => finish(), 2500)); // never started: sound is not allowed yet
    synth.cancel();
    synth.speak(u);
  } else {
    ttsSpeak(text, lang === 'hi-IN' ? 'hi-IN-SwaraNeural' : undefined)
      .then(async (blob) => {
        if (cancelled) return;
        const url = URL.createObjectURL(blob);
        audio = new Audio(url);
        const end = () => {
          URL.revokeObjectURL(url);
          finish();
        };
        audio.onended = audio.onerror = end;
        await audio.play().catch(end);
      })
      .catch(() => finish());
  }
  return {
    done: done.then(() => timers.forEach(clearTimeout)),
    cancel: () => {
      cancelled = true;
      synth?.cancel();
      audio?.pause();
      finish();
    },
  };
}

function open(url: string): boolean {
  if (!/^https:/.test(url)) {
    window.location.href = url; // tel:, sms:, mailto: hand over to the phone and leave this page open
    return true;
  }
  const w = window.open(url, '_blank');
  if (w) w.opener = null;
  return w !== null;
}

/** Friday on this device's own browser. `active`: Friday mode is open and the desktop app is not doing the work. */
export function useFridayHere(active: boolean, lang: string, micOn: boolean) {
  const [friday] = useState(
    () =>
      new FridayHere({
        command: fridayCommand,
        speak,
        open,
        recognizer: getRecognizer,
        continuous: typeof navigator !== 'undefined' && !/Android/.test(navigator.userAgent),
        explain: (e) => apiError(e, 'Could not reach Flux. Check the connection and try again.'),
      })
  );
  const state = useSyncExternalStore(friday.subscribe, friday.getState, () => initialHereState);

  useEffect(() => friday.setLang(lang), [friday, lang]);
  useEffect(() => friday.setMic(micOn), [friday, micOn]);
  useEffect(() => {
    const sync = () => friday.setEnabled(active && document.visibilityState === 'visible');
    sync();
    document.addEventListener('visibilitychange', sync);
    return () => {
      document.removeEventListener('visibilitychange', sync);
      friday.setEnabled(false);
    };
  }, [friday, active]);
  useEffect(() => () => friday.dispose(), [friday]);

  return { state, friday };
}
