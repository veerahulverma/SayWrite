import '../lib/settings.js';
import { chromeModel, chromeStatus, geminiRewrite } from '../lib/ai.js';
import { fillLanguages } from '../lib/languages.js';

const { settings } = globalThis.SayWrite;
const $ = (id) => document.getElementById(id);

let prefs = await settings.load();
let local = await chrome.storage.local.get({ geminiKey: '', dictionary: [] });

async function save(change) {
  prefs = { ...prefs, ...change };
  await settings.save(change);
}

// ------------------------------------------------------------- microphone

const mic = await navigator.permissions.query({ name: 'microphone' });
function renderMic() {
  $('mic-state').textContent = {
    granted: 'The microphone is allowed. It only listens after you click a mic button.',
    prompt: 'Allow the microphone once and voice typing works on every site you turn on.',
    denied: 'The microphone is blocked. Click the icon to the left of the address bar, allow the microphone, then reload this page.',
  }[mic.state];
  $('mic-allow').hidden = mic.state !== 'prompt';
}
mic.addEventListener('change', renderMic);
$('mic-allow').addEventListener('click', async () => {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    for (const track of stream.getTracks()) track.stop();
  } catch (error) {
    if (error.name === 'NotFoundError') $('mic-state').textContent = 'No microphone was found. Connect one and try again.';
  }
});
renderMic();

// ------------------------------------------------------------------ sites

function chips(list, items, label, remove) {
  list.replaceChildren(
    ...items.map((item) => {
      const button = Object.assign(document.createElement('button'), { type: 'button', textContent: '✕' });
      button.setAttribute('aria-label', `Remove ${item}`);
      button.title = label;
      button.addEventListener('click', () => remove(item));
      const li = document.createElement('li');
      li.append(item, button);
      return li;
    }),
  );
}

const siteKey = () => (prefs.mode === 'all' ? 'blocked' : 'sites');
function renderSites() {
  document.querySelector(`[name="mode"][value="${prefs.mode}"]`).checked = true;
  $('sites-help').textContent =
    prefs.mode === 'all'
      ? 'SayWrite is off on the sites below.'
      : 'SayWrite is on for the sites below, including their subdomains. You can also click the SayWrite icon while on a site.';
  chips($('site-list'), prefs[siteKey()], 'Remove', async (host) => {
    await save({ [siteKey()]: prefs[siteKey()].filter((entry) => entry !== host) });
    renderSites();
  });
}
for (const radio of document.getElementsByName('mode')) {
  radio.addEventListener('change', async () => {
    await save({ mode: radio.value });
    renderSites();
  });
}
$('site-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const host = settings.normalizeHost($('site-input').value);
  $('site-error').hidden = Boolean(host);
  if (!host) {
    $('site-error').textContent = 'Enter a site address, such as example.com.';
    return;
  }
  await save({ [siteKey()]: [...new Set([...prefs[siteKey()], host])].sort() });
  $('site-input').value = '';
  renderSites();
  renderStyles();
});

// ------------------------------------------------------------------ voice

async function renderLocalSpeech(busy = '') {
  const lang = settings.speechLang(prefs);
  const usual = 'Normally Chrome sends your voice to Google’s speech service.';
  let status = 'unavailable';
  try {
    status = await SpeechRecognition.available({ langs: [lang], processLocally: true });
  } catch {
    // Older Chrome versions do not have on-device speech.
  }
  const messages = {
    available: 'Installed for this language. Your voice stays on this computer when this is on.',
    downloadable: `${usual} You can install on-device speech for this language instead.`,
    downloading: 'Installing…',
    unavailable: `${usual} On-device speech is not available for this language.`,
  };
  $('local-state').textContent = busy || messages[status];
  $('local-install').hidden = status !== 'downloadable' || Boolean(busy);
  $('onDevice').disabled = status !== 'available' && !prefs.onDevice;
  $('onDevice').checked = prefs.onDevice;
}
$('local-install').addEventListener('click', async () => {
  const langs = [settings.speechLang(prefs)];
  renderLocalSpeech('Installing…');
  const done = await SpeechRecognition.install({ langs, processLocally: true }).catch(() => false);
  await renderLocalSpeech(done ? '' : 'The installation did not work. Try again later.');
});

fillLanguages($('lang'), settings, prefs);
$('lang').addEventListener('change', async () => {
  await save({ lang: $('lang').value });
  renderLocalSpeech();
});
for (const id of ['spokenPunctuation', 'onDevice', 'grammar', 'prepare']) {
  $(id).checked = prefs[id];
  $(id).addEventListener('change', () => save({ [id]: $(id).checked }));
}

const commands = (await chrome.commands.getAll()).filter((command) => command.description);
$('keys').replaceChildren(
  ...commands.map((command) =>
    Object.assign(document.createElement('li'), { textContent: `${command.shortcut || 'Not set'}: ${command.description}` }),
  ),
);
$('shortcuts').addEventListener('click', () => chrome.tabs.create({ url: 'chrome://extensions/shortcuts' }));

// ---------------------------------------------------------------- grammar

