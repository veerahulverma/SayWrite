// The only code that runs on every page. It checks the site list and, when the
// site is on, asks the background worker to load the rest.
(() => {
  const NS = globalThis.SayWrite;
  if (NS.gate) return NS.gate.check();

  const host = NS.settings.siteHost();
  let on = false;

  async function check() {
    if (!chrome.runtime?.id) return; // the extension was updated or removed
    const enabled = NS.settings.isEnabled(await NS.settings.load(), host);
    if (enabled === on) return;
    on = enabled;
    chrome.runtime.sendMessage({ type: 'badge', on }).catch(() => {});
    if (!on) NS.app?.stop();
    else if (NS.app) NS.app.start();
    else inject(3);
  }

  async function inject(tries) {
    const done = await chrome.runtime.sendMessage({ type: 'inject' }).catch(() => false);
    if (!done && on && !NS.app && tries > 1) setTimeout(() => inject(tries - 1), 500);
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'sync' && (changes.mode || changes.sites || changes.blocked)) check();
  });

  NS.gate = { check };
  check();
})();
