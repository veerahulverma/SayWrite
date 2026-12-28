# SayWrite: plan

A free, open-source Chrome extension that puts a microphone in every text box on
the sites you choose, checks spelling and grammar as you type, and improves your
text with one click.

## What it must do

1. Show a mic button in every text box, only on sites the user has turned on.
2. Type what the user says into that box, on any site, including rich editors.
3. Check spelling and grammar automatically and offer one-click fixes.
4. Offer an Improve button that rewrites the text, with a preview or, if the user chose so, at once.
5. Cost nothing, need no account, and be fast.

## Engines

| Job | Engine | Why |
| --- | --- | --- |
| Speech | Chrome's built-in `SpeechRecognition` | Free, no key, streams words live, 100+ languages |
| Grammar | [Harper](https://github.com/Automattic/harper) (WebAssembly, Apache-2.0) | Offline, private, about 10 ms per check |
| Improve, first choice | Chrome's built-in Gemini Nano (Prompt API) | Free, no key, stays on the computer |
| Improve, second choice | Gemini API with the user's own free key | For computers that cannot run Nano |
| Improve, always works | Harper's fixes plus tidy-up | No setup and no AI |

Considered and rejected: the public LanguageTool API. Its terms forbid automated
requests, so it cannot back a checker that runs while you type.

## Shape

```
web page (every frame)            extension
┌───────────────────────┐        ┌────────────────────────────┐
│ gate.js  (tiny)       │ asks → │ background.js              │
│  is this site on?     │        │  injects the UI, shortcuts │
│ editor / ui / main    │        └────────────────────────────┘
│  mic, underlines,     │  port  ┌────────────────────────────┐
│  improve panel        │ ←────→ │ offscreen page             │
└───────────────────────┘        │  speech · Harper · AI      │
                                 └────────────────────────────┘
```

- **One hidden page does the heavy work.** The microphone is allowed once for the
  extension, not once per site. The grammar engine is loaded once, not per tab.
- **Sites that are off only get the gate**, which reads the site list and stops.
- **No server.** There is no backend, account or analytics.

## Safety rules

- Never attach to password, one-time-code or payment-card fields.
- Only real user clicks can start the mic. A page cannot click it by script.
- The mic stops by itself after 45 seconds of silence.
- The Gemini key is readable only by the extension's own pages, not by websites.
- A rewrite is previewed unless the user chose to have it replace the text at once.
  Then it can be undone, and it never replaces text that changed in the meantime.

## Build order

1. Engines in the hidden page: speech, grammar, improve.
2. Reading and editing text in inputs, text areas and rich editors.
3. In-page UI: mic, issue count, underlines, suggestion card, improve panel.
4. Popup (turn on this site) and settings.
5. Tests: unit tests, then the real extension in real Chrome.
