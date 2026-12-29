// Everything SayWrite draws on a page. It lives in one shadow root, so page
// styles cannot break it and it cannot break the page. No page HTML is changed.
(() => {
  const NS = globalThis.SayWrite;
  if (NS.UI) return;

  const ICONS = {
    mic: 'M12 15a3.5 3.5 0 0 0 3.5-3.5v-5a3.5 3.5 0 0 0-7 0v5A3.5 3.5 0 0 0 12 15Zm6.5-3.5a6.5 6.5 0 0 1-13 0M12 18v3.5',
    improve: 'M4 20 14.5 9.5M13 4.5v3M18.5 10h3M17 3.5l.01 0M20.5 6.5l.01 0M16.5 7.5l1.5-1.5M12.5 7.5 16.5 11.5',
    check: 'm5 12.5 4.5 4.5L19 7.5',
    stop: 'M8 8h8v8H8z',
    close: 'm7 7 10 10M17 7 7 17',
  };

  const CSS = `
    :host { all: initial; }
    * { box-sizing: border-box; margin: 0; }
    .root {
      --bg: #ffffff; --fg: #17211d; --muted: #5a6660; --line: #d6ddd9; --soft: #eef3f0;
      --accent: #0b6e4f; --on-accent: #ffffff; --rec: #cf3423; --warn: #8a4b00;
      --shadow: 0 1px 2px rgb(0 0 0 / .16), 0 6px 20px rgb(0 0 0 / .14);
      font: 13px/1.45 system-ui, "Segoe UI", sans-serif; color: var(--fg); text-align: left; direction: ltr;
    }
    .root[data-dark] {
      --bg: #1d2421; --fg: #e8efeb; --muted: #a3b0a9; --line: #3a4540; --soft: #29322e;
      --accent: #5cc9a0; --on-accent: #0d1a15; --rec: #ff7566; --warn: #ffbe73;
      --shadow: 0 1px 2px rgb(0 0 0 / .5), 0 6px 20px rgb(0 0 0 / .45);
    }
    button { font: inherit; color: inherit; border: 0; background: none; padding: 0; cursor: pointer; }
    button:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
    svg { width: 16px; height: 16px; display: block; fill: none; stroke: currentColor; stroke-width: 1.9;
      stroke-linecap: round; stroke-linejoin: round; pointer-events: none; }

    .pill { position: absolute; width: max-content; display: flex; gap: 1px; pointer-events: auto; background: var(--bg);
      border: 1px solid var(--line); border-radius: 13px; padding: 1px; opacity: .72; }
    .pill:hover, .pill[data-active] { opacity: 1; }
    .pill button { width: 22px; height: 22px; border-radius: 11px; display: grid; place-items: center; color: var(--muted); }
    .pill button:hover { background: var(--soft); color: var(--fg); }
    .pill:not([data-active]) :is(.improve, .issues[data-count="0"]) { display: none; }
    .pill .issues { width: auto; min-width: 22px; padding: 0 5px; font-size: 12px; font-weight: 600; font-variant-numeric: tabular-nums; }
    .pill .issues:not([data-count="0"]) { color: var(--rec); }
    .pill .issues[data-count="0"] { color: var(--accent); }
    .pill .issues[hidden] { display: none; }
    .pill[data-listening] .mic { background: var(--rec); color: var(--bg); animation: pulse 1.6s ease-in-out infinite; }
    @keyframes pulse { 50% { box-shadow: 0 0 0 4px color-mix(in srgb, var(--rec) 28%, transparent); } }
    .pill[data-working] .improve { color: var(--on-accent); background: var(--accent); animation: work .9s ease-in-out infinite; }
    @keyframes work { 50% { opacity: .45; } }
    .pill[data-done] .improve { color: var(--on-accent); background: var(--accent); }
    @media (prefers-reduced-motion: reduce) { .pill :is(.mic, .improve) { animation: none !important; } }

    .marks { position: absolute; overflow: hidden; pointer-events: none; }
    .marks i { position: absolute; height: 2px; border-radius: 1px; background: var(--rec); }
    .marks i[data-kind="style"] { background: #2f6fd0; }

    .bubble, .panel { position: absolute; pointer-events: auto; background: var(--bg); border: 1px solid var(--line);
      border-radius: 10px; box-shadow: var(--shadow); }
    .bubble { display: flex; align-items: center; gap: 8px; padding: 7px 12px; width: max-content; max-width: min(420px, calc(100vw - 16px)); }
    .bubble p { overflow-wrap: anywhere; }
    .bubble .quiet { color: var(--muted); }
    .panel { width: 340px; max-width: calc(100vw - 16px); padding: 12px; display: grid; gap: 10px; }
    .panel header { display: flex; align-items: center; justify-content: space-between; font-weight: 600; }
    .panel .close { width: 24px; height: 24px; border-radius: 6px; display: grid; place-items: center; color: var(--muted); }
    .panel .close:hover { background: var(--soft); color: var(--fg); }
    .panel .note { color: var(--muted); font-size: 12px; }
    .panel .warning { color: var(--warn); font-size: 12px; }

    .row { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
    .btn { padding: 5px 11px; border-radius: 7px; border: 1px solid var(--line); background: var(--bg); white-space: nowrap; }
    .btn:hover { background: var(--soft); }
    .btn.main { background: var(--accent); color: var(--on-accent); border-color: var(--accent); font-weight: 600; }
    .btn.main:hover { filter: brightness(1.08); }
    .btn:disabled { opacity: .5; cursor: default; }
    .btn.link { border-color: transparent; color: var(--muted); padding-inline: 6px; }
    .btn[aria-pressed="true"] { background: var(--soft); border-color: var(--accent); }

    .list { max-height: 260px; overflow-y: auto; display: grid; gap: 2px; margin: 0 -6px; }
    .list button { display: grid; grid-template-columns: 1fr; gap: 1px; text-align: left; padding: 6px; border-radius: 7px; }
    .list button:hover { background: var(--soft); }
    .list s { color: var(--rec); text-decoration-thickness: 1px; }
    .list b { color: var(--accent); }
    .list span { color: var(--muted); font-size: 12px; }

    .result { max-height: 260px; overflow-y: auto; white-space: pre-wrap; overflow-wrap: anywhere;
      background: var(--soft); border-radius: 7px; padding: 9px 11px; font-size: 14px; min-height: 40px; }
    .result span { color: var(--muted); }
    .status { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  `;

  function h(tag, props = {}, ...children) {
    const el = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (value === undefined || value === false) continue;
      if (key === 'onclick') {
        // A page could click these buttons by script, for example to start the
        // microphone. Only clicks made by a person count.
        el.addEventListener('click', (event) => event.isTrusted && value(event));
      } else if (key === 'class') el.className = value;
      else el.setAttribute(key, value === true ? '' : value);
    }
    el.append(...children.filter((child) => child !== null && child !== undefined && child !== false));
    return el;
  }

  function icon(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', ICONS[name]);
    svg.append(path);
    return svg;
  }

  const { STYLES } = NS.settings;
  const ENGINES = {
    chrome: 'Written by Chrome’s built-in AI, on this computer',
    gemini: 'Written by Gemini',
    basic: 'Basic clean-up, without AI',
  };

  /** The part of the draft that the new text has not reached yet. */
  function unwritten(draft, text) {
    const written = text.match(/\S+/g)?.length ?? 0;
    const words = draft.match(/\S+\s*/g) ?? [];
    return (text && !/\s$/.test(text) ? ' ' : '') + words.slice(written).join('');
  }

  const STARTING = 'This quick fix is ready to use. Chrome’s built-in AI is starting and will replace it with a better version.';

  class UI {
    constructor() {
      this.host = document.createElement('saywrite-ui');
      // Inline and !important, because page rules beat :host rules.
      this.host.style.cssText = [
        'all:initial', 'position:fixed', 'left:0', 'top:0', 'width:0', 'height:0', 'z-index:2147483647', 'pointer-events:none',
        'display:block', 'margin:0', 'padding:0', 'border:0', 'overflow:visible', 'background:none', 'transform:none',
      ].map((rule) => `${rule}!important`).join(';');
      this.host.popover = 'manual';
      const shadow = this.host.attachShadow({ mode: 'open' });
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(CSS);
      shadow.adoptedStyleSheets = [sheet];
      this.stage = h('div'); // hidden copies of inputs, used for measuring
      this.marks = h('div', { class: 'marks' });
      this.status = h('p', { class: 'status', role: 'status' }); // for screen readers
      this.root = h('div', { class: 'root' }, this.stage, this.marks, this.status);
      shadow.append(this.root);
      this.panel = null;
      this.bubble = null;

      // Clicking our buttons must not move focus out of the text box or look
      // like a click outside a page's own dialog.
      for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'dblclick', 'touchstart']) {
        this.host.addEventListener(type, (event) => {
          if (type === 'mousedown') event.preventDefault();
          event.stopPropagation();
        });
      }
    }

    /**
     * Shows our layer above the page. A page's dialog blocks everything outside
     * it, so the layer moves into the dialog that holds the text box.
     */
    attach(el) {
      let home = null;
      for (let node = el; node && !home; node = node.getRootNode?.().host) {
        home = node.closest?.(':modal, :popover-open') ?? null;
      }
      home ??= [...document.querySelectorAll('dialog:modal')].pop() ?? document.documentElement;
      if (this.host.parentNode !== home) home.append(this.host);
      // The browser's top layer is never cut off or covered by page content.
      if (!this.host.matches(':popover-open')) this.host.showPopover();
    }

    /** Follow the page's own colors, not the system theme. */
    matchPage(el) {
      const canvas = matchMedia('(prefers-color-scheme: dark)').matches && /dark/.test(getComputedStyle(document.documentElement).colorScheme);
      let dark = canvas;
      for (let node = el; node; node = node.parentElement ?? node.getRootNode().host) {
        const [r, g, b, alpha = 1] = getComputedStyle(node).backgroundColor.match(/[\d.]+/g)?.map(Number) ?? [];
        if (r === undefined || alpha < 0.5) continue;
        dark = 0.3 * r + 0.59 * g + 0.11 * b < 110;
        break;
      }
      this.root.toggleAttribute('data-dark', dark);
    }

    /** Where our coordinates start. Not 0,0 while the page is pinch-zoomed. */
    get origin() {
      return this.host.getBoundingClientRect();
    }

    move(el, left, top) {
      const { left: x, top: y } = this.origin;
      el.style.left = `${Math.round(left - x)}px`;
      el.style.top = `${Math.round(top - y)}px`;
    }

    createPill({ onMic, onIssues, onImprove, onNearImprove }) {
      const button = (name, label, onclick) =>
        h('button', { class: name, type: 'button', tabindex: '-1', title: label, 'aria-label': label, onclick });
      const improve = button('improve', 'Improve this text', onImprove);
      const issues = button('issues', 'Spelling and grammar', onIssues);
      const mic = button('mic', 'Voice typing', onMic);
      improve.addEventListener('pointerenter', onNearImprove);
      mic.append(icon('mic'));
      issues.hidden = true;
      const pill = h('div', { class: 'pill' }, improve, issues, mic);
      this.root.append(pill);
      return pill;
    }

    setPill(pill, { active, listening, count, choice, working, done }) {
      const key = `${active}|${listening}|${count}|${choice}|${working}|${done}`;
      if (pill.dataset.key === key) return;
      pill.dataset.key = key;
      pill.toggleAttribute('data-active', active);
      pill.toggleAttribute('data-listening', listening);
      const improve = pill.querySelector('.improve');
      pill.toggleAttribute('data-working', working);
      pill.toggleAttribute('data-done', Boolean(done));
      improve.replaceChildren(icon(done ? 'check' : 'improve'));
      improve.title = working ? 'Improving…' : done || (choice in STYLES ? `Improve this text: ${STYLES[choice]}` : 'Improve this text');
      improve.setAttribute('aria-label', improve.title);
      const mic = pill.querySelector('.mic');
      mic.replaceChildren(icon(listening ? 'stop' : 'mic'));
      mic.title = listening ? 'Stop voice typing' : 'Voice typing';
      mic.setAttribute('aria-label', mic.title);
      const issues = pill.querySelector('.issues');
      issues.hidden = count === null;
      issues.dataset.count = count ?? 0;
      issues.replaceChildren(count ? String(count) : icon('check'));
      issues.title = count ? `${count} ${count === 1 ? 'issue' : 'issues'} found` : 'No issues found';
      issues.setAttribute('aria-label', issues.title);
    }

    /** `items`: [{ rects, style }] in screen coordinates, cut off at `clip`. */
    drawMarks(clip, items) {
      // This runs often, so leave the page alone when nothing has moved.
      const round = (rect) => [rect.left, rect.top, rect.width, rect.height].map(Math.round).join();
      const key = clip && items.length ? [round(clip), ...items.map((item) => `${item.style}${item.rects.map(round)}`)].join(';') : '';
      if (key === this.marksKey) return;
      this.marksKey = key;
      if (!key) return this.marks.replaceChildren();
      this.move(this.marks, clip.left, clip.top);
      this.marks.style.width = `${clip.width}px`;
      this.marks.style.height = `${clip.height}px`;
      const lines = [];
      for (const { rects, style } of items) {
        for (const rect of rects) {
          if (rect.bottom < clip.top || rect.top > clip.bottom) continue;
          const line = document.createElement('i');
          if (style) line.dataset.kind = 'style';
          line.style.left = `${rect.left - clip.left}px`;
          line.style.top = `${Math.min(rect.bottom - 2, clip.bottom - 2) - clip.top}px`;
          line.style.width = `${rect.width}px`;
          lines.push(line);
        }
      }
      this.marks.replaceChildren(...lines);
    }

    /** Puts a floating box under `anchor`, or above it when there is no room. */
    float(box, anchor, alignRight) {
      const gap = 6;
      const { width, height } = box.getBoundingClientRect();
      const wanted = alignRight ? anchor.right - width : anchor.left;
      const left = Math.max(8, Math.min(wanted, innerWidth - width - 8));
      const below = anchor.bottom + gap;
      const above = anchor.top - gap - height;
      const top = below + height <= innerHeight - 8 || above < 8 ? Math.min(below, Math.max(8, innerHeight - height - 8)) : above;
      this.move(box, left, top);
    }

    // ------------------------------------------------------------- bubble

    showBubble(anchor, { text, quiet, action, onAction, onClose }) {
      this.bubble ??= this.root.appendChild(h('div', { class: 'bubble', role: 'status' }));
      this.bubble.replaceChildren(
        h('p', { class: quiet ? 'quiet' : '' }, text),
        action ? h('button', { class: 'btn main', type: 'button', onclick: onAction }, action) : '',
        onClose ? h('button', { class: 'btn link', type: 'button', onclick: onClose }, 'Close') : '',
      );
      this.float(this.bubble, anchor, true);
    }

    hideBubble() {
      this.bubble?.remove();
      this.bubble = null;
    }

    announce(text) {
      this.status.textContent = '';
      requestAnimationFrame(() => (this.status.textContent = text)); // the same words twice count as news
    }

    // -------------------------------------------------------------- panels

    openPanel(kind, title, anchor, alignRight, onClose) {
      this.closePanel();
      const close = h('button', { class: 'close', type: 'button', 'aria-label': 'Close', onclick: onClose });
      close.append(icon('close'));
      const body = h('div', { style: 'display:contents' });
      this.panel = h('div', { class: 'panel', role: 'dialog', 'aria-label': title }, h('header', {}, title, close), body);
      Object.assign(this.panel, { kind, body, anchor, alignRight });
      this.root.append(this.panel);
      return body;
    }

    placePanel() {
      if (this.panel) this.float(this.panel, this.panel.anchor, this.panel.alignRight);
    }

    closePanel() {
      this.panel?.remove();
      this.panel = null;
    }

    showIssue(anchor, issue, { onFix, onIgnore, onLearn, onClose }) {
      const body = this.openPanel('issue', issue.kind === 'Spelling' ? 'Spelling' : 'Suggestion', anchor, false, onClose);
      const fixes = issue.fixes.map((fix, i) =>
        h('button', { class: i ? 'btn' : 'btn main', type: 'button', onclick: () => onFix(fix) }, fix.trim() ? fix : 'Remove'),
      );
      body.append(
        h('p', {}, issue.message.replaceAll('`', '"')),
        fixes.length ? h('div', { class: 'row' }, ...fixes) : '',
        h('div', { class: 'row' },
          h('button', { class: 'btn link', type: 'button', onclick: onIgnore }, 'Ignore'),
          issue.kind === 'Spelling' &&
            h('button', { class: 'btn link', type: 'button', onclick: onLearn }, 'Add to dictionary'),
        ),
      );
      this.placePanel();
    }

    showIssues(anchor, issues, { note, onPick, onFixAll, onClose }) {
      const title = issues.length ? `${issues.length} ${issues.length === 1 ? 'issue' : 'issues'}` : 'No issues found';
      const body = this.openPanel('issues', title, anchor, true, onClose);
      if (note) body.append(h('p', { class: 'note' }, note));
      if (issues.length) {
        const items = issues.slice(0, 50).map((issue) =>
          h('button', { type: 'button', onclick: () => onPick(issue) },
            h('div', {}, h('s', {}, issue.problem.trim() || 'space'), issue.fixes.length ? ' → ' : '',
              issue.fixes.length ? h('b', {}, issue.fixes[0].trim() || 'remove') : ''),
            h('span', {}, issue.message.replaceAll('`', '"')),
          ),
        );
        body.append(
          h('div', { class: 'list' }, ...items),
          h('div', { class: 'row' }, h('button', { class: 'btn main', type: 'button', onclick: onFixAll }, 'Fix all')),
        );
      }
      this.placePanel();
    }

    showImprove(anchor, { onStyle, onReplace, onCopy, onSettings, onClose }) {
      const body = this.openPanel('improve', 'Improve', anchor, true, onClose);
      const styles = Object.entries(STYLES).map(([id, label]) =>
        h('button', { class: 'btn', type: 'button', 'data-style': id, 'aria-pressed': 'false', onclick: () => onStyle(id) }, label),
      );
      const parts = {
        result: h('div', { class: 'result', 'aria-live': 'polite' }),
        warning: h('p', { class: 'warning' }),
        note: h('p', { class: 'note' }),
        replace: h('button', { class: 'btn main', type: 'button', onclick: onReplace }, 'Replace'),
        copy: h('button', { class: 'btn', type: 'button', onclick: onCopy }, 'Copy'),
        settings: h('button', { class: 'btn link', type: 'button', onclick: onSettings }, 'Set up AI'),
      };
      body.append(
        h('div', { class: 'row' }, ...styles), parts.result, parts.warning,
        h('div', { class: 'row' }, parts.replace, parts.copy, parts.settings), parts.note,
      );
      this.improve = { ...parts, styles };
      this.placePanel();
    }

    updateImprove({ style, text = '', draft = '', engine, busy, waiting, error, warning, message }) {
      if (this.panel?.kind !== 'improve') return;
      const { result, note, replace, copy, settings, styles, warning: warn } = this.improve;
      for (const button of styles) button.setAttribute('aria-pressed', String(button.dataset.style === style));
      result.replaceChildren(error ?? text, busy ? h('span', {}, unwritten(draft, text)) : '');
      result.setAttribute('aria-busy', String(Boolean(busy)));
      replace.disabled = copy.disabled = busy || Boolean(error);
      settings.hidden = engine !== 'basic' || busy || waiting;
      settings.style.display = settings.hidden ? 'none' : '';
      warn.textContent = warning ?? '';
      warn.style.display = warning ? '' : 'none';
      note.textContent = waiting ? STARTING : (message ?? ENGINES[engine] ?? (busy ? 'Improving…' : ''));
      this.placePanel();
    }

    destroy() {
      this.host.remove();
    }
  }

  NS.UI = UI;
})();
