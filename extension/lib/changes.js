// Keeps issue positions right while the text around them changes, so the
// underlines do not flicker between checks. Pure functions, no DOM.
(() => {
  const NS = (globalThis.SayWrite ??= {});
  if (NS.changes) return;

  const MAX_PIECES = 40;

  /** The one region that differs between two versions of a text. */
  function diff(from, to) {
    const max = Math.min(from.length, to.length);
    let start = 0;
    while (start < max && from[start] === to[start]) start++;
    let tail = 0;
    while (tail < max - start && from[from.length - 1 - tail] === to[to.length - 1 - tail]) tail++;
    return { start, removed: from.length - start - tail, added: to.length - start - tail };
  }

  /** Moves issues to match the new text and drops the ones that were edited. */
  function shift(issues, from, to) {
    if (from === to) return issues;
    const { start, removed, added } = diff(from, to);
    const moved = [];
    for (const issue of issues) {
      if (issue.end < start) moved.push(issue);
      else if (issue.start > start + removed) {
        moved.push({ ...issue, start: issue.start + added - removed, end: issue.end + added - removed });
      }
    }
    return moved;
  }

  /**
   * Whether an issue can be fixed without asking. An unknown word that starts
   * with a capital letter is probably a name, so it stays marked but unchanged.
   */
  const isSafe = (issue) =>
    issue.fixes.length > 0 && !(issue.kind === 'Spelling' && /^\p{Lu}/u.test(issue.problem));

  /** Applies the first suggestion of every issue, skipping overlaps. */
  function fixAll(text, issues) {
    let result = text;
    let limit = Infinity;
    for (const issue of [...issues].sort((a, b) => b.start - a.start)) {
      if (!issue.fixes.length || issue.end > limit) continue;
      result = result.slice(0, issue.start) + issue.fixes[0] + result.slice(issue.end);
      limit = issue.start;
    }
    return result;
  }

  /**
   * The words that differ, as pieces to replace one by one, so that links and
   * bold text can stay. One piece when lines change or too much is different.
   */
  function pieces(from, to) {
    if (from === to) return [];
    const whole = [{ start: 0, end: from.length, text: to }];
    const a = from.match(/\s+|\S+/g) ?? [];
    const b = to.match(/\s+|\S+/g) ?? [];
    if (a.length * b.length > 1_000_000) return whole;
    // How many words the rest of both texts have in common.
    const row = b.length + 1;
    const common = new Uint16Array((a.length + 1) * row);
    for (let i = a.length - 1; i >= 0; i--) {
      for (let j = b.length - 1; j >= 0; j--) {
        common[i * row + j] = a[i] === b[j]
          ? common[(i + 1) * row + j + 1] + 1
          : Math.max(common[(i + 1) * row + j], common[i * row + j + 1]);
      }
    }
    const found = [];
    let at = 0;
    for (let i = 0, j = 0; i < a.length || j < b.length; ) {
      if (i < a.length && a[i] === b[j]) {
        at += a[i].length;
        i++;
        j++;
        continue;
      }
      let last = found.at(-1);
      // Neighboring words stay separate: one of them may be bold or a link.
      if (last?.end !== at) found.push((last = { start: at, end: at, text: '' }));
      if (j >= b.length || (i < a.length && common[(i + 1) * row + j] >= common[i * row + j + 1])) {
        at += a[i++].length;
        last.end = at;
      } else last.text += b[j++];
    }
    if (found.length > MAX_PIECES) return whole;
    return found.some(({ start, end, text }) => (from.slice(start, end) + text).includes('\n')) ? whole : found;
  }

  NS.changes = { diff, shift, isSafe, fixAll, pieces };
})();
