// Runs the real extension in the installed Chrome, with a throwaway profile.
import { mkdtemp, rm } from 'node:fs/promises';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

export const EXTENSION = fileURLToPath(new URL('../extension/', import.meta.url));
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function until(check, what, ms = 8000) {
  const end = Date.now() + ms;
  let last;
  while (Date.now() < end) {
    try {
      last = await check();
      if (last) return last;
    } catch (error) {
      last = error;
    }
    await sleep(50);
  }
  throw new Error(`Timed out waiting for ${what}. Last value: ${last?.stack ?? JSON.stringify(last)}`);
}

/** Serves `pages` ({ '/path': html }) on localhost and 127.0.0.1. */
export async function serve(pages) {
  const server = http.createServer((request, response) => {
    const page = pages[request.url.split('?')[0]];
    response.writeHead(page ? 200 : 404, { 'content-type': 'text/html; charset=utf-8', ...page?.headers });
    response.end(page?.html ?? page ?? 'Not found');
  });
  await new Promise((resolve) => server.listen(0, resolve));
  const { port } = server.address();
  return { port, url: (route, host = 'localhost') => `http://${host}:${port}${route}`, close: () => server.close() };
}

export async function launch({ audio, headless = true, args = [], ...options } = {}) {
  const profile = await mkdtemp(path.join(tmpdir(), 'saywrite-'));
  const browser = await puppeteer.launch({
    channel: 'chrome',
    headless,
    pipe: true,
    enableExtensions: true,
    userDataDir: profile,
    defaultViewport: { width: 1000, height: 720 },
    args: [
      // A made-up microphone. Tests never listen to the real one.
      '--use-fake-device-for-media-stream',
      ...(audio ? ['--use-fake-ui-for-media-stream', `--use-file-for-fake-audio-capture=${audio}`] : []),
      ...args,
    ],
    ...options,
  });
  await browser.installExtension(EXTENSION);
  const worker = await (await browser.waitForTarget((t) => t.type() === 'service_worker' && t.url().endsWith('/background.js'))).worker();
  const id = new URL(worker.url()).hostname;
  return {
    browser,
    id,
    worker,
    set: (change) => worker.evaluate((value) => chrome.storage.sync.set(value), change),
    async offscreen() {
      const target = await browser.waitForTarget((t) => t.url().includes('offscreen/offscreen.html'), { timeout: 10_000 });
      return target.asPage();
    },
    async close() {
      await browser.close();
      await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
    },
  };
}

/** Reads and clicks SayWrite's in-page UI, in the page or in one of its frames. */
export function ui(page, frame = page) {
  const query = (selector) => `saywrite-ui >>> ${selector}`;
  return {
    find: (selector) => frame.$(query(selector)),
    all: (selector) => frame.$$(query(selector)),
    count: async (selector) => (await frame.$$(query(selector))).length,
    text: (selector) => frame.$eval(query(selector), (el) => el.textContent).catch(() => null),
    async click(selector) {
      const el = await until(() => frame.$(query(selector)), selector);
      const box = await el.boundingBox();
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    },
    async clickText(selector, text) {
      for (const el of await frame.$$(query(selector))) {
        if ((await el.evaluate((node) => node.textContent)).trim() !== text) continue;
        const box = await el.boundingBox();
        return page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      }
      throw new Error(`No ${selector} with the text "${text}"`);
    },
  };
}
