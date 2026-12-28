// Picks an engine for the Improve button and streams its answer.
import '../lib/changes.js';
import { chromeModel, chromeRewrite, chromeStatus, clean, geminiRewrite } from '../lib/ai.js';
import { checkNow } from './grammar.js';

const IDLE_MS = 15 * 60 * 1000;
const { fixAll, isSafe } = globalThis.SayWrite.changes;

let config = { engine: 'auto', geminiKey: '', geminiModel: '' };
let model = null; // promise of a loaded Chrome AI model
let modelReady = false;
let idleTimer = 0;

export function configure({ engine, geminiKey, geminiModel }) {
  config = { engine, geminiKey, geminiModel };
}

function loadedModel() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(async () => {
    const old = model;
    model = null;
    modelReady = false;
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

/** Starts loading Chrome's AI when the user is about to press Improve. */
export async function warmUp() {
  if (['auto', 'chrome'].includes(config.engine) && (await engines.chrome.ready())) await loadedModel();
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
    run: async ({ text, style, signal }) => chromeRewrite(await loadedModel(), text, style, signal),
  },
  gemini: {
    ready: async () => Boolean(config.geminiKey),
    missing: 'Add a free Gemini API key in Settings to use Gemini.',
    run: async ({ text, style, signal }) =>
      geminiRewrite({ key: config.geminiKey, model: config.geminiModel, text, style, signal }),
  },
};

export async function run({ text, style, signal, onText }) {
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
      // Chrome's AI can need 20 seconds to start. Offer the quick version meanwhile.
      if (name === 'chrome' && !modelReady) onText((await basic(text)).trim(), 'basic', true);
      let output = '';
      for await (const chunk of await engine.run({ text, style, signal })) {
        output += chunk;
        onText(clean(output, text).trim(), name);
      }
      const result = clean(output, text);
      if (!result.trim()) throw new Error('The AI returned an empty answer.');
      return { text: result, engine: name };
    } catch (error) {
      if (signal.aborted) throw error;
      console.warn(`SayWrite: ${name} failed`, error);
      warning = error.message;
    }
  }
  return { text: await basic(text), engine: 'basic', warning };
}
