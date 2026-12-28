/* AMWAPOSOL — галерея между двумя мирами.
   Нарисованное пространство (Canvas 2.5D): маршрут Тень → Переход → Без тени.
   Экспонаты на стенах — музыкальные релизы; клик открывает существующие модалки сайта. */
(function () {
  'use strict';
  const $ = window.RR.$, $$ = window.RR.$$;
  const esc = window.RR.esc;

  const view = document.getElementById('gallery-view');
  const canvas = document.getElementById('gal-canvas');
  if (!view || !canvas) return;
  const ctx = canvas.getContext('2d');

  const HALF_W = 6;          // полуширина коридора
  const HEIGHT = 7;          // высота стен
  const EYE = 2.45;          // высота камеры
  const Z_MIN = 3, Z_MAX = 146;
  const cam = { x: 0, z: 6, y: EYE, yaw: 0 };
  let quality = 'full';
  try { quality = localStorage.getItem('gal_quality') || 'full'; } catch (e) { /* ignore */ }
  let running = false, raf = null, lastT = 0;
  let tour = false, tourDir = 1;
  let exhibits = [], lastQuads = [], focused = null;
  let movedOnce = false;
  const keys = {};
  const joy = { x: 0, y: 0, active: false };
  let drag = null;

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  function zoneFactor(z) {
    const t = clamp((z - 56) / 28, 0, 1);
    return t * t * (3 - 2 * t); // smoothstep
  }
  function zoneName(z) {
    if (z < 56) return 'Зал I · Мир тени';
    if (z < 84) return 'Переход · память о тени';
    return 'Зал III · Мир без тени';
  }
  function mixc(c1, c2, t) {
    return [Math.round(lerp(c1[0], c2[0], t)), Math.round(lerp(c1[1], c2[1], t)), Math.round(lerp(c1[2], c2[2], t))];
  }
  function rgba(c, a) { return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')'; }

  const PAL = {
    wall:   [[46,7,11],   [240,232,210]],
    wallHi: [[88,14,18],  [250,245,231]],
    floor:  [[22,4,8],    [233,223,198]],
    ceil:   [[12,2,5],    [250,246,235]],
    runner: [[122,13,18], [214,200,165]],
    pillar: [[30,4,7],    [226,214,182]],
  };

  /* ---------- экспонаты ---------- */
  function playsOf(r) {
    const m = /(\d+)\s+прослуш/.exec(r.desc || '');
    return m ? Number(m[1]) : 0;
  }
  function buildExhibits() {
    const st = window.RR.state || {};
    const rels = st.releases || [];
    const byId = {};
    rels.forEach(r => { byId[r.id] = r; });
    const pos = [...rels.filter(r => r.world === 'posolosop')].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
    const amw = [...rels.filter(r => r.world === 'amwaposol')].sort((a, b) => playsOf(b) - playsOf(a));
    const gal = {}; (st.gallery || []).forEach(g => { gal[g.id] = g; });
    const list = [];
    const add = (kind, refId, title, imgUrl, world, side, z, w, h, yc, frame, opts) => {
      list.push(Object.assign({
        kind, refId, title, imgUrl, world, side, z, w, h, yc, frame,
        img: null, loaded: false, alpha: 1, overlayLight: 0,
      }, opts || {}));
    };
    // Зал I — тень: крупные полотна ПосоЛосоП
    pos.slice(0, 8).forEach((r, i) => {
      add('release', r.id, r.title.replace(/ - Single$/, ''), r.coverUrl, 'posolosop',
        i % 2 === 0 ? -1 : 1, 12 + i * 6, 3.6, 2.6, 3.5 + (i % 2) * 0.35, 'dark');
    });
    if (gal['gal-pos-hero']) add('photo', 'gal-pos-hero', 'ПОСОЛОСОП — красная сторона', gal['gal-pos-hero'].url, 'posolosop', -1, 34, 4.4, 3.0, 3.6, 'dark');
    // Переход: рефференс зала + светлеющие полотна и образ тени
    add('photo', '__ref', 'Нарисованная галерея — настроение зала', '/media/shared/reference-gallery.jpg', 'shared', 1, 66, 4.2, 2.8, 3.5, 'pale');
    if (pos[12]) add('release', pos[12].id, pos[12].title.replace(/ - Single$/, ''), pos[12].coverUrl, 'posolosop', -1, 62, 3.2, 2.3, 3.5, 'pale', { overlayLight: 0.35 });
    if (pos[18]) add('release', pos[18].id, pos[18].title.replace(/ - Single$/, ''), pos[18].coverUrl, 'posolosop', 1, 76, 3.2, 2.3, 3.5, 'pale', { overlayLight: 0.5 });
    if (gal['gal-pos-hero']) add('photo', 'gal-pos-hero', 'Память о тени', gal['gal-pos-hero'].url, 'posolosop', -1, 80, 3.0, 2.0, 3.4, 'pale', { alpha: 0.85, overlayLight: 0.45 });
    // Зал III — мир без тени: AMWAPOSOL
    amw.slice(0, 8).forEach((r, i) => {
      add('release', r.id, r.title, r.coverUrl || '/media/amwaposol/images/heaven.jpg', 'amwaposol',
        i % 2 === 0 ? 1 : -1, 94 + i * 6.5, 3.4, 2.5, 3.6, 'gold');
    });
    if (gal['gal-amw-heaven']) add('photo', 'gal-amw-heaven', 'Финал маршрута — светлое пространство', gal['gal-amw-heaven'].url, 'amwaposol', 1, 142, 5.0, 3.2, 3.6, 'gold');
    list.forEach(ex => {
      const im = new Image();
      im.onload = () => { ex.loaded = true; };
      im.onerror = () => { ex.loaded = false; };
      im.src = ex.imgUrl;
      ex.img = im;
    });
    exhibits = list;
    return list;
  }

  /* ---------- проекция ---------- */
  let VW = 0, VH = 0, F = 600;
  function resize() {
    const dpr = quality === 'lite' ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
    VW = window.innerWidth; VH = window.innerHeight;
    canvas.width = Math.floor(VW * dpr); canvas.height = Math.floor(VH * dpr);
    canvas.style.width = VW + 'px'; canvas.style.height = VH + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    F = (VH * 0.5) / Math.tan(0.62); // fov ≈ 71°
  }
  function project(x, y, z) {
    const dx = x - cam.x, dy = y - cam.y, dz = z - cam.z;
    const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw);
    const vx = dx * cy - dz * sy;
    const vz = dx * sy + dz * cy;
    if (vz <= 0.12) return null;
    return { x: VW / 2 + (vx / vz) * F, y: VH / 2 - (dy / vz) * F, z: vz, vx, vy: dy, vz };
  }
  function quad(p1, p2, p3, p4, fill) {
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.lineTo(p3.x, p3.y); ctx.lineTo(p4.x, p4.y);
    ctx.closePath();
    ctx.fillStyle = fill; ctx.fill();
  }

  /* ---------- частицы ---------- */
  let particles = [];
  function seedParticles() {
    particles = [];
    const n = quality === 'lite' ? 0 : 90;
    for (let i = 0; i < n; i++) particles.push({ x: (Math.random() * 2 - 1) * (HALF_W - 0.6), y: Math.random() * HEIGHT, z: Math.random() * 140, r: 0.8 + Math.random() * 1.6, ph: Math.random() * 6.28 });
  }
  let grainPat = null;
  function makeGrain() {
    try {
    const c = document.createElement('canvas'); c.width = c.height = 140;
    const g = c.getContext('2d');
    if (!g || !g.createImageData) return;
    const img = g.createImageData(140, 140);
    if (!img || !img.data) return;
    for (let i = 0; i < img.data.length; i += 4) {
      const v = Math.random() * 255 | 0;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 14;
    }
    g.putImageData(img, 0, 0);
    grainPat = ctx.createPattern ? ctx.createPattern(c, 'repeat') : null;
    } catch (e) { grainPat = null; }
  }

  /* ---------- рисование ---------- */
  function drawExhibit(ex, t) {
    const xw = ex.side * (HALF_W - 0.03);
    const z0 = ex.z - ex.w / 2, z1 = ex.z + ex.w / 2;
    const yTop = ex.yc + ex.h / 2, yBot = ex.yc - ex.h / 2;
    const A = project(xw, yTop, z0), B = project(xw, yTop, z1), C = project(xw, yBot, z1), D = project(xw, yBot, z0);
    if (!A || !B || !C || !D) return null;
    const cx = (A.x + B.x + C.x + D.x) / 4, cy = (A.y + B.y + C.y + D.y) / 4;
    const dist = Math.hypot(ex.z - cam.z, xw - cam.x);
    // рама
    const frameCol = ex.frame === 'gold' ? 'rgba(200,165,70,0.95)' : (ex.frame === 'dark' ? 'rgba(12,2,4,0.9)' : 'rgba(190,170,130,0.85)');
    const pad = dist < 20 ? 0.16 : 0.1;
    const pA = project(xw, yTop + pad, z0 - pad * Math.sign(ex.side) * 0), pB = project(xw, yTop + pad, z1 + pad), pC = project(xw, yBot - pad, z1 + pad), pD = project(xw, yBot - pad, z0 - pad);
    ctx.save();
    ctx.globalAlpha = ex.alpha;
    if (pA && pB && pC && pD) quad(pA, pB, pC, pD, frameCol);
    // изображение по срезам
    if (ex.loaded && ex.img && ex.img.naturalWidth) {
      const slices = quality === 'lite' ? 8 : 16;
      const iw = ex.img.naturalWidth, ih = ex.img.naturalHeight;
      for (let i = 0; i < slices; i++) {
        const u0 = i / slices, u1 = (i + 1) / slices;
        const T0 = project(xw, yTop, lerp(z0, z1, u0)), T1 = project(xw, yTop, lerp(z0, z1, u1));
        const B1 = project(xw, yBot, lerp(z0, z1, u1)), B0 = project(xw, yBot, lerp(z0, z1, u0));
        if (!T0 || !T1 || !B1 || !B0) continue;
        // аффин по трём точкам: (0,0)->T0 (sw,0)->T1 (0,sh)->B0
        const sw = iw / slices;
        const a = (T1.x - T0.x) / sw, b = (B0.x - T0.x) / ih;
        const cc = (T1.y - T0.y) / sw, d = (B0.y - T0.y) / ih;
        ctx.save();
        ctx.beginPath(); ctx.moveTo(T0.x, T0.y); ctx.lineTo(T1.x, T1.y); ctx.lineTo(B1.x, B1.y); ctx.lineTo(B0.x, B0.y); ctx.closePath(); ctx.clip();
        ctx.setTransform(a, cc, b, d, T0.x, T0.y);
        try { ctx.drawImage(ex.img, iw * u0, 0, sw + 1, ih, 0, 0, sw + 1, ih); } catch (e) { /* ignore */ }
        ctx.restore();
      }
    } else {
      quad(A, B, C, D, ex.world === 'amwaposol' ? '#e8dcc0' : '#3a0a10');
    }
    if (ex.overlayLight > 0) quad(A, B, C, D, 'rgba(250,245,230,' + ex.overlayLight + ')');
    ctx.restore();
    return { ex, A, B, C, D, cx, cy, dist };
  }

  function drawFrame(t) {
    const horizonGlow = zoneFactor(cam.z);
    ctx.setTransform((canvas.width / VW) || 1, 0, 0, (canvas.height / VH) || 1, 0, 0);
    // фон-градиент по зоне камеры
    const bg = ctx.createLinearGradient(0, 0, 0, VH);
    if (horizonGlow < 0.5) { bg.addColorStop(0, '#0a0205'); bg.addColorStop(1, '#1c0408'); }
    else { bg.addColorStop(0, '#f8f3e4'); bg.addColorStop(1, '#eadfc2'); }
    ctx.fillStyle = bg; ctx.fillRect(0, 0, VW, VH);

    const step = 2;
    const zNear = Math.max(0, Math.floor((cam.z - 4) / step) * step);
    const zFar = Math.min(152, cam.z + 95);
    const quadsNow = [];
    // стены/пол/потолок срезами от дальнего к ближнему
    for (let z = zFar; z >= zNear; z -= step) {
      const z1 = z, z2 = z - step;
      const f = zoneFactor((z1 + z2) / 2);
      const cWall = rgba(mixc(PAL.wall[0], PAL.wall[1], f), 1);
      const cWallHi = rgba(mixc(PAL.wallHi[0], PAL.wallHi[1], f), 1);
      const cFloor = rgba(mixc(PAL.floor[0], PAL.floor[1], f), 1);
      const cCeil = rgba(mixc(PAL.ceil[0], PAL.ceil[1], f), 1);
      const cRun = rgba(mixc(PAL.runner[0], PAL.runner[1], f), 1);
      // левая и правая стены (верхняя светлая полоса + основной объём)
      [-1, 1].forEach(side => {
        const xw = side * HALF_W;
        const b1 = project(xw, 0, z1), b2 = project(xw, 0, z2), t2 = project(xw, HEIGHT, z2), t1 = project(xw, HEIGHT, z1);
        if (b1 && b2 && t2 && t1) quad(t1, t2, b2, b1, cWall);
        const m1 = project(xw, HEIGHT * 0.82, z1), m2 = project(xw, HEIGHT * 0.82, z2);
        if (m1 && m2 && t1 && t2) quad(t1, t2, m2, m1, cWallHi);
        // следы прошлого мира в светлом зале: тёмные пятна-воспоминания
        if (f > 0.6 && ((Math.round(z1) % 14) === 4)) {
          const s1 = project(xw, 1.1, z1), s2 = project(xw, 1.1, z2), s3 = project(xw, 3.4, z2), s4 = project(xw, 3.4, z1);
          if (s1 && s2 && s3 && s4) quad(s4, s3, s2, s1, 'rgba(120,20,24,' + (0.16 * f) + ')');
        }
      });
      // пол + центральная дорожка
      const fl1 = project(-HALF_W, 0, z1), fr1 = project(HALF_W, 0, z1), fr2 = project(HALF_W, 0, z2), fl2 = project(-HALF_W, 0, z2);
      if (fl1 && fr1 && fr2 && fl2) quad(fl1, fr1, fr2, fl2, cFloor);
      const r1 = project(-1.7, 0.02, z1), r2 = project(1.7, 0.02, z1), r3 = project(1.7, 0.02, z2), r4 = project(-1.7, 0.02, z2);
      if (r1 && r2 && r3 && r4) quad(r1, r2, r3, r4, cRun);
      // потолок
      const c1 = project(-HALF_W, HEIGHT, z1), c2 = project(HALF_W, HEIGHT, z1), c3 = project(HALF_W, HEIGHT, z2), c4 = project(-HALF_W, HEIGHT, z2);
      if (c1 && c2 && c3 && c4) quad(c1, c2, c3, c4, cCeil);
    }
    // столбы
    for (let z = 10; z <= 145; z += 10) {
      if (z < cam.z - 3 || z > cam.z + 95) continue;
      const f = zoneFactor(z);
      const cP = rgba(mixc(PAL.pillar[0], PAL.pillar[1], f), 1);
      [-1, 1].forEach(side => {
        const x0 = side * (HALF_W - 0.55), x1 = side * (HALF_W - 0.05);
        const A = project(x0, 0, z), B = project(x1, 0, z), C = project(x1, HEIGHT, z), D = project(x0, HEIGHT, z);
        if (A && B && C && D) quad(D, C, B, A, cP);
        const cap1 = project(x0 - 0.12, HEIGHT * 0.86, z), cap2 = project(x1 + 0.12, HEIGHT * 0.86, z), cap3 = project(x1 + 0.12, HEIGHT * 0.92, z), cap4 = project(x0 - 0.12, HEIGHT * 0.92, z);
        if (cap1 && cap2 && cap3 && cap4) quad(cap4, cap3, cap2, cap1, rgba(mixc([70,10,14], [200,175,115], f), 1));
      });
    }
    // арки перехода
    [56, 84].forEach(z => {
      if (z < cam.z - 4 || z > cam.z + 95) return;
      const f = zoneFactor(z);
      const col = rgba(mixc([90,16,20], [205,180,120], f), 0.95);
      ctx.beginPath();
      let started = false;
      for (let i = 0; i <= 20; i++) {
        const x = -HALF_W + (i / 20) * HALF_W * 2;
        const y = 4.9 + (1 - Math.pow(x / HALF_W, 2)) * 1.9;
        const p = project(x, y, z);
        if (!p) continue;
        if (!started) { ctx.moveTo(p.x, p.y); started = true; } else ctx.lineTo(p.x, p.y);
      }
      ctx.strokeStyle = col; ctx.lineWidth = 5; ctx.stroke();
    });
    // дальняя стена в конце маршрута
    {
      const z = 152, f = 1;
      const A = project(-HALF_W, 0, z), B = project(HALF_W, 0, z), C = project(HALF_W, HEIGHT, z), D = project(-HALF_W, HEIGHT, z);
      if (A && B && C && D) quad(D, C, B, A, rgba(mixc(PAL.wall[0], PAL.wall[1], f), 1));
    }
    // экспонаты от дальних к ближним
    const visible = exhibits
      .map(ex => ({ ex, d: ex.z - cam.z }))
      .filter(o => o.d > -2 && o.d < 70)
      .sort((a, b) => b.d - a.d);
    visible.forEach(o => {
      const q = drawExhibit(o.ex, t);
      if (q) quadsNow.push(q);
    });
    lastQuads = quadsNow;
    // частицы
    if (quality !== 'lite') {
      particles.forEach(p => {
        const pr = project(p.x, p.y + Math.sin(t * 0.0006 + p.ph) * 0.25, p.z);
        if (!pr) return;
        const f = zoneFactor(p.z);
        ctx.beginPath(); ctx.arc(pr.x, pr.y, Math.max(0.5, p.r * (60 / Math.max(8, pr.z))), 0, 6.283);
        ctx.fillStyle = f < 0.5 ? 'rgba(255,120,70,0.5)' : 'rgba(190,150,60,0.55)';
        ctx.fill();
      });
    }
    // зерно бумаги
    if (quality !== 'lite' && grainPat) {
      ctx.save(); ctx.fillStyle = grainPat; ctx.globalAlpha = 0.5; ctx.fillRect(0, 0, VW, VH); ctx.restore();
    }
    // виньетка
    const vg = ctx.createRadialGradient(VW / 2, VH / 2, Math.min(VW, VH) * 0.42, VW / 2, VH / 2, Math.max(VW, VH) * 0.78);
    const dark = zoneFactor(cam.z) < 0.5;
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, dark ? 'rgba(0,0,0,0.5)' : 'rgba(90,70,30,0.28)');
    ctx.fillStyle = vg; ctx.fillRect(0, 0, VW, VH);
    updateFocus(t);
  }

  function updateFocus(t) {
    let best = null, bestScore = 1e9;
    lastQuads.forEach(q => {
      const vx = q.cx - VW / 2, vy = q.cy - VH / 2;
      const score = Math.hypot(vx, vy * 1.4) + q.dist * 6;
      if (q.dist < 18 && Math.abs(vx) < VW * 0.22 && score < bestScore) { best = q; bestScore = score; }
    });
    focused = best;
    const label = document.getElementById('gal-focus');
    if (label) {
      if (best) {
        const pulse = 0.55 + 0.3 * Math.sin(t * 0.004);
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(best.A.x, best.A.y); ctx.lineTo(best.B.x, best.B.y); ctx.lineTo(best.C.x, best.C.y); ctx.lineTo(best.D.x, best.D.y);
        ctx.closePath();
        ctx.strokeStyle = best.ex.world === 'amwaposol' ? 'rgba(200,165,70,' + pulse + ')' : 'rgba(255,60,45,' + pulse + ')';
        ctx.lineWidth = 3; ctx.stroke(); ctx.restore();
        label.style.opacity = '1';
        label.style.transform = 'translate(-50%,-100%) translate(' + best.cx + 'px,' + (Math.min(best.A.y, best.B.y) - 14) + 'px)';
        label.innerHTML = '<b>' + esc(best.ex.title) + '</b><span>нажмите, чтобы открыть</span>';
      } else {
        label.style.opacity = '0';
      }
    }
    const zoneEl = document.getElementById('gal-zone');
    if (zoneEl) zoneEl.textContent = zoneName(cam.z);
  }

  /* ---------- движение ---------- */
  function step(dt) {
    const sp = (keys['shift'] ? 9.5 : 5.6);
    let fwd = 0, str = 0;
    if (keys['w'] || keys['arrowup']) fwd += 1;
    if (keys['s'] || keys['arrowdown']) fwd -= 1;
    if (keys['a'] || keys['arrowleft']) str -= 1;
    if (keys['d'] || keys['arrowright']) str += 1;
    if (joy.active) { fwd += -joy.y; str += joy.x; }
    if (fwd || str) { movedOnce = true; if (tour) setTour(false); }
    if (tour) {
      const targetYaw = tourDir > 0 ? 0 : Math.PI;
      let dy = targetYaw - cam.yaw;
      while (dy > Math.PI) dy -= Math.PI * 2;
      while (dy < -Math.PI) dy += Math.PI * 2;
      cam.yaw += dy * Math.min(1, dt * 1.6);
      fwd += tourDir;
      if (cam.z > 142) tourDir = -1;
      if (cam.z < 8) tourDir = 1;
      movedOnce = true;
    }
    const sy = Math.sin(cam.yaw), cy = Math.cos(cam.yaw);
    const vx = (sy * fwd + cy * str) * sp * dt;
    const vz = (cy * fwd - sy * str) * sp * dt;
    cam.x = clamp(cam.x + vx, -HALF_W + 1.1, HALF_W - 1.1);
    cam.z = clamp(cam.z + vz, Z_MIN, Z_MAX);
    particles.forEach(p => {
      p.z += Math.sin(performance.now() * 0.0002 + p.ph) * 0.003;
      if (p.z < cam.z - 25) p.z += 60;
      if (p.z > cam.z + 55) p.z -= 60;
    });
    if (movedOnce) hideHint();
  }
  function loop(t) {
    if (!running) return;
    const dt = Math.min(0.05, (t - lastT) / 1000 || 0.016);
    lastT = t;
    step(dt);
    drawFrame(t);
    raf = requestAnimationFrame(loop);
  }

  /* ---------- взаимодействие ---------- */
  function pointInQuad(x, y, q) {
    const pts = [q.A, q.B, q.C, q.D];
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const xi = pts[i].x, yi = pts[i].y, xj = pts[j].x, yj = pts[j].y;
      if (((yi > y) !== (yj > y)) && (x < ((xj - xi) * (y - yi)) / (yj - yi) + xi)) inside = !inside;
    }
    return inside;
  }
  function openExhibit(ex) {
    if (!ex) return;
    if (ex.world === 'posolosop' || ex.world === 'amwaposol') window.DualWorld.set(ex.world, true);
    if (ex.kind === 'release') {
      if (window.RR.Route['release']) window.RR.Route['release'](ex.refId, 'release-' + ex.refId, { fromClick: true });
    } else if (ex.kind === 'photo' && ex.refId !== '__ref') {
      if (window.RR.Route['photo']) window.RR.Route['photo'](ex.refId, 'photo-' + ex.refId, { fromClick: true });
    } else if (ex.kind === 'photo') {
      window.RR.toast('Нарисованная галерея — референс атмосферы зала');
    }
  }
  function handleTap(x, y) {
    for (let i = lastQuads.length - 1; i >= 0; i--) {
      if (pointInQuad(x, y, lastQuads[i])) { openExhibit(lastQuads[i].ex); return; }
    }
    if (focused && Math.hypot(x - VW / 2, y - VH / 2) < 110) openExhibit(focused.ex);
  }

  function hideHint() {
    const h = document.getElementById('gal-hint');
    if (h && !h.classList.contains('gone')) h.classList.add('gone');
  }
  function showHint() {
    const h = document.getElementById('gal-hint');
    if (h) h.classList.remove('gone');
  }
  function setTour(on) {
    tour = !!on;
    const b = document.getElementById('gal-tour');
    if (b) { b.textContent = tour ? '■ Остановить прогулку' : '▶ Автопрогулка'; b.classList.toggle('on', tour); }
    if (tour) { movedOnce = true; hideHint(); }
  }

  function bindInput() {
    window.addEventListener('keydown', e => {
      if (!running) return;
      const tag = (e.target && e.target.tagName) || '';
      const modalOpen = window.RR.Modal && window.RR.Modal.isOpen();
      if (modalOpen) {
        if ((e.key || '').toLowerCase() !== 'escape') return;
      }
      if (/INPUT|TEXTAREA|SELECT/.test(tag) && (e.key || '').toLowerCase() !== 'escape') return;
      const k = (e.key || '').toLowerCase();
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
      keys[k] = true; keys['shift'] = e.shiftKey;
      if (k === 'escape' && !(window.RR.Modal && window.RR.Modal.isOpen())) closeGallery();
    }, true);
    window.addEventListener('keyup', e => { keys[(e.key || '').toLowerCase()] = false; keys['shift'] = e.shiftKey; });
    canvas.addEventListener('pointerdown', e => {
      drag = { x: e.clientX, y: e.clientY, t: performance.now(), moved: 0 };
      canvas.setPointerCapture && canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', e => {
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      drag.moved += Math.abs(dx) + Math.abs(dy);
      if (drag.moved > 6) {
        cam.yaw = clamp(cam.yaw + dx * 0.0034, -3.4, 3.4);
        if (tour) setTour(false);
        movedOnce = true; hideHint();
      }
      drag.x = e.clientX; drag.y = e.clientY;
    });
    canvas.addEventListener('pointerup', e => {
      if (drag && drag.moved <= 6 && performance.now() - drag.t < 450) handleTap(e.clientX, e.clientY);
      drag = null;
    });
    canvas.addEventListener('click', e => {
      if (drag && drag.moved > 6) return;
      handleTap(e.clientX, e.clientY);
    });
    canvas.addEventListener('wheel', e => {
      if (!running) return;
      e.preventDefault();
      const d = clamp(-e.deltaY * 0.004, -1.2, 1.2);
      const sy = Math.sin(cam.yaw), cy = Math.cos(cam.yaw);
      cam.z = clamp(cam.z + cy * d, Z_MIN, Z_MAX);
      cam.x = clamp(cam.x + sy * d, -HALF_W + 1.1, HALF_W - 1.1);
      if (tour) setTour(false);
      movedOnce = true; hideHint();
    }, { passive: false });
    // джойстик
    const joyEl = document.getElementById('gal-joy');
    const knob = document.getElementById('gal-joy-knob');
    if (joyEl && knob) {
      let joyId = null;
      const setKnob = (vx, vy) => { knob.style.transform = 'translate(calc(-50% + ' + vx + 'px), calc(-50% + ' + vy + 'px))'; };
      joyEl.addEventListener('pointerdown', e => { joyId = e.pointerId; joy.active = true; joyEl.setPointerCapture(e.pointerId); e.stopPropagation(); });
      joyEl.addEventListener('pointermove', e => {
        if (e.pointerId !== joyId) return;
        const r = joyEl.getBoundingClientRect();
        let vx = e.clientX - (r.left + r.width / 2);
        let vy = e.clientY - (r.top + r.height / 2);
        const m = Math.hypot(vx, vy), max = r.width / 2 - 8;
        if (m > max) { vx *= max / m; vy *= max / m; }
        joy.x = vx / max; joy.y = vy / max;
        setKnob(vx, vy);
        if (tour) setTour(false);
        movedOnce = true; hideHint();
      });
      const endJoy = e => { if (e.pointerId === joyId) { joyId = null; joy.active = false; joy.x = joy.y = 0; setKnob(0, 0); } };
      joyEl.addEventListener('pointerup', endJoy);
      joyEl.addEventListener('pointercancel', endJoy);
    }
    window.addEventListener('resize', () => { if (running) resize(); });
  }

  function openGallery() {
    const gate = document.getElementById('gate');
    if (gate && !gate.classList.contains('done')) { gate.classList.add('done'); try { localStorage.setItem('dual_world', window.DualWorld.get()); } catch (e) { /* ignore */ } }
    if (!(window.RR.state && window.RR.state.releases)) return;
    if (!exhibits.length) buildExhibits();
    view.hidden = false;
    document.body.style.overflow = 'hidden';
    running = true;
    resize(); seedParticles();
    if (!grainPat) makeGrain();
    const qs = document.getElementById('gal-quality');
    if (qs) qs.value = quality;
    showHint();
    lastT = performance.now();
    if (raf) cancelAnimationFrame(raf);
    raf = requestAnimationFrame(loop);
  }
  function closeGallery() {
    running = false;
    if (raf) cancelAnimationFrame(raf);
    raf = null;
    tour = false;
    view.hidden = true;
    if (!(window.RR.Modal && window.RR.Modal.isOpen())) document.body.style.overflow = '';
  }

  // кнопки HUD
  document.addEventListener('click', e => {
    if (e.target.closest('[data-gallery]')) { openGallery(); return; }
    if (!running) return;
    if (e.target.closest('#gal-close')) closeGallery();
    else if (e.target.closest('#gal-tour')) setTour(!tour);
    else if (e.target.closest('#gal-help')) showHint();
  });
  const qsel = document.getElementById('gal-quality');
  if (qsel) qsel.addEventListener('change', () => {
    quality = qsel.value;
    try { localStorage.setItem('gal_quality', quality); } catch (e) { /* ignore */ }
    resize(); seedParticles();
  });

  bindInput();
  window.DualGallery = {
    open: openGallery, close: closeGallery,
    debug() {
      return {
        x: cam.x, z: cam.z, yaw: cam.yaw, zone: zoneName(cam.z),
        exhibits: exhibits.length, focused: focused ? focused.ex.title : null,
        focusedWorld: focused ? focused.ex.world : null, quads: lastQuads.length, tour,
      };
    },
    teleport(z, x, yaw) {
      cam.z = clamp(z, Z_MIN, Z_MAX);
      cam.x = clamp(x || 0, -HALF_W + 1.1, HALF_W - 1.1);
      cam.yaw = yaw || 0;
      drawFrame(performance.now());
    },
    focusTitle() { return focused ? focused.ex.title : null; },
    isOpen: () => running,
  };
})();
