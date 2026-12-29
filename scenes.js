/* Animated backgrounds, one per page. Orbit draws its own sky, so it gets none. */
(function () {
  const PAGES = { chats: 'bubbles', moments: 'lights', discover: 'radar', capsules: 'sand', profile: 'aurora', orbit: null };
  const sceneFor = page => (page in PAGES ? PAGES[page] : PAGES.chats);
  if (typeof module !== 'undefined' && module.exports) module.exports = { sceneFor };
  if (typeof document === 'undefined') return;

  const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  // A fixed pseudo-random number per particle, so nothing needs storing.
  const rand = (i, salt) => { const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453; return x - Math.floor(x); };
  const wrap = (value, size) => ((value % size) + size) % size;
  const rgba = (rgb, a) => `rgba(${rgb},${a})`;
  const isLight = () => document.documentElement.dataset.theme === 'light';
  // Big soft clouds of colour drifting slowly behind every light page.
  function clouds(c, w, h, t) {
    [[.08, .14, BLUE], [.94, .38, VIOLET], [.14, .8, MINT], [.82, .9, BLUE]].forEach(([x, y, rgb], i) => {
      glow(c, w * x + Math.sin(t * .16 + i * 2) * 60, h * y + Math.cos(t * .13 + i) * 50, Math.max(150, Math.min(w, h) * .45), rgb, .17);
    });
  }
  function dot(c, x, y, r, fill) { c.fillStyle = fill; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); }
  function glow(c, x, y, r, rgb, a) {
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, rgba(rgb, a)); g.addColorStop(1, rgba(rgb, 0));
    dot(c, x, y, r, g);
  }
  const VIOLET = '124,92,255', PINK = '255,107,157', BLUE = '47,160,240', AMBER = '255,184,70', MINT = '61,220,151';

  const SCENES = {
    // Messages: speech bubbles floating up
    bubbles(c, w, h, t) {
      for (let i = 0; i < 16; i++) {
        const s = 16 + rand(i, 1) * 34, rgb = [VIOLET, PINK, BLUE][i % 3];
        const y = h + 70 - wrap(t * (14 + rand(i, 2) * 22) + rand(i, 3) * (h + 140), h + 140);
        const x = rand(i, 4) * w + Math.sin(t * .6 + i) * 18;
        c.fillStyle = rgba(rgb, .1); c.strokeStyle = rgba(rgb, .34); c.lineWidth = 1.5;
        c.beginPath();
        c.roundRect(x, y, s * 1.5, s, s * .45);
        const tail = i % 2 ? x + s * 1.2 : x + s * .3;
        c.moveTo(tail, y + s); c.lineTo(tail + (i % 2 ? 5 : -5), y + s + 8); c.lineTo(tail + (i % 2 ? -9 : 9), y + s);
        c.fill(); c.stroke();
        for (let d = 0; d < 3; d++) dot(c, x + s * (.42 + d * .33), y + s / 2, s * .07, rgba(rgb, .3 + .3 * Math.max(0, Math.sin(t * 3 - d + i))));
      }
    },
    // Inside a chat: paper planes crossing with a dotted trail
    planes(c, w, h, t) {
      for (let i = 0; i < 6; i++) {
        const x = wrap(t * (26 + rand(i, 1) * 24) + rand(i, 2) * (w + 200), w + 200) - 100;
        const y = rand(i, 3) * h + Math.sin(x / 70 + i) * 26, tilt = Math.cos(x / 70 + i) * .35;
        for (let d = 1; d < 9; d++) dot(c, x - d * 13, rand(i, 3) * h + Math.sin((x - d * 13) / 70 + i) * 26, 1.6, rgba(VIOLET, .34 - d * .035));
        c.save(); c.translate(x, y); c.rotate(tilt); c.fillStyle = rgba(i % 2 ? PINK : VIOLET, .34);
        c.beginPath(); c.moveTo(13, 0); c.lineTo(-10, -9); c.lineTo(-4, 0); c.lineTo(-10, 9); c.closePath(); c.fill(); c.restore();
      }
    },
    // Moments: soft camera lights and twinkles
    lights(c, w, h, t) {
      for (let i = 0; i < 18; i++) {
        const r = 24 + rand(i, 1) * 70, x = wrap(rand(i, 2) * w + t * (4 + rand(i, 3) * 9), w + 180) - 90;
        const y = rand(i, 4) * h + Math.sin(t * .4 + i) * 24;
        glow(c, x, y, r, [PINK, AMBER, VIOLET][i % 3], .14 + .1 * Math.sin(t * .9 + i * 2));
      }
      for (let i = 0; i < 24; i++) {
        const a = Math.max(0, Math.sin(t * 1.6 + i * 1.7)), x = rand(i, 5) * w, y = rand(i, 6) * h, s = 2 + 5 * a;
        c.strokeStyle = rgba(AMBER, a * .7); c.lineWidth = 1.2;
        c.beginPath(); c.moveTo(x - s, y); c.lineTo(x + s, y); c.moveTo(x, y - s); c.lineTo(x, y + s); c.stroke();
      }
    },
    // Discover: a radar sweeping for people
    radar(c, w, h, t) {
      const cx = w / 2, cy = h * .46, max = Math.max(w, h) * .62;
      c.lineWidth = 1.4;
      for (let i = 0; i < 5; i++) {
        const p = wrap(t * .11 + i / 5, 1);
        c.strokeStyle = rgba(BLUE, .34 * (1 - p)); c.beginPath(); c.arc(cx, cy, p * max, 0, 7); c.stroke();
      }
      const angle = t * .7;
      for (let i = 0; i < 16; i++) {
        c.fillStyle = rgba(MINT, .09 * (1 - i / 16));
        c.beginPath(); c.moveTo(cx, cy); c.arc(cx, cy, max * .75, angle - (i + 1) * .05, angle - i * .05); c.fill();
      }
      for (let i = 0; i < 12; i++) {
        const a = rand(i, 1) * Math.PI * 2, d = 50 + rand(i, 2) * max * .6;
        const lit = 1 - wrap(angle - a, Math.PI * 2) / (Math.PI * 2);
        dot(c, cx + Math.cos(a) * d, cy + Math.sin(a) * d, 3 + lit * 3, rgba(i % 2 ? PINK : MINT, .15 + lit * lit * .65));
      }
    },
    // Capsules: golden time-sand drifting down past slow clock faces
    sand(c, w, h, t) {
      [[w * .86, h * .2, 90], [w * .1, h * .74, 120]].forEach(([x, y, r], n) => {
        c.strokeStyle = rgba(AMBER, .2); c.lineWidth = 2;
        c.beginPath(); c.arc(x, y, r, 0, 7); c.stroke();
        for (let k = 0; k < 12; k++) dot(c, x + Math.cos(k * Math.PI / 6) * (r - 10), y + Math.sin(k * Math.PI / 6) * (r - 10), 2, rgba(AMBER, .3));
        [[.35, .75], [.035, .5]].forEach(([speed, length]) => {
          const a = t * speed + n;
          c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(a) * r * length, y + Math.sin(a) * r * length); c.stroke();
        });
      });
      for (let i = 0; i < 80; i++) {
        const y = wrap(t * (12 + rand(i, 1) * 26) + rand(i, 2) * h, h), x = rand(i, 3) * w + Math.sin(t + i) * 8;
        dot(c, x, y, .8 + rand(i, 4) * 2.2, rgba(AMBER, .2 + .4 * Math.abs(Math.sin(t * 1.4 + i))));
      }
    },
    // Profile: aurora ribbons
    aurora(c, w, h, t) {
      [VIOLET, MINT, PINK].forEach((rgb, i) => {
        const base = h * (.16 + i * .27);
        const g = c.createLinearGradient(0, base - 80, 0, base + 150);
        g.addColorStop(0, rgba(rgb, 0)); g.addColorStop(.4, rgba(rgb, .2)); g.addColorStop(1, rgba(rgb, 0));
        c.fillStyle = g; c.beginPath(); c.moveTo(0, h);
        for (let x = 0; x <= w + 20; x += 20) c.lineTo(x, base + Math.sin(x / 130 + t * (.5 + i * .15) + i * 2) * 48 + Math.sin(x / 61 - t * .3) * 18);
        c.lineTo(w, h); c.fill();
      });
      for (let i = 0; i < 40; i++) dot(c, rand(i, 1) * w, rand(i, 2) * h, 1.3, rgba(VIOLET, .15 + .45 * Math.abs(Math.sin(t + i))));
    },
    // Chatterbot: moon, stars, snowy hills and falling snow
    snow(c, w, h, t) {
      const day = isLight(), flake = day ? '94,128,224' : '255,255,255';
      for (let i = 0; i < 50; i++) dot(c, rand(i, 1) * w, rand(i, 2) * h * .55, .9, rgba(flake, .25 + .5 * Math.abs(Math.sin(t * .8 + i))));
      glow(c, w * .2, h * .15, 85, day ? AMBER : '190,215,255', .34);
      dot(c, w * .2, h * .15, 20, day ? 'rgba(255,206,110,.85)' : 'rgba(236,244,255,.92)');
      [[.83, 'rgba(120,150,220,.3)', 26, 2], [.89, 'rgba(160,190,245,.34)', 20, 5], [.95, 'rgba(225,238,255,.5)', 14, 9]].forEach(([level, fill, height, shift]) => {
        c.fillStyle = fill; c.beginPath(); c.moveTo(0, h);
        for (let x = 0; x <= w + 16; x += 16) c.lineTo(x, h * level + Math.sin(x / 90 + shift) * height);
        c.lineTo(w, h); c.fill();
      });
      for (let i = 0; i < 110; i++) {
        const near = rand(i, 3), y = wrap(t * (18 + near * 48) + rand(i, 4) * h, h);
        const x = wrap(rand(i, 5) * w + Math.sin(t * (.5 + near) + i) * (8 + near * 16), w);
        dot(c, x, y, .8 + near * 2.4, rgba(flake, .2 + near * .4));
      }
    },
    // Sign in: aurora and bubbles together
    welcome(c, w, h, t) { SCENES.aurora(c, w, h, t); SCENES.bubbles(c, w, h, t); }
  };

  document.addEventListener('DOMContentLoaded', () => {
    const hosts = [
      ['.main-area', () => sceneFor(document.body.dataset.page)],
      ['#conversationPanel', () => 'planes'],
      ['#authScreen', () => 'welcome'],
      ['#botDialog', () => 'snow'],
      ['#botSettings', () => 'snow'],
      ['#botDrawer', () => 'snow']
    ].map(([selector, scene]) => {
      const node = document.querySelector(selector);
      if (!node) return null;
      const canvas = document.createElement('canvas');
      canvas.className = 'bg-scene';
      canvas.setAttribute('aria-hidden', 'true');
      node.prepend(canvas);
      return { node, canvas, scene, drawn: '' };
    }).filter(Boolean);

    // Skip anything that cannot be seen, to save battery.
    function visible(node) {
      if (!node.getClientRects().length) return false;
      if (node.tagName === 'DIALOG') return node.open;
      if (document.querySelector('dialog.bot-dialog[open]')) return false;
      const narrow = window.innerWidth < 900;
      const chatOpen = document.querySelector('#conversationPanel')?.classList.contains('chat-open');
      if (narrow && node.id === 'conversationPanel') return chatOpen;
      if (narrow && node.classList.contains('main-area')) return !chatOpen;
      return true;
    }
    function paint(host, time) {
      const name = host.scene(), { canvas } = host;
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (!w || !h) return;
      const key = `${name} ${w}x${h} ${isLight()}`;
      if (calm.matches && host.drawn === key) return;
      host.drawn = key;
      const scale = Math.min(window.devicePixelRatio || 1, 1.5);
      if (canvas.width !== Math.round(w * scale) || canvas.height !== Math.round(h * scale)) { canvas.width = Math.round(w * scale); canvas.height = Math.round(h * scale); }
      const c = canvas.getContext('2d');
      c.setTransform(scale, 0, 0, scale, 0, 0);
      c.clearRect(0, 0, w, h);
      if (name && isLight() && name !== 'snow') clouds(c, w, h, time);
      if (name) SCENES[name](c, w, h, time);
    }
    let last = 0;
    function frame(now) {
      requestAnimationFrame(frame);
      if (now - last < 32 || document.hidden || document.querySelector('#callOverlay:not(.hidden):not(.mini)')) return;
      last = now;
      hosts.forEach(host => { if (visible(host.node)) paint(host, now / 1000); });
    }
    requestAnimationFrame(frame);
  });
})();
