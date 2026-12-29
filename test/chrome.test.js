// Runs the real extension in the installed Chrome: npm run test:chrome
// Speech, Gemini and Chrome's AI are replaced with stand-ins, so these tests
// need no microphone, no key and no internet.
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, test } from 'node:test';
import { launch, serve, sleep, ui, until } from './harness.js';
import { pages } from './pages.js';

const TOOLBAR = '.pill[data-active]';

function suite(name, define) {
  describe(name, { concurrency: false }, () => {
    const t = {};
    before(async () => {
      t.site = await serve(pages);
      t.app = await launch();
      await t.app.set({ sites: ['localhost'], lang: 'en-US' });
      t.page = await t.app.browser.newPage();
      t.ui = ui(t.page);
      t.value = (id) => t.page.$eval(id, (el) => el.value ?? el.innerText);
      t.type = async (id, text) => {
        await t.page.click(id);
        await t.page.keyboard.type(text);
      };
      t.issues = async (count) => until(async () => (await t.ui.text(`${TOOLBAR} .issues`)) === String(count), `${count} issues`, 40_000);
      // Let the grammar engine finish loading.
      await t.open('/form');
      await t.type('#message', 'teh');
      await t.issues(1);
    });
    t.open = async (route, host) => {
      await t.page.goto(t.site.url(route, host));
      if (host !== '127.0.0.1') await until(() => t.ui.count('.pill'), 'the mic buttons');
    };
    beforeEach(() => t.open('/form'));
    after(async () => {
      await t.app?.close();
      t.site?.close();
    });
    define(t);
  });
}

// ------------------------------------------------------------------- sites

suite('sites', (t) => {
  test('every ordinary text box gets a mic, private ones do not', async () => {
    await t.page.setViewport({ width: 1000, height: 1200 });
    await until(async () => (await t.ui.count('.pill')) === 6, '6 mics');
    const boxes = await t.page.$$eval('#title,#short,#search,#email,#message,#rich,#password,#card,#code,#off', (els) =>
      els.map((el) => ({ id: el.id, ...el.getBoundingClientRect().toJSON() })),
    );
    const pills = await Promise.all((await t.ui.all('.pill')).map((pill) => pill.boundingBox()));
    const withMic = boxes.filter((b) => pills.some((p) => p.x > b.left && p.x < b.right && p.y >= b.top - 1 && p.y < b.bottom)).map((b) => b.id);
    assert.deepEqual(withMic, ['title', 'short', 'search', 'email', 'message', 'rich']);
    await t.page.setViewport({ width: 1000, height: 720 });
  });

  test('a site that is off is left alone, and can be turned on and off live', async () => {
    await t.open('/form', '127.0.0.1');
    await sleep(700);
    assert.equal(await t.page.$('saywrite-ui'), null);
    await t.app.set({ sites: ['localhost', '127.0.0.1'] });
    await until(() => t.ui.count('.pill'), 'mics after turning on');
    await t.app.set({ sites: ['localhost'] });
    await until(async () => !(await t.page.$('saywrite-ui')), 'mics to go away');
    await t.app.set({ sites: ['localhost', '127.0.0.1'] });
    await until(() => t.ui.count('.pill'), 'mics after turning on again');
    await t.app.set({ sites: ['localhost'] });
  });

  test('frames follow the site in the address bar', async () => {
    // Several times, because frames that navigate while loading are a race.
    for (let i = 0; i < 8; i++) {
      await t.open('/frame');
      const frame = await until(() => t.page.frames().find((f) => f.url().includes('127.0.0.1')), 'the frame');
      await until(() => frame.$('saywrite-ui >>> .pill'), `a mic inside the frame (${i})`, 3000);
    }
  });

  test('settings accept site addresses and refuse other text', async () => {
    const page = await t.app.browser.newPage();
    await page.goto(`chrome-extension://${t.app.id}/options/options.html`);
    await until(() => page.$('#site-list li'), 'the site list');
    await page.type('#site-input', 'not a site');
    await page.keyboard.press('Enter');
    await until(() => page.$('#site-error:not([hidden])'), 'the error');
    await page.$eval('#site-input', (el) => (el.value = ''));
    await page.type('#site-input', 'https://www.Example.com/page');
    await page.keyboard.press('Enter');
    await until(async () => /^example\.com/.test(await page.$eval('#site-list', (el) => el.innerText)), 'the new site');
    const { sites } = await t.app.worker.evaluate(() => chrome.storage.sync.get('sites'));
    assert.deepEqual(sites, ['example.com', 'localhost']);
    await page.close();
  });

  test('text boxes added later get a mic, and removed ones lose it', async () => {
    await t.open('/empty');
    assert.equal(await t.ui.count('.pill'), 1);
    await t.page.evaluate(() => document.body.insertAdjacentHTML('beforeend', '<textarea id="late"></textarea>'));
    await until(async () => (await t.ui.count('.pill')) === 2, 'the new mic');
    await t.page.evaluate(() => document.querySelector('#late').remove());
    await until(async () => (await t.ui.count('.pill')) === 1, 'the mic to go away');
  });

  test('works inside dialogs and does not show through them', async () => {
    await t.open('/dialog');
    assert.equal(await t.ui.count('.pill'), 1);
    await t.page.click('#open');
    await t.page.click('#inside');
    await until(() => t.ui.count(TOOLBAR), 'the toolbar in the dialog');
    await until(async () => (await t.ui.count('.pill')) === 1, 'only the dialog mic');
    await t.page.keyboard.type('teh cat');
    await t.issues(1);
    await t.ui.click(`${TOOLBAR} .issues`);
    await t.ui.clickText('.btn', 'Fix all');
    await until(async () => (await t.value('#inside')) === 'the cat', 'the fix');
  });
});

