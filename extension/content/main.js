// Connects the text boxes on a page with the engines in the hidden page.
(() => {
  const NS = globalThis.SayWrite;
  if (NS.app) return NS.app.start();

  const CHECK_DELAY = 300; // after the last key press
  const PREPARE_DELAY = 500; // after the last key press
  const TYPING_MS = 1000; // do not mark a word that is still being typed
  const LATE_MS = 3000; // after this, the user may be busy with something else
  const FORMATTED = 'a, b, strong, i, em, u, s, code, mark, sub, sup, font, img, span[style], [contenteditable="false"]';
  const DONE = { improve: 'Improved', grammar: 'Grammar fixed', shorter: 'Made shorter', formal: 'Made formal', friendly: 'Made friendly' };
  const DONE_MS = 2500; // how long the button shows that the text was replaced
  const POLL_MS = 400;
  const MAX_CHECK = 30_000;
  const MAX_PILLS = 80;
  const { editor: editors, changes, spoken, settings } = NS;

  let session = null; // everything that exists while the site is on

  function start() {
    if (session) return;
    session = createSession();
  }

  function stop() {
    session?.end();
    session = null;
  }

  function createSession() {
    const ui = new NS.UI();
    const cleanup = new AbortController();
    const fields = new Map(); // element -> field
    const site = settings.siteHost();
    const ignored = new Set();
    let prefs = settings.DEFAULTS;
    let active = null; // the text box used last
    let issues = [];
    let knownText = '';
    let typedAt = 0;
    let checkTimer = 0;
    let checkId = 0;
    let sent = null;
    let checked = false;
    let english = true;
    let fixing = false;
    let morePasses = 0; // times "Fix all" may still repeat itself
    let dictation = null;
    let spokenField = null;
    let lastSpoken = '';
    let typing = Promise.resolve();
    let bubbleTimer = 0;
    let job = null; // the open Improve request
    let replaced = null; // what Improve replaced last without asking
    let toldBasic = false;
    let afterSpeech = null; // what to do when the last spoken words are typed
    let prepareTimer = 0;
    let prepared = ''; // the text sent ahead, or one that needs no improving
    let marked = []; // issues with their rectangles on screen

    const on = (target, type, handler, options = {}) =>
      target.addEventListener(type, handler, { ...options, signal: cleanup.signal });

    // ------------------------------------------------ link to the engines

    let port = null;
    let connecting = null;

    function connect() {
      if (port) return Promise.resolve(port);
      connecting ??= (async () => {
        await chrome.runtime.sendMessage({ type: 'offscreen' });
        const link = chrome.runtime.connect({ name: 'saywrite' });
        link.onMessage.addListener(receive);
        link.onDisconnect.addListener(() => {
          void chrome.runtime.lastError;
          if (port === link) port = null;
          if (dictation) endDictation();
          if (job && !job.done) failImprove('SayWrite was restarted. Please try again.');
        });
        port = link;
        return link;
      })().finally(() => (connecting = null));
      return connecting;
    }

    async function post(message) {
      if (!chrome.runtime?.id) return stop(); // the extension was updated
      try {
        (await connect()).postMessage(message);
      } catch (error) {
        port = null;
        console.debug('SayWrite: could not reach the extension', error);
      }
    }

    function receive(message) {
      if (message.type === 'lint') receiveIssues(message);
      else if (message.type === 'speech') receiveSpeech(message);
      else if (message.type === 'improve') receiveImprove(message);
    }

    // ------------------------------------------------- finding text boxes

    function track(el) {
      let field = fields.get(el);
      if (field) return field;
      field = { el, editor: editors.open(el), pill: null, clips: null, clipsAt: 0, covered: false };
      fields.set(el, field);
      return field;
    }

    function forget(field) {
      fields.delete(field.el);
      field.pill?.remove();
      if (dictation?.field === field) stopDictation();
      if (active !== field) return;
      active = null;
      issues = [];
      marked = [];
      ui.drawMarks(null, []);
      closePanel();
    }

    function scan() {
      for (const el of editors.findFields()) track(el);
      for (const field of [...fields.values()]) {
        if (!field.el.isConnected || editors.fieldFor(field.el) !== field.el) forget(field);
      }
      layout(true);
    }

    let scanTimer = 0;
    const scanSoon = () => {
      scanTimer ||= setTimeout(() => {
        scanTimer = 0;
        scan();
      }, 250);
    };

    /** The part of a text box that can be seen, or null. */
    function visibleBox(field, now) {
      const { el } = field;
      const rect = el.getBoundingClientRect();
      if (rect.width < 40 || rect.height < 14) return null;
      if (!field.clips || now - field.clipsAt > 2000) {
        field.clipsAt = now;
        field.shown = el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
        field.clips = [];
        for (let node = parentOf(el); node && node !== document.body && node !== document.documentElement; node = parentOf(node)) {
          const { overflowX, overflowY, position } = getComputedStyle(node);
          if (overflowX !== 'visible' || overflowY !== 'visible') field.clips.push(node);
          if (position === 'fixed') break;
        }
      }
      if (!field.shown) return null;
      let left = Math.max(0, rect.left);
      let top = Math.max(0, rect.top);
      let right = Math.min(document.documentElement.clientWidth || innerWidth, rect.right);
      let bottom = Math.min(innerHeight, rect.bottom);
      for (const node of field.clips) {
        const clip = node.getBoundingClientRect();
        left = Math.max(left, clip.left);
        top = Math.max(top, clip.top);
        right = Math.min(right, clip.right);
        bottom = Math.min(bottom, clip.bottom);
      }
      return right - left < 24 || bottom - top < 12 ? null : new DOMRect(left, top, right - left, bottom - top);
    }

    const parentOf = (node) => node.parentElement ?? node.getRootNode().host ?? null;

    /** True when something else, such as a dialog, is on top of the text box. */
    function isCovered(field, box) {
      const root = field.el.getRootNode();
      let near = field.el;
      for (let i = 0; i < 3 && near.parentElement && near.parentElement !== document.body; i++) near = near.parentElement;
      const points = [[0.5, 0.5], [0.15, 0.5]];
      return points.every(([x, y]) => {
        const stack = root.elementsFromPoint(box.left + box.width * x, box.top + box.height * y);
        const top = stack.find((el) => el !== ui.host);
        return top && !near.contains(top) && !top.contains(field.el);
      });
    }

    function layout(thorough = false) {
      if (document.hidden) return;
      const now = performance.now();
      ui.attach(active?.el);
      let shown = 0;
      for (const field of fields.values()) {
        const box = visibleBox(field, now);
        if (box && thorough) field.covered = isCovered(field, box);
        field.box = box && !field.covered && shown < MAX_PILLS ? box : null;
        if (!field.box) {
          field.pill?.remove();
          field.pill = null;
          continue;
        }
        shown++;
        field.pill ??= createPill(field);
        updatePill(field);
        placePill(field);
      }
      drawMarks();
      if (dictation && ui.bubble) ui.float(ui.bubble, boxOf(dictation.field), true);
    }

    let frame = 0;
    const layoutSoon = () => {
      frame ||= requestAnimationFrame(() => {
        frame = 0;
        layout();
      });
    };

    function createPill(field) {
      return ui.createPill({
        onMic: () => toggleDictation(field),
        onIssues: () => {
          activate(field);
          openIssues();
        },
        onImprove: () => {
          activate(field);
          pressImprove();
        },
        onNearImprove: () => (prefs.prepare ? prepareSoon(0) : post({ type: 'warm-ai' })),
      });
    }

    const isFocused = (field) => {
      const el = editors.focused(field.el);
      return document.hasFocus() && (el === field.el || field.el.contains(el));
    };

    function updatePill(field) {
      const listening = dictation?.field === field;
      const isActive = field === active && (listening || isFocused(field) || Boolean(ui.panel));
      const hasGrammar = field === active && checked && prefs.grammar;
      ui.setPill(field.pill, {
        active: isActive,
        listening,
        count: hasGrammar ? issues.length : null,
        choice: choice(),
        working: Boolean(job?.direct && job.field === field),
        done: replaced?.field === field && performance.now() < replaced.shownUntil ? replaced.label : '',
      });
    }

    function placePill(field) {
      const { box, pill, el } = field;
      const { width, height } = pill.getBoundingClientRect();
      const scrollbar = el.isContentEditable ? 0 : Math.max(0, el.offsetWidth - el.clientWidth - 2 * el.clientLeft);
      let left = box.right - width - 4 - scrollbar;
      let top = box.height > 48 ? box.bottom - height - 4 : box.top + (box.height - height) / 2;
      // In a small box the open toolbar would hide the text, so hang it below.
      if (width > 40 && box.height <= 48 && box.width < 280) {
        left = box.right - width;
        top = box.bottom + 3 + height > innerHeight ? box.top - height - 3 : box.bottom + 3;
      }
      ui.move(pill, Math.max(0, left), top);
    }

    // ----------------------------------------------------------- activity

    function activate(field) {
      if (active === field) return;
      closePanel();
      active = field;
      issues = [];
      checked = false;
      knownText = '';
      if (dictation) dictation.field = spokenField = field; // typing follows the cursor
      ui.attach(field.el);
      ui.matchPage(field.el);
      noticeText();
      scheduleCheck(0);
      prepareSoon();
      layoutSoon();
    }

    /** Text that belongs to the user: not the quoted thread below an email. */
    const ownText = (field) => {
      const { text } = field.editor;
      return text.slice(0, field.editor.ownLength?.(text) ?? text.length);
    };

    function noticeText() {
      if (!active) return false;
      const text = ownText(active);
      if (text === knownText) return false;
      issues = changes.shift(issues, knownText, text);
      knownText = text;
      return true;
    }

    function onInput(event) {
      const field = fields.get(editors.fieldFor(event.composedPath()[0]));
      if (!field) return;
      if (field !== active) activate(field);
      typedAt = performance.now();
      if (!fixing) {
        morePasses = 0; // the user went on typing
        if (job?.direct) {
          cancelImprove();
          say('Not replaced, because you went on typing.', { quiet: true, forMs: 4000 });
        }
      }
      noticeText();
      if (ui.panel?.kind === 'issue' || ui.panel?.kind === 'issues') closePanel();
      scheduleCheck();
      prepareSoon();
      layoutSoon();
    }

    // ------------------------------------------------------------ grammar

    const grammarOn = () => prefs.grammar && active && editors.wantsGrammar(active.el);

    function scheduleCheck(delay = CHECK_DELAY) {
      clearTimeout(checkTimer);
      checkTimer = setTimeout(check, delay);
    }

    function check() {
      if (!grammarOn()) {
        issues = [];
        checked = false;
        return layoutSoon();
      }
      const text = knownText.slice(0, MAX_CHECK);
      if (!text.trim()) {
        issues = [];
        checked = false;
        return layoutSoon();
      }
      sent = { id: ++checkId, field: active, text };
      post({ type: 'lint', id: sent.id, text });
    }

    const ignoreKey = (issue) => `${issue.kind}:${issue.problem.toLowerCase()}`;

    function receiveIssues(message) {
      if (message.id !== sent?.id || sent.field !== active) return;
      noticeText();
      english = message.english;
      checked = true;
      issues = changes.shift(message.issues, sent.text, knownText.slice(0, MAX_CHECK)).filter((issue) => !ignored.has(ignoreKey(issue)));
      // One fix can reveal another: "teh" becomes "Teh" and then "The".
      if (morePasses > 0 && issues.some(changes.isSafe)) {
        morePasses--;
        return void fixOnce();
      }
      morePasses = 0;
      layoutSoon();
      // Mark the last word too, once typing has stopped.
      setTimeout(layoutSoon, TYPING_MS);
    }

    function drawMarks() {
      marked = [];
      if (!active?.box || !issues.length) return ui.drawMarks(null, []);
      let visible = issues;
      if (performance.now() - typedAt < TYPING_MS && isFocused(active)) {
        const { end } = active.editor.selection();
        visible = issues.filter((issue) => issue.end !== end);
      }
      visible = visible.slice(0, 200);
      const rects = active.editor.rects(visible.map(({ start, end }) => [start, end]), ui.stage);
      marked = visible.map((issue, i) => ({ issue, rects: rects[i], style: !isMistake(issue) }));
      ui.drawMarks(active.box, marked);
    }

    const isMistake = ({ kind }) => !['Enhancement', 'Readability', 'Redundancy', 'Style', 'WordChoice', 'Regionalism'].includes(kind);

    function openIssueAtCursor(event) {
      if (!active || !issues.length || fields.get(editors.fieldFor(event.composedPath()[0])) !== active) return;
      const { clientX: x, clientY: y } = event;
      const hit = marked.find(({ rects }) => rects.some((r) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom + 2));
      if (hit) openIssue(hit.issue, hit.rects[0]);
    }

    function openIssue(issue, anchor) {
      ui.showIssue(anchor, issue, {
        onClose: closePanel,
        onFix: async (fix) => {
          closePanel();
          await applyFix(issue, fix);
        },
        onIgnore: () => {
          ignored.add(ignoreKey(issue));
          dropIgnored();
        },
        onLearn: () => {
          ignored.add(ignoreKey(issue));
          chrome.runtime.sendMessage({ type: 'add-word', word: issue.problem });
          dropIgnored();
        },
      });
    }

    function dropIgnored() {
      closePanel();
      issues = issues.filter((issue) => !ignored.has(ignoreKey(issue)));
      layoutSoon();
    }

    async function applyFix(issue, fix) {
      const field = active;
      noticeText();
      const current = issues.find((other) => other.start === issue.start && other.problem === issue.problem);
      if (!field || !current || knownText.slice(current.start, current.end) !== current.problem) return;
      await field.editor.replace(current.start, current.end, fix);
      if (noticeText()) scheduleCheck(0);
    }

    function openIssues() {
      if (!active) return;
      ui.showIssues(boxOf(active), issues, {
        note: english ? '' : 'This does not look like English. Spelling and grammar checks work in English only.',
        onClose: closePanel,
        onPick: (issue) => {
          closePanel();
          const mark = marked.find((item) => item.issue === issue);
          openIssue(issue, mark?.rects[0] ?? active.pill.getBoundingClientRect());
        },
        onFixAll: fixAll,
      });
      layoutSoon();
    }

    function fixAll() {
      closePanel();
      morePasses = 2;
      return fixOnce();
    }

    async function fixOnce() {
      const field = active;
      if (!field) return;
      noticeText();
      const text = knownText;
      const fixable = issues.filter(changes.isSafe);
      fixing = true;
      if (field.el.isContentEditable) {
        // One at a time, so bold text, links and mentions stay as they are.
        let limit = Infinity;
        for (const issue of [...fixable].sort((a, b) => b.start - a.start)) {
          if (issue.end > limit) continue;
          await field.editor.replace(issue.start, issue.end, issue.fixes[0]);
          limit = issue.start;
        }
      } else {
        const fixed = changes.fixAll(text, fixable);
        const { start, removed, added } = changes.diff(text, fixed);
        await field.editor.replace(start, start + removed, fixed.slice(start, start + added));
      }
      fixing = false;
      noticeText();
      scheduleCheck(0);
    }

    // ------------------------------------------------------- voice typing

    /** Panels and captions go next to this, so they do not cover the text. */
    const boxOf = (field) => field.box ?? field.el.getBoundingClientRect();

    function toggleDictation(field) {
      if (dictation) {
        const same = dictation.field === field;
        stopDictation();
        if (same) return;
      }
      activate(field);
      dictation = { field, lang: settings.speechLang(prefs) };
      spokenField = field;
      lastSpoken = '';
      if (!isFocused(field)) {
        const { start, end } = field.editor.selection();
        field.el.focus({ preventScroll: true });
        if (!field.el.isContentEditable && field.el.selectionStart !== null) field.el.setSelectionRange(start, end);
      }
      layout();
      say('Starting…', { quiet: true });
      post({ type: 'speech-start', lang: dictation.lang, onDevice: prefs.onDevice });
    }

    function stopDictation() {
      if (!dictation) return;
      post({ type: 'speech-stop' });
      endDictation();
    }

    function endDictation() {
      dictation = null;
      ui.hideBubble();
      layoutSoon();
    }

    function say(text, options = {}) {
      clearTimeout(bubbleTimer);
      const field = dictation?.field ?? active;
      if (!field) return;
      ui.showBubble(boxOf(field), { text, ...options });
      if (options.forMs) bubbleTimer = setTimeout(() => ui.hideBubble(), options.forMs);
    }

    function receiveSpeech({ event, text, error, reason }) {
      if (event === 'final') return typeSpoken(text);
      if (event === 'end') {
        endDictation();
        afterSpeech?.();
        if (reason === 'silence') say('Voice typing stopped because it was quiet.', { quiet: true, forMs: 5000 });
        return;
      }
      if (event === 'error') {
        endDictation();
        afterSpeech = null;
        return explain(error);
      }
      if (!dictation) return;
      if (event === 'listening') say('Listening…', { quiet: true });
      if (event === 'interim') say(text.trim() ? text.trim().slice(-160) : 'Listening…', { quiet: !text.trim() });
    }

    function explain(error) {
      const openOptions = () => {
        chrome.runtime.sendMessage({ type: 'open-options' });
        ui.hideBubble();
      };
      const settingsButton = (action) => ({ action, onAction: openOptions, onClose: () => ui.hideBubble() });
      const messages = {
        'not-allowed': ['SayWrite needs your permission to use the microphone.', settingsButton('Allow microphone')],
        'service-not-allowed': ['Chrome’s speech service is turned off on this computer.', { forMs: 8000 }],
        'audio-capture': ['No microphone was found. Connect one and try again.', { forMs: 8000 }],
        network: ['Could not reach the speech service. Check your internet connection.', { forMs: 8000 }],
        'language-not-supported': ['This voice typing language is not supported.', settingsButton('Change language')],
        'not-installed': ['On-device speech is not installed for this language.', settingsButton('Open settings')],
      };
      const [text, options] = messages[error] ?? [`Voice typing stopped (${error}).`, { forMs: 8000 }];
      say(text, options);
    }

    function typeSpoken(raw) {
      const lang = dictation?.lang ?? settings.speechLang(prefs);
      typing = typing
        .then(async () => {
          const field = spokenField;
          if (!field?.el.isConnected) return;
          const { editor } = field;
          const { text } = editor;
          const { start, end } = editor.selection();
          const before = text.slice(0, start);
          const result = spoken.format(raw, {
            before,
            after: text.slice(end),
            lang,
            punctuation: prefs.spokenPunctuation,
            sentences: editor.sentences,
            multiline: editor.multiline,
          });
          if (result.command === 'stop') return stopDictation();
          if (result.command === 'undo') {
            if (lastSpoken && before.endsWith(lastSpoken)) await editor.replace(start - lastSpoken.length, start, '');
            lastSpoken = '';
            return;
          }
          if (!result.text) return;
          await editor.replace(start, end, result.text);
          lastSpoken = result.text;
        })
        .catch((error) => console.error('SayWrite: could not type the text', error));
    }

    // ------------------------------------------------------------ improve

    const choice = () => settings.styleFor(prefs, site);
    const firstStyle = () => (choice() === 'ask' ? 'improve' : choice());

    function pressImprove() {
      if (choice() === 'ask') return improve(firstStyle());
      if (!dictation) return improveInPlace(firstStyle());
      // Let the last spoken words arrive first.
      const field = active;
      const next = () => {
        if (afterSpeech !== next) return;
        afterSpeech = null;
        typing.then(() => field === active && improveInPlace(firstStyle()));
      };
      afterSpeech = next;
      setTimeout(next, 2000);
      stopDictation();
    }

    /** What Improve works on: the selected text, or else all of it. */
    function improvable(field) {
      const text = ownText(field);
      const { start, end } = field.editor.selection();
      const selected = text.slice(start, end);
      return selected.trim().length > 1 ? { from: start, source: selected } : { from: 0, source: text };
    }

    /** Tells the AI on this computer what it will probably be asked to improve. */
    function prepareSoon(delay = PREPARE_DELAY) {
      clearTimeout(prepareTimer);
      if (!prefs.prepare) return;
      prepareTimer = setTimeout(() => {
        if (!active?.el.isConnected || job || document.hidden || !editors.wantsGrammar(active.el)) return;
        const { source } = improvable(active);
        if (source === prepared) return;
        prepared = source;
        post({ type: 'prepare', text: source, style: firstStyle() });
      }, delay);
    }

    /**
     * Puts `next` where `old` is, and returns what is there then: some boxes
     * change it, for example to keep it on one line. Null = `old` is gone.
     */
    async function swap(field, from, old, next) {
      const now = field.editor.text;
      const at = now.startsWith(old, from) ? from : now.indexOf(old);
      if (at < 0 || !field.el.isConnected) return null;
      const formatted = field.el.isContentEditable && field.el.querySelector(FORMATTED);
      const parts = formatted ? changes.pieces(old, next) : [{ start: 0, end: old.length, text: next }];
      fixing = true;
      try {
        for (const { start, end, text } of parts.reverse()) await field.editor.replace(at + start, at + end, text);
      } finally {
        fixing = false;
      }
      if (field === active && noticeText()) scheduleCheck(0);
      const { text } = field.editor;
      return text.slice(at, text.length - (now.length - at - old.length));
    }

    /** Replaces the text without showing it first. The user chose this in settings. */
    function improveInPlace(style) {
      const field = active;
      if (!field || (job?.direct && job.field === field)) return;
      const { from, source } = improvable(field);
      if (!source.trim()) return say('Write something first, then improve it.', { quiet: true, forMs: 4000 });
      closePanel();
      ui.hideBubble();
      clearTimeout(prepareTimer);
      replaced = null;
      job = {
        id: crypto.randomUUID(), direct: true, field, from, source, style,
        now: source, all: field.editor.text, startedAt: performance.now(), steps: Promise.resolve(),
      };
      post({ type: 'improve', id: job.id, text: source, style, direct: true });
      layoutSoon();
    }

    async function putInPlace(mine, { text, engine, done, warning }) {
      if (job !== mine) return;
      const { field, from, source, style } = mine;
      const late = performance.now() - mine.startedAt > LATE_MS;
      const cursor = editors.focused(field.el);
      if (field.editor.text !== mine.all || (late && cursor !== field.el && !field.el.contains(cursor))) {
        // Sent, cleared or changed by the page, or the user is somewhere else.
        cancelImprove();
        return layoutSoon();
      }
      if (text !== mine.now) mine.now = (await swap(field, from, mine.now, text)) ?? mine.now;
      if (job !== mine) return;
      mine.all = field.editor.text;
      if (!done) return; // a quick fix, until the AI has started

      job = null;
      clearTimeout(prepareTimer);
      if (field === active) prepared = improvable(field).source; // no need to improve it again
      const label = mine.now === source ? 'Nothing to change' : DONE[style];
      replaced = { field, from, source, now: mine.now, all: mine.all, label, shownUntil: performance.now() + DONE_MS };
      ui.announce(label);
      layoutSoon();
      // The button shows that it worked. Only a problem needs words.
      if (warning) say(warning, { forMs: 6000 });
      else if (engine === 'basic' && prefs.engine !== 'basic' && !toldBasic) {
        toldBasic = true;
        say('Only basic fixes, because no AI is set up.', {
          quiet: true,
          forMs: 8000,
          action: 'Set up AI',
          onAction: () => {
            chrome.runtime.sendMessage({ type: 'open-options' });
            ui.hideBubble();
          },
        });
      }
    }

    /**
     * Undo right after Improve brings back exactly the text from before the
     * click. The page's own undo may do it word by word, or take typing along.
     */
    function takeBack() {
      const last = replaced;
      if (!last || last.now === last.source || last.field !== active || !isFocused(active)) return false;
      if (active.editor.text !== last.all) return false;
      replaced = null;
      ui.hideBubble();
      swap(last.field, last.from, last.now, last.source).then(() => clearTimeout(prepareTimer), console.error);
      return true;
    }

    function improve(style) {
      const field = active;
      if (!field) return;
      if (!job || job.field !== field || ui.panel?.kind !== 'improve') {
        const { from, source } = improvable(field);
        if (!source.trim()) return say('Write something first, then improve it.', { quiet: true, forMs: 4000 });
        cancelImprove();
        job = { field, from, source };
        ui.showImprove(boxOf(field), {
          onStyle: improve,
          onReplace: replaceWithImproved,
          onCopy: copyImproved,
          onSettings: () => chrome.runtime.sendMessage({ type: 'open-options' }),
          onClose: closePanel,
        });
      } else if (!job.done) {
        post({ type: 'cancel', id: job.id });
      }
      clearTimeout(prepareTimer);
      // Start from what is there, and write the new version over it.
      Object.assign(job, { id: crypto.randomUUID(), style, text: '', engine: '', done: false, draft: job.source.trim() });
      ui.updateImprove({ style, busy: true, draft: job.draft });
      post({ type: 'improve', id: job.id, text: job.source, style });
      layoutSoon();
    }

    function receiveImprove({ id, text = '', draft, engine = '', done, error, warning, waiting }) {
      if (id !== job?.id) return;
      if (error) return failImprove(error);
      if (job.direct) {
        const mine = job;
        if (done || waiting) mine.steps = mine.steps.then(() => putInPlace(mine, { text, engine, done, warning })).catch(console.error);
        return;
      }
      if (draft || waiting) job.draft = draft || text;
      Object.assign(job, { text, engine, done: Boolean(done) });
      ui.updateImprove({ style: job.style, text: text.trim(), draft: job.draft, engine, busy: !done && !waiting, waiting, warning });
    }

    function failImprove(error) {
      if (job.direct) {
        job = null;
        layoutSoon();
        return say(error, { forMs: 6000 });
      }
      job.done = true;
      ui.updateImprove({ style: job.style, busy: false, error });
    }

    function cancelImprove() {
      if (job) post({ type: 'cancel', id: job.id });
      if (job?.direct) ui.hideBubble();
      job = null;
      prepared = '';
    }

    async function replaceWithImproved() {
      const { field, from, source, text, style, engine } = job;
      if (!field.el.isConnected || !field.editor.text.includes(source)) {
        return ui.updateImprove({ style, text: text.trim(), engine, busy: false, warning: 'The text has changed since. Copy this version, or improve again.' });
      }
      closePanel();
      await swap(field, from, source, text);
      clearTimeout(prepareTimer);
      if (field === active) prepared = improvable(field).source; // it was improved just now
    }

    async function copyImproved() {
      const { text, style, engine } = job;
      let message = 'Copied';
      try {
        await navigator.clipboard.writeText(text.trim());
      } catch {
        message = 'This site blocks copying. Select the text above and copy it.';
      }
      ui.updateImprove({ style, text: text.trim(), engine, busy: false, message });
    }

    function closePanel() {
      cancelImprove();
      if (!ui.panel) return;
      ui.closePanel();
      prepareSoon(); // the text may have changed while the panel was open
      layoutSoon();
    }

    // ------------------------------------------------------------- events

    on(document, 'focusin', (event) => {
      const el = editors.fieldFor(event.composedPath()[0]);
      if (el) activate(track(el));
      layoutSoon();
    }, { capture: true });
    on(document, 'selectionchange', () => active && prepareSoon(), { capture: true });
    on(document, 'focusout', () => setTimeout(layoutSoon), { capture: true });
    on(document, 'input', onInput, { capture: true });
    on(document, 'click', openIssueAtCursor, { capture: true });
    on(document, 'pointerdown', (event) => {
      if (event.composedPath().includes(ui.host)) return;
      if (ui.panel && ui.panel.kind !== 'improve') closePanel();
      if (!dictation) ui.hideBubble();
    }, { capture: true });
    on(window, 'keydown', (event) => {
      if (!event.isTrusted) return;
      const undo = (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key?.toLowerCase() === 'z';
      if (undo ? !takeBack() : event.key !== 'Escape' || (!ui.panel && !dictation && !job?.direct)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (undo) return;
      if (ui.panel) closePanel();
      else if (job?.direct) {
        cancelImprove();
        ui.hideBubble();
        layoutSoon();
      } else stopDictation();
    }, { capture: true });
    on(window, 'scroll', layoutSoon, { capture: true, passive: true });
    on(window, 'resize', layoutSoon, { passive: true });
    on(document, 'visibilitychange', layoutSoon);

    const observer = new MutationObserver((records) => {
      if (records.some((record) => record.target !== ui.host && !ui.host.contains(record.target))) scanSoon();
    });
    observer.observe(document, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['contenteditable', 'disabled', 'readonly', 'type'],
    });

    // Pages move things around and clear boxes without telling anyone.
    const poll = setInterval(() => {
      if (!chrome.runtime?.id) return stop();
      if (document.hidden) return;
      if (active && knownText.length < 20_000 && noticeText()) scheduleCheck();
      layout(true);
    }, POLL_MS);

    async function loadPrefs() {
      prefs = await settings.load();
      if (cleanup.signal.aborted) return;
      scheduleCheck(0);
      layoutSoon();
      prepared = ''; // the button may do something else now
      prepareSoon();
      // On a site the user picked for writing, start the AI before the first click.
      if (prefs.prepare && prefs.mode === 'list' && !document.hidden && [...fields.keys()].some(editors.wantsGrammar)) post({ type: 'warm-ai' });
    }
    const onStorage = (_, area) => area === 'sync' && loadPrefs();
    chrome.storage.onChanged.addListener(onStorage);

    const onCommand = (message) => {
      if (message?.type !== 'command') return;
      const el = editors.fieldFor(editors.focused());
      if (!el || !document.hasFocus()) return;
      const field = track(el);
      activate(field);
      layout();
      if (message.name === 'dictate') toggleDictation(field);
      else if (message.name === 'fix') fixAll();
      else if (message.name === 'improve') pressImprove();
    };
    chrome.runtime.onMessage.addListener(onCommand);

    function end() {
      cleanup.abort();
      observer.disconnect();
      clearInterval(poll);
      for (const timer of [scanTimer, checkTimer, prepareTimer, bubbleTimer]) clearTimeout(timer);
      cancelAnimationFrame(frame);
      try {
        port?.disconnect(); // also stops the microphone
        chrome.storage.onChanged.removeListener(onStorage);
        chrome.runtime.onMessage.removeListener(onCommand);
      } catch {
        // The extension itself is gone.
      }
      ui.destroy();
    }

    ui.attach();
    ui.matchPage(document.body);
    scan();
    const focusedField = editors.fieldFor(editors.focused());
    loadPrefs().then(() => focusedField && !active && activate(track(focusedField)));

    return { end };
  }

  NS.app = { start, stop };
  start();
})();
