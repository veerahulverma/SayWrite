import assert from 'node:assert/strict';
import { test } from 'node:test';
import '../extension/lib/changes.js';
import '../extension/lib/settings.js';
import '../extension/lib/spoken.js';
import { clean } from '../extension/lib/ai.js';

const { settings, spoken, changes } = globalThis.SayWrite;
const say = (raw, before = '', more = {}) => spoken.format(raw, { before, ...more }).text;

test('site addresses are cleaned up', () => {
  assert.equal(settings.normalizeHost('https://www.Example.com/a?b=1'), 'example.com');
  assert.equal(settings.normalizeHost('*.example.com'), 'example.com');
  assert.equal(settings.normalizeHost('localhost:3000'), 'localhost');
  assert.equal(settings.normalizeHost('chrome://extensions'), '');
  assert.equal(settings.normalizeHost('not a site'), '');
  assert.equal(settings.normalizeHost('not%20a%20site'), '');
  assert.equal(settings.normalizeHost('http://192.168.1.5:8080/x'), '192.168.1.5');
  assert.equal(settings.normalizeHost('https://bücher.example'), 'xn--bcher-kva.example');
  assert.equal(settings.normalizeHost(''), '');
});

test('a site covers its subdomains and nothing else', () => {
  const list = { mode: 'list', sites: ['google.com'], blocked: [] };
  assert.equal(settings.isEnabled(list, 'mail.google.com'), true);
  assert.equal(settings.isEnabled(list, 'www.google.com'), true);
  assert.equal(settings.isEnabled(list, 'notgoogle.com'), false);
  assert.equal(settings.isEnabled(list, ''), false);
  const all = { mode: 'all', sites: [], blocked: ['bank.com'] };
  assert.equal(settings.isEnabled(all, 'example.com'), true);
  assert.equal(settings.isEnabled(all, 'my.bank.com'), false);
});

test('only the words that differ are replaced', () => {
  const apply = (from, pieces) => [...pieces].reverse().reduce((text, { start, end, text: part }) => text.slice(0, start) + part + text.slice(end), from);
  const cases = [
    ['I has a apple in the box.', 'I have an apple in the box.'],
    ['see the report now', 'see the full report now'],
    ['please do it now', 'do it'],
    ['one', ''],
    ['', 'one two'],
    ['Hi,\nthis are good\nbye', 'Hi,\nthis is good\nbye'],
    ['one hapy\nhapy two', 'one happy\nhappy two'],
    ['one two\nthree', 'one\ntwo three four'],
    ['same', 'same'],
  ];
  for (const [from, to] of cases) assert.equal(apply(from, changes.pieces(from, to)), to);
  assert.deepEqual(changes.pieces(...cases[0]), [{ start: 2, end: 5, text: 'have' }, { start: 6, end: 7, text: 'an' }]);
  assert.equal(changes.pieces(...cases[6]).length, 2);
  assert.deepEqual(changes.pieces('a\nb', 'a b'), [{ start: 0, end: 3, text: 'a b' }]);
});

test('each site can have its own Improve style', () => {
  const prefs = { style: 'grammar', siteStyles: { 'google.com': 'formal', 'mail.google.com': 'friendly', 'old.com': 'poem' } };
  assert.equal(settings.styleFor(prefs, 'example.com'), 'grammar');
  assert.equal(settings.styleFor(prefs, 'www.google.com'), 'formal');
  assert.equal(settings.styleFor(prefs, 'docs.google.com'), 'formal');
  assert.equal(settings.styleFor(prefs, 'mail.google.com'), 'friendly');
  assert.equal(settings.styleFor(prefs, 'notgoogle.com'), 'grammar');
  assert.equal(settings.styleFor(prefs, 'old.com'), 'grammar');
  assert.equal(settings.styleFor({ style: 'poem', siteStyles: {} }, 'a.com'), 'improve');
  assert.equal(settings.styleFor({ style: 'formal', siteStyles: { 'a.com': 'ask' } }, 'a.com'), 'ask');
  const added = settings.withStyle({ siteStyles: { 'b.com': 'formal' } }, 'https://www.A.com/x', 'shorter');
  assert.deepEqual(added, { siteStyles: { 'a.com': 'shorter', 'b.com': 'formal' } });
  assert.deepEqual(settings.withStyle(added, 'a.com', ''), { siteStyles: { 'b.com': 'formal' } });
});

test('turning a site on and off changes the right list', () => {
  const list = { mode: 'list', sites: ['a.com'], blocked: [] };
  assert.deepEqual(settings.withSite(list, 'www.b.com', true), { sites: ['a.com', 'b.com'] });
  assert.deepEqual(settings.withSite({ ...list, sites: ['b.com'] }, 'mail.b.com', false), { sites: [] });
  const all = { mode: 'all', sites: [], blocked: [] };
  assert.deepEqual(settings.withSite(all, 'b.com', false), { blocked: ['b.com'] });
});

test('language and dialect follow the settings, then the browser', () => {
  assert.equal(settings.speechLang({ lang: '' }, 'en'), 'en-US');
  assert.equal(settings.speechLang({ lang: 'hi-IN' }, 'en'), 'hi-IN');
  assert.equal(settings.dialect({ lang: '', dialect: 'auto' }, 'en-IN'), 4);
  assert.equal(settings.dialect({ lang: 'en-GB', dialect: 'auto' }), 1);
  assert.equal(settings.dialect({ lang: 'en-GB', dialect: '0' }), 0);
});

