// Turns raw speech results into text that fits where the cursor is:
// spoken punctuation, spacing and capital letters. Pure functions, no DOM.
(() => {
  const NS = (globalThis.SayWrite ??= {});
  if (NS.spoken) return;

  // Words that make "period", "comma" or "colon" an ordinary noun.
  const NOUN_BEFORE = /(?:^|\s)(?:a|an|the|this|that|each|per|any|one|every|trial|grace|time|long|short|first|second|last|waiting|notice)$/i;
  // "New line" and the rest are nouns only after an article: "a question mark".
  const ARTICLE_BEFORE = /(?:^|\s)(?:an?|the)$/i;

  const MARKS = [
    { say: /full stop|period/, put: '.', noun: true },
    { say: /comma/, put: ',', noun: true },
    { say: /question mark/, put: '?' },
    { say: /exclamation (?:mark|point)/, put: '!' },
    { say: /semi[- ]?colon/, put: ';', noun: true },
    { say: /(?<!\bsemi\s+)colon/, put: ':', noun: true },
    { say: /new paragraph/, put: '\n\n' },
    { say: /new ?line|next line/, put: '\n' },
  ];

  function applyMarks(text) {
    for (const { say, put, noun } of MARKS) {
      const pattern = new RegExp(`(^|\\s+)(?:${say.source})(?=$|[\\s.,!?;:])(?!\\s+of\\b)[.,]?`, 'gi');
      text = text.replace(pattern, (match, gap, at, whole) =>
        (noun ? NOUN_BEFORE : ARTICLE_BEFORE).test(whole.slice(0, at)) ? match : put,
      );
    }
    return text.replace(/[ \t]*\n[ \t]*/g, '\n');
  }

  // A new sentence starts after . ! ? or a line break, but not after the dots of "5 p.m." or "e.g."
  const SENTENCE_START = /((?<!\b(?:[AaPp]\.[Mm]|[Ee]\.g|[Ii]\.e|vs)\.)(?<=[.!?])\s+|\n)(\p{Ll})/gu;

  const capitalizeAt = (text, index) =>
    text.slice(0, index) + text.charAt(index).toLocaleUpperCase() + text.slice(index + 1);

  /**
   * @param {string} raw     what the speech engine heard
   * @param {object} context
   * @param {string} context.before  text left of the cursor
   * @param {string} [context.after] text right of the cursor
   * @param {string} [context.lang]
   * @param {boolean} [context.punctuation] turn spoken punctuation into marks
   * @param {boolean} [context.sentences]   capitalize sentence starts
   * @param {boolean} [context.multiline]
   * @returns {{text: string, command: ''|'undo'|'stop'}}
   */
  function format(raw, context) {
    const { before = '', after = '', lang = 'en-US', punctuation = true, sentences = true, multiline = true } = context;
    let text = raw.trim();
    const english = /^en\b/i.test(lang);

    if (english && punctuation) {
      const plain = text.toLowerCase().replace(/[.!?]$/, '');
      if (/^(scratch|undo|delete) that$/.test(plain)) return { text: '', command: 'undo' };
      if (/^stop (dictation|dictating|listening|typing)$/.test(plain)) return { text: '', command: 'stop' };
      text = applyMarks(text);
    }
    if (!multiline) text = text.replace(/\n+/g, ' ');
    if (!text) return { text: '', command: '' };

    if (sentences) {
      if (english) text = text.replace(/(^|\s)i(?=$|\s|')/g, '$1I');
      text = text.replace(SENTENCE_START, (_, gap, letter) => gap + letter.toLocaleUpperCase());
      if (/(^|[.!?]["')\]]?\s*|\n\s*)$/.test(before) && !/^\s*[.,!?;:]/.test(text)) {
        const first = text.search(/\S/);
        // "iPhone" and web addresses keep their own spelling.
        if (first >= 0 && !/^\s*(?:[a-z][A-Z]|\S+\.\S|\S+@)/.test(text)) text = capitalizeAt(text, first);
      }
    }

    const joins = /^[\s.,!?;:)\]}%]/.test(text) || /(^|[\s([{"'“‘/@#-])$/.test(before);
    if (!joins && !NO_SPACES.test(lang)) text = ` ${text}`;
    if (/^[\p{L}\p{N}]/u.test(after) && !/\s$/.test(text) && !NO_SPACES.test(lang)) text += ' ';
    return { text, command: '' };
  }

  // Languages written without spaces between words.
  const NO_SPACES = /^(ja|zh|yue|cmn|th|lo|km|my)\b/i;

  NS.spoken = { format };
})();
