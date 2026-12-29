/* Sun and moon slingshot: tap it, slide it, or pull it back like a bow and let go.
   The new theme then floods the screen like ink, starting from the knob. */
(function () {
  const PULL = 46;                 // how far back the string stretches
  const TRAVEL = 52;               // knob distance between day and night
  function releaseAction(offset, travel, moved) {
    if (!moved) return 'slide';
    if (offset <= -14) return 'fling';
    return offset > travel / 2 ? 'slide' : 'stay';
  }
  // A wobbly drop of radius r with a few splashes around it, as an SVG path.
  function blob(x, y, r, phase) {
    const points = 56, n = value => value.toFixed(1);
    const wave = a => 1 + .11 * Math.sin(3 * a + phase) + .07 * Math.sin(7 * a - phase * 1.7) + .035 * Math.sin(13 * a + phase * 2.3);
    let d = '';
    for (let i = 0; i < points; i++) {
      const a = i / points * Math.PI * 2, rr = r * wave(a);
      d += (i ? 'L' : 'M') + n(x + Math.cos(a) * rr) + ' ' + n(y + Math.sin(a) * rr);
    }
    d += 'Z';
    for (let i = 0; i < 9; i++) {
      const a = i * 2.4 + phase * .12, far = r * (1.18 + .16 * Math.sin(i * 1.9 + phase));
      const size = Math.min(r * .09, 26) * (.5 + (i % 3) * .35), cx = x + Math.cos(a) * far, cy = y + Math.sin(a) * far;
      d += `M${n(cx - size)} ${n(cy)}a${n(size)} ${n(size)} 0 1 0 ${n(size * 2)} 0a${n(size)} ${n(size)} 0 1 0 ${n(-size * 2)} 0Z`;
    }
    return d;
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = { releaseAction, blob };
  if (typeof document === 'undefined') return;

  const root = document.documentElement;
  const isDark = () => root.dataset.theme === 'dark';
  const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const switches = [];
  let busy = false;

  function flood(from, apply) {
    if (calm() || !document.startViewTransition) { apply(); return Promise.resolve(); }
    const box = from.getBoundingClientRect(), x = box.left + box.width / 2, y = box.top + box.height / 2;
    const full = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y)) * 1.22;
    root.classList.add('inking');
    const change = document.startViewTransition(apply);
    change.ready.then(() => {
      const grow = [0, .07, .15, .25, .37, .52, .72, 1];
      root.animate(
        { clipPath: grow.map((g, i) => `path('${blob(x, y, 2 + full * g, i * .9)}')`) },
        { duration: 1900, easing: 'cubic-bezier(.35,.1,.65,.95)', fill: 'both', pseudoElement: '::view-transition-new(root)' });
    }).catch(() => {});
    return change.finished.catch(() => {}).then(() => root.classList.remove('inking'));
  }

  function build(button, commit) {
    button.classList.add('bow-switch');
    button.setAttribute('role', 'switch');
    button.innerHTML = '<span class="bow-sky" aria-hidden="true"><i></i><i></i><i></i></span>' +
      '<svg class="bow-string" aria-hidden="true" viewBox="0 0 92 42"><path class="limb"/><path class="cord"/></svg>' +
      '<span class="bow-knob" aria-hidden="true"><b></b></span>';
    const knob = button.querySelector('.bow-knob'), limb = button.querySelector('.limb'), cord = button.querySelector('.cord');
    let x = isDark() ? TRAVEL : 0, start = null, moved = false;

    // x is the knob's place: 0 is day, TRAVEL is night, outside that it is drawing the bow.
    function place(value, lift = 0) {
      x = value;
      const over = value < 0 ? value : value > TRAVEL ? value - TRAVEL : 0;
      const pull = Math.min(Math.abs(over) / PULL, 1);
      knob.style.transform = `translate(${value}px, ${lift}px) scale(${1 + pull * .22}, ${1 - pull * .16})`;
      button.style.setProperty('--pull', pull.toFixed(3));
      if (!over) { limb.setAttribute('d', ''); cord.setAttribute('d', ''); return; }
      const side = over < 0 ? -1 : 1, end = side < 0 ? 24 : 68, tip = end + side * 4 * pull;
      const nock = 21 + value - side * 4, mid = 21 + lift;
      cord.setAttribute('d', `M${tip} -7 L${nock + side * 17} ${mid} L${tip} 49`);
      limb.setAttribute('d', `M${tip} -7 Q${end - side * (30 - 10 * pull)} 21 ${tip} 49`);
    }
    function rest() {
      const to = isDark() ? TRAVEL : 0;
      button.setAttribute('aria-checked', String(isDark()));
      button.setAttribute('aria-label', isDark() ? 'Night theme on' : 'Day theme on');
      place(to);
    }
    function fly(to, hard) {
      const from = x, way = to > from ? 1 : -1, over = hard ? 13 : 4;
      place(to);
      if (calm()) return Promise.resolve();
      return knob.animate([
        { transform: `translateX(${from}px) scale(1.2,.84)` },
        { transform: `translateX(${from + (to - from) * .6}px) translateY(${hard ? -7 : 0}px) scale(${hard ? 1.55 : 1.18},${hard ? .7 : .9})`, offset: .34 },
        { transform: `translateX(${to + way * over}px) scale(.78,1.18)`, offset: .66 },
        { transform: `translateX(${to - way * over * .4}px) scale(1.08,.94)`, offset: .83 },
        { transform: `translateX(${to}px) scale(1)` }
      ], { duration: hard ? 560 : 380, easing: 'ease-out' }).finished.catch(() => {});
    }
    async function toggle(hard) {
      if (busy) { rest(); return; }
      busy = true;
      const theme = isDark() ? 'light' : 'dark';
      await fly(theme === 'dark' ? TRAVEL : 0, hard);
      await flood(knob, () => commit(theme));
      busy = false;
      switches.forEach(one => one());
    }

    button.addEventListener('pointerdown', event => {
      if (busy || event.button > 0) return;
      start = { x: event.clientX, y: event.clientY, at: x };
      moved = false;
      try { button.setPointerCapture(event.pointerId); } catch {}
    });
    button.addEventListener('pointermove', event => {
      if (!start) return;
      const dx = event.clientX - start.x;
      if (!moved && Math.abs(dx) < 5) return;
      moved = true;
      button.classList.add('drawing');
      let to = start.at + dx;
      const back = isDark() ? to - TRAVEL : -to;              // distance pulled beyond the resting end
      if (back > 0) {
        const eased = PULL * (1 - Math.exp(-back / PULL));     // gets harder to pull, like a real string
        to = isDark() ? TRAVEL + eased : -eased;
      } else to = Math.max(0, Math.min(TRAVEL, to));
      place(to, back > 0 ? Math.max(-9, Math.min(9, (event.clientY - start.y) * .25)) : 0);
    });
    function release(cancelled) {
      if (!start) return;
      start = null;
      button.classList.remove('drawing');
      const offset = isDark() ? TRAVEL - x : x;
      const action = cancelled ? 'stay' : releaseAction(offset, TRAVEL, moved);
      if (action === 'stay') { fly(isDark() ? TRAVEL : 0, false); button.style.setProperty('--pull', 0); limb.setAttribute('d', ''); cord.setAttribute('d', ''); return; }
      toggle(action === 'fling');
    }
    button.addEventListener('pointerup', () => release(false));
    button.addEventListener('pointercancel', () => release(true));
    button.addEventListener('click', event => { if (event.detail === 0) toggle(false); });   // keyboard
    switches.push(() => { if (!start) rest(); });
    rest();
  }

  document.addEventListener('DOMContentLoaded', () => {
    const night = document.querySelector('#dayNight');
    if (night) build(night, theme => {
      try { localStorage.setItem('chatterx-theme-choice', theme); } catch {}
      root.dataset.theme = theme;
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'light' ? '#f6f8fd' : '#0a1128');
    });
    const inside = document.querySelector('#appBow');
    // app.js already saves the choice when one of its theme buttons is pressed.
    if (inside) build(inside, theme => document.querySelector(`.theme-option[data-theme="${theme}"]`).click());
    new MutationObserver(() => { if (!busy) switches.forEach(one => one()); })
      .observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  });
})();
