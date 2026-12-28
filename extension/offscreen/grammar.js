// Runs the Harper worker. Only the newest text from each page is checked:
// while the worker is busy, older requests from the same page are dropped.
const IDLE_MS = 30 * 60 * 1000;

let worker = null;
let config = { dialect: 0, dictionary: [] };
let nextId = 1;
let busy = false;
let idleTimer = 0;
const waiting = new Map(); // port -> { text, resolve }
const replies = new Map(); // id -> { resolve, reject }

function getWorker() {
  if (worker) return worker;
  worker = new Worker('grammar-worker.js', { type: 'module' });
  worker.onmessage = ({ data }) => {
    const reply = replies.get(data.id);
    replies.delete(data.id);
    if (data.error) reply?.reject(new Error(data.error));
    else reply?.resolve(data.result);
  };
  worker.onerror = (event) => {
    for (const { reject } of replies.values()) reject(new Error(event.message || 'The grammar engine stopped.'));
    replies.clear();
    worker?.terminate();
    worker = null;
  };
  worker.postMessage({ type: 'configure', ...config });
  return worker;
}

function ask(message) {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    worker?.terminate(); // frees about 100 MB; it reloads when needed
    worker = null;
  }, IDLE_MS);
  return new Promise((resolve, reject) => {
    const id = nextId++;
    replies.set(id, { resolve, reject });
    getWorker().postMessage({ ...message, id });
  });
}

export function configure({ dialect, dictionary }) {
  config = { dialect, dictionary };
  worker?.postMessage({ type: 'configure', ...config });
}

/** Loads the engine ahead of time. It takes a few seconds in the background. */
export const warmUp = () => ask({ type: 'check', text: '' });

/** Resolves to { issues, english }, or to null when newer text replaced this one. */
export function check(port, text) {
  return new Promise((resolve) => {
    waiting.get(port)?.resolve(null);
    waiting.set(port, { text, resolve });
    drain();
  });
}

export function forget(port) {
  waiting.get(port)?.resolve(null);
  waiting.delete(port);
}

/** All issues in a text, for the "basic" improve engine. */
export const checkNow = (text) => ask({ type: 'check', text });

async function drain() {
  if (busy) return;
  busy = true;
  while (waiting.size) {
    const [port, job] = waiting.entries().next().value;
    waiting.delete(port);
    try {
      job.resolve(await ask({ type: 'check', text: job.text }));
    } catch (error) {
      console.error('SayWrite: grammar check failed', error);
      job.resolve(null);
    }
  }
  busy = false;
}
