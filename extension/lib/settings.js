// Settings shared by every part of the extension. Loaded both as a classic
// script (content scripts) and as a module (extension pages), so it exports
// through a global instead of using import/export.
(() => {
  const NS = (globalThis.SayWrite ??= {});
  if (NS.settings) return;

  const DEFAULTS = {
    mode: 'list', // 'list' = only the sites in `sites`; 'all' = everywhere except `blocked`
    sites: [],
    blocked: [],
    lang: '', // empty = follow the browser language
    spokenPunctuation: true,
    onDevice: false,
    grammar: true,
    dialect: 'auto',
    engine: 'auto', // auto | chrome | gemini | basic
    prepare: true, // let Chrome's own AI work ahead while the user types
    geminiModel: 'gemini-3.5-flash-lite',
  };

  const FULL_TAGS = { en: 'en-US', hi: 'hi-IN', es: 'es-ES', fr: 'fr-FR', de: 'de-DE', pt: 'pt-BR' };

  /** Turns "https://www.Example.com/page" or "example.com" into "example.com". */
  function normalizeHost(input) {
    const raw = String(input ?? '').trim().toLowerCase().replace(/^\*\./, '');
    if (!raw) return '';
    try {
      const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//.test(raw) ? raw : `https://${raw}`);
      if (!/^https?:$/.test(url.protocol)) return '';
      // Chrome turns "not a site" into "not%20a%20site" instead of refusing it.
      return /^([\w-]+(\.[\w-]+)*|\[[\da-f:.]+\])$/.test(url.hostname) ? url.hostname.replace(/^www\./, '') : '';
    } catch {
      return '';
    }
  }

  /** "google.com" covers "docs.google.com", but not "notgoogle.com". */
  const covers = (entry, host) => host === entry || host.endsWith(`.${entry}`);

  function isEnabled(settings, hostname) {
    const host = normalizeHost(hostname);
    if (!host) return false;
    if (settings.mode === 'all') return !settings.blocked.some((entry) => covers(entry, host));
    return settings.sites.some((entry) => covers(entry, host));
  }

  /** The change to save so that `hostname` ends up on or off. */
  function withSite(settings, hostname, on) {
    const host = normalizeHost(hostname);
    const key = settings.mode === 'all' ? 'blocked' : 'sites';
    const add = settings.mode === 'all' ? !on : on;
    const rest = settings[key].filter((entry) => !covers(entry, host));
    return { [key]: add ? [...rest, host].sort() : rest };
  }

  function speechLang(settings, browserLang = globalThis.navigator?.language) {
    const lang = settings.lang || browserLang || 'en-US';
    return FULL_TAGS[lang] ?? lang;
  }

  /** Harper's dialect numbers: 0 US, 1 UK, 2 Australia, 3 Canada, 4 India. */
  function dialect(settings, browserLang) {
    if (settings.dialect !== 'auto') return Number(settings.dialect);
    const region = speechLang(settings, browserLang).split('-')[1];
    return { GB: 1, AU: 2, NZ: 2, CA: 3, IN: 4 }[region] ?? 0;
  }

  const load = () => chrome.storage.sync.get(DEFAULTS);
  const save = (change) => chrome.storage.sync.set(change);

  NS.settings = { DEFAULTS, normalizeHost, isEnabled, withSite, speechLang, dialect, load, save };
})();
