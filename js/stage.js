/* ПОСОЛОСОП × AMWAPOSOL — двойная сцена.
   Тьма: красное свечение, чёрная органика, угли и пепел.
   Свет: лучи, арки, золотая пыль и облака. Переход — кроссфейд. */
(function () {
  'use strict';
  const canvas = document.getElementById('stage');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let W = 0, H = 0, DPR = 1;
  let world = document.body.dataset.world || 'posolosop';
  let prevWorld = null, transStart = 0;
  let fx = 'full';
  try { fx = localStorage.getItem('dual_fx') || 'full'; } catch (e) { /* ignore */ }
  const mouse = { x: 0, y: 0, tx: 0, ty: 0 };
  let embers = [], ash = [], dust = [], clouds = [], blobs = [];

  function rand(a, b) { return a + Math.random() * (b - a); }
  function resize() {
    DPR = Math.min(window.devicePixelRatio || 1, window.innerWidth < 760 ? 1.25 : 1.5);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.floor(W * DPR); canvas.height = Math.floor(H * DPR);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    seedParticles();
    if (fx === 'off' || reduced) drawFrame(performance.now(), true);
  }
  function seedParticles() {
    const scale = fx === 'light' ? 0.4 : 1;
    const nEmber = Math.round(Math.min(130, W / 9) * scale);
    embers = Array.from({ length: nEmber }, () => ({ x: rand(0, W), y: rand(0, H), r: rand(0.7, 2.6), s: rand(0.25, 1.1), ph: rand(0, 6.28) }));
    ash = Array.from({ length: Math.round(70 * scale) }, () => ({ x: rand(0, W), y: rand(0, H), r: rand(0.8, 2.2), s: rand(0.12, 0.45), ph: rand(0, 6.28) }));
    dust = Array.from({ length: Math.round(Math.min(160, W / 7) * scale) }, () => ({ x: rand(0, W), y: rand(0, H), r: rand(0.6, 2.2), s: rand(0.08, 0.4), ph: rand(0, 6.28) }));
    clouds = Array.from({ length: 7 }, (_, i) => ({ x: (i / 7) * W + rand(-40, 40), y: H * rand(0.62, 0.92), w: rand(180, 420), s: rand(4, 11) }));
    blobs = Array.from({ length: 6 }, (_, i) => ({ cx: (i + 0.5) / 6, cy: rand(0.15, 0.85), r: rand(0.16, 0.30), ph: rand(0, 6.28), sp: rand(0.00012, 0.0003) }));
  }

  function drawDark(t) {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#070203'); g.addColorStop(0.55, '#160305'); g.addColorStop(1, '#2a0509');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    const pulse = 0.82 + 0.18 * Math.sin(t * 0.0009);
    const glow = ctx.createRadialGradient(W / 2 + mouse.x * 20, H * 1.05, 10, W / 2, H * 1.05, Math.max(W, H) * 0.95);
    glow.addColorStop(0, 'rgba(255,42,30,' + (0.52 * pulse) + ')');
    glow.addColorStop(0.45, 'rgba(157,16,19,' + (0.30 * pulse) + ')');
    glow.addColorStop(1, 'rgba(20,2,4,0)');
    ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H);
    const side = ctx.createRadialGradient(W * 0.08, H * 0.3, 10, W * 0.08, H * 0.3, W * 0.5);
    side.addColorStop(0, 'rgba(255,60,40,0.16)'); side.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = side; ctx.fillRect(0, 0, W, H);
    // чёрная органика
    ctx.save();
    blobs.forEach((b, bi) => {
      const cx = b.cx * W + Math.sin(t * b.sp + b.ph) * 26 + mouse.x * (8 + bi * 3);
      const cy = b.cy * H + Math.cos(t * b.sp * 0.8 + b.ph) * 18 + mouse.y * 6;
      const R = b.r * Math.max(W, H) * 0.62;
      ctx.beginPath();
      for (let a = 0; a <= Math.PI * 2 + 0.01; a += 0.28) {
        const rr = R * (1 + 0.16 * Math.sin(3 * a + t * 0.00022 + b.ph) + 0.09 * Math.sin(7 * a - t * 0.00031 + b.ph * 2));
        const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr * 0.72;
        if (a === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,70,50,0.10)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    });
    ctx.restore();
    // угли вверх
    embers.forEach(p => {
      p.y -= p.s; p.x += Math.sin(t * 0.001 + p.ph) * 0.35;
      if (p.y < -6) { p.y = H + 6; p.x = rand(0, W); }
      const tw = 0.45 + 0.55 * Math.abs(Math.sin(t * 0.002 + p.ph));
      ctx.beginPath(); ctx.arc(p.x + mouse.x * 10, p.y, p.r, 0, 6.283);
      ctx.fillStyle = 'rgba(255,' + Math.round(90 + 70 * tw) + ',40,' + (0.75 * tw) + ')'; ctx.fill();
    });
    // пепел вниз
    ash.forEach(p => {
      p.y += p.s; p.x += Math.cos(t * 0.0008 + p.ph) * 0.3;
      if (p.y > H + 6) { p.y = -6; p.x = rand(0, W); }
      ctx.beginPath(); ctx.arc(p.x - mouse.x * 8, p.y, p.r, 0, 6.283);
      ctx.fillStyle = 'rgba(200,190,185,0.35)'; ctx.fill();
    });
  }

  function archPath(cx, baseY, wHalf, hgt) {
    ctx.beginPath();
    ctx.moveTo(cx - wHalf, baseY);
    ctx.lineTo(cx - wHalf, baseY - hgt + wHalf);
    ctx.arc(cx, baseY - hgt + wHalf, wHalf, Math.PI, 0);
    ctx.lineTo(cx + wHalf, baseY);
  }

  function drawLight(t) {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#fdfaf1'); g.addColorStop(0.55, '#f6efdb'); g.addColorStop(1, '#e9dcb9');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    const breathe = 0.85 + 0.15 * Math.sin(t * 0.0007);
    const sun = ctx.createRadialGradient(W / 2 + mouse.x * 26, -H * 0.12, 10, W / 2, -H * 0.12, Math.max(W, H) * 0.85);
    sun.addColorStop(0, 'rgba(255,240,190,' + (0.95 * breathe) + ')');
    sun.addColorStop(0.4, 'rgba(243,220,160,' + (0.45 * breathe) + ')');
    sun.addColorStop(1, 'rgba(243,220,160,0)');
    ctx.fillStyle = sun; ctx.fillRect(0, 0, W, H);
    // лучи
    ctx.save();
    ctx.translate(W / 2 + mouse.x * 14, -H * 0.06);
    for (let i = -5; i <= 5; i++) {
      const rot = i * 0.13 + Math.sin(t * 0.00005 + i) * 0.012;
      ctx.save(); ctx.rotate(rot);
      const lg = ctx.createLinearGradient(0, 0, 0, H * 1.15);
      lg.addColorStop(0, 'rgba(255,244,205,0.5)'); lg.addColorStop(1, 'rgba(255,244,205,0)');
      ctx.fillStyle = lg;
      ctx.beginPath(); ctx.moveTo(-16, 0); ctx.lineTo(16, 0); ctx.lineTo(120, H * 1.15); ctx.lineTo(-120, H * 1.15); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
    ctx.restore();
    // арки — уменьшающиеся к центру
    const cx = W / 2 + mouse.x * 18;
    for (let k = 5; k >= 0; k--) {
      const inf = k / 5;
      const wHalf = W * (0.16 + inf * 0.33);
      const hgt = H * (0.42 + inf * 0.4);
      const baseY = H * (0.94 - inf * 0.04) + (1 - inf) * 6;
      archPath(cx, baseY, wHalf, hgt);
      ctx.strokeStyle = 'rgba(168,123,18,' + (0.16 + (1 - inf) * 0.3) + ')';
      ctx.lineWidth = 1.4 + (1 - inf) * 1.6;
      ctx.stroke();
    }
    // колонны по краям
    ctx.fillStyle = 'rgba(190,160,95,0.16)';
    const colW = Math.max(14, W * 0.018);
    [-1, 1].forEach(s => {
      const x = s < 0 ? W * 0.06 + mouse.x * 6 : W * 0.94 - colW + mouse.x * 6;
      ctx.fillRect(x, H * 0.2, colW, H * 0.78);
      ctx.fillRect(x - colW * 0.35, H * 0.17, colW * 1.7, H * 0.03);
      ctx.fillRect(x - colW * 0.35, H * 0.96, colW * 1.7, H * 0.025);
    });
    // золотые пылинки
    dust.forEach(p => {
      p.y -= p.s * 0.55; p.x += Math.sin(t * 0.0009 + p.ph) * 0.35;
      if (p.y < -6) { p.y = H + 6; p.x = rand(0, W); }
      const tw = 0.4 + 0.6 * Math.abs(Math.sin(t * 0.0016 + p.ph * 2));
      ctx.beginPath(); ctx.arc(p.x + mouse.x * 12, p.y, p.r, 0, 6.283);
      ctx.fillStyle = 'rgba(190,150,60,' + (0.6 * tw) + ')'; ctx.fill();
    });
    // облака внизу
    clouds.forEach(c => {
      c.x += c.s * 0.016 * 60 * 0.016;
      if (c.x - c.w > W) c.x = -c.w;
      ctx.save();
      for (let i = 0; i < 5; i++) {
        const ex = c.x + (i - 2) * c.w * 0.18, ey = c.y + Math.sin(i * 1.7 + t * 0.0001) * 8, er = c.w * (0.16 - Math.abs(i - 2) * 0.02);
        const cg = ctx.createRadialGradient(ex, ey, 2, ex, ey, er);
        cg.addColorStop(0, 'rgba(255,255,252,0.5)'); cg.addColorStop(1, 'rgba(255,255,252,0)');
        ctx.fillStyle = cg;
        ctx.beginPath(); ctx.ellipse(ex, ey, er, er * 0.42, 0, 0, 6.283); ctx.fill();
      }
      ctx.restore();
    });
    // блик по полу
    const fl = ctx.createLinearGradient(0, H * 0.9, 0, H);
    fl.addColorStop(0, 'rgba(255,240,200,0)'); fl.addColorStop(1, 'rgba(255,240,200,0.35)');
    ctx.fillStyle = fl; ctx.fillRect(0, H * 0.9, W, H * 0.1);
  }

  function drawFrame(t, isStatic) {
    ctx.save();
    if (prevWorld && !isStatic) {
      const k = Math.min(1, (t - transStart) / 900);
      if (prevWorld === 'posolosop') drawDark(t); else drawLight(t);
      ctx.globalAlpha = k;
      if (world === 'posolosop') drawDark(t); else drawLight(t);
      ctx.globalAlpha = 1;
      if (k >= 1) prevWorld = null;
    } else {
      if (world === 'posolosop') drawDark(t); else drawLight(t);
    }
    ctx.restore();
  }

  let raf = null;
  function loop(t) {
    if (document.hidden) { raf = null; return; }
    mouse.x += (mouse.tx - mouse.x) * 0.04;
    mouse.y += (mouse.ty - mouse.y) * 0.04;
    drawFrame(t, false);
    raf = requestAnimationFrame(loop);
  }
  function kick() { if (!raf && fx !== 'off' && !reduced && !document.hidden) raf = requestAnimationFrame(loop); }

  window.addEventListener('resize', resize);
  window.addEventListener('mousemove', e => {
    mouse.tx = (e.clientX / Math.max(1, W)) * 2 - 1;
    mouse.ty = (e.clientY / Math.max(1, H)) * 2 - 1;
  }, { passive: true });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) kick(); });

  window.DualStage = {
    setWorld(w) {
      if (w === world) return;
      prevWorld = world; world = w; transStart = performance.now();
      document.body.dataset.world = w;
      if (fx === 'off' || reduced) { prevWorld = null; drawFrame(performance.now(), true); }
      else kick();
    },
    setFx(mode) {
      fx = mode;
      try { localStorage.setItem('dual_fx', mode); } catch (e) { /* ignore */ }
      seedParticles();
      if (fx === 'off' || reduced) { if (raf) cancelAnimationFrame(raf); raf = null; drawFrame(performance.now(), true); }
      else kick();
    },
    getFx: () => fx,
    getWorld: () => world,
  };

  resize();
  kick();
})();
