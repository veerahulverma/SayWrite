// Picks an engine for the Improve button and streams its answer. Chrome's AI
// runs on this computer, so its answers are prepared while the user types.
import '../lib/changes.js';
import '../lib/settings.js';
import { chromeModel, chromeRewrite, chromeStatus, clean, geminiRewrite } from '../lib/ai.js';
import { checkNow } from './grammar.js';

const IDLE_MS = 30 * 60 * 1000;
const KEEP = 16; // finished rewrites to remember
const MIN_WORDS = 3;
const MAX_PREPARED = 2000; // longer texts are only rewritten when asked
const { fixAll, isSafe } = globalThis.SayWrite.changes;
const STYLES = Object.keys(globalThis.SayWrite.settings.STYLES);

let config = { engine: 'auto', geminiKey: '', geminiModel: '', prepare: true };
let model = null; // promise of a loaded Chrome AI model
let modelReady = false;
let idleTimer = 0;
const rewrites = new Map(); // 'style:text' -> rewrite by Chrome's AI, finished or not
let ahead = null; // the rewrite being prepared before anyone asked for it
let plan = 0; // changes when the prepared work is no longer wanted
let asked = 0; // Improve requests in progress

export function configure({ engine, geminiKey, geminiModel, prepare: ready }) {
  config = { engine, geminiKey, geminiModel, prepare: ready };
  if (!ready) stopPreparing();
}

function loadedModel() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(async () => {
    const old = model;
    model = null;
    modelReady = false;
    rewrites.clear();
    (await old?.catch(() => null))?.destroy();
  }, IDLE_MS);
  model ??= chromeModel().then(
    (loaded) => {
      modelReady = true;
      return loaded;
    },
    (error) => {
      model = null;
      throw error;
    },
  );
  return model;
}

const usesChrome = async () => ['auto', 'chrome'].includes(config.engine) && engines.chrome.ready();

/** Loads Chrome's AI before it is needed: a cold start takes 20 seconds or more. */
export async function warmUp() {
  if (await usesChrome()) await loadedModel();
}

/** Starts a rewrite with Chrome's AI, or returns the one that is there already. */
function rewrite(text, style) {
  const key = `${style}:${text}`;
  let entry = rewrites.get(key);
  if (entry) return entry;
  entry = { key, output: '', result: '', readers: new Set(), controller: new AbortController() };
  const { signal } = entry.controller;
  entry.finished = (async () => {
    const loaded = await loadedModel();
    signal.throwIfAborted();
    for await (const chunk of chromeRewrite(loaded, text, style, signal)) {
      entry.output += chunk;
      for (const read of entry.readers) read();
    }
    const result = clean(entry.output, text);
    if (!result.trim()) throw new Error('The AI returned an empty answer.');
    entry.result = result;
  })();
  entry.finished.catch(() => rewrites.get(key) === entry && rewrites.delete(key));
  rewrites.set(key, entry);
  for (const [old, { result }] of rewrites) {
    if (rewrites.size <= KEEP) break;
    if (result) rewrites.delete(old);
  }
  return entry;
}

function drop(entry) {
  if (!entry || entry.result || entry.readers.size) return;
  rewrites.delete(entry.key);
  entry.controller.abort();
}

/** Stops the work nobody asked for, so that it never slows down what they did ask for. */
export function stopPreparing(except) {
  plan++;
  if (ahead && ahead.key !== except) drop(ahead);
  ahead = null;
}

/** Rewrites the text before the user asks, so that Improve can answer at once. */
export async function prepare(text, styles = ['improve']) {
  if (asked) return;
  const [first] = styles;
  stopPreparing(`${first}:${text}`);
  const mine = plan;
  if (!config.prepare || !(await usesChrome())) return;
  if (text.length > MAX_PREPARED || text.trim().split(/\s+/).length < MIN_WORDS) return void (await loadedModel());
  for (const style of styles) {
    if (mine !== plan) return;
    ahead = rewrite(text, style);
    await ahead.finished.catch(() => {});
  }
}

async function chromeAnswer({ text, style, signal, onText, onDraft }) {
  const entry = rewrite(text, style);
  const show = () => onText(clean(entry.output, text).trim(), 'chrome');
  entry.readers.add(show);
  let over = false;
  const stopped = new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  });
  if (entry.output) show();
  else {
    // Something to look at, or to use if the AI still has to start.
    const cold = !modelReady;
    basic(text).then((quick) => {
      if (over || entry.output) return;
      if (cold) onText(quick.trim(), 'basic', true);
      else onDraft(quick.trim());
    }, console.error);
  }
  try {
    await Promise.race([entry.finished, stopped]);
    return entry.result;
  } finally {
    over = true;
    entry.readers.delete(show);
    drop(entry);
  }
}

async function basic(text) {
  // One fix can reveal another: "teh" becomes "Teh" and then "The".
  let fixed = text;
  for (let pass = 0; pass < 3; pass++) {
    const { issues } = await checkNow(fixed);
    const next = fixAll(fixed, issues.filter(isSafe));
    if (next === fixed) break;
    fixed = next;
  }
  return fixed
    .replace(/[^\S\n]{2,}/g, ' ')
    .replace(/[^\S\n]+([,.!?;:])(?=\s|$)/g, '$1')
    .replace(/(^|[.!?]\s+|\n)(\p{Ll})(?!\S*[.@]\S)/gu, (_, gap, letter) => gap + letter.toLocaleUpperCase());
}

const engines = {
  chrome: {
    ready: async () => (await chromeStatus()) === 'available',
    missing: 'Chrome’s built-in AI is not ready on this computer. Set it up in Settings.',
    run: chromeAnswer,
  },
  gemini: {
    ready: async () => Boolean(config.geminiKey),
    missing: 'Add a free Gemini API key in Settings to use Gemini.',
    async run({ text, style, signal, onText }) {
      let output = '';
      for await (const chunk of geminiRewrite({ key: config.geminiKey, model: config.geminiModel, text, style, signal })) {
        output += chunk;
        onText(clean(output, text).trim(), 'gemini');
      }
      const result = clean(output, text);
      if (!result.trim()) throw new Error('The AI returned an empty answer.');
      return result;
    },
  },
};

export async function run(request) {
  stopPreparing(`${request.style}:${request.text}`);
  asked++;
  let answer;
  try {
    answer = await answerWith(request);
  } finally {
    asked--;
  }
  // The other buttons are one click away now, so have those ready as well.
  if (answer.engine === 'chrome' && !request.direct && !request.signal.aborted) {
    prepare(request.text, STYLES.filter((style) => style !== request.style)).catch(console.error);
  }
  return answer;
}

async function answerWith(request) {
  const { text, signal } = request;
  const chosen = config.engine;
  const order = chosen === 'auto' ? ['chrome', 'gemini'] : chosen === 'basic' ? [] : [chosen];
  let warning = '';

  for (const name of order) {
    const engine = engines[name];
    if (!(await engine.ready())) {
      if (chosen !== 'auto') warning = engine.missing;
      continue;
    }
    try {
      return { text: await engine.run(request), engine: name };
    } catch (error) {
      if (signal.aborted) throw error;
      console.warn(`SayWrite: ${name} failed`, error);
      warning = error.message;
    }
  }
  return { text: await basic(text), engine: 'basic', warning };
}
