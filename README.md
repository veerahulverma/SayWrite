# SayWrite

[![Tests](https://github.com/veerahulverma/SayWrite/actions/workflows/test.yml/badge.svg?branch=main)](https://github.com/veerahulverma/SayWrite/actions/workflows/test.yml)

A free, open-source Chrome extension that works in the text boxes on the sites you choose:

- **Voice typing.** Every text box gets a mic button. Click it and speak.
- **Spelling and grammar.** Mistakes are underlined as you type. Click one to fix it, or fix all at once.
- **Improve.** One click and your text is replaced by a better version. `Ctrl+Z` brings the old one back.

No account, no subscription, no ads, no analytics. See the [privacy policy](PRIVACY.md).

## Install

1. On GitHub, choose **Code > Download ZIP**, then unzip it.
2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose the `extension` folder.
4. The settings page opens. Click **Allow microphone**. You only do this once.
5. Go to a site you want to use, click the SayWrite icon in the toolbar, and turn the switch on.

Chrome 138 or newer. There is nothing to build.

To update, load the new version the same way. It takes the place of the old one, and your settings stay. Versions
before 1.4.0 have to be removed first.

## Use

| | Button | Keys |
| --- | --- | --- |
| Start or stop voice typing | Microphone | `Alt+Shift+D`, or `Esc` to stop |
| See and fix issues | The number | `Alt+Shift+G` fixes all |
| Improve the text, or only the part you selected | Wand | `Alt+Shift+E` |

The wand replaces your text at once and shows a tick when it is done. In settings, choose what it does: **Improve**,
**Fix grammar**, **Shorter**, **Formal** or **Friendly**, for all websites or for single ones (also in the popup). To
see the new text first, choose **Open a pop-up with choices**. Nothing is replaced if you go on typing in the meantime.

In English you can say "comma", "full stop", "question mark", "exclamation mark", "colon", "semicolon",
"new line", "new paragraph", "scratch that" (removes the last phrase) and "stop dictation".

"Fix all" leaves unknown capitalized words alone, because they are usually names. Click a word and choose
**Add to dictionary** to stop marking it.

## What runs where

| Feature | Engine | Where your data goes |
| --- | --- | --- |
| Voice typing | Chrome's speech recognition | To Google's speech service. In settings you can install on-device speech for some languages instead. |
| Spelling and grammar | [Harper](https://github.com/Automattic/harper) | Nowhere. It runs on your computer. |
| Improve, first choice | Chrome's built-in AI (Gemini Nano) | Nowhere. It runs on your computer. |
| Improve, second choice | Gemini API with your own free key | To Google. On the free plan Google may use it to improve its products. |
| Improve, otherwise | Harper's fixes and tidy-up | Nowhere. |

Chrome's built-in AI needs about 22 GB of free disk space to install, and either 16 GB of memory or a graphics card
with more than 4 GB. Open the settings page to see if your computer can run it.

The built-in AI works ahead: it starts loading when you open one of your sites, and rewrites your text each time
you pause, so the better version is usually there when you click. Loading takes 20 seconds or more after starting
Chrome. If you click before that, you get a quick fix first, and the AI version replaces it. This uses the graphics card
while you type. To save power, turn off **Improve while I type** in settings. Text is never sent to Gemini before you click.

SayWrite never attaches to password, one-time-code or payment-card boxes. A web page cannot press its buttons:
only real clicks count. The mic turns itself off after 45 seconds of silence.

It asks for access to all sites because you decide later which sites to use it on. On every other site, a small
script checks your list and stops.

## Limits

- Google Docs, Sheets and Slides draw their text as a picture, so extensions cannot see a text box there.
- Spelling and grammar checks are for English only. Voice typing supports more than 60 languages.
- Harper is a rule-based checker. It finds most typos and common mistakes, but not everything an AI would.
  For that, set the wand to **Fix grammar**.
- Voice typing relies on Google's service in Chrome. Other Chromium browsers may not include it.

## Development

```
extension/
  background.js     loads the UI on sites that are on, handles shortcuts
  content/          runs in the page: finds text boxes, draws the UI, edits text
  offscreen/        one hidden page with the engines: speech, grammar, improve
  popup/, options/  toolbar popup and settings
  lib/              shared code
  vendor/harper/    the grammar engine, copied from npm
```

```
npm install
npm test             # logic, takes about a second
npm run test:chrome  # the real extension in your installed Chrome, with a temporary profile
npm run vendor       # after updating the harper.js version
```

The reasons behind the design are in [docs/PLAN.md](docs/PLAN.md).

## License

MIT. Harper is by Automattic, under the [Apache License 2.0](extension/vendor/harper/LICENSE).
