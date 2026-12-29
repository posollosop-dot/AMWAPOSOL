/* AMWAPOSOL — галерея между двумя мирами (WebGL).
   Один непрерывный маршрут: тень → переход → мир без тени.
   Экспонаты — музыкальные релизы; воспроизведение: Apple превью (официальные 30 сек)
   во встроенном <audio> и SoundCloud через официальный Widget API. */
(function () {
  'use strict';
  const $ = window.RR.$, $$ = window.RR.$$;
  const esc = window.RR.esc;
  const view = document.getElementById('gallery-view');
  const canvas = document.getElementById('gal-canvas');
  if (!view || !canvas) return;

  const HALF_W = 6, HEIGHT = 7, Z_MIN = 3, Z_MAX = 146;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  function zoneFactor(z) { const t = clamp((z - 56) / 28, 0, 1); return t * t * (3 - 2 * t); }
  function zoneName(z) { return z < 56 ? 'Зал I · Мир тени' : (z < 84 ? 'Переход · память о тени' : 'Зал III · Мир без тени'); }
  function mixc(c1, c2, t) { return [lerp(c1[0], c2[0], t), lerp(c1[1], c2[1], t), lerp(c1[2], c2[2], t)]; }

  const cam = { x: 0, y: 2.45, z: 6, yaw: 0, pitch: 0 };
  let targetZ = 6;
  let mode = 'scroll';
  try { mode = localStorage.getItem('gal_mode') || 'scroll'; } catch (e) { /* ignore */ }
  let quality = 'full';
  try { quality = localStorage.getItem('gal_quality') || 'full'; } catch (e) { /* ignore */ }
  let running = false, raf = null, lastT = 0;
  let exhibits = [], lastQuads = [], hovered = null, focused = null;
  let pointer = { x: -9999, y: -9999, inside: false };
  const keys = {};
  let hintTimer = null;

  /* ================= экспонаты ================= */
  function playsOf(r) { const m = /(\d+)\s+прослуш/.exec(r.desc || ''); return m ? Number(m[1]) : 0; }
  function buildExhibits() {
    const st = window.RR.state || {};
    const rels = st.releases || [];
    const pos = [...rels.filter(r => r.world === 'posolosop')].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
    const amw = [...rels.filter(r => r.world === 'amwaposol')].sort((a, b) => playsOf(b) - playsOf(a));
    const gal = {}; (st.gallery || []).forEach(g => { gal[g.id] = g; });
    const list = [];
    const add = ex => list.push(Object.assign({ hover: 0, hoverTarget: 0, ripStart: -10, ripOx: 0.5, ripOy: 0.5, img: null, tex: null, loaded: false, alpha: 1, overlay: 0 }, ex));
    pos.slice(0, 8).forEach((r, i) => add({
      kind: 'release', refId: r.id, title: r.title.replace(/ - Single$/, ''), imgUrl: r.coverUrl, world: 'posolosop',
      side: i % 2 === 0 ? -1 : 1, z: 12 + i * 6, w: 3.6, h: 2.6, yc: 3.5 + (i % 2) * 0.35, frame: 'dark', release: r,
    }));
    if (gal['gal-pos-hero']) add({ kind: 'photo', refId: 'gal-pos-hero', title: 'ПОСОЛОСОП — красная сторона', imgUrl: gal['gal-pos-hero'].url, world: 'posolosop', side: -1, z: 34, w: 4.4, h: 3.0, yc: 3.6, frame: 'dark' });
    add({ kind: 'photo', refId: '__ref', title: 'Нарисованная галерея — настроение зала', imgUrl: '/media/shared/reference-gallery.jpg', world: 'shared', side: 1, z: 66, w: 4.2, h: 2.8, yc: 3.5, frame: 'pale' });
    if (pos[12]) add({ kind: 'release', refId: pos[12].id, title: pos[12].title.replace(/ - Single$/, ''), imgUrl: pos[12].coverUrl, world: 'posolosop', side: -1, z: 62, w: 3.2, h: 2.3, yc: 3.5, frame: 'pale', overlay: 0.35, release: pos[12] });
    if (pos[18]) add({ kind: 'release', refId: pos[18].id, title: pos[18].title.replace(/ - Single$/, ''), imgUrl: pos[18].coverUrl, world: 'posolosop', side: 1, z: 76, w: 3.2, h: 2.3, yc: 3.5, frame: 'pale', overlay: 0.5, release: pos[18] });
    if (gal['gal-pos-hero']) add({ kind: 'photo', refId: 'gal-pos-hero', title: 'Память о тени', imgUrl: gal['gal-pos-hero'].url, world: 'posolosop', side: -1, z: 80, w: 3.0, h: 2.0, yc: 3.4, frame: 'pale', alpha: 0.85, overlay: 0.45 });
    amw.slice(0, 8).forEach((r, i) => add({
      kind: 'release', refId: r.id, title: r.title, imgUrl: r.coverUrl || '/media/amwaposol/images/heaven.jpg', world: 'amwaposol',
      side: i % 2 === 0 ? 1 : -1, z: 94 + i * 6.5, w: 3.4, h: 2.5, yc: 3.6, frame: 'gold', release: r,
    }));
    if (gal['gal-amw-heaven']) add({ kind: 'photo', refId: 'gal-amw-heaven', title: 'Финал маршрута — светлое пространство', imgUrl: gal['gal-amw-heaven'].url, world: 'amwaposol', side: 1, z: 142, w: 5.0, h: 3.2, yc: 3.6, frame: 'gold' });
    exhibits = list;
    return list;
  }

  /* ================= WebGL ================= */
  let gl = null, progScene = null, progEx = null, progPts = null;
  const uCache = new WeakMap(), aCache = new WeakMap();
  function U(prog, name) { let m = uCache.get(prog); if (!m) { m = {}; uCache.set(prog, m); } if (!(name in m)) m[name] = gl.getUniformLocation(prog, name); return m[name]; }
  function AL(prog, name) { let m = aCache.get(prog); if (!m) { m = {}; aCache.set(prog, m); } if (!(name in m)) m[name] = gl.getAttribLocation(prog, name); return m[name]; }
  let exQuadBuf = null;
  let bufScene = null, sceneCount = 0;
  let texDark = null, texLight = null, texPlaceholder = null;
  let glOK = false;

  function shader(type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      console.error('shader:', gl.getShaderInfoLog(sh));
      throw new Error('shader compile failed');
    }
    return sh;
  }
  function program(vsSrc, fsSrc) {
    const p = gl.createProgram();
    gl.attachShader(p, shader(gl.VERTEX_SHADER, vsSrc));
    gl.attachShader(p, shader(gl.FRAGMENT_SHADER, fsSrc));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('program link failed: ' + gl.getProgramInfoLog(p));
    return p;
  }
  const VS_COMMON =
    'uniform vec3 uCam,uRight,uUp,uFwd; uniform float uScaleX,uScaleY,uProjA,uProjB;\n' +
    'vec4 proj(vec3 aPos){ vec3 rel=aPos-uCam; float vx=dot(rel,uRight); float vy=dot(rel,uUp); float vz=dot(rel,uFwd); vDist=vz; return vec4(vx*uScaleX, vy*uScaleY, uProjA*vz+uProjB, vz); }\n';

  function initGL() {
    gl = canvas.getContext('webgl', { antialias: true, alpha: false }) || canvas.getContext('experimental-webgl');
    if (!gl) throw new Error('no webgl');
    progScene = program(
      'attribute vec3 aPos; attribute vec2 aUv; attribute vec3 aCol; attribute float aZone;\n' +
      'uniform vec3 uCam,uRight,uUp,uFwd; uniform float uScaleX,uScaleY,uProjA,uProjB;\n' +
      'varying vec2 vUv; varying vec3 vCol; varying float vZone; varying float vDist;\n' +
      'void main(){ vec3 rel=aPos-uCam; float vx=dot(rel,uRight); float vy=dot(rel,uUp); float vz=dot(rel,uFwd); vDist=vz; vUv=aUv; vCol=aCol; vZone=aZone; gl_Position=vec4(vx*uScaleX, vy*uScaleY, uProjA*vz+uProjB, vz); }',
      'precision highp float; varying vec2 vUv; varying vec3 vCol; varying float vZone; varying float vDist;\n' +
      'uniform sampler2D uTexDark,uTexLight; uniform vec3 uFogColor; uniform float uFogNear,uFogFar;\n' +
      'void main(){ vec3 cD=texture2D(uTexDark,vUv).rgb; vec3 cL=texture2D(uTexLight,vUv).rgb; vec3 col=mix(cD,cL,vZone)*vCol; float f=smoothstep(uFogNear,uFogFar,vDist); col=mix(col,uFogColor,f*0.82); gl_FragColor=vec4(col,1.0); }');
    progEx = program(
      'attribute vec3 aPos; attribute vec2 aUv;\n' +
      'uniform vec3 uCam,uRight,uUp,uFwd; uniform float uScaleX,uScaleY,uProjA,uProjB;\n' +
      'varying vec2 vUv; varying float vDist;\n' +
      'void main(){ vec3 rel=aPos-uCam; float vx=dot(rel,uRight); float vy=dot(rel,uUp); float vz=dot(rel,uFwd); vDist=vz; vUv=aUv; gl_Position=vec4(vx*uScaleX, vy*uScaleY, uProjA*vz+uProjB, vz); }',
      'precision highp float; varying vec2 vUv; varying float vDist;\n' +
      'uniform sampler2D uTex; uniform float uTime,uHover,uRipAge,uRipOx,uRipOy,uAlpha,uAspect; uniform vec3 uTint;\n' +
      'void main(){\n' +
      ' vec2 uv=vUv;\n' +
      ' vec2 asp=vec2(uAspect,1.0);\n' +
      ' vec2 mouse=vec2(uRipOx,uRipOy);\n' +
      ' vec2 dv=(uv-mouse)*asp; float d=length(dv);\n' +
      ' float decay=exp(-uRipAge*1.4)*exp(-d*3.2);\n' +
      ' float wave=sin(d*30.0-uRipAge*7.0);\n' +
      ' vec2 dir = d>0.0001 ? dv/d : vec2(0.0,1.0);\n' +
      ' uv += dir * wave * decay * uHover * 0.016;\n' +
      ' uv.x += sin(uv.y*14.0+uTime*0.8)*0.0012*uHover;\n' +
      ' uv.y += cos(uv.x*11.0+uTime*0.6)*0.0012*uHover;\n' +
      ' vec3 col=texture2D(uTex, clamp(uv,0.001,0.999)).rgb;\n' +
      ' float edge=smoothstep(0.0,0.035,vUv.x)*smoothstep(1.0,0.965,vUv.x)*smoothstep(0.0,0.035,vUv.y)*smoothstep(1.0,0.965,vUv.y);\n' +
      ' col*=mix(0.86,1.0,edge);\n' +
      ' float fog=smoothstep(34.0,95.0,vDist);\n' +
      ' gl_FragColor=vec4(col*uTint, uAlpha*(1.0-fog*0.35)); }');
    progPts = program(
      'attribute vec3 aPos; attribute float aSize; attribute vec4 aCol;\n' +
      'uniform vec3 uCam,uRight,uUp,uFwd; uniform float uScaleX,uScaleY,uProjA,uProjB,uPxScale;\n' +
      'varying vec4 vCol; varying float vDist;\n' +
      'void main(){ vec3 rel=aPos-uCam; float vx=dot(rel,uRight); float vy=dot(rel,uUp); float vz=dot(rel,uFwd); vDist=vz; vCol=aCol; gl_Position=vec4(vx*uScaleX, vy*uScaleY, uProjA*vz+uProjB, vz); gl_PointSize=clamp(aSize*uPxScale/max(vz,0.5),1.0,7.0); }',
      'precision highp float; varying vec4 vCol; varying float vDist;\n' +
      'void main(){ vec2 c=gl_PointCoord*2.0-1.0; float a=smoothstep(1.0,0.15,length(c))*vCol.a*smoothstep(70.0,28.0,vDist); gl_FragColor=vec4(vCol.rgb,a); }');
    buildStaticGeometry();
    buildParticles();
    makeTextures();
    exhibits.forEach(ex => loadExhibitTexture(ex));
    glOK = true;
  }

  function paintedTexture(dark) {
    const c = document.createElement('canvas'); c.width = c.height = 512;
    const g = c.getContext('2d');
    g.fillStyle = dark ? '#4c4540' : '#efe6cf';
    g.fillRect(0, 0, 512, 512);
    let seedv = dark ? 11 : 29;
    const rnd = () => { seedv = (seedv * 16807) % 2147483647; return seedv / 2147483647; };
    for (let i = 0; i < 900; i++) {
      const x = rnd() * 512, y = rnd() * 512, len = 20 + rnd() * 110, ang = (rnd() - 0.5) * 0.9 + (rnd() > 0.82 ? Math.PI / 2 : 0);
      const wdt = 2 + rnd() * 9;
      const light = rnd() > 0.5;
      g.save();
      g.translate(x, y); g.rotate(ang);
      g.fillStyle = dark
        ? (light ? 'rgba(210,190,170,' + (0.03 + rnd() * 0.06) + ')' : 'rgba(8,5,6,' + (0.05 + rnd() * 0.10) + ')')
        : (light ? 'rgba(255,252,240,' + (0.10 + rnd() * 0.16) + ')' : 'rgba(150,130,95,' + (0.04 + rnd() * 0.09) + ')');
      g.beginPath(); g.ellipse(0, 0, len, wdt, 0, 0, 6.283); g.fill();
      g.restore();
    }
    // пятна
    for (let i = 0; i < 26; i++) {
      const x = rnd() * 512, y = rnd() * 512, r = 20 + rnd() * 80;
      const gr = g.createRadialGradient(x, y, 2, x, y, r);
      if (dark) { gr.addColorStop(0, 'rgba(10,4,6,' + (0.10 + rnd() * 0.16) + ')'); gr.addColorStop(1, 'rgba(10,4,6,0)'); }
      else { gr.addColorStop(0, rnd() > 0.6 ? 'rgba(120,20,24,' + (0.04 + rnd() * 0.05) + ')' : 'rgba(255,251,238,' + (0.12 + rnd() * 0.14) + ')'); gr.addColorStop(1, 'rgba(255,251,238,0)'); }
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, 6.283); g.fill();
    }
    // трещины / тонкие линии
    g.lineWidth = 1;
    for (let i = 0; i < (dark ? 26 : 14); i++) {
      let x = rnd() * 512, y = rnd() * 512;
      g.strokeStyle = dark ? 'rgba(5,3,4,0.5)' : 'rgba(110,95,70,0.35)';
      g.beginPath(); g.moveTo(x, y);
      const seg = 4 + (rnd() * 6 | 0);
      for (let s = 0; s < seg; s++) { x += (rnd() - 0.5) * 70; y += rnd() * 36; g.lineTo(x, y); }
      g.stroke();
    }
    // зерно
    for (let i = 0; i < 2600; i++) {
      g.fillStyle = dark ? 'rgba(0,0,0,0.16)' : 'rgba(120,100,70,0.10)';
      g.fillRect(rnd() * 512, rnd() * 512, 1.4, 1.4);
    }
    return c;
  }
  function uploadCanvasTexture(cv) {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cv);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.generateMipmap(gl.TEXTURE_2D);
    return tex;
  }
  function makeTextures() {
    texDark = uploadCanvasTexture(paintedTexture(true));
    texLight = uploadCanvasTexture(paintedTexture(false));
    const pc = document.createElement('canvas'); pc.width = pc.height = 4;
    const pg = pc.getContext('2d'); pg.fillStyle = '#241a1c'; pg.fillRect(0, 0, 4, 4);
    texPlaceholder = uploadCanvasTexture(pc);
  }
  function loadExhibitTexture(ex) {
    const im = new Image();
    im.crossOrigin = 'anonymous';
    im.onload = () => {
      try {
        const tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); // v=1 вверху квада = верх изображения
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, im);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.generateMipmap(gl.TEXTURE_2D);
        ex.tex = tex; ex.loaded = true; ex.imgEl = im;
      } catch (e) { /* останется placeholder */ }
    };
    im.onerror = () => { ex.loaded = false; };
    im.src = ex.imgUrl;
    ex.img = im;
  }

  /* ---------- геометрия сцены (дерево/пол/потолок/столбы/арки/рамы/пятна памяти) ---------- */
  const S_POS = [], S_UV = [], S_COL = [], S_ZONE = [];
  function sQuad(p1, p2, p3, p4, tint, uvScale) {
    // p: [x,y,z]; порядок: левый-низ, правый-низ, правый-верх, левый-верх (локально)
    const order = [p1, p2, p3, p1, p3, p4];
    order.forEach(p => {
      S_POS.push(p[0], p[1], p[2]);
      const u = (p[2] || 0) * (uvScale || 0.14);
      const v = ((p[0] || 0) * 0.55 + (p[1] || 0)) * 0.16;
      S_UV.push(u, v);
      const zn = zoneFactor(p[2] || 0);
      S_ZONE.push(zn);
      const m = mixc([1, 1, 1], [1, 1, 1], 0); // tint задаётся множителем ниже через col
      S_COL.push(tint[0], tint[1], tint[2]);
    });
  }
  function tintFor(base, f) { return mixc(base[0], base[1], f); }
  function buildStaticGeometry() {
    S_POS.length = S_UV.length = S_COL.length = S_ZONE.length = 0;
    const step = 4;
    for (let z = 0; z < 152; z += step) {
      const z2 = z + step;
      const f = zoneFactor(z + step / 2);
      const wallTint = tintFor([[0.62, 0.42, 0.46], [1.05, 1.02, 0.97]], f);
      const wallHiTint = tintFor([[0.85, 0.55, 0.55], [1.12, 1.10, 1.05]], f);
      const floorTint = tintFor([[0.40, 0.28, 0.30], [1.02, 1.0, 0.95]], f);
      const ceilTint = tintFor([[0.30, 0.22, 0.24], [1.08, 1.06, 1.02]], f);
      const runTint = tintFor([[1.35, 0.38, 0.42], [0.95, 0.90, 0.78]], f);
      [-1, 1].forEach(side => {
        const x = side * HALF_W;
        sQuad([x, 0, z], [x, 0, z2], [x, 5.6, z2], [x, 5.6, z], wallTint);
        sQuad([x, 5.6, z], [x, 5.6, z2], [x, HEIGHT, z2], [x, HEIGHT, z], wallHiTint);
        // красная линия-акцент внизу стены в тени, исчезает к свету
        if (f < 0.85) {
          const lt = tintFor([[1.5, 0.35, 0.4], [1.0, 1.0, 1.0]], f);
          sQuad([x, 0.55, z], [x, 0.55, z2], [x, 0.72, z2], [x, 0.72, z], lt);
        }
      });
      sQuad([-HALF_W, 0, z], [HALF_W, 0, z], [HALF_W, 0, z2], [-HALF_W, 0, z2], floorTint);
      sQuad([-1.8, 0.03, z], [1.8, 0.03, z], [1.8, 0.03, z2], [-1.8, 0.03, z2], runTint);
      sQuad([-HALF_W, HEIGHT, z], [HALF_W, HEIGHT, z], [HALF_W, HEIGHT, z2], [-HALF_W, HEIGHT, z2], ceilTint);
    }
    // дальняя и ближняя стены
    const fEnd = zoneFactor(150);
    sQuad([-HALF_W, 0, 152], [HALF_W, 0, 152], [HALF_W, HEIGHT, 152], [-HALF_W, HEIGHT, 152], tintFor([[0.6, 0.4, 0.45], [1.08, 1.05, 1]], fEnd));
    sQuad([HALF_W, 0, 0], [-HALF_W, 0, 0], [-HALF_W, HEIGHT, 0], [HALF_W, HEIGHT, 0], [0.5, 0.36, 0.38]);
    // столбы
    for (let z = 8; z <= 144; z += 12) {
      const f = zoneFactor(z);
      const cP = tintFor([[0.34, 0.24, 0.26], [0.82, 0.79, 0.70]], f);
      const cCap = tintFor([[0.9, 0.45, 0.4], [1.15, 1.02, 0.72]], f);
      [-1, 1].forEach(side => {
        const xi = side * (HALF_W - 0.62), xo = side * (HALF_W - 0.06);
        sQuad([xi, 0, z], [xo, 0, z], [xo, HEIGHT, z], [xi, HEIGHT, z], cP); // фронтальная грань (uv по z не критичен)
        sQuad([xo - (xo - xi), 0, z], [xo, 0, z], [xo, HEIGHT, z], [xo - (xo - xi), HEIGHT, z], cP);
        sQuad([xi - 0.14, HEIGHT * 0.84, z], [xo + 0.14, HEIGHT * 0.84, z], [xo + 0.14, HEIGHT * 0.92, z], [xi - 0.14, HEIGHT * 0.92, z], cCap);
      });
    }
    // арки перехода
    [56, 84].forEach(z => {
      const f = zoneFactor(z);
      const cA = tintFor([[1.05, 0.5, 0.5], [1.18, 1.05, 0.75]], f);
      const N = 16;
      for (let i = 0; i < N; i++) {
        const xa = -HALF_W + (i / N) * HALF_W * 2;
        const xb = -HALF_W + ((i + 1) / N) * HALF_W * 2;
        const ya = 4.9 + (1 - (xa / HALF_W) * (xa / HALF_W)) * 1.9;
        const yb = 4.9 + (1 - (xb / HALF_W) * (xb / HALF_W)) * 1.9;
        sQuad([xa, ya - 0.55, z - 0.3], [xb, yb - 0.55, z - 0.3], [xb, yb, z - 0.3], [xa, ya, z - 0.3], cA);
        sQuad([xa, ya - 0.55, z + 0.3], [xb, yb - 0.55, z + 0.3], [xb, yb, z + 0.3], [xa, ya, z + 0.3], cA);
      }
    });
    // пятна памяти в светлой зоне
    let seedv = 12345;
    const rnd = () => { seedv = (seedv * 16807) % 2147483647; return seedv / 2147483647; };
    for (let i = 0; i < 16; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const x = side * (HALF_W - 0.02);
      const z = 92 + rnd() * 52, w = 1.2 + rnd() * 2.2, y0 = 0.8 + rnd() * 2.4, h = 1.2 + rnd() * 2.0;
      sQuad([x, y0, z], [x, y0, z + w], [x, y0 + h, z + w], [x, y0 + h, z], [0.5, 0.22, 0.22]);
    }
    const buf = gl.createBuffer();
    bufScene = buf;
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    const interleaved = new Float32Array(S_POS.length / 3 * 9);
    for (let i = 0, j = 0; i < S_POS.length; i += 3, j += 9) {
      interleaved[j] = S_POS[i]; interleaved[j + 1] = S_POS[i + 1]; interleaved[j + 2] = S_POS[i + 2];
      interleaved[j + 3] = S_UV[i / 3 * 2]; interleaved[j + 4] = S_UV[i / 3 * 2 + 1];
      interleaved[j + 5] = S_COL[i]; interleaved[j + 6] = S_COL[i + 1]; interleaved[j + 7] = S_COL[i + 2];
      interleaved[j + 8] = S_ZONE[i / 3];
    }
    gl.bufferData(gl.ARRAY_BUFFER, interleaved, gl.STATIC_DRAW);
    sceneCount = S_POS.length / 3;
  }
  function frameGeometry() {
    // рамы экспонатов — в отдельный динамический буфер (позиции+uv+col+zone, та же раскладка)
    const saved = { P: S_POS.slice(), U: S_UV.slice(), C: S_COL.slice(), Z: S_ZONE.slice() };
    S_POS.length = S_UV.length = S_COL.length = S_ZONE.length = 0;
    exhibits.forEach(ex => {
      const xw = ex.side * HALF_W;
      const xf = ex.side * (HALF_W - 0.2);
      const z0 = ex.z - ex.w / 2, z1 = ex.z + ex.w / 2;
      const yT = ex.yc + ex.h / 2, yB = ex.yc - ex.h / 2;
      const b = 0.2;
      const tint = ex.frame === 'gold' ? [1.3, 1.08, 0.55] : (ex.frame === 'dark' ? [0.16, 0.11, 0.12] : [0.85, 0.8, 0.7]);
      sQuad([xf, yT + b, z0 - b], [xf, yT + b, z1 + b], [xf, yT, z1 + b], [xf, yT, z0 - b], tint);
      sQuad([xf, yB, z0 - b], [xf, yB, z1 + b], [xf, yB - b, z1 + b], [xf, yB - b, z0 - b], tint);
      sQuad([xf, yB - b, z0 - b], [xf, yB, z0 - b], [xf, yT, z0 - b], [xf, yT + b, z0 - b], tint);
      sQuad([xf, yB - b, z1 + b], [xf, yB, z1 + b], [xf, yT, z1 + b], [xf, yT + b, z1 + b], tint);
      // глубина к стене сверху/снизу
      sQuad([xw, yT, z0], [xw, yT, z1], [xf, yT, z1], [xf, yT, z0], tint);
      sQuad([xw, yB, z0], [xw, yB, z1], [xf, yB, z1], [xf, yB, z0], tint);
    });
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    const inter = new Float32Array(S_POS.length / 3 * 9);
    for (let i = 0, j = 0; i < S_POS.length; i += 3, j += 9) {
      inter[j] = S_POS[i]; inter[j + 1] = S_POS[i + 1]; inter[j + 2] = S_POS[i + 2];
      inter[j + 3] = S_UV[i / 3 * 2]; inter[j + 4] = S_UV[i / 3 * 2 + 1];
      inter[j + 5] = S_COL[i]; inter[j + 6] = S_COL[i + 1]; inter[j + 7] = S_COL[i + 2];
      inter[j + 8] = S_ZONE[i / 3];
    }
    gl.bufferData(gl.ARRAY_BUFFER, inter, gl.STATIC_DRAW);
    const count = S_POS.length / 3;
    S_POS.length = 0; S_UV.length = 0; S_COL.length = 0; S_ZONE.length = 0;
    S_POS.push.apply(S_POS, saved.P); S_UV.push.apply(S_UV, saved.U);
    S_COL.push.apply(S_COL, saved.C); S_ZONE.push.apply(S_ZONE, saved.Z);
    return { buf, count };
  }
  let frameBuf = null, frameCount = 0;

  /* ---------- частицы ---------- */
  let ptsBuf = null, particles = [];
  function buildParticles() {
    particles = [];
    const n = quality === 'lite' ? 0 : 130;
    for (let i = 0; i < n; i++) particles.push({
      x: (Math.random() * 2 - 1) * (HALF_W - 0.7), y: Math.random() * HEIGHT,
      z: Math.random() * 150, r: 2 + Math.random() * 5, ph: Math.random() * 6.28, sp: 0.2 + Math.random() * 0.7,
    });
    ptsBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, ptsBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(Math.max(1, particles.length) * 8), gl.DYNAMIC_DRAW);
  }
  function updateParticles(t, dt) {
    if (!ptsBuf || !particles.length) return;
    const arr = new Float32Array(particles.length * 8);
    particles.forEach((p, i) => {
      p.y += Math.sin(t * 0.0004 + p.ph) * 0.002;
      p.z -= p.sp * dt * (zoneFactor(p.z) > 0.5 ? -1 : 1) * 0.4;
      if (p.z < cam.z - 30) p.z += 80;
      if (p.z > cam.z + 60) p.z -= 80;
      if (p.y > HEIGHT - 0.2) p.y = 0.3;
      if (p.y < 0.2) p.y = HEIGHT - 0.3;
      const f = zoneFactor(p.z);
      const c = mixc([255, 110, 60], [190, 150, 60], f);
      const j = i * 8;
      arr[j] = p.x; arr[j + 1] = p.y; arr[j + 2] = p.z;
      arr[j + 3] = p.r;
      arr[j + 4] = c[0] / 255; arr[j + 5] = c[1] / 255; arr[j + 6] = c[2] / 255;
      arr[j + 7] = 0.5;
    });
    gl.bindBuffer(gl.ARRAY_BUFFER, ptsBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, arr);
  }

  /* ---------- камера / проекция (JS-зеркало шейдера) ---------- */
  let VW = 0, VH = 0;
  function resize() {
    const dpr = quality === 'lite' ? 1 : Math.min(window.devicePixelRatio || 1, window.innerWidth < 760 ? 1.6 : 1.9);
    VW = window.innerWidth; VH = window.innerHeight;
    canvas.width = Math.floor(VW * dpr); canvas.height = Math.floor(VH * dpr);
    canvas.style.width = VW + 'px'; canvas.style.height = VH + 'px';
    if (gl) gl.viewport(0, 0, canvas.width, canvas.height);
  }
  function camBasis() {
    const cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
    const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw);
    const fwd = [sy * cp, sp, cy * cp];
    const right = [cy, 0, -sy];
    const up = [fwd[1] * right[2] - fwd[2] * right[1], fwd[2] * right[0] - fwd[0] * right[2], fwd[0] * right[1] - fwd[1] * right[0]];
    return { fwd, right, up };
  }
  function project(x, y, z) {
    const b = camBasis();
    const dx = x - cam.x, dy = y - cam.y, dz = z - cam.z;
    const vx = dx * b.right[0] + dy * b.right[1] + dz * b.right[2];
    const vy = dx * b.up[0] + dy * b.up[1] + dz * b.up[2];
    const vz = dx * b.fwd[0] + dy * b.fwd[1] + dz * b.fwd[2];
    if (vz <= 0.15) return null;
    const tan = Math.tan(0.595); // fov/2 ≈ 34°
    const Fpx = (VH * 0.5) / tan;
    return { x: VW / 2 + (vx / vz) * Fpx, y: VH / 2 - (vy / vz) * Fpx, z: vz };
  }
  function setCamUniforms(prog) {
    const b = camBasis();
    const aspect = VW / Math.max(1, VH);
    const f = 1 / Math.tan(0.595);
    const near = 0.1, far = 240;
    gl.uniform3f(U(prog, 'uCam'), cam.x, cam.y, cam.z);
    gl.uniform3f(U(prog, 'uRight'), b.right[0], b.right[1], b.right[2]);
    gl.uniform3f(U(prog, 'uUp'), b.up[0], b.up[1], b.up[2]);
    gl.uniform3f(U(prog, 'uFwd'), b.fwd[0], b.fwd[1], b.fwd[2]);
    gl.uniform1f(U(prog, 'uScaleX'), f / aspect);
    gl.uniform1f(U(prog, 'uScaleY'), f);
    gl.uniform1f(U(prog, 'uProjA'), (far + near) / (far - near));
    gl.uniform1f(U(prog, 'uProjB'), -(2 * far * near) / (far - near));
  }
  function bindSceneAttrs(prog) {
    const aPos = AL(prog, 'aPos');
    const aUv = AL(prog, 'aUv');
    const aCol = AL(prog, 'aCol');
    const aZone = AL(prog, 'aZone');
    const stride = 9 * 4;
    if (aPos >= 0) { gl.enableVertexAttribArray(aPos); gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, stride, 0); }
    if (aUv >= 0) { gl.enableVertexAttribArray(aUv); gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, stride, 12); }
    if (aCol >= 0) { gl.enableVertexAttribArray(aCol); gl.vertexAttribPointer(aCol, 3, gl.FLOAT, false, stride, 20); }
    if (aZone >= 0) { gl.enableVertexAttribArray(aZone); gl.vertexAttribPointer(aZone, 1, gl.FLOAT, false, stride, 32); }
  }

  function exhibitQuad(ex) {
    const xf = ex.side * (HALF_W - 0.2);
    const z0 = ex.z - ex.w / 2, z1 = ex.z + ex.w / 2;
    const yT = ex.yc + ex.h / 2, yB = ex.yc - ex.h / 2;
    const u0 = ex.side < 0 ? 0 : 1, u1 = ex.side < 0 ? 1 : 0;
    const pos = new Float32Array([
      xf, yT, z0, u0, 1,  xf, yT, z1, u1, 1,  xf, yB, z1, u1, 0,
      xf, yT, z0, u0, 1,  xf, yB, z1, u1, 0,  xf, yB, z0, u0, 0,
    ]);
    if (!exQuadBuf) exQuadBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, exQuadBuf);
    gl.bufferData(gl.ARRAY_BUFFER, pos, gl.DYNAMIC_DRAW);
    return exQuadBuf;
  }

  /* ================= Глобальный плеер ================= */
  function safePlay(audio, onOk, onErr) {
    try {
      const r = audio.play();
      if (r && typeof r.then === 'function') r.then(onOk).catch(onErr);
      else if (onOk) onOk();
    } catch (e) { if (onErr) onErr(); }
  }
  const GalPlayer = {
    audio: null, scFrame: null, scReady: false, scDuration: 0, scPos: 0,
    current: null, // {exhibit, kind:'audio'|'sc', srcLabel, extUrl, title, cover, world}
    status: 'idle', // idle|loading|playing|paused|error
    timer: null, pendingPlay: false, loadTimer: null,
    ensureAudio() {
      if (!this.audio) {
        this.audio = new Audio();
        this.audio.preload = 'metadata';
        try { this.audio.volume = Math.min(1, Number(localStorage.getItem('gal_vol') ?? 0.85)); } catch (e) { this.audio.volume = 0.85; }
        this.audio.addEventListener('timeupdate', () => this.render());
        this.audio.addEventListener('loadedmetadata', () => { if (this.status === 'loading') this.setStatus(this.pendingPlay ? 'playing' : 'paused'); this.render(); });
        this.audio.addEventListener('play', () => { this.setStatus('playing'); });
        this.audio.addEventListener('pause', () => { if (this.status === 'playing') this.setStatus('paused'); });
        this.audio.addEventListener('ended', () => this.next());
        this.audio.addEventListener('error', () => { if (this.current && this.current.kind === 'audio') this.setStatus('error', 'Не удалось загрузить превью в этом браузере. Полная версия — на официальной платформе.'); });
      }
      return this.audio;
    },
    setStatus(st, msg) {
      this.status = st;
      this.stateMsg = msg || '';
      this.render();
      if (window.__exSync) window.__exSync(st);
    },
    playableSrc(ex) {
      const r = ex.release;
      if (!r) return null;
      const t = (r.tracks || [])[0] || {};
      if (t.audioUrl) return { kind: 'audio', src: t.audioUrl, label: 'аудиофайл на сайте' };
      if (t.previewUrl) return { kind: 'audio', src: t.previewUrl, label: 'Apple Music · официальное превью 30 сек' };
      if (t.extUrl && t.extUrl.includes('soundcloud')) return { kind: 'sc', src: t.extUrl, label: 'SoundCloud · официальный плеер' };
      if (r.platforms && r.platforms.soundcloud) return { kind: 'sc', src: r.platforms.soundcloud, label: 'SoundCloud · официальный плеер' };
      return null;
    },
    playExhibit(ex) {
      if (window.RR.Player && window.RR.Player.audio) { try { window.RR.Player.audio.pause(); } catch (e) { /* ignore */ } }
      const src = this.playableSrc(ex);
      const host = document.getElementById('gal-player');
      if (host) host.hidden = false;
      if (!src) {
        this.current = { exhibit: ex, kind: 'none', title: ex.title, cover: ex.imgUrl, world: ex.world };
        this.setStatus('error', 'Для этого экспоната нет прямого источника звука. Откройте официальную платформу ниже.');
        this.render();
        return;
      }
      this.current = { exhibit: ex, kind: src.kind, src: src.src, label: src.label, title: ex.title, cover: ex.imgUrl, world: ex.world, extUrl: src.src };
      this.pendingPlay = true;
      this.setStatus('loading', src.kind === 'sc' ? 'Загружаем SoundCloud…' : 'Загружаем аудио…');
      if (src.kind === 'audio') {
        this.stopSC(false);
        const a = this.ensureAudio();
        a.src = src.src;
        safePlay(a, () => this.setStatus('playing'), () => this.setStatus('paused'));
      } else {
        if (this.audio) { try { this.audio.pause(); } catch (e) { /* ignore */ } }
        this.loadSC(src.src);
      }
      this.render();
    },
    loadSC(trackUrl) {
      this.stopSC(false);
      this.scReady = false; this.scDuration = 0; this.scPos = 0; this.pendingPlay = true;
      const host = document.getElementById('gal-sc-host');
      if (!host) return;
      const fr = document.createElement('iframe');
      fr.setAttribute('title', 'SoundCloud player');
      fr.setAttribute('allow', 'autoplay');
      fr.width = '320'; fr.height = '90';
      fr.src = 'https://w.soundcloud.com/player/?url=' + encodeURIComponent(trackUrl) +
        '&auto_play=false&hide_related=true&show_comments=false&show_user=false&color=%23c9a227&api=true';
      host.appendChild(fr);
      this.scFrame = fr;
      clearTimeout(this.loadTimer);
      this.loadTimer = setTimeout(() => {
        if (this.current && this.current.kind === 'sc' && !this.scReady && this.status === 'loading') {
          this.setStatus('error', 'SoundCloud не ответил вовремя. Проверьте соединение или откройте трек на SoundCloud.');
        }
      }, 12000);
    },
    stopSC(clearEl) {
      if (this.scFrame) { try { this.scFrame.remove(); } catch (e) { /* ignore */ } this.scFrame = null; }
      this.scReady = false;
      if (clearEl !== false) clearTimeout(this.loadTimer);
    },
    scSend(method, value) {
      if (!this.scFrame || !this.scFrame.contentWindow) return;
      const msg = { method };
      if (value !== undefined) msg.value = value;
      try { this.scFrame.contentWindow.postMessage(JSON.stringify(msg), 'https://w.soundcloud.com'); } catch (e) { /* ignore */ }
    },
    toggle() {
      if (!this.current) return;
      if (this.current.kind === 'audio') {
        const a = this.ensureAudio();
        if (a.paused) { this.pendingPlay = true; safePlay(a, () => this.setStatus('playing'), () => {}); }
        else a.pause();
      } else if (this.current.kind === 'sc') {
        if (this.status === 'playing') this.scSend('pause');
        else { this.pendingPlay = true; if (this.scReady) this.scSend('play'); }
      }
    },
    stop() {
      if (this.audio) { try { this.audio.pause(); } catch (e) { /* ignore */ } }
      this.stopSC(true);
      this.current = null; this.pendingPlay = false;
      this.setStatus('idle');
      const host = document.getElementById('gal-player');
      if (host) host.hidden = true;
    },
    next() { this.stepExhibit(1); },
    prev() { this.stepExhibit(-1); },
    stepExhibit(dir) {
      const playable = exhibits.filter(e => e.kind === 'release' && this.playableSrc(e));
      if (!playable.length || !this.current) return;
      let i = playable.findIndex(e => e === this.current.exhibit);
      if (i < 0) i = 0;
      const nx = playable[(i + dir + playable.length) % playable.length];
      this.playExhibit(nx);
      if (window.__exOpenFor) window.__exOpenFor(nx);
    },
    seek(frac) {
      if (!this.current) return;
      if (this.current.kind === 'audio' && this.audio && isFinite(this.audio.duration)) this.audio.currentTime = frac * this.audio.duration;
      else if (this.current.kind === 'sc' && this.scDuration > 0) this.scSend('seekTo', Math.round(frac * this.scDuration));
    },
    setVolume(v) {
      try { localStorage.setItem('gal_vol', String(v)); } catch (e) { /* ignore */ }
      if (this.audio) this.audio.volume = v;
      this.scSend('setVolume', Math.round(v * 100));
    },
    fmt(msOrSec, isMs) {
      let s = isMs ? Math.round(msOrSec / 1000) : Math.round(msOrSec || 0);
      if (!isFinite(s) || s < 0) s = 0;
      return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
    },
    render() {
      const host = document.getElementById('gal-player');
      if (!host) return;
      if (!this.current) { host.hidden = true; host.innerHTML = ''; return; }
      host.hidden = false;
      const c = this.current;
      let pos = 0, dur = 0, posLabel = '0:00', durLabel = '';
      if (c.kind === 'audio' && this.audio) {
        pos = this.audio.duration ? this.audio.currentTime / this.audio.duration : 0;
        posLabel = this.fmt(this.audio.currentTime);
        durLabel = isFinite(this.audio.duration) ? this.fmt(this.audio.duration) : '';
      } else if (c.kind === 'sc') {
        pos = this.scDuration > 0 ? this.scPos / this.scDuration : 0;
        posLabel = this.fmt(this.scPos, true);
        durLabel = this.scDuration > 0 ? this.fmt(this.scDuration, true) : '';
      }
      const icon = this.status === 'playing' ? '❚❚' : '▶';
      const stateText = this.status === 'loading' ? 'Загрузка…' :
        this.status === 'error' ? (this.stateMsg || 'Ошибка источника') :
        this.status === 'playing' ? ('Сейчас играет · ' + c.label) :
        this.status === 'paused' ? ('Пауза · ' + c.label) : c.label;
      host.innerHTML =
        '<div class="gp-row">' +
        '<div class="gp-cover" style="background-image:url(\'' + esc(c.cover || '') + '\')"></div>' +
        '<div class="gp-meta"><div class="gp-title">' + esc(c.title) + '</div><div class="gp-sub">' + esc(stateText) + '</div></div>' +
        '<button class="gp-btn small" id="gp-prev" type="button" aria-label="Предыдущий экспонат">⏮</button>' +
        '<button class="gp-btn" id="gp-toggle" type="button" aria-label="Играть или пауза">' + icon + '</button>' +
        '<button class="gp-btn small" id="gp-next" type="button" aria-label="Следующий экспонат">⏭</button>' +
        '<div class="gp-prog-wrap"><span class="gp-time">' + posLabel + '</span>' +
        '<input class="gp-prog" id="gp-prog" type="range" min="0" max="1000" value="' + Math.round(pos * 1000) + '" aria-label="Прогресс">' +
        '<span class="gp-time">' + durLabel + '</span></div>' +
        '<label class="gp-vol">🔊 <input id="gp-vol" type="range" min="0" max="1" step="0.05" value="' + (this.audio ? this.audio.volume : 0.85) + '" aria-label="Громкость"></label>' +
        (c.extUrl && c.extUrl.startsWith('http') ? '<a class="gp-btn small" style="text-decoration:none" href="' + esc(c.extUrl) + '" target="_blank" rel="noopener" aria-label="Открыть на официальной платформе">↗</a>' : '') +
        '<button class="gp-btn small" id="gp-close" type="button" aria-label="Остановить и закрыть плеер">✕</button>' +
        '</div>' +
        (this.status === 'error' ? '<div class="gp-state err">' + esc(this.stateMsg || '') + '</div>' : '');
      const t = $('#gp-toggle', host); if (t) t.addEventListener('click', () => this.toggle());
      const nx = $('#gp-next', host); if (nx) nx.addEventListener('click', () => this.next());
      const pv = $('#gp-prev', host); if (pv) pv.addEventListener('click', () => this.prev());
      const cl = $('#gp-close', host); if (cl) cl.addEventListener('click', () => this.stop());
      const pr = $('#gp-prog', host);
      if (pr) pr.addEventListener('input', () => this.seek(Number(pr.value) / 1000));
      const vl = $('#gp-vol', host);
      if (vl) vl.addEventListener('input', e => this.setVolume(Number(e.target.value)));
    },
  };
  window.GalPlayer = GalPlayer;

  // события виджета SoundCloud (официальный postMessage-протокол)
  window.addEventListener('message', ev => {
    if (!ev.origin || ev.origin.indexOf('soundcloud.com') === -1) return;
    let m = ev.data;
    if (typeof m === 'string') { try { m = JSON.parse(m); } catch (e) { return; } }
    if (!m || !m.event) return;
    const d = m.data || {};
    if (!GalPlayer.current || GalPlayer.current.kind !== 'sc') return;
    switch (m.event) {
      case 'ready':
        GalPlayer.scReady = true;
        clearTimeout(GalPlayer.loadTimer);
        GalPlayer.scSend('setVolume', Math.round((GalPlayer.audio ? GalPlayer.audio.volume : 0.85) * 100));
        GalPlayer.scSend('getDuration');
        if (GalPlayer.pendingPlay) { GalPlayer.pendingPlay = false; GalPlayer.scSend('play'); }
        GalPlayer.setStatus('playing');
        break;
      case 'play': GalPlayer.setStatus('playing'); break;
      case 'pause': if (GalPlayer.status === 'playing') GalPlayer.setStatus('paused'); break;
      case 'finish': GalPlayer.next(); break;
      case 'error': GalPlayer.setStatus('error', 'SoundCloud не смог воспроизвести трек. Откройте его на официальном профиле.'); break;
      case 'playProgress':
        GalPlayer.scPos = d.currentPosition || 0;
        if (d.duration) GalPlayer.scDuration = d.duration;
        GalPlayer.render();
        break;
      case 'getDuration':
      case 'duration': {
        const v = (d && (d.value || d.duration)) || 0;
        if (v > 0) GalPlayer.scDuration = v;
        GalPlayer.render();
        break;
      }
      case 'seeked': GalPlayer.render(); break;
    }
  });

  /* ================= раскрытие экспоната ================= */
  let currentEx = null;
  function openExhibit(ex, autoplay) {
    if (!ex) return;
    currentEx = ex;
    const ev = document.getElementById('exhibit-view');
    const rel = ex.release || null;
    const worldName = ex.world === 'amwaposol' ? 'AMWAPOSOL' : (ex.world === 'posolosop' ? 'ПОСОЛОСОП' : 'Общий экспонат');
    ev.className = ex.world === 'amwaposol' || ex.world === 'shared' ? 'ex-light' : 'ex-dark';
    ev.hidden = false;
    $('#ex-bg', ev).style.backgroundImage = 'url(' + ex.imgUrl + ')';
    const img = $('#ex-img', ev);
    img.src = ex.imgUrl;
    img.alt = ex.title;
    const badge = $('#ex-world-badge', ev);
    badge.textContent = worldName;
    badge.className = 'badge ' + (ex.world === 'amwaposol' ? 'gold' : (ex.world === 'posolosop' ? 'red' : 'grey'));
    $('#ex-title', ev).textContent = ex.title;
    const metaParts = [];
    if (rel) {
      if (rel.date) metaParts.push(window.RR.fmtDate(rel.date));
      const t0 = (rel.tracks || [])[0];
      if (t0 && t0.duration) metaParts.push('длительность ' + t0.duration);
      if (rel.source) metaParts.push(rel.source);
    }
    $('#ex-meta', ev).textContent = metaParts.join(' · ') || worldName;
    $('#ex-desc', ev).textContent = rel && rel.desc ? rel.desc : 'Художественный экспонат галереи.';
    const links = $('#ex-links', ev);
    if (rel && rel.platforms) {
      const names = { apple: 'Apple Music', soundcloud: 'SoundCloud', yandex: 'Яндекс Музыка', other: 'Официальная ссылка' };
      links.innerHTML = '<div class="platform-row">' + Object.entries(rel.platforms).filter(([, v]) => v).map(([k, v]) =>
        '<a class="plat-btn" href="' + esc(v) + '" target="_blank" rel="noopener">' + esc(names[k] || k) + ' ↗</a>').join('') + '</div>';
    } else links.innerHTML = '';
    syncExState(GalPlayer.current && GalPlayer.current.exhibit === ex ? GalPlayer.status : 'idle');
    if (autoplay && ex.kind === 'release') GalPlayer.playExhibit(ex);
  }
  window.__exOpenFor = ex => { if (currentEx) openExhibit(ex, false); else openExhibit(ex, false); };
  function syncExState(st) {
    const el = document.getElementById('ex-state');
    const btn = document.getElementById('ex-play');
    if (!el || !btn) return;
    const mine = GalPlayer.current && currentEx && GalPlayer.current.exhibit === currentEx;
    if (mine && st === 'error') { el.className = 'ex-state err'; el.textContent = GalPlayer.stateMsg || 'Источник недоступен.'; btn.textContent = '▶ Слушать'; }
    else if (mine && st === 'loading') { el.className = 'ex-state'; el.textContent = 'Загружаем источник…'; btn.textContent = '❚❚ Пауза'; }
    else if (mine && st === 'playing') { el.className = 'ex-state'; el.textContent = 'Сейчас играет в галерее.'; btn.textContent = '❚❚ Пауза'; }
    else if (mine && st === 'paused') { el.className = 'ex-state'; el.textContent = 'Пауза — музыка продолжится здесь же.'; btn.textContent = '▶ Слушать'; }
    else { el.className = 'ex-state'; el.textContent = ''; btn.textContent = '▶ Слушать'; }
  }
  window.__exSync = syncExState;
  function closeExhibit() {
    const ev = document.getElementById('exhibit-view');
    if (ev) ev.hidden = true;
    currentEx = null;
  }

  /* ================= фокус / хит-тест ================= */
  function pointInQuad(x, y, q) {
    const pts = [q.A, q.B, q.C, q.D];
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const xi = pts[i].x, yi = pts[i].y, xj = pts[j].x, yj = pts[j].y;
      if (((yi > y) !== (yj > y)) && (x < ((xj - xi) * (y - yi)) / (yj - yi) + xi)) inside = !inside;
    }
    return inside;
  }
  function uvOnQuad(x, y, q) {
    const distSeg = (px, py, ax, ay, bx, by) => {
      const dx = bx - ax, dy = by - ay;
      const t = clamp(((px - ax) * dx + (py - ay) * dy) / Math.max(1e-6, dx * dx + dy * dy), 0, 1);
      return { t, cx: ax + dx * t, cy: ay + dy * t };
    };
    const top = distSeg(x, y, q.A.x, q.A.y, q.B.x, q.B.y);
    const left = distSeg(x, y, q.A.x, q.A.y, q.D.x, q.D.y);
    return { u: q.ex.side < 0 ? top.t : 1 - top.t, v: 1 - left.t };
  }
  function activateAt(x, y) {
    for (let i = lastQuads.length - 1; i >= 0; i--) {
      if (pointInQuad(x, y, lastQuads[i])) { openExhibit(lastQuads[i].ex, true); return true; }
    }
    if (focused && Math.hypot(x - VW / 2, y - VH / 2) < 120) { openExhibit(focused.ex, true); return true; }
    return false;
  }
  function updateFocusAndHover(t) {
    let best = null, bestScore = 1e18;
    lastQuads.forEach(q => {
      const vx = q.cx - VW / 2, vy = q.cy - VH / 2;
      const score = Math.abs(vx) * 1.4 + Math.abs(vy) + q.dist * 7;
      if (q.dist < 20 && Math.abs(vx) < VW * 0.26 && score < bestScore) { best = q; bestScore = score; }
    });
    focused = best;
    let hov = null;
    if (pointer.inside) {
      for (let i = lastQuads.length - 1; i >= 0; i--) {
        if (pointInQuad(pointer.x, pointer.y, lastQuads[i])) { hov = lastQuads[i]; break; }
      }
    }
    exhibits.forEach(ex => { ex.hoverTarget = (hov && hov.ex === ex) || (best && best.ex === ex) ? 1 : 0; });
    if (hov && hovered !== hov.ex) {
      const uv = uvOnQuad(pointer.x, pointer.y, hov);
      hov.ex.ripOx = uv.u; hov.ex.ripOy = uv.v;
      hov.ex.ripStart = t / 1000;
    }
    hovered = hov ? hov.ex : null;
    const label = document.getElementById('gal-focus');
    if (label) {
      const show = best || hov;
      if (show) {
        const q = show === hov ? hov : best;
        const topY = Math.min(q.A.y, q.B.y);
        label.style.opacity = '1';
        label.style.transform = 'translate(-50%,-100%) translate(' + q.cx + 'px,' + (topY - 12) + 'px)';
        const key = q.ex.title;
        if (label.__key !== key) { label.__key = key; label.innerHTML = '<b>' + esc(q.ex.title) + '</b><span>нажмите — открыть и слушать</span>'; }
      } else { label.style.opacity = '0'; label.__key = ''; }
    }
  }

  /* ================= движение ================= */
  function step(dt) {
    const sy = Math.sin(cam.yaw), cy = Math.cos(cam.yaw);
    if (mode === 'free') {
      const sp = keys['shift'] ? 9.5 : 5.4;
      let fwd = 0, str = 0;
      if (keys['w'] || keys['arrowup']) fwd += 1;
      if (keys['s'] || keys['arrowdown']) fwd -= 1;
      if (keys['a'] || keys['arrowleft']) str -= 1;
      if (keys['d'] || keys['arrowright']) str += 1;
      if (fwd || str) {
        cam.x = clamp(cam.x + (sy * fwd + cy * str) * sp * dt, -HALF_W + 1.05, HALF_W - 1.05);
        cam.z = clamp(cam.z + (cy * fwd - sy * str) * sp * dt, Z_MIN, Z_MAX);
        targetZ = cam.z;
        hideHintSoon();
      }
    } else {
      // прокрутка: плавное приближение к targetZ + мягкий кинематографичный доводчик к ближайшему экспонату
      const dz = (targetZ - cam.z) * Math.min(1, dt * 3.2);
      cam.z = clamp(cam.z + dz, Z_MIN, Z_MAX);
      cam.x += (0 - cam.x) * Math.min(1, dt * 1.2);
      if (focused && Math.abs(cam.z - (focused.ex.z - focused.ex.w / 2 - 6)) < 10) {
        const q = focused;
        const sway = clamp((q.cx - VW / 2) / Math.max(1, VW) * -0.25, -0.16, 0.16);
        cam.yaw += ((0 + sway) - cam.yaw) * Math.min(1, dt * 1.1);
      } else if (!dragging) {
        cam.yaw += (0 - cam.yaw) * Math.min(1, dt * 0.7);
      }
      if (Math.abs(targetZ - cam.z) > 0.4) hideHintSoon();
    }
    // тема модалок следует за зоной (без сброса открытых окон)
    const wantWorld = cam.z > 70 ? 'amwaposol' : 'posolosop';
    if (window.DualWorld && window.DualWorld.get() !== wantWorld) window.DualWorld.set(wantWorld, true);
    const zEl = document.getElementById('gal-zone');
    if (zEl) { const zn = zoneName(cam.z); if (zEl.textContent !== zn) zEl.textContent = zn; }
  }
  function hideHintSoon() {
    const h = document.getElementById('gal-hint');
    if (!h || h.classList.contains('gone')) return;
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => h.classList.add('gone'), 2600);
  }
  function setMode(m, silent) {
    mode = m === 'free' ? 'free' : 'scroll';
    try { localStorage.setItem('gal_mode', mode); } catch (e) { /* ignore */ }
    targetZ = cam.z;
    const b1 = document.getElementById('gal-mode-scroll');
    const b2 = document.getElementById('gal-mode-free');
    if (b1) b1.classList.toggle('on', mode === 'scroll');
    if (b2) b2.classList.toggle('on', mode === 'free');
    const h = document.getElementById('gal-hint');
    if (h) h.innerHTML = mode === 'scroll'
      ? '<b>Плывите вперёд</b> — колесо мыши или свайп вверх. Движение вбок — осмотр. Клик по работе открывает музыку.'
      : '<b>Свободная прогулка</b> — W A S D или стрелки, мышь — осмотр, колесо — ближе/дальше. Клик по работе открывает музыку.';
    if (!silent) { h.classList.remove('gone'); hideHintSoon(); }
  }

  /* ================= рендер ================= */
  function drawFrame(t) {
    if (!glOK) return;
    const b = camBasis();
    const aspect = VW / Math.max(1, VH);
    const f = 1 / Math.tan(0.595);
    const near = 0.1, far = 240;
    const fogC = mixc([10, 3, 6], [238, 229, 205], zoneFactor(cam.z)).map(v => v / 255);
    gl.clearColor(fogC[0], fogC[1], fogC[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    // сцена
    gl.useProgram(progScene);
    setCamUniforms(progScene);
    gl.uniform1i(U(progScene, 'uTexDark'), 0);
    gl.uniform1i(U(progScene, 'uTexLight'), 1);
    gl.uniform3f(U(progScene, 'uFogColor'), fogC[0], fogC[1], fogC[2]);
    gl.uniform1f(U(progScene, 'uFogNear'), 26);
    gl.uniform1f(U(progScene, 'uFogFar'), 92);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texDark);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, texLight);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindBuffer(gl.ARRAY_BUFFER, bufScene);
    bindSceneAttrs(progScene);
    gl.drawArrays(gl.TRIANGLES, 0, sceneCount);
    if (frameBuf) {
      gl.bindBuffer(gl.ARRAY_BUFFER, frameBuf);
      bindSceneAttrs(progScene);
      gl.drawArrays(gl.TRIANGLES, 0, frameCount);
    }
    // экспонаты
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(progEx);
    setCamUniforms(progEx);
    gl.uniform1i(U(progEx, 'uTex'), 0);
    const aPos = AL(progEx, 'aPos');
    const aUv = AL(progEx, 'aUv');
    const quads = [];
    const sorted = exhibits.filter(ex => ex.z - cam.z > -4 && ex.z - cam.z < 75).sort((x, y) => y.z - x.z);
    sorted.forEach(ex => {
      const xf = ex.side * (HALF_W - 0.2);
      const z0 = ex.z - ex.w / 2, z1 = ex.z + ex.w / 2;
      const yT = ex.yc + ex.h / 2, yB = ex.yc - ex.h / 2;
      const A = project(xf, yT, z0), B = project(xf, yT, z1), C = project(xf, yB, z1), D = project(xf, yB, z0);
      if (!A || !B || !C || !D) return;
      quads.push({ ex, A, B, C, D, cx: (A.x + B.x + C.x + D.x) / 4, cy: (A.y + B.y + C.y + D.y) / 4, dist: Math.hypot(ex.z - cam.z, xf - cam.x) });
      // hover-интерполяция и время ряби
      ex.hover += (ex.hoverTarget - ex.hover) * 0.12;
      if (ex.hover < 0.001) ex.hover = 0;
      const buf = exhibitQuad(ex);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      if (aPos >= 0) { gl.enableVertexAttribArray(aPos); gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 20, 0); }
      if (aUv >= 0) { gl.enableVertexAttribArray(aUv); gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, 20, 12); }
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, ex.tex || texPlaceholder);
      gl.uniform1f(U(progEx, 'uTime'), t / 1000);
      gl.uniform1f(U(progEx, 'uHover'), ex.hover);
      const ripAge = Math.max(0, t / 1000 - ex.ripStart);
      gl.uniform1f(U(progEx, 'uRipAge'), ripAge);
      gl.uniform1f(U(progEx, 'uRipOx'), ex.ripOx);
      gl.uniform1f(U(progEx, 'uRipOy'), ex.ripOy);
      gl.uniform1f(U(progEx, 'uAlpha'), ex.alpha);
      gl.uniform1f(U(progEx, 'uAspect'), ex.w / ex.h);
      const tint = ex.overlay > 0 ? [1 + ex.overlay * 0.5, 1 + ex.overlay * 0.45, 1 + ex.overlay * 0.4] : [1, 1, 1];
      gl.uniform3f(U(progEx, 'uTint'), tint[0], tint[1], tint[2]);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    });
    lastQuads = quads;
    // частицы
    if (particles.length) {
      updateParticles(t, 0.016);
      gl.useProgram(progPts);
      setCamUniforms(progPts);
      gl.uniform1f(U(progPts, 'uPxScale'), VH * 0.5);
      gl.bindBuffer(gl.ARRAY_BUFFER, ptsBuf);
      const aP = AL(progPts, 'aPos');
      const aS = AL(progPts, 'aSize');
      const aC = AL(progPts, 'aCol');
      if (aP >= 0) { gl.enableVertexAttribArray(aP); gl.vertexAttribPointer(aP, 3, gl.FLOAT, false, 32, 0); }
      if (aS >= 0) { gl.enableVertexAttribArray(aS); gl.vertexAttribPointer(aS, 1, gl.FLOAT, false, 32, 12); }
      if (aC >= 0) { gl.enableVertexAttribArray(aC); gl.vertexAttribPointer(aC, 4, gl.FLOAT, false, 32, 16); }
      gl.drawArrays(gl.POINTS, 0, particles.length);
    }
    gl.disable(gl.BLEND);
  }

  function loop(t) {
    if (!running) return;
    const dt = Math.min(0.05, Math.max(0.001, (t - lastT) / 1000 || 0.016));
    lastT = t;
    step(dt);
    // hover-цели по указателю
    let hov = null;
    if (pointer.inside) {
      for (let i = lastQuads.length - 1; i >= 0; i--) {
        if (pointInQuad(pointer.x, pointer.y, lastQuads[i])) { hov = lastQuads[i]; break; }
      }
    }
    exhibits.forEach(ex => { ex.hoverTarget = (hov && hov.ex === ex) ? 1 : 0; });
    if (hov && hovered !== hov.ex) {
      const uv = uvOnQuad(pointer.x, pointer.y, hov);
      hov.ex.ripOx = uv.u; hov.ex.ripOy = uv.v; hov.ex.ripStart = t / 1000;
    }
    hovered = hov ? hov.ex : null;
    drawFrame(t);
    updateFocusAndHover(t);
    raf = requestAnimationFrame(loop);
  }

  /* ================= ввод ================= */
  let dragging = null;
  const pointers = new Map();
  let pinchDist = 0;
  function bindInput() {
    canvas.addEventListener('pointerdown', e => {
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 1) dragging = { x: e.clientX, y: e.clientY, t: performance.now(), moved: 0 };
      if (pointers.size === 2) {
        const p = [...pointers.values()];
        pinchDist = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y);
      }
      try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    });
    canvas.addEventListener('pointermove', e => {
      pointer.x = e.clientX; pointer.y = e.clientY; pointer.inside = true;
      if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) {
        const p = [...pointers.values()];
        const nd = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y);
        const delta = nd - pinchDist;
        pinchDist = nd;
        if (mode === 'free') { cam.z = clamp(cam.z + delta * 0.05, Z_MIN, Z_MAX); targetZ = cam.z; }
        else targetZ = clamp(targetZ + delta * 0.05, Z_MIN, Z_MAX);
        hideHintSoon();
        return;
      }
      if (!dragging) return;
      const dx = e.clientX - dragging.x, dy = e.clientY - dragging.y;
      dragging.moved += Math.abs(dx) + Math.abs(dy);
      if (dragging.moved > 5) {
        cam.yaw = clamp(cam.yaw + dx * 0.0034, -2.8, 2.8);
        cam.pitch = clamp(cam.pitch - dy * 0.0022, -0.55, 0.55);
        if (mode === 'scroll') {
          // свайп вверх по экрану = движение вперёд
          targetZ = clamp(targetZ - dy * 0.035, Z_MIN, Z_MAX);
        }
        hideHintSoon();
      }
      dragging.x = e.clientX; dragging.y = e.clientY;
    });
    const endPointer = e => {
      const wasDrag = dragging;
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinchDist = 0;
      if (pointers.size === 0) {
        if (wasDrag && wasDrag.moved <= 6 && performance.now() - wasDrag.t < 500) activateAt(e.clientX, e.clientY);
        dragging = null;
      }
    };
    canvas.addEventListener('pointerup', endPointer);
    canvas.addEventListener('pointercancel', endPointer);
    canvas.addEventListener('pointerleave', () => { pointer.inside = false; });
    canvas.addEventListener('wheel', e => {
      e.preventDefault();
      const d = clamp(e.deltaY, -220, 220);
      if (mode === 'scroll') targetZ = clamp(targetZ + d * 0.016, Z_MIN, Z_MAX);
      else { cam.z = clamp(cam.z + d * 0.008, Z_MIN, Z_MAX); targetZ = cam.z; }
      hideHintSoon();
    }, { passive: false });
    window.addEventListener('keydown', e => {
      const tag = (e.target && e.target.tagName) || '';
      const modalOpen = window.RR.Modal && window.RR.Modal.isOpen();
      const k = (e.key || '').toLowerCase();
      if (k === 'escape') {
        if (!modalOpen) {
          const ev = document.getElementById('exhibit-view');
          if (ev && !ev.hidden) { closeExhibit(); return; }
        }
        return;
      }
      if (modalOpen) return;
      if (/INPUT|TEXTAREA|SELECT/.test(tag)) return;
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
      keys[k] = true; keys['shift'] = e.shiftKey;
    });
    window.addEventListener('keyup', e => { keys[(e.key || '').toLowerCase()] = false; keys['shift'] = e.shiftKey; });
    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', () => { if (!document.hidden && running && !raf) { lastT = performance.now(); raf = requestAnimationFrame(loop); } });
    // parallax в раскрытии экспоната
    const ev = document.getElementById('exhibit-view');
    if (ev) ev.addEventListener('pointermove', e => {
      const img = document.getElementById('ex-img');
      if (!img) return;
      const nx = (e.clientX / Math.max(1, window.innerWidth)) - 0.5;
      const ny = (e.clientY / Math.max(1, window.innerHeight)) - 0.5;
      img.style.transform = 'scale(1.04) translate(' + (nx * -14) + 'px,' + (ny * -10) + 'px)';
    });
  }

  /* ================= HUD / настройки ================= */
  function openGalSettings() {
    const win = window.RR.Modal.open({
      id: 'gal-settings', seg: 'galsettings', tier: 'compact', title: 'Настройки галереи',
      content: '<div class="f-grid">' +
        '<div class="f-field full"><span class="f-label">Режим перемещения</span>' +
        '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
        '<button class="btn sm" id="gs-mode-scroll" type="button">Прокрутка — вперёд по маршруту</button>' +
        '<button class="btn sm" id="gs-mode-free" type="button">Свободно — WASD</button></div></div>' +
        '<div class="f-field full"><span class="f-label">Качество графики</span>' +
        '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
        '<button class="btn sm" id="gs-q-full" type="button">Полное</button>' +
        '<button class="btn sm" id="gs-q-lite" type="button">Облегчённое</button></div>' +
        '<div class="f-hint">Облегчённый режим снижает разрешение и отключает частицы — для слабых устройств.</div></div>' +
        '</div>',
      footer: '<button class="btn ghost sm" id="gs-close" type="button">Готово</button>',
    });
    if (!win) return;
    const mark = () => {
      const ms = $('#gs-mode-scroll', win.bodyEl), mf = $('#gs-mode-free', win.bodyEl);
      const qf = $('#gs-q-full', win.bodyEl), ql = $('#gs-q-lite', win.bodyEl);
      if (ms) ms.className = 'btn sm' + (mode === 'scroll' ? ' primary' : ' ghost');
      if (mf) mf.className = 'btn sm' + (mode === 'free' ? ' primary' : ' ghost');
      if (qf) qf.className = 'btn sm' + (quality === 'full' ? ' primary' : ' ghost');
      if (ql) ql.className = 'btn sm' + (quality === 'lite' ? ' primary' : ' ghost');
    };
    mark();
    $('#gs-mode-scroll', win.bodyEl).addEventListener('click', () => { setMode('scroll'); mark(); });
    $('#gs-mode-free', win.bodyEl).addEventListener('click', () => { setMode('free'); mark(); });
    $('#gs-q-full', win.bodyEl).addEventListener('click', () => { quality = 'full'; try { localStorage.setItem('gal_quality', quality); } catch (e) { /* ignore */ } resize(); buildParticles(); mark(); });
    $('#gs-q-lite', win.bodyEl).addEventListener('click', () => { quality = 'lite'; try { localStorage.setItem('gal_quality', quality); } catch (e) { /* ignore */ } resize(); buildParticles(); mark(); });
    $('#gs-close', win.footEl).addEventListener('click', () => window.RR.Modal.closeTopUI());
  }

  document.addEventListener('click', e => {
    if (e.target.closest('#gal-mode-scroll')) setMode('scroll');
    else if (e.target.closest('#gal-mode-free')) setMode('free');
    else if (e.target.closest('#gal-settings-btn')) openGalSettings();
    else if (e.target.closest('#gal-help')) {
      const h = document.getElementById('gal-hint');
      if (h) { h.classList.remove('gone'); hideHintSoon(); }
    } else if (e.target.closest('#ex-close')) closeExhibit();
    else if (e.target.closest('#ex-play')) {
      if (!currentEx) return;
      if (GalPlayer.current && GalPlayer.current.exhibit === currentEx) GalPlayer.toggle();
      else GalPlayer.playExhibit(currentEx);
    } else if (e.target.closest('#ex-more')) {
      if (currentEx && currentEx.kind === 'release' && window.RR.Route['release']) {
        window.RR.Route['release'](currentEx.refId, 'release-' + currentEx.refId, { fromClick: true });
      } else if (currentEx && currentEx.kind === 'photo' && currentEx.refId !== '__ref' && window.RR.Route['photo']) {
        window.RR.Route['photo'](currentEx.refId, 'photo-' + currentEx.refId, { fromClick: true });
      }
    }
  });
  document.addEventListener('keydown', e => {
    if ((e.key || '').toLowerCase() !== 'enter') return;
    const ev = document.getElementById('exhibit-view');
    const modalOpen = window.RR.Modal && window.RR.Modal.isOpen();
    const tag = (e.target && e.target.tagName) || '';
    if (modalOpen || /INPUT|TEXTAREA|SELECT|BUTTON/.test(tag)) return;
    if (focused && ev && ev.hidden) openExhibit(focused.ex, true);
  });

  /* ================= старт ================= */
  function start() {
    try {
      initGL();
    } catch (e) {
      console.error('WebGL недоступен:', e);
      const n = document.getElementById('gal-nogl');
      if (n) n.hidden = false;
      return;
    }
    if (!frameBuf) { const f = frameGeometry(); frameBuf = f.buf; frameCount = f.count; }
    resize();
    setMode(mode, true);
    bindInput();
    running = true;
    lastT = performance.now();
    raf = requestAnimationFrame(loop);
    hideHintSoon();
  }
  let tries = 0;
  const boot = setInterval(() => {
    tries++;
    const ready = window.RR.state && window.RR.state.releases && window.RR.state.releases.length;
    const seedReady = window.LOV_SEED && window.LOV_SEED.releases && window.LOV_SEED.releases.length;
    if (ready || seedReady || tries > 60) {
      clearInterval(boot);
      if (!ready && seedReady) window.RR.state = window.LOV_SEED;
      buildExhibits();
      start();
    }
  }, 150);

  window.DualGallery = {
    debug() {
      return {
        x: cam.x, z: cam.z, targetZ, yaw: cam.yaw, pitch: cam.pitch, mode, zone: zoneName(cam.z),
        exhibits: exhibits.length, focused: focused ? focused.ex.title : null,
        hovered: hovered ? hovered.title : null, quads: lastQuads.length, glOK,
      };
    },
    teleport(z, x, yaw, pitch) {
      cam.z = clamp(z, Z_MIN, Z_MAX); targetZ = cam.z;
      cam.x = clamp(x || 0, -HALF_W + 1.05, HALF_W - 1.05);
      cam.yaw = yaw || 0; cam.pitch = pitch || 0;
      if (glOK) drawFrame(performance.now());
    },
    setMode(m) { setMode(m); },
    projectAt(i) {
      const ex = exhibits[i];
      if (!ex) return null;
      const q = lastQuads.find(q2 => q2.ex === ex);
      return q ? { x: q.cx, y: q.cy } : null;
    },
    openAt(i) { const ex = exhibits[i]; if (ex) openExhibit(ex, true); },
    playerState() {
      const c = GalPlayer.current;
      return { status: GalPlayer.status, kind: c ? c.kind : null, title: c ? c.title : null, ready: GalPlayer.scReady, dur: c && c.kind === 'sc' ? GalPlayer.scDuration : (GalPlayer.audio ? GalPlayer.audio.duration : 0) };
    },
    isOpen: () => running,
  };
})();