// ----------------------------------------------------------------- grammar

suite('grammar', (t) => {
  test('marks issues while typing and fixes one with a click', async () => {
    await t.type('#message', 'This is teh best sentance.');
    await t.issues(2);
    await sleep(100);
    await until(async () => (await t.ui.count('.marks i')) === 2, 'two underlines');
    const [mark] = await t.ui.all('.marks i');
    await sleep(900); // the underlines must not be redrawn when nothing changes
    const box = await mark.boundingBox();
    assert.ok(box, 'the underline is still the same element');
    await t.page.mouse.click(box.x + box.width / 2, box.y - 6);
    await until(() => t.ui.count('.panel'), 'the suggestion');
    await t.ui.clickText('.btn', 'the');
    await until(async () => (await t.value('#message')) === 'This is the best sentance.', 'the fix');
    await t.issues(1);
  });

  test('checking is fast once the engine is loaded', async () => {
    await t.type('#message', 'He recieve it');
    const started = Date.now();
    await t.issues(1);
    assert.ok(Date.now() - started < 1000, `took ${Date.now() - started} ms`);
  });

  test('fix all works, tells the page, and can be undone', async () => {
    const text = 'I has a apple. This is teh best sentance i ever writed.';
    await t.type('#message', text);
    await until(() => t.ui.count(`${TOOLBAR} .issues:not([data-count="0"])`), 'issues');
    await t.page.evaluate(() => (window.events.length = 0));
    await t.ui.click(`${TOOLBAR} .issues`);
    await t.ui.clickText('.btn', 'Fix all');
    await until(async () => (await t.value('#message')) === 'I have an apple. This is the best sentence I ever wrote.' ||
      (await t.value('#message')) === 'I have an apple. This is the best sentence I ever written.', 'the fixed text');
    assert.ok((await t.page.evaluate(() => window.events.length)) >= 1);
    await t.page.keyboard.down('Control');
    await t.page.keyboard.press('z');
    await t.page.keyboard.up('Control');
    assert.equal(await t.value('#message'), text);
  });

  test('emoji do not shift the fixes', async () => {
    await t.type('#message', '😀👍🏽 this is teh end 🎉 of teh day');
    await t.issues(2);
    await t.ui.click(`${TOOLBAR} .issues`);
    await t.ui.clickText('.btn', 'Fix all');
    await until(async () => (await t.value('#message')).endsWith('is the end 🎉 of the day'), 'the fix');
  });

  test('fixes in rich text keep the formatting', async () => {
    await t.page.$eval('#rich', (el) => (el.innerHTML = '<p>This is <b>teh best</b> day.</p><ul><li>Second sentance here</li></ul>'));
    await t.page.click('#rich');
    await t.issues(2);
    await t.ui.click(`${TOOLBAR} .issues`);
    await t.ui.clickText('.btn', 'Fix all');
    await until(async () => (await t.page.$eval('#rich', (el) => el.innerHTML)) ===
      '<p>This is <b>the best</b> day.</p><ul><li>Second sentence here</li></ul>', 'the fix');
  });

  test('fix all repeats when one fix reveals another', async () => {
    // Harper first says "teh" needs a capital, and only then that "Teh" is wrong.
    await t.type('#message', 'teh cat is hapy. it sleeps.');
    await until(() => t.ui.count(`${TOOLBAR} .issues:not([data-count="0"])`), 'issues');
    await t.ui.click(`${TOOLBAR} .issues`);
    await t.ui.clickText('.btn', 'Fix all');
    await until(async () => (await t.value('#message')) === 'The cat is happy. it sleeps.', 'all fixes');
  });

  test('ignored and learned words stop being marked', async () => {
    await t.type('#message', 'Ask Flumzee and Zorblax today');
    await t.issues(2);
    await t.ui.click(`${TOOLBAR} .issues`);
    await t.ui.click('.list button');
    await t.ui.clickText('.btn', 'Add to dictionary');
    await t.issues(1);
    // The mark goes away at once; saving the word takes a moment longer.
    const saved = () => t.app.worker.evaluate(() => chrome.storage.local.get({ dictionary: [] }));
    await until(async () => (await saved()).dictionary.join() === 'Flumzee', 'the word to be saved');
    await t.open('/form');
    await t.type('#title', 'Ask Flumzee and Zorblax today');
    await t.issues(1);
  });

  test('other languages are not marked as mistakes', async () => {
    await t.type('#message', 'Mujhe kal office jana hai aur mera kaam abhi baaki hai yaar');
    await sleep(900);
    assert.equal(await t.ui.count('.marks i'), 0);
    await t.ui.click(`${TOOLBAR} .issues`);
    assert.match(await t.ui.text('.panel'), /does not look like English/);
  });

  test('grammar can be turned off', async () => {
    await t.app.set({ grammar: false });
    await t.type('#message', 'teh cat');
    await sleep(800);
    assert.equal(await t.ui.count('.marks i'), 0);
    await t.app.set({ grammar: true });
    await t.issues(1);
  });
});

