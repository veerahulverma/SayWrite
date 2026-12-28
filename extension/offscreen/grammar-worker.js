import { LocalLinter } from '../vendor/harper/index.js';
import { slimBinary } from '../vendor/harper/slimBinary.js';

const MAX_FIXES = 4;
const REMOVE = 1;
const INSERT_AFTER = 2;

let linter = null;
let current = '';

async function configure({ dialect, dictionary }) {
  const first = !linter;
  linter ??= new LocalLinter({ binary: slimBinary, dialect });
  await linter.setup();
  const wanted = JSON.stringify([dialect, dictionary]);
  if (wanted === current) return;
  current = wanted;
  await linter.setDialect(dialect);
  await linter.clearWords();
  if (dictionary.length) await linter.importWords(dictionary);
  // The first unknown name makes Harper build an index, which takes seconds.
  // Do that now instead of while someone is waiting for a check.
  if (first) await check('We met Priyanshu at teh office.');
}

function fixFor(suggestion, problem) {
  if (suggestion.kind() === REMOVE) return '';
  const replacement = suggestion.get_replacement_text();
  return suggestion.kind() === INSERT_AFTER ? problem + replacement : replacement;
}

async function check(text) {
  if (!text.trim()) return { issues: [], english: true };
  const issues = [];
  for (const lint of await linter.lint(text, { language: 'plaintext' })) {
    const { start, end } = lint.span();
    const problem = text.slice(start, end);
    const fixes = [...new Set(lint.suggestions().map((s) => fixFor(s, problem)))].slice(0, MAX_FIXES);
    issues.push({ start, end, problem, fixes, kind: lint.lint_kind(), message: lint.message() });
    lint.free();
  }
  issues.sort((a, b) => a.start - b.start || b.end - a.end);

  // Text in another language would be marked all over. Harper's own test also
  // rejects short English sentences with a few typos, so many words must be
  // unknown as well.
  const words = text.trim().split(/\s+/).length;
  const unknown = issues.filter((issue) => issue.kind === 'Spelling').length;
  if (words >= 4 && unknown / words > 0.45 && !(await linter.isLikelyEnglish(text))) return { issues: [], english: false };
  return { issues, english: true };
}

// One message at a time, in order: a check never runs on half-applied settings.
let queue = Promise.resolve();
self.onmessage = ({ data }) => {
  queue = queue.then(async () => {
    try {
      if (data.type === 'configure') await configure(data);
      else self.postMessage({ id: data.id, result: await check(data.text) });
    } catch (error) {
      if (data.id) self.postMessage({ id: data.id, error: String(error?.message ?? error) });
      else console.error('SayWrite: grammar settings failed', error);
    }
  });
};
