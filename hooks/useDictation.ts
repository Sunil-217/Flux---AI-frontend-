'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { getRecognizer, type SpeechRecognizer } from '@/lib/speech';

/** One spoken sentence at a time, recognised by this device's browser. `onFinal` gets the finished sentence. */
export function useDictation(onInterim: (text: string) => void, onFinal: (text: string) => void, onError: (message: string) => void) {
  const [listening, setListening] = useState(false);
  const rec = useRef<SpeechRecognizer | null>(null);

  useEffect(() => () => rec.current?.abort(), []);

  const stop = useCallback(() => rec.current?.stop(), []);

  const start = useCallback(
    (lang: string) => {
      const Recognizer = getRecognizer();
      if (!Recognizer) {
        onError('This browser has no voice input. Use the microphone on your keyboard instead.');
        return;
      }
      const r = new Recognizer();
      let heard = '';
      let failed = false;
      r.lang = lang;
      r.continuous = false;
      r.interimResults = true;
      r.onresult = (e) => {
        heard = Array.from(e.results, (x) => x[0].transcript).join('');
        onInterim(heard);
      };
      r.onerror = (e) => {
        if (e.error === 'no-speech' || e.error === 'aborted') return;
        failed = true;
        onError(
          e.error === 'not-allowed' || e.error === 'service-not-allowed'
            ? 'The microphone is blocked. Allow it for this site in the browser settings.'
            : 'Voice input stopped. Try again or type the task.'
        );
      };
      r.onend = () => {
        setListening(false);
        rec.current = null;
        if (!failed && heard.trim()) onFinal(heard.trim());
      };
      rec.current = r;
      try {
        r.start();
        setListening(true);
      } catch {
        rec.current = null;
        setListening(false);
      }
    },
    [onInterim, onFinal, onError]
  );

  return { listening, start, stop };
}