// ------------------------------------------------------------------ speech

/** Swaps the speech engine for one that says what the test tells it to. */
const fakeSpeech = async (t) => {
  await until(() => t.app.offscreen(), 'the hidden page');
  const hidden = await t.app.offscreen();
  await hidden.evaluate(() => {
    navigator.permissions.query = async () => ({ state: globalThis.micState ?? 'granted' });
    globalThis.webkitSpeechRecognition = class extends EventTarget {
      start() {
        globalThis.speech = this;
        this.results = [];
        globalThis.starts = (globalThis.starts ?? 0) + 1;
        setTimeout(() => this.onaudiostart?.());
      }
      stop() {
        setTimeout(() => this.onend?.());
      }
      hear(transcript, isFinal) {
        if (this.results.at(-1)?.isFinal === false) this.results.pop();
        this.results.push(Object.assign([{ transcript }], { isFinal }));
        this.onresult({ results: this.results });
      }
    };
  });
  return {
    hidden,
    hear: (text, isFinal = true) => hidden.evaluate((a, b) => globalThis.speech.hear(a, b), text, isFinal),
    listening: () => until(async () => (await t.ui.text('.bubble p')) === 'Listening…', 'listening'),
  };
};

suite('voice typing', (t) => {
  test('types into a text box, with live words and punctuation', async () => {
    const speech = await fakeSpeech(t);
    await t.page.click('#message');
    await t.ui.click(`${TOOLBAR} .mic`);
    await speech.listening();
    await speech.hear('hello wor', false);
    await until(async () => (await t.ui.text('.bubble p')) === 'hello wor', 'live words');
    const caption = await (await t.ui.find('.bubble')).boundingBox();
    const stopButton = await (await t.ui.find(`${TOOLBAR} .mic`)).boundingBox();
    assert.ok(caption.width > 60 && caption.height < 45, 'the caption fits on one line');
    assert.ok(caption.y > stopButton.y + stopButton.height, 'the caption does not cover the stop button');
    assert.equal(await t.value('#message'), '');
    await speech.hear('hello world comma how are you question mark');
    await speech.hear(' i am fine');
    await until(async () => (await t.value('#message')) === 'Hello world, how are you? I am fine', 'the text');
    await speech.hear('scratch that');
    await until(async () => (await t.value('#message')) === 'Hello world, how are you?', 'undo');
    await speech.hear('stop dictation');
    await until(async () => (await t.ui.count('.bubble')) === 0, 'the end');
  });

  test('keeps the last words when stopped early', async () => {
    const speech = await fakeSpeech(t);
    await t.ui.click('.pill .mic'); // the first box, without focusing it first
    await speech.listening();
    await speech.hear('almost done', false);
    await t.ui.click(`${TOOLBAR} .mic`);
    await until(async () => (await t.value('#title')) === 'Almost done', 'the last words');
  });

  test('types at the cursor in rich text and in email boxes', async () => {
    const speech = await fakeSpeech(t);
    await t.page.$eval('#rich', (el) => (el.innerHTML = '<p>One <b>two</b></p><p>three</p>'));
    await t.page.evaluate(() => {
      document.querySelector('#rich').focus();
      getSelection().collapse(document.querySelector('#rich b').firstChild, 3);
    });
    await until(() => t.ui.count(TOOLBAR), 'the toolbar');
    await t.ui.click(`${TOOLBAR} .mic`);
    await speech.listening();
    await speech.hear('and a half');
    await until(async () => (await t.value('#rich')).startsWith('One two and a half\n'), 'rich text');
    await t.page.click('#email');
    await speech.hear('me@example.com');
    await until(async () => (await t.value('#email')) === 'me@example.com', 'the email address');
    await t.page.keyboard.press('Escape');
    await until(async () => (await t.ui.count('.bubble')) === 0, 'Escape to stop it');
  });

  test('carries on when Chrome ends the session', async () => {
    const speech = await fakeSpeech(t);
    await t.page.click('#message');
    await t.ui.click(`${TOOLBAR} .mic`);
    await speech.listening();
    await speech.hear('one');
    await speech.hidden.evaluate(() => {
      globalThis.starts = 0;
      globalThis.speech.onend();
    });
    await until(() => speech.hidden.evaluate(() => globalThis.starts === 1), 'a new session');
    await speech.hear('two');
    await until(async () => (await t.value('#message')) === 'One two', 'both parts');
    await t.page.keyboard.press('Escape');
  });

  test('a page cannot start the mic by script', async () => {
    const speech = await fakeSpeech(t);
    await speech.hidden.evaluate(() => (globalThis.starts = 0));
    await t.page.evaluate(() => {
      for (const button of document.querySelector('saywrite-ui').shadowRoot.querySelectorAll('.mic')) button.click();
    });
    await sleep(500);
    assert.equal(await speech.hidden.evaluate(() => globalThis.starts), 0);
  });

  test('asks for the microphone when it is not allowed yet', async () => {
    const speech = await fakeSpeech(t);
    await speech.hidden.evaluate(() => (globalThis.micState = 'prompt'));
    await t.page.click('#message');
    await t.ui.click(`${TOOLBAR} .mic`);
    await until(async () => (await t.ui.text('.bubble'))?.includes('Allow microphone'), 'the request');
    await speech.hidden.evaluate(() => (globalThis.micState = 'granted'));
  });
});

