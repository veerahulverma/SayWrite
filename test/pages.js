// Small pages that cover the kinds of text boxes found on real sites.
const shell = (body, head = '') => `<!doctype html><html lang="en"><meta charset="utf-8"><title>Test</title>
<style>body{font:16px/1.5 Georgia,serif;margin:24px;max-width:760px}input,textarea,[contenteditable]{font:16px/1.5 system-ui;padding:8px;
border:1px solid #999;border-radius:6px;display:block;margin:4px 0 16px;box-sizing:border-box}textarea{width:600px;height:110px}
[contenteditable]{min-height:90px;width:600px}</style>${head}<body>${body}</body></html>`;

export const pages = {
  '/form': shell(`
    <label>Title <input id="title" style="width:420px"></label>
    <label>Short <input id="short" style="width:160px"></label>
    <label>Search <input id="search" type="search" style="width:300px"></label>
    <label>Email <input id="email" type="email" style="width:300px"></label>
    <label>Message <textarea id="message"></textarea></label>
    <label>Rich text</label><div id="rich" contenteditable="true"></div>
    <label>Password <input id="password" type="password" style="width:300px"></label>
    <label>Card <input id="card" autocomplete="cc-number" style="width:300px"></label>
    <label>Code <input id="code" name="otp" style="width:300px"></label>
    <label>Off <input id="off" disabled style="width:300px"></label>
    <script>window.events=[];for(const t of ['input','change'])document.addEventListener(t,e=>events.push([t,e.target.id,e.target.value]))</script>`),
  '/empty': shell('<textarea id="first"></textarea>'),
  '/frame': shell(`<textarea></textarea><iframe id="frame" width="640" height="300"></iframe>
    <script>document.querySelector('#frame').src = 'http://127.0.0.1:' + location.port + '/empty'</script>`),
  '/dialog': shell(`<textarea id="behind"></textarea><button id="open" onclick="document.querySelector('dialog').showModal()">Open</button>
    <dialog style="transform:translateY(10px);width:660px;height:260px"><p>A dialog</p><textarea id="inside"></textarea></dialog>`),
};
export { shell };
