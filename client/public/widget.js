// Slate chat widget loader. Paste before </body> on any website:
//   <script src="https://YOUR-SLATE-SITE/widget.js" data-key="wk_..." async></script>
// Adds a chat button. The chat itself runs in an iframe, so it can't clash with the
// website's own styles or scripts, and the website can't read the conversation.
(function () {
  var script = document.currentScript || document.querySelector('script[src*="widget.js"][data-key]');
  var key = script && script.getAttribute('data-key');
  if (!/^wk_[0-9a-f]{24}$/.test(key || '')) return console.error('Slate: data-key is missing or invalid');
  if (window.__slateWidget) return; // pasted twice
  window.__slateWidget = true;

  var origin = new URL(script.src).origin;
  var frame = null;
  var open = false;

  var style = document.createElement('style');
  style.textContent =
    '.slate-btn{all:initial;position:fixed;right:20px;bottom:20px;width:56px;height:56px;border-radius:50%;background:#1a1a16!important;cursor:pointer;z-index:2147483646;display:flex;align-items:center;justify-content:center;box-shadow:0 8px 24px rgba(0,0,0,.25)}' +
    '.slate-btn:focus-visible{outline:3px solid #5a8b2b;outline-offset:3px}' +
    '.slate-frame{position:fixed;right:20px;bottom:88px;width:380px;height:min(600px,calc(100vh - 108px));border:0;border-radius:18px;background:#fff;z-index:2147483647;box-shadow:0 16px 48px rgba(0,0,0,.25);color-scheme:light}' +
    '.slate-frame[hidden]{display:none}' +
    '@media (max-width:480px){.slate-frame{inset:0;width:100%;height:100%;border-radius:0}}';
  document.head.appendChild(style);

  var button = document.createElement('button');
  button.type = 'button';
  button.className = 'slate-btn';
  button.innerHTML =
    '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.4 8.4 0 0 1-8.5 8.5 8.6 8.6 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8A8.5 8.5 0 0 1 12.5 3 8.4 8.4 0 0 1 21 11.5z"/></svg>';

  function toggle(next) {
    open = next;
    if (open && !frame) {
      frame = document.createElement('iframe');
      frame.className = 'slate-frame';
      frame.title = 'Chat with us';
      frame.allow = 'microphone; autoplay';
      frame.src = origin + '/widget/' + key;
      document.body.appendChild(frame);
    }
    if (frame) frame.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
    button.setAttribute('aria-label', open ? 'Close chat' : 'Open chat');
    if (!open) button.focus();
  }

  button.addEventListener('click', function () { toggle(!open); });
  window.addEventListener('message', function (e) {
    if (frame && e.source === frame.contentWindow && e.origin === origin && e.data === 'slate:close') toggle(false);
  });

  function mount() {
    button.setAttribute('aria-expanded', 'false');
    button.setAttribute('aria-label', 'Open chat');
    document.body.appendChild(button);
  }
  if (document.body) mount();
  else document.addEventListener('DOMContentLoaded', mount);
})();