function renderWords() {
  chips($('word-list'), local.dictionary, 'Remove', (word) => saveWords(local.dictionary.filter((entry) => entry !== word)));
}
async function saveWords(dictionary) {
  local.dictionary = dictionary;
  renderWords();
  await chrome.storage.local.set({ dictionary });
}
$('word-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const word = $('word-input').value.trim();
  $('word-input').value = '';
  if (word) saveWords([...new Set([...local.dictionary, word])].sort());
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !changes.dictionary) return;
  local.dictionary = changes.dictionary.newValue ?? [];
  renderWords();
});

// ---------------------------------------------------------------- improve

const styleOptions = () => Object.entries(settings.CHOICES).map(([id, label]) => new Option(label, id));

function renderStyles() {
  $('known-sites').replaceChildren(...prefs.sites.filter((host) => !prefs.siteStyles[host]).map((host) => new Option(host)));
  $('style-list').replaceChildren(
    ...Object.entries(prefs.siteStyles).map(([host, style]) => {
      const name = Object.assign(document.createElement('span'), { textContent: host });
      if (!settings.isEnabled(prefs, host)) {
        name.append(Object.assign(document.createElement('span'), { className: 'muted', textContent: ' (SayWrite is off there)' }));
      }
      const select = Object.assign(document.createElement('select'), { className: 'small' });
      select.append(...styleOptions());
      select.value = style;
      select.setAttribute('aria-label', `What Improve does on ${host}`);
      select.addEventListener('change', () => save(settings.withStyle(prefs, host, select.value)));
      const remove = Object.assign(document.createElement('button'), { type: 'button', textContent: '✕', title: 'Remove' });
      remove.setAttribute('aria-label', `Remove ${host}`);
      remove.addEventListener('click', async () => {
        await save(settings.withStyle(prefs, host, ''));
        renderStyles();
      });
      const li = document.createElement('li');
      li.append(name, select, remove);
      return li;
    }),
  );
}
for (const id of ['style', 'style-choice']) $(id).append(...styleOptions());
$('style-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const host = settings.normalizeHost($('style-site').value);
  $('style-error').hidden = Boolean(host);
  if (!host) {
    $('style-error').textContent = 'Enter a site address, such as example.com.';
    return;
  }
  await save(settings.withStyle(prefs, host, $('style-choice').value));
  $('style-site').value = '';
  renderStyles();
});
renderStyles();
// The popup can change these while this page is open.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'sync') return;
  const news = Object.entries(changes).filter(([key, { newValue }]) => JSON.stringify(newValue) !== JSON.stringify(prefs[key]));
  if (!news.length) return;
  for (const [key, { newValue }] of news) prefs[key] = newValue ?? settings.DEFAULTS[key];
  renderSites();
  renderStyles();
});

for (const id of ['engine', 'dialect', 'style']) {
  $(id).value = prefs[id];
  $(id).addEventListener('change', () => save({ [id]: $(id).value }));
}

async function renderAI() {
  const status = await chromeStatus();
  $('ai-state').textContent = {
    available: 'Ready. Free and private: your text stays on this computer.',
    downloadable: 'Free and private: your text stays on this computer. Chrome needs to download it once (a few GB).',
    downloading: 'Chrome is downloading it now.',
    unavailable: 'Not available on this computer. It needs a recent Chrome, 22 GB of free disk space, and either 16 GB of memory or a graphics card with more than 4 GB.',
  }[status];
  $('ai-setup').hidden = !['downloadable', 'downloading'].includes(status);
  $('ai-setup').textContent = status === 'downloading' ? 'Show progress' : 'Download';
}
$('ai-setup').addEventListener('click', async () => {
  $('ai-setup').disabled = true;
  $('ai-progress').hidden = false;
  $('ai-state').textContent = 'Downloading. You can keep using SayWrite.';
  try {
    const model = await chromeModel((loaded) => {
      $('ai-progress').value = loaded;
      $('ai-state').textContent = `Downloading: ${Math.round(loaded * 100)}%. You can keep using SayWrite.`;
    });
    model.destroy();
    await renderAI();
  } catch (error) {
    $('ai-state').textContent = `The download did not finish: ${error.message}`;
  }
  $('ai-setup').disabled = false;
  $('ai-progress').hidden = true;
});

$('geminiKey').value = local.geminiKey;
$('geminiModel').value = prefs.geminiModel;
$('gemini-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const key = $('geminiKey').value.trim();
  const model = $('geminiModel').value.trim() || settings.DEFAULTS.geminiModel;
  $('geminiModel').value = model;
  const state = $('gemini-state');
  state.className = '';
  await Promise.all([chrome.storage.local.set({ geminiKey: key }), save({ geminiModel: model })]);
  if (!key) return void (state.textContent = 'Key removed.');
  state.textContent = 'Testing…';
  try {
    for await (const _ of geminiRewrite({ key, model, text: 'this are a test', style: 'grammar' }));
    state.textContent = 'Saved. Gemini works.';
  } catch (error) {
    state.className = 'bad';
    state.textContent = error.message;
  }
});

renderSites();
renderWords();
renderAI();
renderLocalSpeech();
