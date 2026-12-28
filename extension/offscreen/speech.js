// Voice typing with Chrome's own speech engine. One session at a time.
const SILENCE_MS = 45_000;
const QUICK_FAILURES = 3;
const FATAL = new Set(['not-allowed', 'service-not-allowed', 'audio-capture', 'language-not-supported', 'network']);

let session = null;

export async function start(owner, { lang, onDevice }, emit) {
  stop(session?.owner, { reason: 'replaced' });
  const mine = { owner, emit, stopping: false, recognition: null, interim: '', silence: 0, failures: 0 };
  session = mine;

  // A hidden page cannot show the permission prompt, so check before starting.
  const { state } = await navigator.permissions.query({ name: 'microphone' });
  if (session !== mine) return;
  if (state !== 'granted') return finish(mine, { error: 'not-allowed' });

  if (onDevice) {
    // Never fall back to the online engine when the user asked for on-device.
    const status = await SpeechRecognition.available?.({ langs: [lang], processLocally: true });
    if (session !== mine) return;
    if (status !== 'available') return finish(mine, { error: 'not-installed' });
  }
  listen(mine, lang, onDevice);
}

function listen(mine, lang, onDevice) {
  const recognition = new webkitSpeechRecognition();
  mine.recognition = recognition;
  recognition.lang = lang;
  recognition.continuous = true;
  recognition.interimResults = true;
  if (onDevice) recognition.processLocally = true;

  const startedAt = Date.now();
  let error = '';
  let finals = 0; // results before this index were already sent

  const heard = () => {
    mine.failures = 0;
    clearTimeout(mine.silence);
    mine.silence = setTimeout(() => stop(mine.owner, { reason: 'silence' }), SILENCE_MS);
  };
  if (!mine.silence) heard();

  recognition.onaudiostart = () => mine.emit({ event: 'listening' });
  recognition.onspeechstart = heard;
  recognition.onresult = (event) => {
    heard();
    let interim = '';
    for (let i = finals; i < event.results.length; i++) {
      const result = event.results[i];
      if (result.isFinal && i === finals) {
        finals++;
        mine.emit({ event: 'final', text: result[0].transcript });
      } else {
        interim += result[0].transcript;
      }
    }
    mine.interim = interim;
    mine.emit({ event: 'interim', text: interim });
  };
  recognition.onerror = (event) => (error = event.error);
  recognition.onend = () => {
    // Chrome sometimes ends without confirming the last words. Keep them.
    if (mine.interim.trim()) mine.emit({ event: 'final', text: mine.interim });
    mine.interim = '';
    if (session !== mine) return;
    if (mine.stopping) return finish(mine, { event: 'end', reason: mine.reason });
    if (FATAL.has(error)) return finish(mine, { error });
    // Chrome ends a session after a pause or about a minute. Carry on unless it
    // keeps ending immediately, which means something is wrong.
    mine.failures = Date.now() - startedAt < 1000 ? mine.failures + 1 : 0;
    if (mine.failures >= QUICK_FAILURES) return finish(mine, { error: error || 'network' });
    listen(mine, lang, onDevice);
  };

  try {
    recognition.start();
  } catch (failure) {
    finish(mine, { error: failure.name });
  }
}

function finish(mine, message) {
  clearTimeout(mine.silence);
  if (session === mine) session = null;
  mine.emit(message.error ? { event: 'error', error: message.error } : message);
}

export function stop(owner, { reason = 'user', silent = false } = {}) {
  const mine = session;
  if (!mine || mine.owner !== owner) return;
  mine.stopping = true;
  mine.reason = reason;
  clearTimeout(mine.silence);
  if (silent) mine.emit = () => {};
  if (!mine.recognition) return finish(mine, { event: 'end', reason });
  if (reason === 'replaced') {
    // Hand over what was heard so far; the new session must not wait.
    if (mine.interim.trim()) mine.emit({ event: 'final', text: mine.interim });
    mine.interim = '';
    finish(mine, { event: 'end', reason });
    mine.emit = () => {};
  }
  mine.recognition.stop(); // onend sends the last words, then "end"
}
