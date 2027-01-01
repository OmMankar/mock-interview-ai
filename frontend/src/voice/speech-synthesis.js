import { ENV, envNumber } from '../app/env.js';
import { ensureVoicesLoaded, getSelectedVoice } from './voice-selection.js';

export function testVoice() {
  speak("Hello! This is how I'll sound during the interview. Let's get started when you're ready.");
}

export async function speak(text, signal) {
  if (!('speechSynthesis' in window)) return;
  await ensureVoicesLoaded();
  if (signal?.aborted) return;
  return new Promise((resolve) => {
    speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    const voice = getSelectedVoice();
    if (voice) {
      utter.voice = voice;
      // Use the voice's OWN language — overriding it with 'en-US' can cause
      // some browsers (esp. Chrome on macOS) to substitute a different voice.
      utter.lang = voice.lang;
    } else {
      utter.lang = ENV.SPEECH_SYNTHESIS_FALLBACK_LANG;
    }
    utter.rate = envNumber('SPEECH_SYNTHESIS_RATE');
    utter.pitch = envNumber('SPEECH_SYNTHESIS_PITCH');
    function finish() {
      signal?.removeEventListener('abort', stop);
      resolve();
    }
    function stop() {
      speechSynthesis.cancel();
      finish();
    }
    signal?.addEventListener('abort', stop, { once: true });
    utter.onend = finish;
    utter.onerror = finish;
    speechSynthesis.speak(utter);
  });
}
