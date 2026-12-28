import './lib/settings.js';

// Complete on its own: in a frame that is just navigating, these can arrive in
// the new document before its gate (which also loads settings.js) has run.
const CONTENT_FILES = [
  'lib/settings.js', 'lib/spoken.js', 'lib/changes.js', 'content/editor.js', 'content/ui.js', 'content/main.js',
];
const { settings } = globalThis.SayWrite;

// The Gemini key and the dictionary live in storage.local. Keep both away from
// content scripts, which run inside web pages.
const localReady = chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  if (reason === 'install') chrome.runtime.openOptionsPage();
  // Chrome only adds content scripts to pages opened from now on.
  for (const tab of await chrome.tabs.query({ url: ['http://*/*', 'https://*/*'] })) {
    if (tab.discarded) continue;
    chrome.scripting
      .executeScript({ target: { tabId: tab.id, allFrames: true }, files: ['lib/settings.js', 'content/gate.js'] })
      .catch(() => {}); // the Web Store and other protected pages
  }
});

// Have the grammar engine ready before the first text box is used.
chrome.runtime.onStartup.addListener(async () => {
  const { mode, sites, grammar } = await settings.load();
  if (grammar && (mode === 'all' || sites.length)) await ensureOffscreen();
});

let creating = null;
async function ensureOffscreen() {
  if (creating) return creating;
  creating = (async () => {
    const open = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
    if (open.length) return;
    try {
      await chrome.offscreen.createDocument({
        url: 'offscreen/offscreen.html',
        reasons: ['USER_MEDIA', 'WORKERS'],
        justification: 'Listens for voice typing and runs the grammar checker.',
      });
    } catch (error) {
      if (!/single offscreen/i.test(error.message)) throw error;
    }
  })().finally(() => (creating = null));
  return creating;
}

async function offscreenConfig() {
  await localReady;
  const [prefs, local] = await Promise.all([
    settings.load(),
    chrome.storage.local.get({ geminiKey: '', dictionary: [] }),
  ]);
  return {
    dialect: settings.dialect(prefs),
    engine: prefs.engine,
    prepare: prefs.prepare,
    geminiModel: prefs.geminiModel,
    ...local,
  };
}

async function addWord(word) {
  const clean = String(word).trim().slice(0, 100);
  if (!clean) return;
  await localReady;
  const { dictionary } = await chrome.storage.local.get({ dictionary: [] });
  if (!dictionary.includes(clean)) await chrome.storage.local.set({ dictionary: [...dictionary, clean].sort() });
}

const fromExtensionPage = (sender) => sender.url?.startsWith(chrome.runtime.getURL(''));

const handlers = {
  async inject(_, { tab, documentId }) {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id, documentIds: [documentId] },
      files: CONTENT_FILES,
    });
    // Load the grammar engine now, so the first check is instant.
    ensureOffscreen().catch(console.error);
    return true;
  },
  badge({ on }, { tab, frameId }) {
    if (frameId !== 0) return;
    chrome.action.setBadgeBackgroundColor({ tabId: tab.id, color: '#0b6e4f' });
    chrome.action.setBadgeText({ tabId: tab.id, text: on ? 'on' : '' });
  },
  offscreen: ensureOffscreen,
  'add-word': ({ word }) => addWord(word),
  'open-options': () => chrome.runtime.openOptionsPage(),
  config: (_, sender) => (fromExtensionPage(sender) ? offscreenConfig() : null),
};

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id || !Object.hasOwn(handlers, message?.type)) return;
  Promise.resolve(handlers[message.type](message, sender)).then(
    (value) => reply(value ?? null),
    (error) => {
      // Tabs can close or navigate while a request is on its way.
      console.debug(`SayWrite: ${message.type} failed`, error);
      reply(null);
    },
  );
  return true;
});

chrome.storage.onChanged.addListener((changes, area) => {
  const relevant = area === 'local' || changes.dialect || changes.lang || changes.engine || changes.prepare || changes.geminiModel;
  if (relevant) chrome.runtime.sendMessage({ type: 'config-changed' }).catch(() => {});
});

chrome.commands.onCommand.addListener((name, tab) => {
  if (tab?.id) chrome.tabs.sendMessage(tab.id, { type: 'command', name }).catch(() => {});
});
