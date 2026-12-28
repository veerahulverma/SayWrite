// The hidden page that hosts the engines. Each web page frame talks to it over
// one port; when a tab closes, its port closes and its work stops.
import * as grammar from './grammar.js';
import * as improve from './improve.js';
import * as speech from './speech.js';

let config = null;
async function loadConfig() {
  config = chrome.runtime.sendMessage({ type: 'config' });
  const value = await config;
  if (!value) {
    config = null;
    throw new Error('Could not read the SayWrite settings.');
  }
  grammar.configure(value);
  improve.configure(value);
  return value;
}
const ready = () => config ?? loadConfig();

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === 'config-changed') loadConfig().catch(console.error);
});

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'saywrite') return;
  const running = new Map(); // improve requests that can be cancelled
  let open = true;
  let preparing = false;
  const send = (message) => open && port.postMessage(message);

  const actions = {
    async lint({ id, text }) {
      await ready();
      const result = await grammar.check(port, text);
      if (result) send({ type: 'lint', id, ...result });
    },
    'speech-start': (options) => speech.start(port, options, (event) => send({ type: 'speech', ...event })),
    'speech-stop': () => speech.stop(port),
    async improve({ id, text, style, direct }) {
      const controller = new AbortController();
      running.set(id, controller);
      try {
        await ready();
        const result = await improve.run({
          text,
          style,
          direct,
          signal: controller.signal,
          onText: (partial, engine, waiting) => send({ type: 'improve', id, text: partial, engine, waiting }),
          onDraft: (draft) => send({ type: 'improve', id, draft }),
        });
        send({ type: 'improve', id, done: true, ...result });
      } catch (error) {
        if (!controller.signal.aborted) send({ type: 'improve', id, error: error.message });
      } finally {
        running.delete(id);
      }
    },
    cancel({ id }) {
      running.get(id)?.abort();
      improve.stopPreparing();
    },
    async 'warm-ai'() {
      await ready();
      await improve.warmUp();
    },
    async prepare({ text, style }) {
      preparing = true;
      await ready();
      if (open) await improve.prepare(text, [style]);
    },
  };

  port.onMessage.addListener(async (message) => {
    if (!Object.hasOwn(actions, message.type)) return;
    try {
      await actions[message.type](message);
    } catch (error) {
      console.error(`SayWrite: ${message.type} failed`, error);
    }
  });

  port.onDisconnect.addListener(() => {
    open = false;
    speech.stop(port, { silent: true });
    grammar.forget(port);
    for (const controller of running.values()) controller.abort();
    if (preparing) improve.stopPreparing();
  });
});

// Warm up the grammar engine so the first check does not wait for it.
ready().then(() => grammar.warmUp(), console.error);