test('speech gets the right spacing and capitals', () => {
  assert.equal(say('hello world'), 'Hello world');
  assert.equal(say('how are you', 'Hello.'), ' How are you');
  assert.equal(say('and more', 'some text'), ' and more');
  assert.equal(say('and more', 'some text '), 'and more');
  assert.equal(say('i think i know', 'Well,'), ' I think I know');
  assert.equal(say('next', 'line\n'), 'Next');
  assert.equal(say('new', 'a ', { after: 'word' }), 'new ');
  assert.equal(say('iPhone is here'), 'iPhone is here');
  assert.equal(say('cats', '', { sentences: false }), 'cats');
  assert.equal(say('नमस्ते', 'आप', { lang: 'hi-IN' }), ' नमस्ते');
  assert.equal(say('世界', '你好', { lang: 'cmn-Hans-CN' }), '世界');
});

test('the dots of an abbreviation do not end a sentence', () => {
  assert.equal(say('meet me at 5 p.m. tomorrow'), 'Meet me at 5 p.m. tomorrow');
  assert.equal(say('from 9 a.m. to noon'), 'From 9 a.m. to noon');
  assert.equal(say('fruit, e.g. apples'), 'Fruit, e.g. apples');
  assert.equal(say('later, i.e. tomorrow'), 'Later, i.e. tomorrow');
  assert.equal(say('cats vs. dogs'), 'Cats vs. dogs');
  assert.equal(say('it ended at 5 p.m. We left'), 'It ended at 5 p.m. We left');
  assert.equal(say('i saw the program. it was good'), 'I saw the program. It was good');
  assert.equal(say('really? yes! good. ok'), 'Really? Yes! Good. Ok');
  assert.equal(say('at 5 p.m. new line see you'), 'At 5 p.m.\nSee you');
});

test('spoken punctuation becomes marks', () => {
  assert.equal(say('hello comma world full stop'), 'Hello, world.');
  assert.equal(say('are you there question mark'), 'Are you there?');
  assert.equal(say('yes period no period'), 'Yes. No.');
  assert.equal(say('stop semicolon wait'), 'Stop; wait');
  assert.equal(say('stop semi colon wait'), 'Stop; wait');
  assert.equal(say('one new line two'), 'One\nTwo');
  assert.equal(say('one new paragraph two'), 'One\n\nTwo');
  assert.equal(say('comma then', 'Hello'), ', then');
  assert.equal(say('new line', 'Hello', { multiline: false }), ' ');
  assert.equal(say('hello comma', '', { punctuation: false }), 'Hello comma');
});

test('ordinary uses of punctuation words stay words', () => {
  assert.equal(say('it was a long period of time'), 'It was a long period of time');
  assert.equal(say('use a comma here'), 'Use a comma here');
  assert.equal(say('the trial period ends today'), 'The trial period ends today');
  assert.equal(say('periodic checks'), 'Periodic checks');
  assert.equal(say('use a semi colon here'), 'Use a semi colon here');
  assert.equal(say('add a new line here'), 'Add a new line here');
  assert.equal(say('start a new paragraph'), 'Start a new paragraph');
  assert.equal(say('it needs a question mark'), 'It needs a question mark');
  assert.equal(say('remove the exclamation mark'), 'Remove the exclamation mark');
});

test('spoken commands are recognized', () => {
  assert.equal(spoken.format('scratch that', {}).command, 'undo');
  assert.equal(spoken.format('Stop dictation.', {}).command, 'stop');
  assert.equal(spoken.format('please scratch that itch', {}).command, '');
  assert.equal(spoken.format('scratch that', { lang: 'de-DE' }).command, '');
});

const issue = (text, problem, fix, kind = 'Spelling') => {
  const start = text.indexOf(problem);
  return { start, end: start + problem.length, problem, fixes: fix === undefined ? [] : [fix], kind };
};

test('issues move with the text', () => {
  const text = 'I like teh red aple.';
  const issues = [issue(text, 'teh', 'the'), issue(text, 'aple', 'apple')];
  const next = 'I really like teh red aple.';
  assert.deepEqual(changes.shift(issues, text, next).map((i) => next.slice(i.start, i.end)), ['teh', 'aple']);
  // An edited word loses its mark.
  assert.deepEqual(changes.shift(issues, text, 'I like the red aple.').map((i) => i.problem), ['aple']);
  assert.deepEqual(changes.shift(issues, text, ''), []);
});

test('fix all applies every fix and leaves names alone', () => {
  const text = 'teh cat of Priyanshu eat aple';
  const issues = [issue(text, 'teh', 'the'), issue(text, 'Priyanshu', 'Prussia'), issue(text, 'aple', 'apple'), issue(text, 'eat')];
  assert.equal(changes.fixAll(text, issues.filter(changes.isSafe)), 'the cat of Priyanshu eat apple');
  const overlapping = [{ start: 0, end: 7, fixes: ['x'] }, { start: 4, end: 9, fixes: ['y'] }];
  assert.equal(changes.fixAll('0123456789', overlapping), '0123y9');
});

test('AI answers are unwrapped', () => {
  assert.equal(clean('<text>\nHello there.\n</text>', 'helo there'), 'Hello there.');
  assert.equal(clean('Here is the rewritten text:\n\nHello.', 'helo'), 'Hello.');
  assert.equal(clean('"Hello."', 'helo'), 'Hello.');
  assert.equal(clean('"Hello."', '"helo"'), '"Hello."');
  assert.equal(clean('Hello.', ' helo \n'), ' Hello. \n');
});
