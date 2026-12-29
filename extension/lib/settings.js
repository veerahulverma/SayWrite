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
    style: 'improve', // what the Improve button does: 'ask' opens a pop-up, the rest replace the text at once
    siteStyles: {}, // the same for one site: { 'example.com': 'formal' }
    prepare: true, // let Chrome's own AI work ahead while the user types
    geminiModel: 'gemini-3.5-flash-lite',
  };

  const STYLES = {
    improve: 'Improve', grammar: 'Fix grammar', shorter: 'Shorter', formal: 'Formal', friendly: 'Friendly',
  };
  const CHOICES = { ...STYLES, ask: 'Open a pop-up with choices' };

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

  /** The site in the address bar. Frames follow it, whatever their own address is. */
  function siteHost() {
    const parents = location.ancestorOrigins;
    try {
      return new URL(parents.length ? parents[parents.length - 1] : location.origin).hostname;
    } catch {
      return '';
    }
  }

  /** What Improve does on a site. "mail.google.com" goes before "google.com". */
  function styleFor(settings, hostname) {
    const host = normalizeHost(hostname);
    const entry = Object.keys(settings.siteStyles)
      .filter((site) => covers(site, host) && Object.hasOwn(CHOICES, settings.siteStyles[site]))
      .sort((a, b) => b.length - a.length)[0];
    const style = entry ? settings.siteStyles[entry] : settings.style;
    return Object.hasOwn(CHOICES, style) ? style : DEFAULTS.style;
  }

  /** The change to save so that `hostname` gets its own style, or none. */
  function withStyle(settings, hostname, style) {
    const { [normalizeHost(hostname)]: _, ...rest } = settings.siteStyles;
    const all = style ? { ...rest, [normalizeHost(hostname)]: style } : rest;
    return { siteStyles: Object.fromEntries(Object.entries(all).sort(([a], [b]) => (a < b ? -1 : 1))) };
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

  NS.settings = {
    DEFAULTS, STYLES, CHOICES, normalizeHost, siteHost, isEnabled, withSite, styleFor, withStyle, speechLang, dialect, load, save,
  };
})();
