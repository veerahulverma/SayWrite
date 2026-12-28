// Finds text boxes and reads, measures and edits their text. Plain inputs and
// rich editors (contenteditable) get the same small interface:
//   text, selection(), replace(start, end, text), rects(start, end)
(() => {
  const NS = globalThis.SayWrite;
  if (NS.editor) return;

  const TYPES = new Set(['text', 'search', 'url', 'tel', 'email']);
  const PROSE_TYPES = new Set(['text', 'textarea']);
  // Never touch passwords, one-time codes or payment cards.
  const SENSITIVE = /\b(cc-|one-time-code|(current|new)-password)/i;
  const SENSITIVE_NAME = /passw|\botp\b|cvv|cvc|card.?(number|num|no)\b|security.?code|\bssn\b|aadha+r/i;
  // Boxes for a fixed kind of data, where a spelling check only gets in the way.
  const DATA = /\b(name|given-name|family-name|username|email|tel|street-address|address-|postal-code|country|organization|url|bday)/i;

  const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function isEditable(el) {
    if (el.closest('[aria-hidden="true"]')) return false;
    if (el.localName === 'textarea' || el.localName === 'input') {
      if (el.disabled || el.readOnly) return false;
      if (el.localName === 'input' && !TYPES.has(el.type)) return false;
      const label = [el.name, el.id, el.getAttribute('aria-label'), el.placeholder].join(' ');
      return !SENSITIVE.test(el.autocomplete) && !SENSITIVE_NAME.test(label);
    }
    return el.isContentEditable;
  }

  /** The text box that contains `node`, or null. */
  function fieldFor(node) {
    let el = node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement;
    if (!el) return null;
    if (el.localName !== 'textarea' && el.localName !== 'input') {
      if (!el.isContentEditable) return null;
      while (el.parentElement?.isContentEditable) el = el.parentElement;
      if (el === document.documentElement) el = document.body;
    }
    return isEditable(el) ? el : null;
  }

  function findFields(root = document) {
    const found = new Set();
    for (const el of root.querySelectorAll('textarea, input, [contenteditable]')) {
      const field = fieldFor(el);
      if (field) found.add(field);
    }
    if (root === document && document.designMode === 'on' && document.body) found.add(document.body);
    return found;
  }

  function wantsGrammar(el) {
    if (el.getAttribute('spellcheck') === 'false') return false; // code editors set this
    if (el.isContentEditable) return true;
    return PROSE_TYPES.has(el.type) && !DATA.test(el.autocomplete);
  }

  // ------------------------------------------------------ input and textarea

  const COPIED = [
    'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'fontVariant', 'fontStretch', 'fontKerning',
    'fontFeatureSettings', 'letterSpacing', 'wordSpacing', 'lineHeight', 'textIndent', 'textTransform',
    'textAlign', 'direction', 'tabSize', 'wordBreak', 'overflowWrap', 'lineBreak',
    'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft',
  ];

  class ControlEditor {
    constructor(el) {
      this.el = el;
      this.multiline = el.localName === 'textarea';
      this.sentences = this.multiline || el.type === 'text';
    }

    get text() {
      return this.el.value;
    }

    selection() {
      const { selectionStart: start, selectionEnd: end } = this.el;
      const length = this.el.value.length;
      // Email boxes do not report a selection.
      return start === null ? { start: length, end: length } : { start, end };
    }

    async replace(start, end, text) {
      const { el } = this;
      if (!this.multiline) text = text.replace(/\s*\n\s*/g, ' ');
      if (start === end && !text) return;
      if (NS.editor.focused(el) !== el) el.focus({ preventScroll: true });
      const before = el.value;
      let placed = false;
      try {
        el.setSelectionRange(start, end);
        placed = true;
      } catch {
        // Email boxes cannot select a range.
      }
      // Typing through the browser keeps undo working and tells the page's own
      // scripts (React and others) that the text changed.
      if (placed) document.execCommand(text ? 'insertText' : 'delete', false, text);
      if (el.value !== before || before.slice(start, end) === text) return;

      const proto = this.multiline ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const value = before.slice(0, start) + text + before.slice(end);
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
      el.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertText', data: text }));
      if (placed) el.setSelectionRange(start + text.length, start + text.length);
    }

    /** Screen rectangles of a range, measured on an invisible copy of the box. */
    rects(ranges, stage) {
      const { el } = this;
      const style = getComputedStyle(el);
      const copy = document.createElement('div');
      for (const name of COPIED) copy.style[name] = style[name];
      Object.assign(copy.style, {
        position: 'absolute', left: '0', top: '0', visibility: 'hidden', boxSizing: 'border-box',
        whiteSpace: this.multiline ? 'pre-wrap' : 'pre',
        width: this.multiline ? `${el.clientWidth}px` : 'max-content',
        minWidth: `${el.clientWidth}px`,
      });
      const node = document.createTextNode(`${el.value}\u200b`);
      copy.append(node);
      stage.append(copy);

      const from = copy.getBoundingClientRect();
      const box = el.getBoundingClientRect();
      const dx = box.left + el.clientLeft - el.scrollLeft - from.left;
      // A single-line input centers its text; a textarea starts at the top.
      const dy = this.multiline
        ? box.top + el.clientTop - el.scrollTop - from.top
        : box.top + el.clientTop + (el.clientHeight - from.height) / 2 - from.top;

      const result = ranges.map(([start, end]) => measure(node, start, node, end, dx, dy));
      copy.remove();
      return result;
    }
  }

  function measure(startNode, start, endNode, end, dx = 0, dy = 0) {
    const range = document.createRange();
    range.setStart(startNode, start);
    range.setEnd(endNode, end);
    return [...range.getClientRects()]
      .filter((rect) => rect.width > 0.5)
      .map((rect) => new DOMRect(rect.x + dx, rect.y + dy, rect.width, rect.height));
  }

  // ------------------------------------------------------------ rich editors

  const BLOCKS = new Set(
    ('address article aside blockquote dd div dl dt fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 ' +
      'header hr li main nav ol p pre section table tr td th ul').split(' '),
  );
  // Gmail and Outlook keep these inside the message box.
  const QUOTED = '.gmail_signature, .gmail_quote, .gmail_quote_container, #Signature, #appendonsend, #divRplyFwdMsg';
  const INVISIBLE = /[\u200b\u2060\ufeff]/;

  class RichEditor {
    constructor(el) {
      this.el = el;
      this.multiline = true;
      this.sentences = true;
    }

    /** The text, plus where each piece of it lives in the page. */
    model() {
      const pieces = [];
      let text = '';
      const newLine = () => {
        if (text && !text.endsWith('\n')) text += '\n';
      };
      const visit = (node) => {
        if (node.nodeType === Node.TEXT_NODE) {
          // Editors hide zero-width characters in the text. Step over them.
          let at = 0;
          for (const part of node.data.split(INVISIBLE)) {
            if (part) {
              pieces.push({ node, from: at, start: text.length, length: part.length });
              text += part.replace(/\u00a0/g, ' ');
            }
            at += part.length + 1;
          }
          return;
        }
        if (node.nodeType !== Node.ELEMENT_NODE) return;
        const tag = node.localName;
        if (tag === 'br') {
          text += '\n';
          return;
        }
        if (tag === 'script' || tag === 'style') return;
        if (node !== this.el && node.getAttribute('contenteditable') === 'false') {
          text += ' '; // a mention or other embedded object
          return;
        }
        const block = node !== this.el && BLOCKS.has(tag);
        if (block) newLine();
        for (const child of node.childNodes) visit(child);
        if (block) newLine();
      };
      visit(this.el);
      if (text.endsWith('\n')) text = text.slice(0, -1);
      return { text, pieces };
    }

    get text() {
      return this.model().text;
    }

    /** Where the user's own text ends: before a signature or a quoted email. */
    ownLength() {
      const quoted = this.el.querySelector(QUOTED);
      if (!quoted) return undefined;
      const model = this.model();
      const first = model.pieces.find((piece) => quoted.contains(piece.node));
      return first ? model.text.slice(0, first.start).trimEnd().length : undefined;
    }

    /** Page position for a text index. `side` picks a side between two pieces. */
    place({ pieces }, index, side) {
      let last = null;
      for (const piece of pieces) {
        const end = piece.start + piece.length;
        if (side === 'start' ? index >= piece.start && index < end : index > piece.start && index <= end) {
          return { node: piece.node, offset: piece.from + index - piece.start };
        }
        if (piece.start <= index) last = piece;
      }
      if (last) return { node: last.node, offset: last.from + last.length };
      if (pieces.length) return { node: pieces[0].node, offset: pieces[0].from };
      let node = this.el;
      while (node.firstElementChild && node.firstElementChild.localName !== 'br') node = node.firstElementChild;
      return { node, offset: 0 };
    }

    index({ text, pieces }, node, offset) {
      const point = document.createRange();
      point.setStart(node, offset);
      for (const piece of pieces) {
        if (piece.node === node && offset <= piece.from + piece.length) {
          return piece.start + Math.max(0, offset - piece.from);
        }
        if (point.comparePoint(piece.node, piece.from) > 0) {
          // Between two pieces: stay on the line the cursor is on.
          return text[piece.start - 1] === '\n' && piece.node !== node ? piece.start - 1 : piece.start;
        }
      }
      return text.length;
    }

    range() {
      const root = this.el.getRootNode();
      const selection = root.getSelection ? root.getSelection() : document.getSelection();
      const inside = selection?.rangeCount && this.el.contains(selection.anchorNode) && this.el.contains(selection.focusNode);
      return { selection, inside };
    }

    selection(model = this.model()) {
      const { selection, inside } = this.range();
      if (!inside) return { start: model.text.length, end: model.text.length };
      const a = this.index(model, selection.anchorNode, selection.anchorOffset);
      if (selection.isCollapsed) return { start: a, end: a };
      const b = this.index(model, selection.focusNode, selection.focusOffset);
      return { start: Math.min(a, b), end: Math.max(a, b) };
    }

    async replace(start, end, text) {
      if (start === end && !text) return;
      const model = this.model();
      const { selection, inside } = this.range();
      const now = inside ? this.selection(model) : null;
      const focused = this.el.contains(NS.editor.focused(this.el));
      if (!focused) this.el.focus({ preventScroll: true });

      // Leave the cursor alone when it is already in the right place: editors
      // keep state there, such as "the next words are bold".
      if (!focused || now?.start !== start || now?.end !== end) {
        const from = this.place(model, start, start === end ? 'end' : 'start');
        const to = start === end ? from : this.place(model, end, 'end');
        selection.setBaseAndExtent(from.node, from.offset, to.node, to.offset);
        await pause(30); // editors read the selection a moment later
      }

      if (text.includes('\n') && this.paste(selection, text)) return void (await pause(30));
      // Some editors (Slate, Lexical) keep their own copy of the text and only
      // learn about a change from this event. Browser commands do not send it.
      const taken = this.send(selection, new InputEvent('beforeinput', {
        inputType: text ? 'insertText' : 'deleteContentBackward', data: text || null,
        bubbles: true, cancelable: true, composed: true,
      }));
      if (!taken) document.execCommand(text ? 'insertText' : 'delete', false, text);
      await pause(taken ? 30 : 0);
    }

    /** Sends an event to where the cursor is. True = the editor handled it. */
    send(selection, event) {
      const node = selection.focusNode;
      const target = node?.nodeType === Node.ELEMENT_NODE ? node : (node?.parentElement ?? this.el);
      return !target.dispatchEvent(event);
    }

    /** Editors such as Slack, ProseMirror and Lexical handle lines best as a paste. */
    paste(selection, text) {
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', text);
      return this.send(selection, new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true, composed: true }));
    }

    rects(ranges) {
      const model = this.model();
      return ranges.map(([start, end]) => {
        const from = this.place(model, start, 'start');
        const to = this.place(model, end, 'end');
        try {
          return measure(from.node, from.offset, to.node, to.offset);
        } catch {
          return []; // the page changed while measuring
        }
      });
    }
  }

  /** The focused element, looking inside shadow roots. */
  function focused(near) {
    let el = (near?.getRootNode?.() ?? document).activeElement ?? document.activeElement;
    while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
    return el;
  }

  const open = (el) => (el.isContentEditable ? new RichEditor(el) : new ControlEditor(el));

  NS.editor = { fieldFor, findFields, wantsGrammar, focused, open };
})();
