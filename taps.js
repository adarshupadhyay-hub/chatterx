/* Tiny taps: small answers to a touch. Decoration only, and off for people who ask for less motion. */
(function () {
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  const EMOJI = { 'save-message': '⭐', 'moment-like': '❤️', 'copy-message': '✓', 'copy-id': '✓' };
  // Drawn on top of the page, so no button's own content is ever touched.
  function puff(className, x, y, content) {
    const node = document.createElement('i');
    node.className = className;
    node.setAttribute('aria-hidden', 'true');
    node.style.left = x + 'px';
    node.style.top = y + 'px';
    node.textContent = content || '';
    (document.querySelector('dialog[open]') || document.body).append(node);
    setTimeout(() => node.remove(), 700);
  }
  document.addEventListener('pointerdown', event => {
    const button = event.target.closest('button, [data-action], [data-view]');
    if (!button || button.disabled || calm.matches) return;
    puff('tap-ring', event.clientX, event.clientY);
    const emoji = EMOJI[button.dataset.action];
    if (emoji) puff('tap-pop', event.clientX, event.clientY, emoji);
    if (button.matches('.send-button')) puff('tap-fly', event.clientX, event.clientY, '➤');
  }, true);

  function countUp(node) {
    const target = Number(node.textContent);
    if (!(target > 1) || calm.matches) return;
    let shown = '0';
    const began = performance.now();
    node.textContent = shown;
    (function frame(now) {
      if (node.textContent !== shown) return; // the app wrote a newer number: leave it
      const part = Math.min(1, (now - began) / 600);
      shown = String(Math.round(target * part));
      node.textContent = shown;
      if (part < 1) requestAnimationFrame(frame);
    })(began);
  }
  document.addEventListener('DOMContentLoaded', () => {
    new MutationObserver(() => {
      if (document.body.dataset.page === 'profile') document.querySelectorAll('.profile-stats strong').forEach(countUp);
    }).observe(document.body, { attributes: true, attributeFilter: ['data-page'] });
    // A tick in the toast when something worked.
    const toast = document.querySelector('#toast');
    new MutationObserver(() => {
      toast.classList.toggle('done', /copied|saved|pinned|sent|updated|added/i.test(toast.textContent) && !/could not|unpinned/i.test(toast.textContent));
    }).observe(toast, { childList: true });
  });
})();
