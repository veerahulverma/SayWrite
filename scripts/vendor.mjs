// Copies the Harper grammar engine from node_modules into the extension.
// Run after updating the harper.js version: npm run vendor
import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';

const from = new URL('../node_modules/harper.js/', import.meta.url);
const to = new URL('../extension/vendor/harper/', import.meta.url);

await rm(to, { recursive: true, force: true });
await mkdir(to, { recursive: true });

const wanted = /^(index\.js|slimBinary\.js|BinaryModule-.+\.js|harper_wasm_slim_bg\.wasm)$/;
for (const name of await readdir(new URL('dist/', from))) {
  if (wanted.test(name)) await cp(new URL(`dist/${name}`, from), new URL(name, to));
}
await cp(new URL('LICENSE', from), new URL('LICENSE', to));

const { version } = JSON.parse(await readFile(new URL('package.json', from), 'utf8'));
await writeFile(new URL('VERSION', to), `harper.js ${version}\nhttps://github.com/Automattic/harper\n`);
console.log(`Copied harper.js ${version}`);
