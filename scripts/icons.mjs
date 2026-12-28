// Draws the PNG icons from icon.svg with Chrome: node scripts/icons.mjs
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const icons = new URL('../extension/icons/', import.meta.url);
const svg = await readFile(new URL('icon.svg', icons), 'utf8');
const browser = await puppeteer.launch({ channel: 'chrome' });
const page = await browser.newPage();
for (const size of [16, 32, 48, 128]) {
  await page.setViewport({ width: size, height: size });
  // The Web Store wants 16 px of clear space around the largest icon.
  const zoom = size === 128 ? 0.8 : 1;
  await page.setContent(`<style>body{margin:0}svg{display:block;width:${size}px;height:${size}px;scale:${zoom}}</style>${svg}`);
  await page.screenshot({ path: fileURLToPath(new URL(`${size}.png`, icons)), omitBackground: true });
}
await browser.close();
