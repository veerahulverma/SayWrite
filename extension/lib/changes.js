// Keeps issue positions right while the text around them changes, so the
// underlines do not flicker between checks. Pure functions, no DOM.
(() => {
  const NS = (globalThis.SayWrite ??= {});
  if (NS.changes) return;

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

  NS.changes = { diff, shift, isSafe, fixAll };
})();
