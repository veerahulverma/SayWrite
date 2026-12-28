import '../lib/settings.js';
import { fillLanguages } from '../lib/languages.js';

const { settings } = globalThis.SayWrite;
const $ = (id) => document.getElementById(id);

let prefs = await settings.load();
const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
const host = settings.normalizeHost(tab?.url ?? '');
// Chrome does not let any extension run on these pages.
const blocked = !host || /^(chromewebstore\.google\.com|chrome\.google\.com)$/.test(host);

function render() {
  const on = !blocked && settings.isEnabled(prefs, host);
  $('host').textContent = blocked ? 'This page' : host;
  $('state').textContent = blocked ? 'Extensions cannot run here' : on ? 'SayWrite is on' : 'SayWrite is off';
  $('site').checked = on;
  $('site').disabled = blocked;
  $('grammar').checked = prefs.grammar;
  $('style-field').hidden = !on;
  const usual = settings.styleFor({ ...prefs, ...settings.withStyle(prefs, host, '') }, host);
  $('style').replaceChildren(
    new Option(`Usual: ${settings.CHOICES[usual]}`, ''),
    ...Object.entries(settings.CHOICES).map(([id, label]) => new Option(label, id)),
  );
  $('style').value = prefs.siteStyles[host] ?? '';
}

async function save(change) {
  prefs = { ...prefs, ...change };
  render();
  await settings.save(change);
}

$('site').addEventListener('change', async (event) => {
  const on = event.target.checked;
  await save(settings.withSite(prefs, host, on));
  // Tabs opened before SayWrite was installed do not have the gate yet.
  if (on) {
    await chrome.scripting
      .executeScript({ target: { tabId: tab.id, allFrames: true }, files: ['lib/settings.js', 'content/gate.js'] })
      .catch((error) => ($('state').textContent = `Could not start here: ${error.message}`));
  }
});
$('style').addEventListener('change', (event) => save(settings.withStyle(prefs, host, event.target.value)));
$('grammar').addEventListener('change', (event) => save({ grammar: event.target.checked }));
$('lang').addEventListener('change', (event) => save({ lang: event.target.value }));
for (const id of ['settings', 'allow']) {
  $(id).addEventListener('click', async () => {
    await chrome.runtime.openOptionsPage();
    window.close();
  });
}

fillLanguages($('lang'), settings, prefs);
render();
$('mic').hidden = (await navigator.permissions.query({ name: 'microphone' })).state === 'granted';
const dictate = (await chrome.commands.getAll()).find((command) => command.name === 'dictate');
$('keys').textContent = dictate?.shortcut ? `Voice typing: ${dictate.shortcut}` : '';