// ----------------------------------------------------------------- improve

suite('improve', (t) => {
  /** Puts a stand-in for Chrome's AI in a fresh hidden page. */
  async function fakeAI(options = {}) {
    await t.app.worker.evaluate(() => chrome.offscreen.closeDocument()).catch(() => {});
    await t.app.worker.evaluate(() => chrome.storage.local.remove('geminiKey'));
    await t.open('/form');
    // The grammar engine starts again with the page. Wait for it, as in suite().
    await t.type('#message', 'teh');
    await t.issues(1);
    await t.open('/form');
    const hidden = await t.app.offscreen();
    await hidden.evaluate(({ loaded, slow }) => {
      globalThis.prompts = [];
      globalThis.stopped = 0;
      const session = () => ({
        clone: async () => session(),
        destroy() {},
        async *promptStreaming(prompt, { signal }) {
          globalThis.prompts.push(prompt);
          yield 'A much ';
          if (slow) {
            await new Promise((resolve, reject) => {
              globalThis.finishWriting = resolve;
              signal.addEventListener('abort', () => reject(signal.reason, globalThis.stopped++));
            });
          }
          yield 'better text.';
        },
      });
      globalThis.LanguageModel = {
        availability: async () => 'available',
        create: () => new Promise((resolve) => {
          globalThis.finishLoading = () => resolve(session());
          if (loaded) globalThis.finishLoading();
        }),
      };
    }, options);
    return hidden;
  }
  const prompts = (hidden) => hidden.evaluate(() => globalThis.prompts);

  // Most tests are about the pop-up. Those named "at once" are about working without it.
  before(() => t.app.set({ style: 'ask' }));

  test('at once: what a new user gets, and nothing opens', async () => {
    await t.app.worker.evaluate(() => chrome.storage.sync.remove('style'));
    await t.app.set({ engine: 'basic' });
    await t.type('#message', 'teh  cat is hapy . it sleeps');
    await t.ui.click(`${TOOLBAR} .improve`);
    // Look all the time: nothing may open, not even for a moment.
    const opened = [];
    const watch = (async () => {
      for (const end = Date.now() + 1500; Date.now() < end; ) opened.push(await t.ui.count('.panel, .bubble'));
    })();
    await working('#message', 'The cat is happy. It sleeps');
    await until(() => t.ui.find('.pill[data-done] .improve[title="Improved"]'), 'the tick on the button');
    await watch;
    assert.ok(opened.length > 20 && opened.every((count) => count === 0), `looked ${opened.length} times`);
    await until(async () => !(await t.ui.count('.pill[data-done]')), 'the wand to come back');
    await undo();
    await working('#message', 'teh  cat is hapy . it sleeps');
    await t.app.set({ style: 'ask' });
  });

  const undo = async () => {
    await t.page.keyboard.down('Control');
    await t.page.keyboard.press('z');
    await t.page.keyboard.up('Control');
  };

  const result = (text) => until(async () => (await t.ui.text('.result')) === text && (await t.ui.count('.panel .btn.main:not([disabled])')), text);

  test('works with no AI at all', async () => {
    await t.app.set({ engine: 'basic' });
    await t.type('#message', 'teh  cat is hapy . it sleeps');
    await t.ui.click(`${TOOLBAR} .improve`);
    await result('The cat is happy. It sleeps');
    await t.ui.clickText('.btn', 'Replace');
    await until(async () => (await t.value('#message')) === 'The cat is happy. It sleeps', 'the new text');
  });

  test('shows a quick fix while Chrome’s AI starts, then the AI version', async () => {
    const hidden = await fakeAI();
    await t.app.set({ engine: 'auto' });
    await t.type('#message', 'teh text');
    await t.ui.click(`${TOOLBAR} .improve`);
    await result('The text');
    assert.match(await t.ui.text('.panel .note'), /AI is starting/);
    await hidden.evaluate(() => globalThis.finishLoading());
    await result('A much better text.');
    assert.match((await prompts(hidden))[0], /<text>\nteh text\n<\/text>/);
    await t.ui.clickText('.btn', 'Shorter');
    await until(async () => (await prompts(hidden)).some((prompt) => /much shorter/.test(prompt)), 'the other style');
    await t.page.keyboard.press('Escape');
    await until(async () => !(await t.ui.count('.panel')), 'Escape to close it');
  });

  test('has the AI version ready before the click', async () => {
    const hidden = await fakeAI({ loaded: true });
    await t.app.set({ engine: 'auto' });
    await t.type('#message', 'this are my message');
    await until(async () => (await prompts(hidden)).length === 1, 'the work to start without a click');
    await sleep(100);
    await t.ui.click(`${TOOLBAR} .improve`);
    const clicked = Date.now();
    await result('A much better text.');
    assert.ok(Date.now() - clicked < 400, `it took ${Date.now() - clicked} ms`);
    // The other styles follow while the panel is open, each one once.
    await until(async () => (await prompts(hidden)).length === 5, 'the other styles');
    await t.ui.clickText('.btn', 'Formal');
    await result('A much better text.');
    assert.equal((await prompts(hidden)).length, 5);
    await t.ui.clickText('.btn', 'Replace');
    await until(async () => (await t.value('#message')) === 'A much better text.', 'the new text');
    await sleep(900);
    assert.equal((await prompts(hidden)).length, 5, 'improved text is not improved again');
  });

  test('typing on stops the work on the old text', async () => {
    const hidden = await fakeAI({ loaded: true, slow: true });
    await t.app.set({ engine: 'auto' });
    await t.type('#message', 'this are my message');
    await until(async () => (await prompts(hidden)).length === 1, 'the first version');
    await t.page.keyboard.type(' to you');
    await until(async () => (await prompts(hidden)).length === 2, 'the second version');
    assert.equal(await hidden.evaluate(() => globalThis.stopped), 1);
    // Clicking joins the work in progress. The rest of the old text shows until it is replaced.
    await t.ui.click(`${TOOLBAR} .improve`);
    await until(async () => (await t.ui.text('.result')) === 'A much my message to you', 'both texts');
    assert.equal(await t.ui.count('.panel .btn.main:not([disabled])'), 0);
    await hidden.evaluate(() => globalThis.finishWriting());
    await result('A much better text.');
    assert.equal((await prompts(hidden)).filter((prompt) => /to you/.test(prompt) && /clear, natural/.test(prompt)).length, 1);
  });

  const working = (id, text) => until(async () => (await t.value(id)) === text, text);
  const bubble = (pattern) => until(async () => pattern.test((await t.ui.text('.bubble')) ?? ''), `the message ${pattern}`);

  test('at once: the chosen kind, also for one website', async () => {
    const hidden = await fakeAI({ loaded: true });
    await t.app.set({ engine: 'auto', style: 'grammar' });
    await t.type('#message', 'this are my message');
    await until(async () => /^Fix only spelling/.test((await prompts(hidden))[0]), 'the chosen version to be prepared');
    await sleep(100);
    await t.ui.click(`${TOOLBAR} .improve`);
    const clicked = Date.now();
    await working('#message', 'A much better text.');
    assert.ok(Date.now() - clicked < 400, `it took ${Date.now() - clicked} ms`);
    assert.equal(await t.ui.count('.panel'), 0);
    await until(() => t.ui.find(`${TOOLBAR} .improve[title="Grammar fixed"]`), 'the tick');
    assert.equal(await t.ui.count('.bubble'), 0);
    assert.equal((await prompts(hidden)).length, 1, 'no other version is written');
    await undo();
    await working('#message', 'this are my message');

    // One site differs: chosen on the settings page, used at once in the open tab.
    const options = await t.app.browser.newPage();
    await options.goto(`chrome-extension://${t.app.id}/options/options.html`);
    assert.equal(await options.$eval('#style', (el) => el.value), 'grammar');
    await options.type('#style-site', 'http://localhost/form');
    await options.select('#style-choice', 'formal');
    await options.click('#style-form button');
    await until(async () => /^localhost/.test(await options.$eval('#style-list', (el) => el.innerText).catch(() => '')), 'the new row');
    await options.close();
    await t.page.bringToFront();
    await t.type('#title', 'this are my title');
    await until(() => t.ui.find(`${TOOLBAR} .improve[title="Improve this text: Formal"]`), 'the new label');
    await t.ui.click(`${TOOLBAR} .improve`);
    await working('#title', 'A much better text.');
    await until(() => t.ui.find(`${TOOLBAR} .improve[title="Made formal"]`), 'the tick');
    assert.equal(await t.ui.count('.panel, .bubble'), 0);

    // The popup shows it and can go back to the usual choice.
    const popup = await t.app.browser.newPage();
    await popup.evaluateOnNewDocument(() => {
      chrome.tabs.query = async () => [{ id: 1, url: 'http://localhost/form' }];
    });
    await popup.goto(`chrome-extension://${t.app.id}/popup/popup.html`);
    await until(async () => (await popup.$eval('#style', (el) => el.value)) === 'formal', 'the choice in the popup');
    assert.equal(await popup.$eval('#style', (el) => el.options[0].text), 'Usual: Fix grammar');
    await popup.select('#style', '');
    await until(async () => {
      const { siteStyles } = await t.app.worker.evaluate(() => chrome.storage.sync.get('siteStyles'));
      return Object.keys(siteStyles).length === 0;
    }, 'the site to follow the usual choice again');
    await popup.close();
  });

  test('at once: keeps links, and leaves text alone that changed', async () => {
    const hidden = await fakeAI({ loaded: true, slow: true });
    await t.app.set({ engine: 'auto', style: 'grammar' });
    await t.page.$eval('#rich', (el) => (el.innerHTML = '<p>A mch <a href="/x">bad</a> txt.</p>'));
    await t.page.click('#rich');
    await until(() => t.ui.count(TOOLBAR), 'the toolbar');
    await t.ui.click(`${TOOLBAR} .improve`);
    await until(() => t.ui.count('.pill[data-working]'), 'the button to show that it works');
    await until(async () => (await prompts(hidden)).length === 1, 'the request');
    await hidden.evaluate(() => globalThis.finishWriting());
    await working('#rich', 'A much better text.');
    assert.equal(await t.page.$eval('#rich a', (el) => el.textContent), 'better');
    await until(async () => !(await t.ui.count('.pill[data-working]')), 'the button to rest');
    // Three words were replaced one by one. One undo brings them all back.
    await undo();
    await working('#rich', 'A mch bad txt.');
    assert.equal(await t.page.$eval('#rich a', (el) => el.textContent), 'bad');

    await t.type('#message', 'this are my message');
    await t.ui.click(`${TOOLBAR} .improve`);
    await until(async () => (await prompts(hidden)).length === 2, 'the second request');
    await t.page.keyboard.type(' to you');
    await bubble(/went on typing/);
    await hidden.evaluate(() => globalThis.finishWriting());
    await sleep(300);
    assert.equal(await t.value('#message'), 'this are my message to you');
  });

  test('at once: does not wait for the AI to start', async () => {
    const hidden = await fakeAI();
    await t.app.set({ engine: 'auto', style: 'improve' });
    await t.type('#message', 'teh text');
    await t.ui.click(`${TOOLBAR} .improve`);
    await working('#message', 'The text');
    assert.ok(await t.ui.count('.pill[data-working]'), 'the button shows that more is coming');
    await hidden.evaluate(() => globalThis.finishLoading());
    await working('#message', 'A much better text.');
    assert.equal(await t.ui.count('.panel, .bubble'), 0);
    // Both steps are undone at once, and what was typed before stays.
    await undo();
    await working('#message', 'teh text');
    // After more typing, undo belongs to the page again.
    await t.ui.click(`${TOOLBAR} .improve`);
    await working('#message', 'A much better text.');
    await t.page.keyboard.type(' ok');
    await undo();
    assert.match(await t.value('#message'), /^A much better text\./);
    await t.app.set({ style: 'ask' });
  });

  test('works ahead only on this computer, and only when that is on', async () => {
    const hidden = await fakeAI({ loaded: true });
    await hidden.evaluate(() => {
      globalThis.realFetch ??= globalThis.fetch;
      globalThis.sent = 0;
      globalThis.fetch = (...request) => {
        if (String(request[0]).includes('generativelanguage')) globalThis.sent++;
        return globalThis.realFetch(...request);
      };
    });
    await t.app.worker.evaluate(() => chrome.storage.local.set({ geminiKey: 'test-key' }));
    await t.app.set({ engine: 'gemini' });
    await sleep(200);
    await t.type('#message', 'this are my message');
    await sleep(900);
    assert.equal(await hidden.evaluate(() => globalThis.sent), 0);
    await t.app.set({ engine: 'auto', prepare: false });
    await sleep(200);
    await t.page.keyboard.type(' to you');
    await sleep(900);
    assert.equal((await prompts(hidden)).length, 0);
    await t.app.set({ prepare: true });
  });

  test('keeps paragraphs and tells editors before changing their text', async () => {
    await t.app.set({ engine: 'basic' });
    await t.page.$eval('#rich', (el) => {
      el.innerHTML = '<p>First hapy line.</p><p>Second hapy line.</p>';
      window.seen = [];
      for (const type of ['paste', 'beforeinput']) el.addEventListener(type, () => window.seen.push(type));
    });
    await t.page.click('#rich');
    await until(() => t.ui.count(TOOLBAR), 'the toolbar');
    await t.ui.click(`${TOOLBAR} .improve`);
    await result('First happy line.\nSecond happy line.');
    await t.ui.clickText('.btn', 'Replace');
    await until(async () => /^First happy line\.\n+Second happy line\.$/.test((await t.value('#rich')).trim()), 'both paragraphs');
    assert.deepEqual(await t.page.evaluate(() => window.seen.slice(0, 2)), ['paste', 'beforeinput']);
  });

  test('improves only the selected text', async () => {
    await t.app.set({ engine: 'basic' });
    await t.type('#message', 'Keep teh first. fix teh second.');
    await t.page.$eval('#message', (el) => el.setSelectionRange(16, 31));
    await t.ui.click(`${TOOLBAR} .improve`);
    await result('Fix the second.');
    await t.ui.clickText('.btn', 'Replace');
    await until(async () => (await t.value('#message')) === 'Keep teh first. Fix the second.', 'only the selection to change');
  });

  test('does not replace text that has changed', async () => {
    await t.type('#message', 'teh cat');
    await t.ui.click(`${TOOLBAR} .improve`);
    await result('The cat');
    await t.page.$eval('#message', (el) => (el.value = 'something else'));
    await t.ui.clickText('.btn', 'Replace');
    await until(async () => /has changed/.test(await t.ui.text('.panel .warning')), 'the warning');
    assert.equal(await t.value('#message'), 'something else');
  });

  test('Gemini: streams, and falls back with a reason when the key is wrong', async () => {
    const hidden = await t.app.offscreen();
    await hidden.evaluate(() => {
      const line = (text) => `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] })}\r\n\r\n`;
      globalThis.realFetch ??= globalThis.fetch;
      globalThis.fetch = async (url, options) => {
        if (!String(url).includes('generativelanguage')) return globalThis.realFetch(url, options);
        globalThis.request = { url: String(url), key: options.headers['x-goog-api-key'] };
        return globalThis.badKey ? new Response('{}', { status: 400 }) : new Response(line('Hello ') + line('from Gemini.'));
      };
    });
    await t.app.worker.evaluate(() => chrome.storage.local.set({ geminiKey: 'test-key' }));
    await t.app.set({ engine: 'gemini' });
    await sleep(200);
    await t.type('#message', 'helo');
    await t.ui.click(`${TOOLBAR} .improve`);
    await result('Hello from Gemini.');
    const request = await hidden.evaluate(() => globalThis.request);
    assert.equal(request.key, 'test-key');
    assert.ok(!request.url.includes('test-key'));
    await hidden.evaluate(() => (globalThis.badKey = true));
    await t.ui.clickText('.btn', 'Formal');
    await until(async () => /Check the API key/.test(await t.ui.text('.panel .warning')), 'the reason');
  });

  test('keyboard shortcuts act on the focused text box', async () => {
    // Chrome handles the keys itself, so this starts where Chrome reports them.
    const press = (name) => t.app.worker.evaluate(async (command) => {
      const [tab] = await chrome.tabs.query({ url: 'http://localhost/*' });
      chrome.commands.onCommand.dispatch(command, tab);
    }, name);
    await t.app.set({ engine: 'basic' });
    await t.type('#message', 'teh cat');
    await t.issues(1);
    await press('fix');
    await until(async () => (await t.value('#message')) === 'the cat', 'the fix');
    await press('improve');
    await result('The cat');
    await t.page.keyboard.press('Escape');
    await press('dictate');
    await until(async () => /Starting|microphone/.test((await t.ui.text('.bubble')) ?? ''), 'voice typing to react');
  });

  test('web pages cannot read the key', async () => {
    const readable = await t.app.worker.evaluate(async (url) => {
      const [tab] = await chrome.tabs.query({ url: `${url}*` });
      const [{ result }] = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: async () => {
          const config = await chrome.runtime.sendMessage({ type: 'config' });
          const local = await chrome.storage.local.get('geminiKey').catch(() => 'blocked');
          return { config, local };
        },
      });
      return result;
    }, `http://localhost/`);
    assert.deepEqual(readable, { config: null, local: 'blocked' });
  });
});
