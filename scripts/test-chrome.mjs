// Runs the Chrome tests in five groups side by side, each in its own Chrome.
import { spawn } from 'node:child_process';

const groups = ['sites', 'grammar', 'voice typing', 'improve at once', 'improve (?!at once)'];
const run = (group) =>
  new Promise((resolve) => {
    const child = spawn(process.execPath, ['--test', '--test-reporter=spec', '--test-timeout=60000', `--test-name-pattern=^${group}`, 'test/chrome.test.js']);
    let output = '';
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (data) => (output += data));
    child.on('close', (code) => resolve({ group, code, output }));
  });

const results = await Promise.all(groups.map(run));
for (const { code, output } of results) {
  // Passing groups print one line per test; failing ones print everything.
  console.log(code ? output : output.split('\n').filter((line) => /✔/.test(line)).join('\n'));
}
process.exitCode = results.some(({ code }) => code) ? 1 : 0;
