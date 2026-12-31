/* AMWAPOSOL — трёхмерная галерея между двумя мирами (Three.js / WebGL2).
   Один непрерывный маршрут: тень → переход → мир без тени с памятью о ней.
   Экспонаты — музыкальные релизы; воспроизведение: Apple превью (официальные 30 сек,
   CORS открыт — доступен честный Web Audio Analyser) и SoundCloud через официальный Widget API. */
(function () {
  'use strict';
  const $ = window.RR.$, $$ = window.RR.$$;
  const esc = window.RR.esc;
  const view = document.getElementById('gallery-view');
  const canvas = document.getElementById('gal-canvas');
  if (!view || !canvas) return;
  const scriptUrl = (document.currentScript && document.currentScript.src) || location.href;

  const Z_MIN = 3, Z_MAX = 161.5, EYE_Y = 2.65;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  function zoneFactor(z) { const t = clamp((z - 56) / 28, 0, 1); return t * t * (3 - 2 * t); }
  function sstep(a, b, x) { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  function cityFactor(z) { return sstep(72, 92, z); }
  function zoneName(z) { return z < 56 ? 'Зал I · Мир тени' : (z < 84 ? 'Переход · выход из пещеры' : (z < 104 ? 'Город · Первая улица' : (z < 124 ? 'Город · Дворы и арки' : (z < 138 ? 'Город · Билборды' : (z < 152 ? 'Город · Набережная' : 'Город · Мостовая площадь'))))); }
  let seedv = 987654321;
  function srand() { seedv = (seedv * 16807) % 2147483647; return (seedv - 1) / 2147483646; }

  /* состояние камеры (routeZ/routeX — семантика для отладки и зон; yaw/pitch — свободный обзор) */
  const cam = { x: 0, z: 6, yaw: 0, pitch: 0 };
  let scrollS = 8, targetS = 8, curveLen = 160;
  let mode = 'scroll';
  try { mode = localStorage.getItem('gal_mode') || 'scroll'; } catch (e) { /* ignore */ }
  if (mode !== 'free') mode = 'scroll';
  function detectQuality() {
    const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    const small = Math.min(window.screen && screen.width || 999, window.screen && screen.height || 999) < 820;
    if (coarse && small) return 'mobile';
    if (perfTier122 === 'low') return 'mobile'; // v7.8
    if (perfTier122 === 'mid') return 'high';
    return 'ultra'; // v7.18 MAX MODE: авто = всегда ultra
  }
  let quality = 'auto';
  try { quality = localStorage.getItem('gal_quality3') || 'auto'; } catch (e) { /* ignore */ }
  if (['full', 'lite'].indexOf(quality) >= 0) quality = quality === 'lite' ? 'mobile' : 'auto';
  if (['ultra', 'high', 'mobile', 'auto'].indexOf(quality) < 0) quality = 'auto';
  const perfTier122 = (() => { // патч122 v7.8: тир железа — слабый ноутбук не должен стартовать на ultra
    try {
      const cores = navigator.hardwareConcurrency || 4;
      const mem = navigator.deviceMemory || 8;
      let gpu = '';
      try { const gl = document.createElement('canvas').getContext('webgl2') || document.createElement('canvas').getContext('webgl'); if (gl) { const dbg = gl.getExtension('WEBGL_debug_renderer_info'); if (dbg) gpu = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || ''); } } catch (e) {}
      const weakGpu = /swiftshader|llvmpipe|software|basic render|intel[^)]*hd graphics|intel[^)]*uhd graphics [46]|intel.*iris.*plus|mali-|adreno [34]\d\d|powervr|videocore/i.test(gpu);
      const coarse = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
      let tier = 'high';
      if (weakGpu || cores <= 4 || mem <= 3) tier = 'low'; else if (cores <= 6 || mem <= 5) tier = 'mid';
      if (coarse && tier === 'high') tier = 'mid';
      const detectedTier122 = tier; tier = 'high'; // v7.18 MAX MODE: железо считаем мощным без ограничений; реальный детект сохранён в detected
      try { window.__perfTier122 = { tier: tier, detected: detectedTier122, gpu: gpu, cores: cores, mem: mem }; } catch (e) {}
      return tier;
    } catch (e) { return 'high'; }
  })();
  let effectiveQuality = perfTier122 === 'low' ? 'mobile' : 'ultra';
  let capDprMoving = false;
  const mobileLite = (() => { try { return !!((window.matchMedia && window.matchMedia('(pointer: coarse)').matches) || window.innerWidth < 820); } catch (e) { return false; } })(); // патч52: облегчённый мобильный профиль // патч33: pixelRatio 1.5 только пока камера едет // патч28: максимум графики по выбору владельца; адаптивная защита в adaptiveStep сохранена
  let running = false, raf = null, lastT = 0, elapsed = 0;
  let exhibits = [], hovered = null, focused = null;
  let THREE = null, threeReady = false;
  const keys = {};
  let pointer = { x: -9999, y: -9999, nx: 0, ny: 0, inside: false };
  let hintTimer = null;
  let dragging = null;
  const pointers = new Map();
  let pinchDist = 0;
  let audioLevelSm = 0;
  let qualityState = { dynScale: perfTier122 === 'low' ? 0.7 : 1, dynPost: perfTier122 === 'low' ? false : true, dynShadows: true, dynRefl: perfTier122 !== 'low', fpsEma: 60, adaptTimer: 0 }; // v7.8: dynRefl — плановое отражение сцены (вторая отрисовка)
  const PerfManager122 = { // v7.16 (аудит-2027 §13): формальный PerformanceManager-фасад над тирами perfTier122 и адаптером adaptiveStep
    tier: () => perfTier122,
    snapshot: () => ({ tier: perfTier122, gpu: (window.__perfTier122 || {}).gpu || '', cores: (window.__perfTier122 || {}).cores || 0, mem: (window.__perfTier122 || {}).mem || 0, quality: effectiveQuality, dynScale: +qualityState.dynScale.toFixed(2), dynPost: qualityState.dynPost, dynShadows: qualityState.dynShadows, dynRefl: qualityState.dynRefl, fpsEma: Math.round(qualityState.fpsEma), crowd: window.__heroCrowd122 || null, maxAniso: (renderer && renderer.capabilities) ? renderer.capabilities.getMaxAnisotropy() : 0 })
  };
  try { window.__galPerf122 = PerfManager122; } catch (e) {}
  /* ================= экспонаты ================= */
  function playsOf(r) { const m = /(\d+)\s+прослуш/.exec(r.desc || ''); return m ? Number(m[1]) : 0; }
  // Слоты стен пещеры и городских билбордов: та же сетка зашита в кабинете владельца (placement экспоната).
  const CAVE_SLOTS = Array.from({ length: 16 }, (_, i) => ({ slotId: 'cave-' + (i + 1), z: 8 + i * 4.4, side: i % 2 === 0 ? -1 : 1, w: 3.6, h: 2.6, yc: 3.5 + (i % 2) * 0.35, frame: i % 4 === 3 ? 'pale' : 'dark' }));
  const CITY_SLOTS = Array.from({ length: 14 }, (_, i) => ({ slotId: 'city-' + (i + 1), z: 90 + i * 4.8, side: i % 2 === 0 ? 1 : -1, w: 3.4, h: 2.5, yc: 3.6, frame: 'gold' }));
  function buildExhibits() {
    const st = window.RR.state || {};
    // публичная галерея: только опубликованные экспонаты, порядок — sortOrder владельца
    const rels = (st.releases || []).filter(r => r.isPublished !== false);
    const byOrder = (a, b) => ((a.sortOrder || 999) - (b.sortOrder || 999)) || String(b.date || '').localeCompare(String(a.date || '')) || String(a.title || '').localeCompare(String(b.title || ''));
    const pos = [...rels.filter(r => r.world === 'posolosop')].sort(byOrder);
    const amw = [...rels.filter(r => r.world === 'amwaposol' || r.world === 'shared')].sort(byOrder);
    const list = [];
    const used = new Set();
    const add = ex => list.push(Object.assign({ hover: 0, hoverTarget: 0, ripStart: -10, ripOx: 0.5, ripOy: 0.5, img: null, tex: null, loaded: false, alpha: 1, overlay: 0 }, ex));
    const emit = (r, slot, world) => {
      add({
        kind: 'release', refId: r.id, title: (r.title || '').replace(/ - Single$/, ''),
        imgUrl: r.coverUrl || (world === 'amwaposol' ? '/media/amwaposol/images/heaven.jpg' : '/media/posolosop/images/hero-red.jpg'),
        world: world, contentWorld: r.world || world, slotId: slot.slotId,
        side: slot.side, z: slot.z, w: slot.w, h: slot.h, yc: slot.yc, frame: slot.frame, release: r,
      });
    };
    const place = r => {
      const pid = (r.placement && r.placement.slotId) || '';
      if (pid) {
        const c = CAVE_SLOTS.find(s2 => s2.slotId === pid);
        const ct = CITY_SLOTS.find(s2 => s2.slotId === pid);
        const found = c ? { slot: c, world: 'posolosop' } : (ct ? { slot: ct, world: 'amwaposol' } : null);
        if (found && !used.has(pid)) { used.add(pid); emit(r, found.slot, found.world); return; }
      }
      const slots = r.world === 'posolosop' ? CAVE_SLOTS : CITY_SLOTS;
      const slot = slots.find(s2 => !used.has(s2.slotId));
      if (!slot) return; // экспонат опубликован, но без слота: виден в «Музыке» и кабинете, не в 3D
      used.add(slot.slotId); emit(r, slot, r.world === 'posolosop' ? 'posolosop' : 'amwaposol');
    };
    pos.forEach(place);
    amw.forEach(place);
    exhibits = list;
    return list;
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
        try { this.audio.crossOrigin = 'anonymous'; } catch (e) { /* ignore */ } // патч38: для Web Audio анализа
        this.audio.preload = 'metadata';
        try { this.audio.volume = Math.min(1, Number(localStorage.getItem('gal_vol') ?? 0.85)); } catch (e) { this.audio.volume = 0.85; }
        try { this.connectAnalyser(); } catch (e) { this._analyser = null; }
        this.audio.addEventListener('timeupdate', () => this.render());
        this.audio.addEventListener('loadedmetadata', () => { if (this.status === 'loading') this.setStatus(this.pendingPlay ? 'playing' : 'paused'); this.render(); });
        this.audio.addEventListener('play', () => { this.setStatus('playing'); });
        this.audio.addEventListener('pause', () => { if (this.status === 'playing') this.setStatus('paused'); });
        this.audio.addEventListener('ended', () => this.next());
        this.audio.addEventListener('error', () => { if (this.current && this.current.kind === 'audio') this.setStatus('error', 'Не удалось загрузить превью в этом браузере. Полная версия — на официальной платформе.'); });
      }
      return this.audio;
    },
    /* Web Audio Analyser: только для источников с CORS (Apple preview отдаёт Access-Control-Allow-Origin: *).
       Для SoundCloud (iframe, сигнал недоступен) аудиореактивность честно отключена. */
    connectAnalyser() {
      if (this._analyser || this._analyserFailed || !this.audio) return;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) { this._analyserFailed = true; return; }
      try {
        this._actx = new AC();
        this._source = this._actx.createMediaElementSource(this.audio);
        this._gain = this._actx.createGain();
        this._gain.gain.value = this.audio.volume;
        this._analyser = this._actx.createAnalyser();
        this._analyser.fftSize = 1024;
        this._analyser.smoothingTimeConstant = 0.72;
        this._source.connect(this._gain);
        this._gain.connect(this._analyser);
        this._analyser.connect(this._actx.destination);
        this._graphOn = true;
        this.audio.volume = 1; // громкостью управляет GainNode, чтобы не было двойного затухания
        this._freq = new Uint8Array(this._analyser.frequencyBinCount);
      } catch (e) { this._analyser = null; this._analyserFailed = true; this._graphOn = false; }
    },
    resumeAudio() {
      if (this._actx && this._actx.state === 'suspended') { try { const p = this._actx.resume(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* ignore */ } }
    },
    getAudioLevel() {
      if (!this._analyser || !this.audio || this.audio.paused || !this._freq) return 0;
      try {
        this._analyser.getByteFrequencyData(this._freq);
        let sum = 0; const n = Math.min(37, this._freq.length);
        for (let i = 1; i < n; i++) sum += this._freq[i];
        return clamp(sum / Math.max(1, (n - 1) * 255), 0, 1);
      } catch (e) { return 0; }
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
        this.resumeAudio();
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
      if (this._gain) this._gain.gain.value = v;
      else if (this.audio) this.audio.volume = v;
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
        '<label class="gp-vol">🔊 <input id="gp-vol" type="range" min="0" max="1" step="0.05" value="' + (this._gain ? this._gain.gain.value : (this.audio ? this.audio.volume : 0.85)) + '" aria-label="Громкость"></label>' +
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
    if (window.__camApproach) { try { window.__camApproach(ex); } catch (e) { /* ignore */ } }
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
    if (window.__camReturn) { try { window.__camReturn(); } catch (e) { /* ignore */ } }
  }

  /* ================= Three.js сцена ================= */
  let renderer = null, scene = null, camera = null, curve = null, curveSamples = [];
  let hemiLight = null, keyLight = null, headLight = null;
  const zoneLights = [];
  let _clubCol = null; // патч47: переливаемое клубное свечение (THREE на верхнем уровне ещё null — создаём лениво в updateClubLights)
  const accentSpots = [];
  const clubLights = { spots: [], points: [], mats: [], beams: [] }; // патч47: клубный свет (споты/точки/лучи)
  let flamePtsMat = null, smokePtsMat = null, movingHeads91 = null, ledScreenMat91 = null, flagClothMesh = null, flagPoleMesh = null, flagMat93 = null, flagHosts93 = [], flameNozzleMat = null, flameGlowMat = null, runnerMatRef = null; // патч49+86+91: факелы, дым, moving-heads, LED-экран и ковёр

  const groove = { phase:0, period:0.5, last:-5, low:0, peak:0, kick:0, clap:0, drive:0, live:-5 };
  function followDrums(dt,level,high,signal) {
    const g=groove, now=performance.now()*.001;
    const step=Math.min(0.25,Math.max(0,now-(g.time ?? (now-dt))));
    g.time=now;
    g.phase+=step/g.period;
    const rise=level-g.low;
    g.low+=(level-g.low)*(1-Math.exp(-step*8));
    g.peak=Math.max(rise,g.peak*Math.exp(-step*2.7));
    if(signal) g.live=now;
    const gap=now-g.last;
    if(signal && rise>Math.max(0.05,0.5*g.peak) && level>0.21 && gap>0.29){
      let interval=gap;
      if(interval>0.91 && interval<1.7) interval*=0.5;
      if(interval>=0.315 && interval<=0.9) g.period+=(interval-g.period)*0.38;
      g.phase+=(Math.round(g.phase)-g.phase)*(gap>1.8?1:0.62);
      g.last=now; g.kick=1;
    } else g.kick*=Math.exp(-step*8);
    g.clap=Math.max(signal?high:0,g.clap*Math.exp(-step*9));
    g.drive+=((now-g.live<0.7?1:0)-g.drive)*(1-Math.exp(-step*4));
  }
  const amwVeils = [];
  let threeElapsed = 0, introActive = true, introDone = false;
  let camAnim = null, _desPos = null, _desQuat = null;
  let distObj = null, distMat = null, distGeo = null, distCenters = [], distVecs = [], distTotal = 0, distMaxInfl = 0;
  let distColDark = null, distColLight = null;
  let skyMat = null, skyDome = null, rainMat = null, fogCityCol = null, cityGroup = null, pileMesh = null, pileTotal = 0;
  let cityEnvTex = null, caveEnvTex = null, cathedralGroup = null, performerGrp = null, perfGlbHolder57 = null, perfGlbOn57 = false, perfMic57 = null, perfModel57 = null, perfBones60 = null, perfBoneQ60 = null, perfBoneE60 = null, perfBoneList61 = null, perfAim61 = null, perfPoseU58 = { uArmL1: { value: 0.82 }, uArmL2: { value: 1.30 }, uArmL3: { value: -0.38 }, uArmR1: { value: 0.58 }, uArmR2: { value: 1.02 }, uArmR3: { value: 0 }, uLegPh: { value: 0 }, uLegAmp: { value: 0 } }, crowdTotal = 0, performerArms = null, performerLegs = null, performerBaseX = 0, performerTorsoM = null, perfRimLight = null, flameEnvGlobal = 0, photoCrowdGroups = [];
  let mistMat = null, waterMat = null, waterMesh = null, reflRT = null, reflCam = null, reflTexMat = null;
  let shellMesh = null, pointsObj = null, pointsMat = null;
  const membraneMats = [], shaftMats = [], displayMeshes = [], mediaHitMeshes = [];
  let rt = null, postScene = null, postCam = null, postMat = null, postPass = true, needsRt = true;
  let freePos = null, freeVel = null;
  let transActive = false, transT = 0, transDur = 0.85, transFromPos = null, transFromQuat = null;
  let _v1 = null, _v2 = null, _v3 = null, _q1 = null, _e1 = null, _c1 = null, _c2 = null;
  const DARK_FOG = null; // инициализируются в initThree (нужен THREE.Color)
  let fogDark = null, fogLight = null;
  const PRESETS = {
    ultra: { dpr: 2.5, shadows: true, shadowSize: 4096, post: true, samples: 8, particles: 20000 }, // v7.18 MAX MODE (particles клампится построенным числом)
    high: { dpr: 1.75, shadows: true, shadowSize: 2048, post: true, samples: 2, particles: 5200 },
    mobile: { dpr: 1.4, shadows: false, shadowSize: 0, post: false, samples: 0, particles: 2600 },
  };

  /* --- параметрическое сечение зала: центр, ширина, высота и глубина ниш меняются по маршруту --- */
  function sectionAt(z) {
    const cx = Math.sin(z * 0.045) * 1.5 + Math.sin(z * 0.013 + 1.2) * 0.9;
    const cityT = sstep(62, 88, z);
    const hwC = clamp(6.1 + Math.sin(z * 0.055 + 0.8) * 0.9 + Math.sin(z * 0.021) * 0.5, 5.1, 7.2);
    const hC = clamp(7.2 + Math.sin(z * 0.04 + 2.1) * 0.7 + (z > 84 ? 0.5 : 0), 6.4, 8.1);
    const ridgeC = cx + Math.sin(z * 0.05 + 0.4) * 1.25;
    const dLC = 0.25 + 0.75 * Math.pow(0.5 + 0.5 * Math.sin(z * 0.11), 2);
    const dRC = 0.25 + 0.75 * Math.pow(0.5 + 0.5 * Math.sin(z * 0.1 + 2.0), 2);
    const cavePts = [
      [cx - hwC, 0], [cx - hwC - dLC, hC * 0.3], [cx - hwC * 0.86, hC * 0.64], [cx - hwC * 0.66, hC * 0.84],
      [ridgeC, hC],
      [cx + hwC * 0.66, hC * 0.84], [cx + hwC * 0.86, hC * 0.64], [cx + hwC + dRC, hC * 0.3], [cx + hwC, 0],
      [cx - hwC, 0],
    ];
    const hwCity = 15.5 + Math.sin(z * 0.04 + 1.7) * 1.1;
    const hCity = 23 + Math.sin(z * 0.03) * 1.5;
    const embT = sstep(132, 138, z) * (1 - sstep(148, 154, z));
    const cityPts = [
      [cx - hwCity, 0], [cx - hwCity - 0.2, hCity * 0.5], [cx - hwCity * 0.98, hCity * 0.74], [cx - hwCity * 0.82, hCity * 0.93],
      [cx, hCity],
      [cx + hwCity * 0.82, hCity * 0.93], [cx + hwCity * 0.98, hCity * 0.74], [cx + hwCity + 0.2, hCity * 0.5], [cx + hwCity * (1 + 0.55 * embT), 0],
      [cx - hwCity, 0],
    ];
    for (let i = 5; i <= 7; i++) cityPts[i][0] = cx + (cityPts[i][0] - cx) * (1 + 0.55 * embT);
    const pts = cavePts.map((p, i) => [lerp(p[0], cityPts[i][0], cityT), lerp(p[1], cityPts[i][1], cityT)]);
    const hw = lerp(hwC, hwCity * (1 + 0.55 * embT), cityT);
    const h = lerp(hC, hCity, cityT);
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    return { cx: cx, hw: hw, h: h, ridge: pts[4][0], depthL: lerp(dLC, 0.15, cityT), depthR: lerp(dRC, 0.15, cityT), pts: pts, cum: cum, cityT: cityT };
  }

  function arcForZ(z) {
    if (!curveSamples.length) return clamp(z, 3, 160);
    let best = 0, bd = 1e18;
    for (let i = 0; i < curveSamples.length; i++) { const d = Math.abs(curveSamples[i].z - z); if (d < bd) { bd = d; best = i; } }
    return (best / (curveSamples.length - 1)) * curveLen;
  }
  function pathPoseAt(s) {
    const u = clamp(s / Math.max(1, curveLen), 0, 1);
    const p = curve.getPointAt(u);
    const p2 = curve.getPointAt(clamp(u + 7 / Math.max(1, curveLen), 0, 1));
    const fx = p2.x - p.x, fy = p2.y - p.y, fz = p2.z - p.z;
    const len = Math.max(0.001, Math.hypot(fx, fy, fz));
    return { pos: p, yaw: Math.atan2(fx, fz), pitch: Math.asin(clamp(fy / len, -1, 1)) };
  }
  function wrapAngle(a) { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; }

  function makeCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  function paintSurface(base, blotches, crackAlpha, seedOff) {
    const c = makeCanvas(512, 512), g = c.getContext('2d');
    g.fillStyle = base; g.fillRect(0, 0, 512, 512);
    let sd = 1234567 + seedOff;
    const rnd = () => { sd = (sd * 16807) % 2147483647; return sd / 2147483647; };
    for (let i = 0; i < 520; i++) { // мазки и пятна материала
      const x = rnd() * 512, y = rnd() * 512, len = 14 + rnd() * 130, ang = (rnd() - 0.5) * 1.1 + (rnd() > 0.85 ? Math.PI / 2 : 0);
      g.save(); g.translate(x, y); g.rotate(ang);
      g.fillStyle = blotches[(rnd() * blotches.length) | 0].replace(/A/g, (0.04 + rnd() * 0.10).toFixed(3));
      g.beginPath(); g.ellipse(0, 0, len, 2 + rnd() * 10, 0, 0, 6.283); g.fill(); g.restore();
    }
    for (let i = 0; i < 40; i++) { // локальные повреждения
      const x = rnd() * 512, y = rnd() * 512, r = 16 + rnd() * 90;
      const gr = g.createRadialGradient(x, y, 2, x, y, r);
      gr.addColorStop(0, blotches[(rnd() * blotches.length) | 0].replace(/A/g, (0.10 + rnd() * 0.16).toFixed(3)));
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, 6.283); g.fill();
    }
    g.lineWidth = 1;
    for (let i = 0; i < 34; i++) { // микротрещины
      let x = rnd() * 512, y = rnd() * 512;
      g.strokeStyle = 'rgba(10,8,8,' + crackAlpha + ')';
      g.beginPath(); g.moveTo(x, y);
      const seg = 4 + (rnd() * 6 | 0);
      for (let k = 0; k < seg; k++) { x += (rnd() - 0.5) * 70; y += rnd() * 38; g.lineTo(x, y); }
      g.stroke();
    }
    for (let i = 0; i < 3000; i++) { // пористость / зерно
      g.fillStyle = 'rgba(0,0,0,' + (0.05 + rnd() * 0.12) + ')';
      g.fillRect(rnd() * 512, rnd() * 512, 1.5, 1.5);
    }
    return c;
  }
  function normalFromHeight(heightCanvas, strength) {
    const w = heightCanvas.width, h = heightCanvas.height;
    const src = heightCanvas.getContext('2d').getImageData(0, 0, w, h).data;
    const out = makeCanvas(w, h), g = out.getContext('2d');
    const img = g.createImageData(w, h), dst = img.data;
    const hv = (x, y) => src[((((y + h) % h) * w) + ((x + w) % w)) * 4] / 255;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const dx = (hv(x + 1, y) - hv(x - 1, y)) * strength;
      const dy = (hv(x, y + 1) - hv(x, y - 1)) * strength;
      const inv = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const j = (y * w + x) * 4;
      dst[j] = (-dx * inv * 0.5 + 0.5) * 255;
      dst[j + 1] = (dy * inv * 0.5 + 0.5) * 255;
      dst[j + 2] = inv * 255;
      dst[j + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    return out;
  }
  function canvasTex(cv, srgb, maxAniso) {
    const t = new THREE.CanvasTexture(cv);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = Math.min(16, maxAniso || 4); // патч28: 16x на способных GPU
    return t;
  }
  let surfDark = null, surfLight = null, surfHeight = null, surfNormal = null, surfRough = null, memoryTex = null;
  let surfLight2 = null, surfNormal2 = null;
  function makeSurfaceTextures(maxAniso) {
    const darkCv = paintSurface('#2b1d20', ['rgba(6,2,4,A)', 'rgba(84,18,22,A)', 'rgba(160,120,110,A)', 'rgba(30,10,12,A)'], 0.5, 11);
    const lightCv = paintSurface('#e6dbc3', ['rgba(255,252,240,A)', 'rgba(168,148,112,A)', 'rgba(120,90,64,A)', 'rgba(196,180,150,A)'], 0.28, 29);
    { // мелкое зерно и короткие поперечные риски поверх — ломают «дощатые» горизонтальные штрихи пола
      const lg = lightCv.getContext('2d');
      for (let i = 0; i < 9000; i++) {
        lg.fillStyle = Math.random() < 0.5 ? 'rgba(90,70,50,' + (0.04 + Math.random() * 0.09).toFixed(3) + ')' : 'rgba(255,250,235,' + (0.04 + Math.random() * 0.09).toFixed(3) + ')';
        lg.fillRect(Math.random() * 512, Math.random() * 512, 1 + Math.random() * 2, 1 + Math.random() * 2);
      }
      lg.lineWidth = 1;
      for (let i = 0; i < 700; i++) {
        const x = Math.random() * 512, y = Math.random() * 512;
        lg.strokeStyle = 'rgba(96,76,54,' + (0.05 + Math.random() * 0.08).toFixed(3) + ')';
        lg.beginPath(); lg.moveTo(x, y); lg.lineTo(x + (Math.random() - 0.5) * 6, y + 4 + Math.random() * 10); lg.stroke();
      }
    }
    const heightCv = paintSurface('#808080', ['rgba(0,0,0,A)', 'rgba(255,255,255,A)', 'rgba(70,70,70,A)', 'rgba(200,200,200,A)'], 0.6, 47);
    const roughCv = paintSurface('#b0b0b0', ['rgba(60,60,60,A)', 'rgba(230,230,230,A)', 'rgba(120,120,120,A)'], 0.15, 71);
    surfDark = canvasTex(darkCv, true, maxAniso);
    surfLight = canvasTex(lightCv, true, maxAniso);
    surfHeight = canvasTex(heightCv, false, maxAniso);
    surfNormal = canvasTex(normalFromHeight(heightCv, 3.2), false, maxAniso);
    surfRough = canvasTex(roughCv, false, maxAniso);
    const light2Cv = paintSurface('#ded0b2', ['rgba(255,250,238,A)', 'rgba(176,155,118,A)', 'rgba(120,96,68,A)', 'rgba(205,190,158,A)'], 0.2, 131);
    const height2Cv = paintSurface('#808080', ['rgba(0,0,0,A)', 'rgba(255,255,255,A)', 'rgba(80,80,80,A)', 'rgba(190,190,190,A)'], 0.5, 149);
    surfLight2 = canvasTex(light2Cv, true, maxAniso);
    surfNormal2 = canvasTex(normalFromHeight(height2Cv, 2.0), false, maxAniso);
    // пятна памяти: мягкие irregular blobs (alphaMap)
    const mc = makeCanvas(256, 256), mg = mc.getContext('2d');
    mg.fillStyle = '#000'; mg.fillRect(0, 0, 256, 256);
    let sd = 4242; const rnd = () => { sd = (sd * 16807) % 2147483647; return sd / 2147483647; };
    for (let i = 0; i < 26; i++) {
      const x = 30 + rnd() * 196, y = 30 + rnd() * 196, r = 18 + rnd() * 70;
      const gr = mg.createRadialGradient(x, y, 2, x, y, r);
      gr.addColorStop(0, 'rgba(255,255,255,' + (0.55 + rnd() * 0.45) + ')');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      mg.fillStyle = gr; mg.beginPath(); mg.ellipse(x, y, r * (0.7 + rnd() * 0.8), r * (0.5 + rnd() * 0.7), rnd() * 3, 0, 6.283); mg.fill();
    }
    memoryTex = canvasTex(mc, false, maxAniso);
    memoryTex.wrapS = memoryTex.wrapT = THREE.ClampToEdgeWrapping;
  }
  function surfaceMaterial(roughness, metalness, envInt) {
    const m = new THREE.MeshStandardMaterial({
      map: surfDark, normalMap: surfNormal, normalScale: new THREE.Vector2(0.68, 0.68),
      bumpMap: surfHeight, bumpScale: 0.6, roughnessMap: surfRough,
      roughness: roughness, metalness: metalness, envMapIntensity: envInt, side: THREE.DoubleSide,
    });
    m.onBeforeCompile = sh => {
      sh.uniforms.uMapLight = { value: surfLight };
      sh.vertexShader = 'attribute float aZone;\nattribute float aCity;\nvarying float vZone;\nvarying float vCity;\nvarying float vWorldY;\n' + sh.vertexShader.replace(
        '#include <begin_vertex>', '#include <begin_vertex>\n vZone = aZone;\n vCity = aCity;\n vWorldY = transformed.y;');
      sh.fragmentShader = 'uniform sampler2D uMapLight;\nvarying float vZone;\nvarying float vCity;\nvarying float vWorldY;\nfloat gFloorMask = 0.0; float wetStone = 0.0;\n' + sh.fragmentShader.replace(
        '#include <map_fragment>',
        "#ifdef USE_MAP\n vec3 textureBase=texture2D(map,vMapUv).rgb;\n vec3 mineral=texture2D(uMapLight,vMapUv*1.7).rgb;\n gFloorMask=1.0-smoothstep(0.055,0.65,vWorldY);\n float aggregate=clamp(dot(textureBase,vec3(.35,.47,.18))*2.2+mineral.g*.41,0.,1.);\n vec3 graphite=mix(vec3(.009,.011,.016),vec3(.030,.034,.045),aggregate);\n vec3 slate=mix(vec3(.009,.011,.016),vec3(.043,.047,.058),aggregate);\n wetStone=gFloorMask*smoothstep(.15,.55,texture2D(map,vMapUv*.41).r+mineral.r*.18);\n diffuseColor.rgb*=mix(slate,graphite,gFloorMask);\n#endif").replace(
        '#include <roughnessmap_fragment>',
        "#include <roughnessmap_fragment>\n roughnessFactor=mix(.88,.70-.105*wetStone,gFloorMask);").replace('#include <opaque_fragment>',"float hallPeak=max(max(outgoingLight.r,outgoingLight.g),outgoingLight.b);\n outgoingLight*=0.80/(1.0+hallPeak*12.0);\n#include <opaque_fragment>");
      m.userData.shader = sh;
    };
    m.customProgramCacheKey = () => 'graphite-hall-1';
    return m;
  }
  function addZoneAttr(geo, val) {
    const n = geo.attributes.position.count;
    const arr = new Float32Array(n).fill(val);
    geo.setAttribute('aZone', new THREE.BufferAttribute(arr, 1));
    geo.setAttribute('aCity', new THREE.BufferAttribute(new Float32Array(n).fill(val), 1));
    return geo;
  }

  /* --- геометрия оболочки: параметрические стены/пол/потолок одним непрерывным телом --- */
  function buildShell() {
    const secs = [], detail = mobileLite ? 1 : 2;
    for (let z = -6; z <= 158; z += 1.25/detail) secs.push({ z, s: sectionAt(z) }); // патч28: плотная скала по всей длине
    // Сглаженное сечение: Catmull-Rom сплайн через контрольные точки профиля —
    // стена плавно перетекает в потолок без фасеток и острых углов.
    const colsOf = sec => {
      const ctrl = sec.s.pts.slice(0, 9).map(p => new THREE.Vector2(p[0], p[1]));
      const spline = new THREE.SplineCurve(ctrl);
      const wall = spline.getPoints(40*detail);
      const cols = wall.slice();
      const last = wall[wall.length - 1], first = wall[0];
      for (let k = 1; k <= 3; k++) {
        const t = k / 3;
        cols.push(new THREE.Vector2(last.x + (first.x - last.x) * t, 0));
      }
      cols.push(new THREE.Vector2(first.x, first.y));
      const cum = [0];
      for (let i = 1; i < cols.length; i++) cum.push(cum[i - 1] + Math.hypot(cols[i].x - cols[i - 1].x, cols[i].y - cols[i - 1].y));
      return { cols, cum };
    };
    const rows = secs.map(colsOf);
    const NC = rows[0].cols.length;
    const pos = [], uv = [], zone = [], cityA = [], idx = [];
    secs.forEach((e, r) => {
      const { cols, cum } = rows[r];
      for (let c = 0; c < NC; c++) {
        // Widen only the shell at the screen wings; keep the path and exhibit positions.
        const bay=sstep(81,90,e.z)*(1-sstep(103,117,e.z));
        const x=cols[c].x+(cols[c].x-e.s.cx)*bay*.23;
        pos.push(x,cols[c].y,e.z);
        uv.push(e.z * 0.16, cum[c] * 0.16);
        zone.push(zoneFactor(e.z));
        cityA.push(cityFactor(e.z));
      }
      if (r > 0) {
        for (let c = 0; c < NC - 1; c++) {
          const a = (r - 1) * NC + c, b = a + 1, d = r * NC + c, e2 = d + 1;
          const cfHere = cityFactor(e.z);
          const thrC = 0.30 + Math.abs(c/detail - 20) * 0.055; // патч28: центр свода при 40 точках профиля
          if (cfHere > thrC && c >= 16*detail && c < 25*detail) continue; // свод над городом раскрывается в небо
          idx.push(a, d, b, b, d, e2);
        }
      }
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setAttribute('aZone', new THREE.Float32BufferAttribute(zone, 1));
    geo.setAttribute('aCity', new THREE.Float32BufferAttribute(cityA, 1));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const mat = surfaceMaterial(0.91, 0.015, 0.14);
    shellMesh = new THREE.Mesh(geo, mat);
    shellMesh.receiveShadow = true;
    scene.add(shellMesh);
    // торцевые стены
    const capMat = surfaceMaterial(0.95, 0.02, 0.25);
    [[-6.2, 0, 0]].forEach(cfg => {
      const g2 = addZoneAttr(new THREE.PlaneGeometry(17, 9.5, 1, 1), cfg[2]);
      const mesh = new THREE.Mesh(g2, capMat);
      const sec = sectionAt(cfg[0]);
      mesh.position.set(sec.cx, 4.4, cfg[0]);
      mesh.rotation.y = cfg[1];
      mesh.receiveShadow = true;
      scene.add(mesh);
    });
    // красная дорожка-ось маршрута: к свету переходит в золотую
    const rpos = [], rcol = [], ruv = [], ridx = [];
    const cDark = new THREE.Color(0xa82633), cLight = new THREE.Color(0xb99c5e), cWetRed = new THREE.Color(0xc22433);
    secs.forEach((e, k) => {
      const c = _c1 ? _c1.copy(cDark).lerp(cLight, zoneFactor(e.z)) : new THREE.Color().copy(cDark).lerp(cLight, zoneFactor(e.z));
      const cfR = cityFactor(e.z); if (cfR > 0) c.lerp(cWetRed, cfR * 0.96); // в городе ковёр остаётся тёмно-красным и ведёт к сцене
      const ryY = e.z < 80 ? 0.03 : 0.09; // в городе полотно заметно выше асфальта (0,045): малый зазор на дальней дистанции рвёт дорожку z-fighting'ом
      rpos.push(e.s.cx - 1.7, ryY, e.z, e.s.cx + 1.7, ryY, e.z);
      rcol.push(c.r, c.g, c.b, c.r, c.g, c.b);
      ruv.push(0, e.z * 0.2, 1, e.z * 0.2);
      if (k > 0) { const a = (k - 1) * 2; ridx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    });
    const rgeo = new THREE.BufferGeometry();
    rgeo.setAttribute('position', new THREE.Float32BufferAttribute(rpos, 3));
    rgeo.setAttribute('color', new THREE.Float32BufferAttribute(rcol, 3));
    rgeo.setAttribute('uv', new THREE.Float32BufferAttribute(ruv, 2));
    rgeo.setIndex(ridx);
    rgeo.computeVertexNormals();
    const carpetCv = paintSurface('#c9a6a8', ['rgba(150,52,58,A)', 'rgba(70,18,24,A)', 'rgba(190,120,124,A)', 'rgba(110,34,40,A)'], 0.3, 733);
    const carpetTex = canvasTex(carpetCv, true, 8);
    carpetTex.wrapS = carpetTex.wrapT = THREE.RepeatWrapping;
    if (carpetTex.repeat && carpetTex.repeat.set) carpetTex.repeat.set(2, 1); // UV уже идёт по длине (z*0.2): без ×8 тайлинг не даёт полос на крупном плане
    const carpetHeightCv = paintSurface('#808080', ['rgba(0,0,0,A)', 'rgba(255,255,255,A)', 'rgba(70,70,70,A)'], 0.35, 907);
    const carpetRoughCv = paintSurface('#d9d9d9', ['rgba(110,110,110,A)', 'rgba(240,240,240,A)', 'rgba(170,170,170,A)'], 0.12, 911);
    const carpetNormalTex = canvasTex(normalFromHeight(carpetHeightCv, 1.6), false, 8);
    if (carpetNormalTex.repeat && carpetNormalTex.repeat.set) carpetNormalTex.repeat.set(2, 1);
    const carpetRoughTex = canvasTex(carpetRoughCv, false, 8);
    if (carpetRoughTex.repeat && carpetRoughTex.repeat.set) carpetRoughTex.repeat.set(2, 1);
    const runnerMat = new THREE.MeshStandardMaterial({ vertexColors: true, map: carpetTex, bumpMap: carpetTex, bumpScale: 0.45, normalMap: carpetNormalTex, normalScale: new THREE.Vector2(0.7, 0.7), roughnessMap: carpetRoughTex, roughness: 0.88, metalness: 0.0, emissive: 0xff6a22, emissiveIntensity: 0.0, envMapIntensity: 0.85, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    runnerMatRef = runnerMat; // патч49: факелы подсвечивают ковёр через emissive
    const runner = new THREE.Mesh(rgeo, runnerMat);
    runner.receiveShadow = true;
    runner.visible = false; // v7.11: красная дорожка убрана по заказу владельца — полотно не добавляем в сцену
    // продолжение ковра от конца оболочки (z=158) прямо до подиума сцены (z=162,8)
    {
      const epos = [], ecol = [], euv = [], eidx = [];
      const cRun = new THREE.Color(0xc22433);
      let erow = 0;
      for (let ez = 156; ez <= 162.81; ez += 1.7) {
        const es = sectionAt(ez);
        epos.push(es.cx - 1.7, 0.09, ez, es.cx + 1.7, 0.09, ez);
        ecol.push(cRun.r, cRun.g, cRun.b, cRun.r, cRun.g, cRun.b);
        euv.push(0, ez * 0.2, 1, ez * 0.2);
        if (erow > 0) { const ea = (erow - 1) * 2; eidx.push(ea, ea + 2, ea + 1, ea + 1, ea + 2, ea + 3); }
        erow++;
      }
      const egeo = new THREE.BufferGeometry();
      egeo.setAttribute('position', new THREE.Float32BufferAttribute(epos, 3));
      egeo.setAttribute('color', new THREE.Float32BufferAttribute(ecol, 3));
      egeo.setAttribute('uv', new THREE.Float32BufferAttribute(euv, 2));
      egeo.setIndex(eidx);
      egeo.computeVertexNormals();
      const extRunner = new THREE.Mesh(egeo, runnerMat);
      extRunner.receiveShadow = true;
      extRunner.visible = false; // v7.11: продолжение ковра к подиуму тоже убрано
    { // патч48: контактная тень вдоль краёв ковра и линии стоек ограждения (пик затемнения по краю полотна ±1.7 м от оси, уходит под стойки)
      try {
        const shCv = makeCanvas(128, 16); const shg = shCv.getContext('2d');
        const shGrad = shg.createLinearGradient(0, 0, 128, 0);
        shGrad.addColorStop(0, 'rgba(0,0,0,0)'); shGrad.addColorStop(0.5, 'rgba(0,0,0,0.55)'); shGrad.addColorStop(1, 'rgba(0,0,0,0)');
        shg.fillStyle = shGrad; shg.fillRect(0, 0, 128, 16);
        const shTex = canvasTex(shCv, false, 4); shTex.wrapS = THREE.ClampToEdgeWrapping; shTex.wrapT = THREE.RepeatWrapping;
        const shMat = new THREE.MeshBasicMaterial({ map: shTex, transparent: true, depthWrite: false, side: THREE.DoubleSide });
        const shRows = [];
        secs.forEach(e => { shRows.push({ z: e.z, cx: e.s.cx, y: (e.z < 80 ? 0.03 : 0.09) + 0.012 }); });
        for (let ez = 156; ez <= 162.81; ez += 1.7) { const es2 = sectionAt(ez); shRows.push({ z: ez, cx: es2.cx, y: 0.102 }); }
        [-1, 1].forEach(sd2 => {
          const sp2 = [], suv2 = [], sidx2 = [];
          shRows.forEach((r2, k2) => {
            sp2.push(r2.cx + sd2 * 2.10, r2.y, r2.z, r2.cx + sd2 * 1.30, r2.y, r2.z);
            suv2.push(0, r2.z * 0.2, 1, r2.z * 0.2);
            if (k2 > 0) { const a3 = (k2 - 1) * 2; sidx2.push(a3, a3 + 1, a3 + 2, a3 + 1, a3 + 3, a3 + 2); }
          });
          const sgeo2 = new THREE.BufferGeometry();
          sgeo2.setAttribute('position', new THREE.Float32BufferAttribute(sp2, 3));
          sgeo2.setAttribute('uv', new THREE.Float32BufferAttribute(suv2, 2));
          sgeo2.setIndex(sidx2);
          const strip2 = new THREE.Mesh(sgeo2, shMat);
          strip2.renderOrder = 2;
          strip2.visible = false; // v7.11: контактные тени краёв ковра убраны вместе с ковром
        });
      } catch (e) { /* контактные тени не критичны */ }
    }
    }
    // подпись теперь одна и живёт волокном ворса у входа (buildCarpetPile), а не принтом по всей длине

  }

  function gradientColor(darkHex, lightHex, t) {
    return new THREE.Color(darkHex).lerp(new THREE.Color(lightHex), t);
  }
  function buildArchitecture() {
    const group = new THREE.Group();
    scene.add(group);
    const dummy = new THREE.Object3D();
    // колонны (инстансинг) с градиентом материала по маршруту
    const colZs = [];
    for (let z = 4; z <= 84; z += 8) colZs.push(z); // колоннада пещеры заканчивается у выхода в город
    const colGeo = new THREE.CylinderGeometry(0.24, 0.36, 1, 10);
    colGeo.translate(0, 0.5, 0);
    const colMat = new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.45, envMapIntensity: 0.8 });
    const cols = new THREE.InstancedMesh(colGeo, colMat, colZs.length * 2);
    const capGeo = new THREE.LatheGeometry([
      new THREE.Vector2(0.3, 0), new THREE.Vector2(0.44, 0.06), new THREE.Vector2(0.34, 0.16),
      new THREE.Vector2(0.52, 0.26), new THREE.Vector2(0.54, 0.3),
    ], 12);
    const capMat = new THREE.MeshStandardMaterial({ roughness: 0.38, metalness: 0.7, envMapIntensity: 1.0 });
    const caps = new THREE.InstancedMesh(capGeo, capMat, colZs.length * 2);
    let ci = 0;
    colZs.forEach(z => {
      const sec = sectionAt(z), f = zoneFactor(z);
      [-1, 1].forEach(side => {
        const hh = sec.h * 0.62;
        dummy.position.set(sec.cx + side * (sec.hw - 0.5), 0, z);
        dummy.rotation.set(0, 0, -side * 0.02);
        dummy.scale.set(1, hh, 1);
        dummy.updateMatrix();
        cols.setMatrixAt(ci, dummy.matrix);
        cols.setColorAt(ci, gradientColor(0x2b1418, 0xd9c9a3, f));
        dummy.position.y = hh + 0.08;
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        caps.setMatrixAt(ci, dummy.matrix);
        caps.setColorAt(ci, gradientColor(0x7a1620, 0xcaa64a, f));
        ci++;
      });
    });
    cols.castShadow = true; cols.receiveShadow = true;
    group.add(cols); group.add(caps);
    // арки: полукружия через весь зал, масштаб дышит по маршруту
    const archZs = [];
    for (let z = 10; z <= 80; z += 12) archZs.push(z);
    const archGeo = new THREE.TorusGeometry(1, 0.05, 10, 36, Math.PI);
    const archMat = new THREE.MeshStandardMaterial({ roughness: 0.42, metalness: 0.5, envMapIntensity: 0.9 });
    const arches = new THREE.InstancedMesh(archGeo, archMat, archZs.length);
    archZs.forEach((z, i) => {
      const sec = sectionAt(z);
      dummy.position.set(sec.cx, sec.h * 0.56, z);
      dummy.rotation.set(0, 0, (srand() - 0.5) * 0.02);
      dummy.scale.set(sec.hw - 0.1, sec.h * 0.44, 1);
      dummy.updateMatrix();
      arches.setMatrixAt(i, dummy.matrix);
      arches.setColorAt(i, gradientColor(0x3a1116, 0xe3d3a5, zoneFactor(z)));
    });
    group.add(arches);
    // щупальца-жилы вдоль тёмных стен
    const tendrilMat = new THREE.MeshPhysicalMaterial({ color: 0x120406, roughness: 0.3, metalness: 0.05, clearcoat: 0.7, clearcoatRoughness: 0.4, envMapIntensity: 0.6 });
    for (let i = 0; i < 7; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const z0 = 4 + i * 6 + srand() * 3;
      const pts = [];
      for (let k = 0; k < 6; k++) {
        const zz = z0 + k * (2.2 + srand() * 1.4);
        const sec = sectionAt(zz);
        pts.push(new THREE.Vector3(sec.cx + side * (sec.hw - 0.18 - srand() * 0.3), 0.55 + Math.sin(k * 1.3 + i * 1.7) * 0.22 + srand() * 0.18, zz));
      }
      const tube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 0.05 + srand() * 0.05, 6), tendrilMat);
      group.add(tube);
    }
    // пятна памяти в светлой зоне (следы тёмного мира)
    const patchMat = new THREE.MeshStandardMaterial({ color: 0x331016, alphaMap: memoryTex, transparent: true, roughness: 1, metalness: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, envMapIntensity: 0.2 });
    for (let i = 0; i < 12; i++) {
      const z = 15 + srand() * 45, sec = sectionAt(z), side = i % 2 === 0 ? -1 : 1; // v7.12: только пещера
      const p = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), patchMat);
      p.position.set(sec.cx + side * (sec.hw - 0.28), 1.2 + srand() * 2.6, z);
      p.rotation.y = side < 0 ? Math.PI / 2 : -Math.PI / 2;
      p.scale.set(1.6 + srand() * 2.2, 1.1 + srand() * 1.8, 1);
      group.add(p);
    }
    // напольные «пятна памяти» убраны по визуальной приёмке: читались как тёмные пятна на асфальте
    // кольцо-портал перед финалом убрано по визуальной приёмке: перекрывало обзор сцены целиком
    const startRing = new THREE.Mesh(new THREE.TorusGeometry(2.2, 0.07, 10, 48), new THREE.MeshStandardMaterial({ color: 0x5a141c, emissive: 0x3d0a10, emissiveIntensity: 0.7, metalness: 0.6, roughness: 0.4 }));
    const stSec = sectionAt(-4);
    startRing.position.set(stSec.cx, 3.1, -4);
    group.add(startRing);
    return group;
  }

  /* --- мембраны: органические поверхности с доменным варпом (тёмная зона) и дымкой (светлая) --- */
  const MEMBRANE_FRAG = `
    uniform float uTime, uSeed, uZone, uIntensity, uAudio;
    uniform vec3 uDeep, uPale, uFogColor;
    uniform float uFogNear, uFogFar;
    varying vec2 vUv; varying vec3 vN; varying vec3 vV; varying float vDepth;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float noise(vec2 p){
      vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
    }
    float fbm(vec2 p){
      float s = 0.0, a = 0.55;
      for(int k = 0; k < 3; k++){ s += a * noise(p); p = p * 2.03 + vec2(17.3, 9.1); a *= 0.5; }
      return s;
    }
    void main(){
      vec2 q = vUv * vec2(3.0, 2.0) + uSeed;
      float warp = noise(q * 1.4 + vec2(uTime * 0.05, -uTime * 0.032));
      float n = fbm(q + warp * 1.3 + vec2(0.0, uTime * 0.02));
      float edge = smoothstep(0.0, 0.18, vUv.x) * smoothstep(1.0, 0.82, vUv.x) * smoothstep(0.0, 0.22, vUv.y) * smoothstep(1.0, 0.78, vUv.y);
      float fres = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.0);
      vec3 col = mix(uDeep, uPale, clamp(uZone + (n - 0.5) * 0.35, 0.0, 1.0));
      col += fres * 0.3 * mix(vec3(0.55, 0.08, 0.08), vec3(0.95, 0.85, 0.6), uZone);
      float alpha = edge * uIntensity * (0.16 + 0.55 * n) * (1.0 + uAudio * 0.25) + fres * 0.14 * edge;
      float fogF = smoothstep(uFogNear, uFogFar, vDepth);
      col = mix(col, uFogColor, fogF * 0.7);
      gl_FragColor = vec4(col, alpha);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`;
  const MEMBRANE_VERT = `
    uniform float uTime, uSeed;
    varying vec2 vUv; varying vec3 vN; varying vec3 vV; varying float vDepth;
    void main(){
      vUv = uv;
      vec3 pos = position;
      float w = sin(pos.x * 1.8 + uTime * 0.7 + uSeed) * sin(pos.y * 1.5 - uTime * 0.5);
      pos.z += w * 0.14;
      vec4 mv = modelViewMatrix * vec4(pos, 1.0);
      vN = normalMatrix * normal;
      vV = -mv.xyz;
      vDepth = -mv.z;
      gl_Position = projectionMatrix * mv;
    }`;
  function buildMembranes() {
    const spots = [
      { z: 20, side: -1 }, { z: 38, side: 1 }, { z: 56, side: -1 },
      { z: 72, side: 1 },
    ];
    const geoBase = new THREE.PlaneGeometry(4.6, 2.8, 20, 12);
    const pa = geoBase.attributes.position;
    for (let i = 0; i < pa.count; i++) {
      const x = pa.getX(i), y = pa.getY(i);
      const bulge = Math.sin((x / 4.6 + 0.5) * Math.PI) * Math.sin((y / 2.8 + 0.5) * Math.PI);
      pa.setZ(i, bulge * 0.4);
    }
    geoBase.computeVertexNormals();
    spots.forEach(sp => {
      const sec = sectionAt(sp.z);
      const mat = new THREE.ShaderMaterial({
        vertexShader: MEMBRANE_VERT, fragmentShader: MEMBRANE_FRAG,
        uniforms: {
          uTime: { value: 0 }, uSeed: { value: srand() * 20 }, uZone: { value: zoneFactor(sp.z) },
          uIntensity: { value: sp.z < 84 ? 0.95 : 0.55 }, uAudio: { value: 0 },
          uDeep: { value: new THREE.Color(0x2e0a12) }, uPale: { value: new THREE.Color(0xdccdaa) },
          uFogColor: { value: new THREE.Color(0x0b0206) }, uFogNear: { value: 16 }, uFogFar: { value: 95 },
        },
        transparent: true, depthWrite: false, side: THREE.DoubleSide,
      });
      membraneMats.push(mat);
      mat.userData.base = mat.uniforms.uIntensity.value;
      const mesh = new THREE.Mesh(geoBase, mat);
      mesh.position.set(sec.cx + sp.side * (sec.hw - 1.0), 3.4, sp.z);
      mesh.rotation.set(0.05, sp.side < 0 ? Math.PI / 2 : -Math.PI / 2, 0.04 * sp.side);
      mesh.renderOrder = 5;
      scene.add(mesh);
    });
  }

  /* --- столбы света в переходе и светлой зоне --- */
  function buildShafts() {
    const geo = new THREE.CylinderGeometry(0.5, 2.0, 10, 18, 1, true);
    const spots = [38, 54, 70, 88, 110, 132];
    spots.forEach((z, i) => {
      const sec = sectionAt(z);
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 }, uIntensity: { value: 0.42 + zoneFactor(z) * 0.22 }, uAudio: { value: 0 },
          uColor: { value: new THREE.Color(z < 56 ? 0xaec6dd : z < 84 ? 0xd9b48a : 0xf0dcb0) },
        },
        vertexShader: `
          varying vec2 vUv; varying vec3 vN; varying vec3 vV;
          void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vV = -mv.xyz; gl_Position = projectionMatrix * mv; }`,
        fragmentShader: `
          uniform float uTime, uIntensity, uAudio; uniform vec3 uColor;
          varying vec2 vUv; varying vec3 vN; varying vec3 vV;
          void main(){
            float len = pow(vUv.y, 1.6);
            float facing = abs(dot(normalize(vN), normalize(vV)));
            float a = len * pow(facing, 1.3) * uIntensity * (0.7 + 0.3 * sin(uTime * 0.4 + vUv.y * 6.0)) * (1.0 + uAudio * 0.35);
            gl_FragColor = vec4(uColor * a, a);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
        transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      });
      mat.userData.base = 0.42 + zoneFactor(z) * 0.22;
      shaftMats.push(mat);
      const mesh = new THREE.Mesh(geo, mat);
      const side = i % 2 === 0 ? -1 : 1;
      mesh.position.set(sec.cx + side * 1.4, 4.4, z);
      mesh.rotation.set(0.18, 0, side * 0.38);
      mesh.renderOrder = 6;
      scene.add(mesh);
    });
  }

  /* --- частицы: искры AMWA на полу у стоек пещеры + разрежённая объёмная взвесь (патч24) --- */
  function buildParticles() {
    // патч37: глифы A M W A векторными отрезками штрихов (локально: x — ширина слова, y — высота буквы 0..1)
    const GLYPH_SEGS = [];
    const glyphLetters = [
      [[0.02, 0, 0.36, 1], [0.36, 1, 0.70, 0], [0.15, 0.38, 0.57, 0.38]],                 // A
      [[0.02, 0, 0.02, 1], [0.02, 1, 0.43, 0.42], [0.43, 0.42, 0.84, 1], [0.84, 1, 0.84, 0]], // M
      [[0.02, 1, 0.26, 0], [0.26, 0, 0.48, 0.62], [0.48, 0.62, 0.71, 0], [0.71, 0, 0.93, 1]], // W
      [[0.02, 0, 0.36, 1], [0.36, 1, 0.70, 0], [0.15, 0.38, 0.57, 0.38]],                 // A
    ];
    const GLYPH_W = [0.72, 0.86, 0.95, 0.72], GLYPH_GAP = 0.14;
    let glyphTotalW = 0;
    glyphLetters.forEach((segsL, gi) => {
      const xOff = glyphTotalW;
      segsL.forEach(sg => GLYPH_SEGS.push([xOff + sg[0], sg[1], xOff + sg[2], sg[3]]));
      glyphTotalW += GLYPH_W[gi] + GLYPH_GAP;
    });
    glyphTotalW -= GLYPH_GAP;
    let glyphPathLen = 0;
    GLYPH_SEGS.forEach(sg => { glyphPathLen += Math.hypot(sg[2] - sg[0], sg[3] - sg[1]); });
    const P = [];
    const pushP = (x, y, z, size, zone, kind) => P.push({ x, y, z, size, zone, kind, seed: srand() * 100 });
    // патч53: AMWA ровно вертикально под картинами (без рампы 38°), равномерный масштаб букв, толстые штрихи
    CAVE_SLOTS.forEach(slot => {
      const secF = sectionAt(slot.z);
      const cxF = secF.cx + slot.side * Math.max(2.45, secF.hw - 2.55);
      const S = 4.3 / glyphTotalW;                // равномерный масштаб: слово 4.3 м, буква ~1.17 м высотой (проп. 1:1)
      const planeX = cxF - slot.side * 0.30, by = 0.15, bz = slot.z;
      GLYPH_SEGS.forEach(sg => {
        const dxU = sg[2] - sg[0], dyU = sg[3] - sg[1];
        const lenU = Math.hypot(dxU, dyU);
        const n = Math.max(2, Math.round(1320 * lenU / glyphPathLen));
        const perpZ = (-dyU / lenU) * slot.side, perpY = dxU / lenU;
        for (let i = 0; i <= n; i++) {
          const t = i / n;
          const gz = (sg[0] + dxU * t - glyphTotalW / 2) * S;
          const gy = (sg[1] + dyU * t) * S;
          const jt = (srand() - 0.5) * 0.10; // толщина штриха: разброс ±0.05 м перпендикулярно штриху
          pushP(planeX + (srand() - 0.5) * 0.01,
                by + gy + perpY * jt,
                bz + slot.side * gz + perpZ * jt,
                2.1 + srand() * 1.5, 0, 2);
        }
      });
    });
    for (let i = 0; i < 450; i++) { // патч36: пыли у оснований стоек меньше
      const z = 2 + srand() * 76, sec = sectionAt(z), side = srand() < 0.5 ? -1 : 1;
      pushP(sec.cx + side * (1.9 + srand() * Math.max(0.4, sec.hw - 2.4)), 0.85 + srand() * 3.0, z, 0.4 + srand() * 0.8, zoneFactor(z), 0); // патч36: не у пола
    }
    for (let i = 0; i < 250; i++) {
      const z = 84 + srand() * 70, sec = sectionAt(z);
      pushP(sec.cx + (srand() * 2 - 1) * Math.max(1, sec.hw - 2), 0.4 + srand() * 5, z, 0.35 + srand() * 0.6, 1, 0);
    }
    for (let i = P.length - 1; i > 0; i--) { const j = (srand() * (i + 1)) | 0, t = P[i]; P[i] = P[j]; P[j] = t; }
    const N = P.length;
    const pos = new Float32Array(N * 3), seed = new Float32Array(N), size = new Float32Array(N), zoneA = new Float32Array(N), kindA = new Float32Array(N);
    P.forEach((p, i) => { pos[i * 3] = p.x; pos[i * 3 + 1] = p.y; pos[i * 3 + 2] = p.z; seed[i] = p.seed; size[i] = p.size; zoneA[i] = p.zone; kindA[i] = p.kind; });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    geo.setAttribute('aZone', new THREE.BufferAttribute(zoneA, 1));
    geo.setAttribute('aKind', new THREE.BufferAttribute(kindA, 1));
    pointsMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 }, uScale: { value: 800 }, uAudio: { value: 0 }, uOpacity: { value: 0 },
        uColA: { value: new THREE.Color(0xff6a3d) }, uColB: { value: new THREE.Color(0xffb03a) }, uKick: { value: 0 }, uSnare: { value: 0 }, uBeatPhase: { value: 0 }, // патч40
      },
      vertexShader: `
        attribute float aSeed; attribute float aSize; attribute float aZone; attribute float aKind;
        uniform float uTime, uScale, uAudio, uKick, uSnare, uBeatPhase;
        varying float vZone; varying float vFade; varying float vKind; varying float vSeed;
        void main(){
          vZone = aZone; vKind = aKind; vSeed = aSeed;
          vec3 p = position;
          float sway = aKind > 0.5 ? 0.06 : 1.0; // патч35: kind=1/2 (вертикальные и половые буквы AMWA) — без покачивания
          p.x += sin(uTime * 0.31 + aSeed * 1.7) * 0.35 * sway;
          p.y += (sin(uTime * 0.23 + aSeed * 2.3) * 0.28 + sin(uTime * 0.9 + aSeed * 3.1) * 0.05 * aKind) * sway;
          p.z += cos(uTime * 0.27 + aSeed * 1.3) * 0.35 * sway;
          float isFloorAmwa = step(1.5, aKind);
          p.y += isFloorAmwa * uKick * max(0.0, sin(uBeatPhase * 2.0 - position.z * 0.35 - position.x * 0.15)) * 0.09; // патч40: буквы подпрыгивают на кик волной
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          float dist = max(0.5, -mv.z);
          float amwaBoost = 1.0 + step(1.5, aKind) * 0.55;
          gl_PointSize = clamp(aSize * (0.03 + uAudio * 0.02) * uScale / dist * amwaBoost, 1.0, 12.0);
          vFade = smoothstep(70.0, 30.0, dist);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        uniform vec3 uColA, uColB;
        uniform float uOpacity, uTime, uKick, uSnare;
        varying float vZone; varying float vFade; varying float vKind; varying float vSeed;
        void main(){
          vec2 c = gl_PointCoord * 2.0 - 1.0;
          float tw = 0.82 + 0.18 * sin(uTime * (1.5 + vKind) + vSeed * 2.7);
          float a = smoothstep(1.0, 0.15, length(c)) * (0.30 + min(vKind, 1.0) * 0.38) * (1.0 + (uKick * 3.2 + uSnare * 1.8) * step(1.5, vKind)) * vFade * uOpacity * tw; // патч39: AMWA вспыхивает на кик
          gl_FragColor = vec4(mix(uColA, uColB, vZone * 0.6 + (1.0 - vKind) * 0.15), a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    pointsObj = new THREE.Points(geo, pointsMat);
    pointsObj.frustumCulled = false;
    pointsObj.renderOrder = 7;
    scene.add(pointsObj);
  }

  /* --- экспонаты: панели в нишах, парящие в переходе, с жидкой рябью у курсора --- */
  const EXHIBIT_VERT = `
    varying vec2 vUv; varying float vDist;
    void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vDist = -mv.z; gl_Position = projectionMatrix * mv; }`;
  const EXHIBIT_FRAG = `
    uniform sampler2D uMap;
    uniform float uTime, uHover, uRipAge, uAlpha, uAspect, uAudio, uFogNear, uFogFar;
    uniform vec2 uRipOrigin;
    uniform vec3 uTint, uFogColor;
    varying vec2 vUv; varying float vDist;
    void main(){
      vec2 uv = vUv;
      vec2 asp = vec2(uAspect, 1.0);
      vec2 dv = (uv - uRipOrigin) * asp;
      float d = length(dv);
      float decay = exp(-uRipAge * 1.35) * exp(-d * 3.0);
      float wave = sin(d * 28.0 - uRipAge * 7.0);
      vec2 dir = d > 0.0001 ? dv / d : vec2(0.0, 1.0);
      uv += dir * wave * decay * uHover * 0.018;
      uv.x += sin(uv.y * 13.0 + uTime * 0.7) * 0.0012 * uHover;
      uv.y += cos(uv.x * 11.0 + uTime * 0.55) * 0.0012 * uHover;
      vec3 col = texture2D(uMap, clamp(uv, 0.001, 0.999)).rgb;
      float edge = smoothstep(0.0, 0.04, vUv.x) * smoothstep(1.0, 0.96, vUv.x) * smoothstep(0.0, 0.04, vUv.y) * smoothstep(1.0, 0.96, vUv.y);
      col *= mix(0.82, 1.0, edge);
      col *= (0.92 + uHover * 0.14 + uAudio * 0.16);
      float fogF = smoothstep(uFogNear, uFogFar, vDist);
      col = mix(col, uFogColor, fogF * 0.85);
      gl_FragColor = vec4(col * uTint, uAlpha);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`;
  function roundedRectPath(path, w, h, r) {
    const x = -w / 2, y = -h / 2;
    path.moveTo(x + r, y);
    path.lineTo(x + w - r, y); path.quadraticCurveTo(x + w, y, x + w, y + r);
    path.lineTo(x + w, y + h - r); path.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    path.lineTo(x + r, y + h); path.quadraticCurveTo(x, y + h, x, y + h - r);
    path.lineTo(x, y + r); path.quadraticCurveTo(x, y, x + r, y);
    return path;
  }
  function makeFrameGeometry(w, h, r, depth) {
    const shape = roundedRectPath(new THREE.Shape(), w, h, r);
    shape.holes.push(roundedRectPath(new THREE.Path(), w - 0.3, h - 0.3, Math.max(0.015, r - 0.06)));
    const geo = new THREE.ExtrudeGeometry(shape, { depth: depth, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 2, curveSegments: 8 });
    geo.translate(0, 0, -depth / 2);
    return geo;
  }
  function buildExhibits3D(maxAniso) {
    const loader = new THREE.TextureLoader();
    loader.setCrossOrigin('anonymous');
    const phCanvas = makeCanvas(256, 256);
    const pg = phCanvas.getContext('2d');
    pg.fillStyle = '#1d1216'; pg.fillRect(0, 0, 256, 256);
    pg.strokeStyle = 'rgba(240,220,190,0.5)'; pg.lineWidth = 3; pg.strokeRect(14, 14, 228, 228);
    pg.fillStyle = 'rgba(240,220,190,0.75)'; pg.font = '600 20px sans-serif'; pg.textAlign = 'center';
    pg.fillText('AMWAPOSOL', 128, 122); pg.font = '13px sans-serif'; pg.fillText('изображение недоступно', 128, 148);
    const placeholderTex = (() => { const t = new THREE.CanvasTexture(phCanvas); t.colorSpace = THREE.SRGBColorSpace; return t; })();
    const frameMats = {
      dark: new THREE.MeshStandardMaterial({ color: 0x201218, roughness: 0.45, metalness: 0.6, envMapIntensity: 0.9 }),
      gold: new THREE.MeshStandardMaterial({ color: 0x9a7a38, roughness: 0.3, metalness: 0.95, envMapIntensity: 1.3 }),
      pale: new THREE.MeshStandardMaterial({ color: 0xcbbda0, roughness: 0.5, metalness: 0.4, envMapIntensity: 0.9 }),
      steel: new THREE.MeshStandardMaterial({ color: 0x3a4048, roughness: 0.45, metalness: 0.85, envMapIntensity: 0.9 }),
      steelDark: new THREE.MeshStandardMaterial({ color: 0x22262c, roughness: 0.6, metalness: 0.7, envMapIntensity: 0.6 }),
    };
    const matteMats = {
      dark: new THREE.MeshStandardMaterial({ color: 0x17100e, roughness: 0.92, metalness: 0.0, envMapIntensity: 0.25 }),
      gold: new THREE.MeshStandardMaterial({ color: 0xe9dfc6, roughness: 0.85, metalness: 0.0, envMapIntensity: 0.4 }),
      pale: new THREE.MeshStandardMaterial({ color: 0xddd0b2, roughness: 0.85, metalness: 0.0, envMapIntensity: 0.4 }),
    };
    const frameProfiles = { dark: { r: 0.05, d: 0.11 }, gold: { r: 0.035, d: 0.1 }, pale: { r: 0.12, d: 0.09 } };
    const stripColors = { posolosop: 0x2e140f, amwaposol: 0x3a2c14, shared: 0x332e26 };
    // патч24: стойки пещеры — матовый чёрный металл, стальные тросы, красные LED, морозное стекло панели
    const standMat = new THREE.MeshStandardMaterial({ color: 0x111114, roughness: 0.42, metalness: 0.85, envMapIntensity: 1.0 });
    const steelCableMat = new THREE.MeshStandardMaterial({ color: 0x8a939e, roughness: 0.32, metalness: 0.95, envMapIntensity: 1.2 });
    const ledMat = new THREE.MeshStandardMaterial({ color: 0x33060a, emissive: 0xff2038, emissiveIntensity: 1.3, roughness: 0.4, metalness: 0.1 });
    const topLampMat = new THREE.MeshStandardMaterial({ color: 0x4a3d28, emissive: 0xffd9a0, emissiveIntensity: 1.5, roughness: 0.5, metalness: 0.1 });
    const glassMat = new THREE.MeshPhysicalMaterial({ color: 0x6d828f, roughness: 0.12, metalness: 0.0, transparent: true, opacity: 0.34, envMapIntensity: 0.9 });
    const glassHitMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.0, depthWrite: false });
    const mediaIconTex = (() => {
      const ic = makeCanvas(512, 128), ig = ic.getContext('2d');
      ig.clearRect(0, 0, 512, 128);
      ig.shadowColor = 'rgba(255,255,255,0.85)'; ig.shadowBlur = 12;
      ig.fillStyle = 'rgba(232,240,245,0.94)';
      ig.fillRect(16, 20, 234, 88); ig.fillRect(262, 20, 234, 88);
      ig.shadowBlur = 0; ig.fillStyle = '#141a20';
      ig.font = '800 36px sans-serif'; ig.textAlign = 'center'; ig.textBaseline = 'middle';
      ig.fillText('PLAY', 118, 66); ig.fillText('STOP', 364, 66);
      ig.beginPath(); ig.moveTo(188, 44); ig.lineTo(188, 88); ig.lineTo(226, 66); ig.closePath(); ig.fill();
      ig.fillRect(434, 46, 40, 40);
      const t = new THREE.CanvasTexture(ic); t.colorSpace = THREE.SRGBColorSpace; return t;
    })();
    exhibits.forEach((ex, idx) => {
      const sec = sectionAt(ex.z);
      const narrow = window.innerWidth < 760;
      let inset = 2.0; // плавающие рамы на ВСЕХ устройствах: раньше на десктопе inset 0.55 садил рамы в стену пещеры (мобильная ветка была 2.0)
      if (ex.world === 'amwaposol') inset = ex.z >= 122 ? 1.9 : 1.15;
      const floating = ex.world !== 'amwaposol';
      const x = sec.cx + ex.side * (sec.hw - inset);
      const group = new THREE.Group();
      group.position.set(x, ex.yc, ex.z);
      let pathYaw = 0;
      try { pathYaw = pathPoseAt(arcForZ(ex.z)).yaw; } catch (e) { pathYaw = 0; }
      const baseRotY = pathYaw + (ex.side < 0 ? Math.PI / 2 : -Math.PI / 2) + (floating ? -ex.side * 0.08 : -ex.side * 0.04);
      group.rotation.set(floating ? -0.03 : 0, baseRotY, 0);
      const isCity = ex.world === 'amwaposol';
      let bbScale = 1;
      if (isCity) {
        const emb = (ex.side > 0 && ex.z >= 134 && ex.z <= 152) || (ex.side < 0 && ex.z >= 140 && ex.z <= 150) || ex.z < 82;
        bbScale = emb ? 0.95 : (idx % 3 === 1 ? 2.15 : 1.85);
        ex.baseScale = bbScale;
        ex.approachDist = 3.0 * bbScale;
        ex.cityBillboard = emb ? 'free' : (idx % 3 === 1 ? 'free' : 'facade');
        const px2 = emb ? 8.75 : 8.95; // патч25: вплотную к фасадам, не парят над улицей
        group.position.set(sec.cx + ex.side * px2, ex.yc, ex.z);
        group.rotation.set(0, pathYaw + (ex.side < 0 ? Math.PI / 2 : -Math.PI / 2) + (srand() - 0.5) * 0.015, 0);
      } else { ex.baseScale = 1; ex.approachDist = 3.0; }
      const prof = frameProfiles[ex.frame] || frameProfiles.dark;
      const frameMat = ex.world === 'amwaposol' ? frameMats.steel : (frameMats[ex.frame] || frameMats.dark);
      const matte = matteMats[ex.frame] || matteMats.dark;
      // паспарту-основа за полотном
      const board = new THREE.Mesh(new THREE.BoxGeometry(ex.w - 0.08, ex.h - 0.08, 0.045), matte);
      board.position.z = -0.045;
      board.receiveShadow = true;
      group.add(board);
      // объёмная рама с фаской: экструзия со скруглёнными углами и реальным отверстием
      const frame = new THREE.Mesh(makeFrameGeometry(ex.w, ex.h, prof.r, prof.d), frameMat);
      frame.castShadow = true; frame.receiveShadow = true;
      group.add(frame);
      if (isCity) {
        const back = new THREE.Mesh(new THREE.BoxGeometry(ex.w + 0.55, ex.h + 0.55, 0.16), frameMats.steelDark);
        back.position.z = -0.22; back.castShadow = true; back.receiveShadow = true;
        group.add(back);
        const halo = new THREE.Mesh(new THREE.PlaneGeometry(ex.w + 1.6, ex.h + 1.6),
          new THREE.MeshBasicMaterial({ color: 0xffd9a0, transparent: true, opacity: 0.09, blending: THREE.AdditiveBlending, depthWrite: false }));
        halo.position.z = -0.34; halo.renderOrder = 2;
        group.add(halo);
        const lampStrip = new THREE.Mesh(new THREE.BoxGeometry(ex.w + 0.3, 0.07, 0.07),
          new THREE.MeshBasicMaterial({ color: 0xffe2b0 }));
        lampStrip.position.set(0, ex.h / 2 + 0.44, 0.14);
        group.add(lampStrip);
        if (ex.cityBillboard === 'facade') {
          [-1, 1].forEach(s2 => {
            [-1, 1].forEach(s3 => {
              const len = 0.95;
              const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, len, 6), frameMats.steelDark);
              strut.position.set(s2 * ex.w * 0.34, s3 * ex.h * 0.28, -0.3 - len / 2);
              strut.rotation.x = Math.PI / 2;
              group.add(strut);
            });
          });
        } else {
          const postLen = Math.max(0.5, ex.yc / bbScale - ex.h / 2 - 0.3);
          [-1, 1].forEach(s2 => {
            const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, postLen, 0.14), frameMats.steelDark);
            post.position.set(s2 * ex.w * 0.36, -ex.h / 2 - 0.3 - postLen / 2, -0.3);
            post.castShadow = true;
            group.add(post);
            const foot = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.12, 0.55), frameMats.steelDark);
            foot.position.set(s2 * ex.w * 0.36, -ex.h / 2 - 0.3 - postLen + 0.06, -0.3);
            group.add(foot);
          });
        }
      }
      const mat = new THREE.ShaderMaterial({
        vertexShader: EXHIBIT_VERT, fragmentShader: EXHIBIT_FRAG,
        uniforms: {
          uMap: { value: placeholderTex }, uTime: { value: 0 }, uHover: { value: 0 }, uRipAge: { value: 10 },
          uRipOrigin: { value: new THREE.Vector2(0.5, 0.5) }, uAlpha: { value: ex.alpha },
          uTint: { value: new THREE.Color(1, 1, 1) }, uAspect: { value: ex.w / ex.h }, uAudio: { value: 0 },
          uFogColor: { value: new THREE.Color(0x0b0206) }, uFogNear: { value: 16 }, uFogFar: { value: 95 },
        },
        transparent: ex.alpha < 0.999, depthWrite: true,
      });
      ex.material = mat;
      const display = new THREE.Mesh(new THREE.PlaneGeometry(ex.w, ex.h), mat);
      display.position.z = 0.065;
      display.userData.exhibit = ex;
      group.add(display);
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(ex.w, 0.05), new THREE.MeshStandardMaterial({ color: stripColors[ex.world] || 0xcccccc, roughness: 0.55, metalness: 0.3, envMapIntensity: 0.5 }));
      strip.position.set(0, -(ex.h / 2 + 0.028), 0.06);
      group.add(strip);
      const mounts = [];
      const mountGeo = new THREE.CylinderGeometry(0.035, 0.035, 0.55, 6);
      [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(cn => {
        const mnt = new THREE.Mesh(mountGeo, frameMat);
        mnt.position.set(cn[0] * (ex.w / 2 - 0.35), cn[1] * (ex.h / 2 - 0.3), -0.32);
        mnt.rotation.x = Math.PI / 2;
        group.add(mnt); mounts.push(mnt);
      });
      const rods = [];
      if (floating) {
        const rodLen = Math.max(0.6, sec.h - (ex.yc + ex.h / 2) + 0.25);
        [-1, 1].forEach(s2 => {
          const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, rodLen, 6), steelCableMat);
          rod.position.set(s2 * ex.w * 0.3, ex.h / 2 + rodLen / 2 - 0.04, -0.12);
          group.add(rod); rods.push(rod);
        });
      }
      let overlayMesh = null;
      if (ex.overlay > 0) {
        overlayMesh = new THREE.Mesh(new THREE.PlaneGeometry(ex.w, ex.h),
          new THREE.MeshBasicMaterial({ color: 0x180a0c, alphaMap: memoryTex, transparent: true, opacity: ex.overlay * 0.9, depthWrite: false }));
        overlayMesh.position.z = 0.08;
        overlayMesh.renderOrder = 3;
        group.add(overlayMesh);
      }
      const fins = [];
      if (ex.frame === 'gold') {
        [-1, 1].forEach(s2 => {
          const fin = new THREE.Mesh(new THREE.BoxGeometry(0.12, ex.h + 0.5, 0.1), frameMats.gold);
          fin.position.set(s2 * (ex.w / 2 + 0.28), 0, 0.02);
          group.add(fin);
          fins.push(fin);
        });
      }
      // патч24: industrial-стойки пещеры — чёрные столбы от пола, LED-полосы, лампа над рамой, стеклянная Play/Stop-панель
      const standPillars = [], standLeds = [], standFeet = [], mediaHits = [];
      let topLamp = null, mediaBar = null, mediaIcons = null;
      if (!isCity) {
        const floorY0 = -ex.yc + 0.02;
        const pilX0 = Math.min(ex.w / 2 + 0.3, 1.82);
        [-1, 1].forEach(s2 => {
          const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1, 0.24), standMat);
          pillar.castShadow = true; pillar.receiveShadow = true;
          pillar.position.set(s2 * pilX0, 0, -0.1);
          group.add(pillar); standPillars.push(pillar);
          const led = new THREE.Mesh(new THREE.BoxGeometry(0.022, 1, 0.022), ledMat);
          led.position.set(s2 * pilX0 - s2 * 0.14, 0, 0.03);
          group.add(led); standLeds.push(led);
          const foot = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.09, 0.62), standMat);
          foot.position.set(s2 * pilX0, floorY0 + 0.045, -0.1);
          foot.receiveShadow = true;
          group.add(foot); standFeet.push(foot);
        });
        topLamp = new THREE.Mesh(new THREE.BoxGeometry(ex.w + 0.2, 0.035, 0.035), topLampMat);
        topLamp.position.set(0, ex.h / 2 + 0.3, 0.16);
        group.add(topLamp);
        mediaBar = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.36, 0.07), glassMat);
        mediaBar.position.set(0, -(ex.h / 2 + 0.62), 0.24);
        mediaBar.renderOrder = 4;
        group.add(mediaBar);
        mediaIcons = new THREE.Mesh(new THREE.PlaneGeometry(1.85, 0.36), new THREE.MeshBasicMaterial({ map: mediaIconTex, transparent: true, depthWrite: false }));
        mediaIcons.position.set(0, mediaBar.position.y, 0.285);
        mediaIcons.renderOrder = 5;
        group.add(mediaIcons);
        [['play', -0.46], ['stop', 0.46]].forEach(cfg => {
          const hit = new THREE.Mesh(new THREE.PlaneGeometry(0.85, 0.42), glassHitMat);
          hit.position.set(cfg[1], mediaBar.position.y, 0.31);
          hit.userData.exhibit = ex; hit.userData.media = cfg[0];
          hit.renderOrder = 6;
          group.add(hit); mediaHits.push(hit); mediaHitMeshes.push(hit);
        });
        { // патч28: свет у каждого постера пещеры
          const secL = sectionAt(ex.z);
          const plCave = new THREE.PointLight(0xffd9b0, 15, 13, 1.9);
          plCave.position.set(secL.cx + ex.side * (secL.hw - 3.1), ex.yc + 0.2, ex.z);
          plCave.userData.base = 15;
          zoneLights.push(plCave); scene.add(plCave);
        }
      }
      scene.add(group);
      group.updateMatrixWorld(true);
      ex.group = group;
      if (ex.world === 'amwaposol') group.visible = false; // v7.12: городские экспонаты скрыты вместе с домами
      ex.mesh = display;
      ex.basePos = group.position.clone();
      ex.inward = group.getWorldDirection(new THREE.Vector3());
      ex.topLocal = new THREE.Vector3(0, ex.h / 2 + 0.32, 0);
      ex.parts = { display: display, strip: strip, mounts: mounts, rods: rods, overlay: overlayMesh, fins: fins, standPillars: standPillars, mediaBar: mediaBar };
      if (ex.world !== 'amwaposol') displayMeshes.push(display); // v7.12: скрытые не участвуют в рейкасте
      // Честные пропорции: изображение вписывается в проём рамы без растяжения и обрезки.
      const fitToImage = (imgW, imgH) => {
        const innerW = ex.w - 0.3, innerH = ex.h - 0.3;
        const ar = imgW / Math.max(1, imgH);
        let dw = innerW, dh = innerW / ar;
        if (dh > innerH) { dh = innerH; dw = innerH * ar; }
        display.scale.set(dw / ex.w, dh / ex.h, 1);
        if (overlayMesh) overlayMesh.scale.set(dw / ex.w, dh / ex.h, 1);
        let frameH = ex.h;
        if (!isCity) {
          // рама перестраивается точно под пропорции картины: равномерное паспарту 0,10 м и борт 0,15 м со всех сторон
          const newW = dw + 0.44, newH = dh + 0.44;
          if (frame.geometry && frame.geometry.dispose) frame.geometry.dispose();
          frame.geometry = makeFrameGeometry(newW, newH, prof.r, prof.d);
          if (board) board.scale.set((dw + 0.32) / Math.max(0.01, ex.w - 0.08), (dh + 0.32) / Math.max(0.01, ex.h - 0.08), 1);
          fins.forEach(f => { f.position.x = Math.sign(f.position.x || 1) * (newW / 2 + 0.1); f.scale.y = (newH + 0.5) / (ex.h + 0.5); });
          const standTop = dh / 2 + 0.62, standBot = -ex.yc + 0.02, standLen = Math.max(0.5, standTop - standBot);
          const pilX = Math.min(newW / 2 + 0.28, 1.82);
          standPillars.forEach(p2 => { const sx = Math.sign(p2.position.x || 1); p2.position.x = sx * pilX; p2.position.y = (standTop + standBot) / 2; p2.scale.set(1, standLen, 1); });
          standLeds.forEach(l2 => { const sx = Math.sign(l2.position.x || 1); l2.position.x = sx * (pilX - 0.14); l2.position.y = (standTop + standBot) / 2; l2.scale.set(1, standLen * 0.40, 1); });
          standFeet.forEach(f2 => { f2.position.x = Math.sign(f2.position.x || 1) * pilX; });
          if (topLamp) { topLamp.position.y = dh / 2 + 0.26; topLamp.scale.set(newW / Math.max(0.1, ex.w + 0.2), 1, 1); }
          if (mediaBar) {
            const barY = -(dh / 2 + 0.72);
            mediaBar.position.y = barY;
            if (mediaIcons) mediaIcons.position.y = barY;
            mediaHits.forEach(h2 => { h2.position.y = barY; });
          }
          frameH = newH;
        }
        strip.scale.x = dw / ex.w;
        strip.position.y = -(frameH / 2 + 0.028);
        mounts.forEach(m => {
          m.position.x = Math.sign(m.position.x || 1) * Math.max(0.2, Math.min(ex.w / 2 - 0.35, dw * 0.32));
          m.position.y = Math.sign(m.position.y || 1) * Math.max(0.2, Math.min(ex.h / 2 - 0.3, dh * 0.32));
        });
        rods.forEach(r => { r.position.x = Math.sign(r.position.x || 1) * dw * 0.3; });
        ex.fitW = dw; ex.fitH = dh;
        ex.topLocal.set(0, dh / 2 + 0.32, 0);
      };
      fitToImage(256, 256);
      // Прогрессивная загрузка: текстура 1200px грузится только при приближении камеры.
      ex.requestTexture = () => {
        if (ex.texRequested) return;
        ex.texRequested = true;
        const tex = loader.load(ex.imgUrl, t => {
          t.colorSpace = THREE.SRGBColorSpace;
          t.anisotropy = Math.min(16, maxAniso || 8);
          const iw = t.image ? (t.image.naturalWidth || t.image.width || 0) : 0;
          const ih = t.image ? (t.image.naturalHeight || t.image.height || 0) : 0;
          if (iw && ih) fitToImage(iw, ih);
          mat.uniforms.uMap.value = t;
          ex.loaded = true;
        }, undefined, () => { ex.loaded = false; });
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = Math.min(16, maxAniso || 8);
      };
    });
  }

  /* --- AMWAPOSOL: собственная архитектура светлого мира (не перекрашенная тень) --- */

  /* --- среда для отражений: маленькая HDR-сцена (красная панель / свет / золото) --- */
  /* ============ ПРОЦЕДУРНОЕ ИСКАЖЕНИЕ ПРОСТРАНСТВА (замена изометрических фигур) ============
     Локальные поля у каждого экспоната: точечная материя на GPU (curl-поток, domain warp),
     распад диттером при приближении камеры/курсоре/прокрутке и обратная сборка.
     Картины не затрагиваются: деформация живёт только в точечном объёме вокруг них. */
  const DIST_VERT = `
    uniform float uTime, uDissolve, uFlowAmp, uSpread, uAudio, uSize, uPixelRatio;
    uniform vec4 uCenters[24];
    attribute vec4 aSeed;
    varying float vDissolve;
    varying float vDepth;
    varying float vFade;
    vec3 curlish(vec3 p, float t){
      vec3 warp = vec3(
        sin(p.y*0.9 + p.z*0.7 + t*0.31),
        sin(p.z*0.85 + p.x*0.75 - t*0.27),
        sin(p.x*0.8 + p.y*0.65 + t*0.23));
      vec3 q = p + warp*0.6;
      return vec3(
        sin(q.y*1.35 + t*0.62) + sin(q.z*1.12 - t*0.47),
        sin(q.z*1.28 + t*0.55) + sin(q.x*1.18 - t*0.41),
        sin(q.x*1.08 - t*0.51) + sin(q.y*1.42 + t*0.38)) * 0.5;
    }
    void main(){
      float infl = 0.0;
      vec3 nearest = vec3(0.0);
      float nd = 1e9;
      for (int i = 0; i < 24; i++){
        vec4 c = uCenters[i];
        float d = distance(position, c.xyz);
        if (d < nd){ nd = d; nearest = c.xyz; }
        float w = c.w * (1.0 - smoothstep(2.0, 7.5, d));
        infl = max(infl, w);
      }
      float th = aSeed.x * 0.85;
      float local = clamp(uDissolve*0.5 + infl*0.8 + uAudio*0.18, 0.0, 1.0);
      float d = smoothstep(th - 0.10, th + 0.26, local);
      vec3 flow = curlish(position, uTime*(0.7 + aSeed.y*0.6));
      vec3 p = position + flow * (0.05 + d*1.9) * uFlowAmp * uSpread;
      vec3 away = position - nearest;
      p += (away / max(length(away), 0.001)) * d * 0.55 * uSpread;
      p.y += sin(uTime*0.5 + aSeed.z*17.0) * (0.03 + d*0.35);
      p.y = min(p.y, 1.30);
      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      float dist = max(0.1, -mv.z);
      float sizeMul = (0.55 + aSeed.w*1.1) * (1.0 + d*0.85);
      gl_PointSize = clamp(uSize * uPixelRatio * sizeMul / dist, 1.0, 8.0*uPixelRatio);
      vDissolve = d;
      vDepth = dist;
      vFade = smoothstep(0.9, 2.4, dist);
      gl_Position = projectionMatrix * mv;
    }`;
  const DIST_FRAG = `
    uniform vec3 uColor;
    uniform vec3 uFogColor;
    uniform float uFogNear, uFogFar, uAlpha, uTime;
    varying float vDissolve;
    varying float vDepth;
    varying float vFade;
    float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
    void main(){
      vec2 pc = gl_PointCoord - 0.5;
      float a = smoothstep(0.5, 0.14, length(pc));
      if (a < 0.01) discard;
      float n = ign(gl_FragCoord.xy + fract(uTime)*7.0);
      if (n > 1.0 - vDissolve*0.82) discard;
      float fogF = smoothstep(uFogNear, uFogFar, vDepth);
      vec3 col = mix(uColor, uFogColor, fogF*0.85);
      float alpha = a * uAlpha * vFade * (1.0 - vDissolve*0.35) * (1.0 - fogF*0.55);
      gl_FragColor = vec4(col, alpha);
    }`;
  const gauss = () => (srand() + srand() + srand() - 1.5) / 1.5; // ≈ [-1,1], колоколообразно
  function buildDistortion(maxAniso) {
    distCenters = [];
    distVecs = [];
    exhibits.slice(0, 24).forEach(ex => {
      if (!ex.group) return;
      const gp = ex.group.position, iv = ex.inward || { x: 0, y: 0, z: 1 };
      const off = (ex.baseScale || 1) * 0.95;
      const c = { x: gp.x + iv.x * off, y: gp.y + 0.1, z: gp.z + iv.z * off, w: 0 };
      distCenters.push(c);
      const v = new THREE.Vector4();
      v.x = c.x; v.y = c.y; v.z = c.z; v.w = 0;
      distVecs.push(v);
    });
    while (distVecs.length < 24) {
      distCenters.push({ x: 0, y: -60, z: 0, w: 0 });
      const v = new THREE.Vector4();
      v.x = 0; v.y = -60; v.z = 0; v.w = 0;
      distVecs.push(v);
    }
    const isMob = window.innerWidth < 760 || (navigator.userAgent && /Mobi|Android/i.test(navigator.userAgent));
    distTotal = isMob ? 18000 : 52000;
    const posArr = new Float32Array(distTotal * 3);
    const seedArr = new Float32Array(distTotal * 4);
    for (let i = 0; i < distTotal; i++) {
      let x, y, z;
      if (srand() < 0.85 && distCenters.length) {
        // частицы больше не закрывают картины: собираются ПОД экспонатом
        // в низкий изометрический холм-конус на полу (объём + рёбра пирамиды)
        const c = distCenters[Math.floor(srand() * Math.min(24, exhibits.length))];
        const thC = srand() * Math.PI * 2;
        const edgeC = srand() < 0.38;
        const rrC = edgeC ? 0.85 + srand() * 0.35 : Math.pow(srand(), 0.65) * 1.15;
        x = c.x + Math.cos(thC) * rrC * 0.95;
        z = c.z + Math.sin(thC) * rrC * 0.72;
        const peakYC = Math.max(0.10, 0.62 - rrC * 0.38);
        y = edgeC ? 0.1 + peakYC + gauss() * 0.05 : 0.1 + srand() * peakYC;
      } else {
        z = -4 + srand() * 162;
        const sec = sectionAt(z);
        const side = srand() < 0.5 ? -1 : 1;
        x = sec.cx + side * (sec.hw - 1.0 - srand() * 2.2);
        y = 0.25 + srand() * 1.35;
      }
      posArr[i * 3] = x; posArr[i * 3 + 1] = y; posArr[i * 3 + 2] = z;
      seedArr[i * 4] = srand(); seedArr[i * 4 + 1] = srand(); seedArr[i * 4 + 2] = srand(); seedArr[i * 4 + 3] = srand();
    }
    distGeo = new THREE.BufferGeometry();
    distGeo.setAttribute('position', new THREE.Float32BufferAttribute(posArr, 3));
    distGeo.setAttribute('aSeed', new THREE.Float32BufferAttribute(seedArr, 4));
    distColDark = new THREE.Color(0xff5030);
    distColLight = new THREE.Color(0xc9d6ea);
    distMat = new THREE.ShaderMaterial({
      vertexShader: DIST_VERT, fragmentShader: DIST_FRAG,
      uniforms: {
        uTime: { value: 0 }, uDissolve: { value: 0.16 }, uFlowAmp: { value: 1.0 }, uSpread: { value: 1.0 },
        uAudio: { value: 0 }, uSize: { value: 30 }, uPixelRatio: { value: 1 },
        uColor: { value: new THREE.Color(0xff5030) }, uFogColor: { value: new THREE.Color(0x0b0206) },
        uFogNear: { value: 16 }, uFogFar: { value: 95 }, uAlpha: { value: 0.8 },
        uCenters: { value: distVecs },
      },
      transparent: true, depthWrite: false, depthTest: true,
    });
    distObj = new THREE.Points(distGeo, distMat);
    distObj.frustumCulled = false;
    distObj.renderOrder = 4;
    scene.add(distObj);
  }
  function updateDistortion(dt) {
    if (!distMat || !camera) return;
    const un = distMat.uniforms;
    const f = zoneFactor(cam.z);
    const rv = revealFactor();
    if (distColDark && distColLight) un.uColor.value.copy(distColDark).lerp(distColLight, f);
    un.uFlowAmp.value = lerp(1.0, 0.55, f);
    un.uSpread.value = lerp(1.0, 0.7, f);
    un.uAlpha.value = lerp(0.30, 0.14, f) * (0.35 + 0.65 * rv);
    un.uSize.value = lerp(20, 24, f);
    const spd = mode === 'scroll' ? Math.abs(speedS) : (freeVel ? freeVel.length() : 0);
    un.uDissolve.value = clamp(0.16 + audioLevelSm * 0.25 + clamp(spd * 0.03, 0, 0.22), 0, 1) * (0.5 + 0.5 * rv);
    un.uTime.value = elapsed;
    un.uAudio.value = audioLevelSm;
    try { un.uPixelRatio.value = renderer.getPixelRatio(); } catch (e) { /* ignore */ }
    if (scene && scene.fog) {
      un.uFogColor.value.copy(scene.fog.color);
      un.uFogNear.value = scene.fog.near;
      un.uFogFar.value = scene.fog.far;
    }
    const cp = camera.position;
    let ptr = null;
    if (pointer.inside) {
      try {
        _v2.set(pointer.nx, pointer.ny, 0.5).unproject(camera).sub(cp).normalize();
        if (isFinite(_v2.x) && isFinite(_v2.y) && isFinite(_v2.z)) ptr = _v2;
      } catch (e) { ptr = null; }
    }
    distMaxInfl = 0;
    const nC = Math.min(24, distCenters.length);
    for (let i = 0; i < nC; i++) {
      const c = distCenters[i];
      const dx = c.x - cp.x, dy = c.y - cp.y, dz = c.z - cp.z;
      const dCam = Math.hypot(dx, dy, dz);
      let target = clamp(1 - (dCam - 3.2) / 10.5, 0, 1);
      target = target * target * 0.95;
      if (ptr) {
        const t = dx * ptr.x + dy * ptr.y + dz * ptr.z;
        if (t > 0) {
          const px = cp.x + ptr.x * t - c.x, py = cp.y + ptr.y * t - c.y, pz = cp.z + ptr.z * t - c.z;
          const rd2 = px * px + py * py + pz * pz;
          target = Math.max(target, Math.exp(-rd2 / 6));
        }
      }
      if (focused && exhibits[i] === focused) target = Math.min(1, target + 0.35);
      c.w += (target - c.w) * Math.min(1, dt * 2.2);
      const v = distVecs[i];
      v.x = c.x; v.y = c.y; v.z = c.z; v.w = c.w;
      if (c.w > distMaxInfl) distMaxInfl = c.w;
    }
    if (distGeo) {
      const frac = effectiveQuality === 'mobile' ? 0.38 : (effectiveQuality === 'ultra' ? 1.0 : 0.72);
      distGeo.setDrawRange(0, Math.floor(distTotal * frac));
    }
  }

  /* ============ МРАЧНЫЙ ПЕТЕРБУРГ: вторая половина путешествия ============
     Пещера (z < ~62) не тронута. От z≈62 сечение зала морф�ится в городской каньон,
     от z≈80 по сторонам встают доходные дома; экспонаты мира amwaposol живут на билбордах. */
  function buildSkyDome() {
    skyMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uCity: { value: 0 }, uHorizon: { value: new THREE.Color(0x55606e) } },
      vertexShader: 'varying vec3 vDir;\nvoid main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `
        uniform float uTime, uCity;
        uniform vec3 uHorizon;
        varying vec3 vDir;
        float hash(vec2 p){ return fract(sin(dot(p, vec2(131.7, 289.3)))*43758.5453); }
        float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
          return mix(mix(hash(i), hash(i+vec2(1.0,0.0)), f.x), mix(hash(i+vec2(0.0,1.0)), hash(i+vec2(1.0,1.0)), f.x), f.y); }
        void main(){
          float h = clamp(vDir.y, -0.08, 1.0);
          vec3 zen = mix(vec3(0.008, 0.004, 0.008), vec3(0.0015, 0.0025, 0.007), uCity);
          vec3 hor = mix(vec3(0.035, 0.012, 0.02), uHorizon * 0.05, uCity);
          vec3 col = mix(hor, zen, pow(max(h, 0.0), 0.62));
          vec2 cp = vDir.xz / (abs(vDir.y) + 0.28);
          float cl = noise(cp*1.4 + uTime*0.004)*0.6 + noise(cp*3.4 - uTime*0.006)*0.4;
          cl = cl*0.72 + noise(cp*7.5 + uTime*0.010)*0.28;
          col *= mix(1.0, 0.30 + 0.30*cl, uCity * smoothstep(0.02, 0.35, h));
          // атмосферное рассеяние: солнце сквозь облачность (HDR) + ореол горизонта
          vec3 sunDir = normalize(vec3(-0.45, 0.38, 0.35));
          float sunAmt = max(dot(vDir, sunDir), 0.0);
          float cloudDim = 0.55 + 0.45*cl;
          col += vec3(1.15, 0.92, 0.62) * pow(sunAmt, 6.0) * 0.05 * cloudDim * uCity;
          col += vec3(0.9, 0.72, 0.45) * pow(sunAmt, 90.0) * 0.5 * uCity * smoothstep(0.35, 0.9, cl);
          col += vec3(0.10, 0.11, 0.13) * uCity * pow(max(0.0, 1.0-h), 4.0);
          col += vec3(0.05, 0.042, 0.03) * uCity * pow(max(0.0, 1.0-h), 3.0);
          // ночной космос города: звёзды, Млечный Путь, планеты и луна с прорисовкой на высоте
          if (uCity > 0.01 && vDir.y > 0.015) {
            float nightF = uCity * smoothstep(0.015, 0.22, vDir.y);
            vec2 sp = vec2(atan(vDir.z, vDir.x) * 34.0, vDir.y * 52.0);
            vec2 cell = floor(sp);
            float sh = hash(cell);
            float star = smoothstep(0.978, 1.0, sh) * (0.7 + 0.3 * sin(uTime * (1.0 + sh * 3.0) + sh * 40.0));
            vec2 f2 = fract(sp) - 0.5;
            star *= smoothstep(0.42, 0.03, length(f2));
            vec3 starTint = mix(vec3(0.62, 0.76, 1.28), vec3(1.05, 0.94, 0.80), step(0.93, fract(sh * 7.31)));
            col += starTint * star * nightF * 2.1;
            vec3 bandN = normalize(vec3(0.62, 0.25, -0.74));
            float band = exp(-pow(dot(vDir, bandN) * 3.2, 2.0));
            float mw = noise(cp * 2.6 + 7.0) * 0.6 + noise(cp * 6.0 - 3.0) * 0.4;
            col += vec3(0.38, 0.48, 0.66) * band * mw * nightF * 0.28;
            vec2 spm = sp * 3.1 + 7.7;
            float shm = hash(floor(spm));
            float starM = smoothstep(0.985, 1.0, shm) * smoothstep(0.45, 0.05, length(fract(spm) - 0.5));
            col += vec3(0.70, 0.82, 1.20) * starM * nightF * 0.85;
            vec3 pDir = normalize(vec3(0.20, 0.86, 0.45)); // над улицей по ходу к сцене: видна в раскрытом своде
            float pr = 0.040;
            if (distance(vDir, pDir) < pr * 1.6) {
              vec3 tu = normalize(cross(vec3(0.0, 1.0, 0.0), pDir));
              vec3 tv = cross(pDir, tu);
              vec2 lp = vec2(dot(vDir - pDir, tu), dot(vDir - pDir, tv)) / pr;
              float disc = smoothstep(1.0, 0.92, length(lp));
              float shade = clamp(0.62 + lp.x * 0.55, 0.08, 1.25);
              float bands = 0.9 + 0.18 * sin(lp.y * 9.0 + sin(lp.x * 3.0) * 1.5);
              vec3 pcol = vec3(0.72, 0.58, 0.42) * bands * shade;
              float spotP = smoothstep(0.35, 0.1, length(lp - vec2(0.25, -0.2)));
              pcol = mix(pcol, vec3(0.75, 0.35, 0.22), spotP * 0.7);
              col = mix(col, pcol * 0.8, disc * nightF);
            }
            vec3 p2Dir = normalize(vec3(-0.34, 0.84, 0.38));
            float pr2 = 0.028;
            if (distance(vDir, p2Dir) < pr2 * 1.6) {
              vec3 tu2 = normalize(cross(vec3(0.0, 1.0, 0.0), p2Dir));
              vec3 tv2 = cross(p2Dir, tu2);
              vec2 lp2 = vec2(dot(vDir - p2Dir, tu2), dot(vDir - p2Dir, tv2)) / pr2;
              float disc2 = smoothstep(1.0, 0.9, length(lp2));
              float shade2 = clamp(0.55 - lp2.x * 0.6, 0.06, 1.1);
              float terr = noise(lp2 * 3.0 + 11.0) * 0.35;
              vec3 pcol2 = vec3(0.72, 0.38, 0.26) * (shade2 + terr);
              col = mix(col, pcol2 * 0.75, disc2 * nightF);
            }
            vec3 mDir = normalize(vec3(0.02, 0.72, 0.69));
            float mr = 0.028;
            if (distance(vDir, mDir) < mr * 1.8) {
              vec3 tu3 = normalize(cross(vec3(0.0, 1.0, 0.0), mDir));
              vec3 tv3 = cross(mDir, tu3);
              vec2 lp3 = vec2(dot(vDir - mDir, tu3), dot(vDir - mDir, tv3)) / mr;
              float disc3 = smoothstep(1.0, 0.94, length(lp3));
              float shade3 = clamp(0.95 + lp3.x * 0.85, 0.15, 1.2);
              float crat = smoothstep(0.60, 0.78, noise(lp3 * 5.0 + 5.0)) * 0.38 + noise(lp3 * 9.0) * 0.07;
              vec3 mcol = vec3(0.80, 0.83, 0.87) * max(shade3 - crat, 0.05) * 0.55;
              col = mix(col, mcol * 0.9, disc3 * nightF);
              col += vec3(0.5, 0.58, 0.7) * pow(max(dot(vDir, mDir), 0.0), 160.0) * 0.16 * nightF + vec3(0.30, 0.36, 0.48) * pow(max(dot(vDir, mDir), 0.0), 8.0) * 0.035 * nightF;
            }
          }
          gl_FragColor = vec4(col, 1.0);
        }`,
      side: THREE.BackSide, depthWrite: false,
    });
    skyDome = new THREE.Mesh(new THREE.SphereGeometry(240, 28, 14), skyMat);
    skyDome.renderOrder = -10;
    skyDome.frustumCulled = false;
    scene.add(skyDome);
    fogCityCol = new THREE.Color(0x222a35);
  }
  function cityFacadeCanvas(base, tones, brick) {
    const cv = makeCanvas(512, 512);
    const g = cv.getContext('2d');
    g.fillStyle = base; g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 260; i++) {
      g.fillStyle = tones[Math.floor(srand() * tones.length)];
      g.globalAlpha = 0.04 + srand() * 0.10;
      const w = 10 + srand() * 120;
      const h = brick ? 6 + srand() * 14 : 30 + srand() * 220;
      g.fillRect(srand() * 512, srand() * 512, w, h);
    }
    g.globalAlpha = 1;
    if (brick) {
      g.strokeStyle = 'rgba(18,14,12,0.55)'; g.lineWidth = 2;
      const bh = 22, bw = 64;
      for (let y = 0; y <= 512; y += bh) {
        g.beginPath(); g.moveTo(0, y); g.lineTo(512, y); g.stroke();
        const off = (Math.round(y / bh) % 2) * bw / 2;
        for (let x = off; x < 512; x += bw) { g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + bh); g.stroke(); }
      }
    }
    g.strokeStyle = 'rgba(10,8,7,0.5)';
    for (let i = 0; i < 14; i++) {
      g.lineWidth = 0.8 + srand() * 1.4;
      g.beginPath();
      let x = srand() * 512, y = srand() * 512;
      g.moveTo(x, y);
      for (let k = 0; k < 6; k++) { x += (srand() - 0.5) * 60; y += srand() * 50; g.lineTo(x, y); }
      g.stroke();
    }
    for (let i = 0; i < 40; i++) {
      g.fillStyle = 'rgba(12,11,10,' + (0.05 + srand() * 0.12).toFixed(3) + ')';
      g.fillRect(srand() * 512, 0, 2 + srand() * 5, 80 + srand() * 380);
    }
    const grad = g.createLinearGradient(0, 380, 0, 512);
    grad.addColorStop(0, 'rgba(8,7,6,0)'); grad.addColorStop(1, 'rgba(8,7,6,0.55)');
    g.fillStyle = grad; g.fillRect(0, 380, 512, 132);
    return cv;
  }
  /* ============ ФИНАЛ: площадь, толпа, сцена, Исаакиевский собор ============
     Персонаж на сцене — намеренно нейтральный плейсхолдер (силуэт, спина/свет софитов):
     достоверное сходство возможно только по фото пользователя (фронт/профиль/в рост). */
  const _cityTexCache = {};
  const cityTex = (name, srgb, aniso) => {
    const key = name + '|' + (srgb ? 1 : 0);
    if (!_cityTexCache[key]) {
      const t = new THREE.TextureLoader().load('media/city/' + name);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = Math.min(16, aniso || 8);
      _cityTexCache[key] = t;
    }
    return _cityTexCache[key];
  };
  let _microNoiseTex = null;
  function cityNoiseTexture() {
    if (_microNoiseTex) return _microNoiseTex;
    try {
      const small = makeCanvas(48, 48);
      const sg = small.getContext('2d');
      const img = sg.createImageData(48, 48);
      const dd = img.data;
      for (let i = 0; i < dd.length; i += 4) {
        const v = 96 + Math.floor(Math.random() * 104);
        dd[i] = v; dd[i + 1] = v; dd[i + 2] = v; dd[i + 3] = 255;
      }
      if (sg.putImageData) sg.putImageData(img, 0, 0);
      const big = makeCanvas(256, 256);
      const bg = big.getContext('2d');
      bg.imageSmoothingEnabled = true;
      bg.drawImage(small, 0, 0, 256, 256);
      bg.globalAlpha = 0.28;
      bg.drawImage(small, 128, 128, 256, 256);
      bg.globalAlpha = 1;
      _microNoiseTex = canvasTex(big, false, 8);
      _microNoiseTex.wrapS = _microNoiseTex.wrapT = THREE.RepeatWrapping;
    } catch (e) { _microNoiseTex = null; }
    return _microNoiseTex;
  }
  let _faceTexCache = null;
  function cityFaceTextureSet() {
    if (_faceTexCache) return _faceTexCache;
    _faceTexCache = [null, null, null, null];
    try {
      for (let v = 0; v < 4; v++) {
        const cv = makeCanvas(256, 256);
        const g = cv.getContext('2d');
        g.fillStyle = '#d9c6b2'; g.fillRect(0, 0, 256, 256);
        for (let i = 0; i < 2600; i++) {
          g.fillStyle = Math.random() < 0.5 ? 'rgba(120,84,60,' + (0.03 + Math.random() * 0.07).toFixed(3) + ')' : 'rgba(255,240,220,' + (0.03 + Math.random() * 0.07).toFixed(3) + ')';
          g.fillRect(Math.random() * 256, Math.random() * 256, 1.4, 1.4);
        }
        const freck = 260 + v * 160;
        for (let i = 0; i < freck; i++) {
          g.fillStyle = 'rgba(110,70,40,' + (0.05 + Math.random() * 0.10).toFixed(3) + ')';
          g.fillRect(34 + Math.random() * 60, 104 + Math.random() * 44, 1.3, 1.3);
        }
        const eyeDx = 11 + v * 1.5;
        const eyeY = 116 + (v % 2) * 3;
        const browY = eyeY - 11 - (v === 2 ? 2 : 0);
        const mouthY = 148 + (v === 1 ? 2 : 0);
        const mouthW = 15 + (v === 3 ? 4 : 0);
        g.strokeStyle = 'rgba(52,34,24,' + (0.5 + v * 0.06) + ')'; g.lineWidth = 2.4; g.lineCap = 'round';
        [-1, 1].forEach(sg => {
          g.beginPath(); g.moveTo(64 + sg * eyeDx - sg * 7, browY + (v === 1 ? 2 : 0));
          g.quadraticCurveTo(64 + sg * eyeDx, browY - 3, 64 + sg * eyeDx + sg * 7, browY + (v === 0 ? 2 : 1)); g.stroke();
        });
        [-1, 1].forEach(sg => {
          const exx = 64 + sg * eyeDx;
          g.fillStyle = 'rgba(238,230,216,0.95)';
          g.beginPath(); g.ellipse(exx, eyeY, 4.6, 2.9, 0, 0, 6.283); g.fill();
          g.fillStyle = 'rgba(38,26,18,0.95)';
          g.beginPath(); g.arc(exx, eyeY, 2.3, 0, 6.283); g.fill();
          g.fillStyle = 'rgba(255,255,255,0.9)';
          g.beginPath(); g.arc(exx + 0.8, eyeY - 0.8, 0.8, 0, 6.283); g.fill();
          g.strokeStyle = 'rgba(40,26,18,0.75)'; g.lineWidth = 1.3;
          g.beginPath(); g.arc(exx, eyeY + 0.4, 4.8, Math.PI * 1.08, Math.PI * 1.92); g.stroke();
        });
        g.strokeStyle = 'rgba(130,92,64,0.45)'; g.lineWidth = 1.6;
        g.beginPath(); g.moveTo(64, eyeY + 6); g.lineTo(62.5, eyeY + 17); g.stroke();
        g.fillStyle = 'rgba(84,54,36,0.55)';
        g.beginPath(); g.ellipse(60.5, eyeY + 19, 1.7, 1.1, 0, 0, 6.283); g.fill();
        g.beginPath(); g.ellipse(67.5, eyeY + 19, 1.7, 1.1, 0, 0, 6.283); g.fill();
        g.strokeStyle = v === 3 ? 'rgba(150,84,72,0.75)' : 'rgba(126,72,60,0.70)'; g.lineWidth = 2.2;
        g.beginPath(); g.moveTo(64 - mouthW / 2, mouthY);
        if (v === 1) g.quadraticCurveTo(64, mouthY + 3.5, 64 + mouthW / 2, mouthY);
        else if (v === 2) { g.lineTo(64, mouthY + 1.5); g.lineTo(64 + mouthW / 2, mouthY); }
        else g.quadraticCurveTo(64, mouthY + 2, 64 + mouthW / 2, mouthY);
        g.stroke();
        if (v === 1 || v === 3) {
          for (let i = 0; i < 500; i++) {
            const aa = Math.random() * Math.PI, rr2 = 18 + Math.random() * 22;
            const bx = 64 + Math.cos(aa) * rr2 * 0.8, by = 156 + Math.sin(aa) * rr2 * 0.55;
            if (by > 150 && by < 196 && bx > 40 && bx < 88) {
              g.fillStyle = 'rgba(50,36,28,' + (0.05 + Math.random() * 0.09).toFixed(3) + ')';
              g.fillRect(bx, by, 1.3, 1.3);
            }
          }
        }
        const eg = g.createLinearGradient(0, 0, 256, 0);
        eg.addColorStop(0, 'rgba(60,40,26,0.20)'); eg.addColorStop(0.35, 'rgba(60,40,26,0)');
        eg.addColorStop(0.65, 'rgba(60,40,26,0)'); eg.addColorStop(1, 'rgba(60,40,26,0.20)');
        g.fillStyle = eg; g.fillRect(0, 0, 256, 256);
        _faceTexCache[v] = canvasTex(cv, true, 4);
      }
    } catch (e) { /* fallback: плоская кожа */ }
    return _faceTexCache;
  }
  let _fabricTex = null;
  function cityFabricTexture() {
    if (_fabricTex) return _fabricTex;
    try {
      const cv = makeCanvas(256, 256);
      const g = cv.getContext('2d');
      g.fillStyle = '#c9c9c9'; g.fillRect(0, 0, 256, 256);
      for (let y = 0; y < 256; y += 3) { g.fillStyle = (y / 3) % 2 ? 'rgba(255,255,255,0.20)' : 'rgba(70,70,70,0.16)'; g.fillRect(0, y, 256, 1); }
      for (let x = 0; x < 256; x += 3) { g.fillStyle = (x / 3) % 2 ? 'rgba(255,255,255,0.14)' : 'rgba(70,70,70,0.12)'; g.fillRect(x, 0, 1, 256); }
      for (let i = 0; i < 4000; i++) { g.fillStyle = 'rgba(90,90,90,' + (Math.random() * 0.12).toFixed(3) + ')'; g.fillRect(Math.random() * 256, Math.random() * 256, 1.4, 1.4); }
      _fabricTex = canvasTex(cv, false, 4);
      _fabricTex.wrapS = _fabricTex.wrapT = THREE.RepeatWrapping;
    } catch (e) { _fabricTex = null; }
    return _fabricTex;
  }
  function scaleBoxUV(geo, depth, hgt, len, tile) {
    const uv = geo.attributes.uv;
    if (!uv || !uv.setXY) return;
    const blocks = [
      [len / tile, hgt / tile], [len / tile, hgt / tile], [len / tile, depth / tile],
      [len / tile, depth / tile], [len / tile, hgt / tile], [depth / tile, hgt / tile],
    ];
    for (let b = 0; b < 6; b++) {
      for (let i = 0; i < 4; i++) {
        const k = b * 4 + i;
        uv.setXY(k, uv.getX(k) * blocks[b][0], uv.getY(k) * blocks[b][1]);
      }
    }
    uv.needsUpdate = true;
  }
  function mergeParts(parts) {
    const pos = [], nor = [], uvs = [], idx = [], kinds = []; // патч46: aKind частей
    let off = 0;
    const v = new THREE.Vector3(), n = new THREE.Vector3();
    const e = new THREE.Euler();
    const q = new THREE.Quaternion();
    parts.forEach(p => {
      const g = p.geo;
      e.set(p.rx || 0, p.ry || 0, p.rz || 0);
      q.setFromEuler(e);
      const pa = g.attributes.position, na = g.attributes.normal, ua = g.attributes.uv;
      const sx = p.sx || 1, sy = p.sy || 1, sz = p.sz || 1;
      for (let i = 0; i < pa.count; i++) {
        v.fromBufferAttribute(pa, i);
        v.x *= sx; v.y *= sy; v.z *= sz;
        v.applyQuaternion(q);
        pos.push(v.x + (p.x || 0), v.y + (p.y || 0), v.z + (p.z || 0));
        kinds.push(p.kind || 0); // патч46
        n.fromBufferAttribute(na, i).applyQuaternion(q).normalize();
        nor.push(n.x, n.y, n.z);
        uvs.push(ua ? ua.getX(i) : 0, ua ? ua.getY(i) : 0);
      }
      if (g.index) { const ia = g.index.array; for (let i = 0; i < ia.length; i++) idx.push(ia[i] + off); }
      else for (let i = 0; i < pa.count; i++) idx.push(i + off);
      off += pa.count;
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setAttribute('aKind', new THREE.Float32BufferAttribute(kinds, 1)); // патч46: кости/череп
    geo.setIndex(idx);
    return geo;
  }
  function mergePartsC(parts) {
    const geo = mergeParts(parts);
    const cols = [];
    parts.forEach(p => {
      const c = p.col || [1, 1, 1];
      const n = p.geo.attributes.position.count;
      for (let i = 0; i < n; i++) cols.push(c[0], c[1], c[2]);
    });
    geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    return geo;
  }
  // === PATCH122 HERO BUILDER START ===
// ===== ПАТЧ122 v7: REFERENCE HERO SKELETON — smooth procedural anatomy (без внешних GLB) =====
// Высокий деталёный эталон 1.80м: LatheGeometry длинные кости с эпифизами, TubeGeometry
// рёбра по CatmullRomCurve3, ExtrudeGeometry таз/лопатки, скульптированный череп 32x24,
// smooth normals (индексный merge, flatShading:false). Локально: origin=земля, +Z лицо.
// Анатомически ПРАВАЯ рука (-X) поднята, ЛЕВАЯ (+X) опущена и держит баннер за верхний край.
function buildHeroSkeleton122(hp) {
  hp = hp || {};
  const mkCanvas = hp.makeCanvas || (typeof makeCanvas === 'function' ? makeCanvas : null);
  const mkTex = hp.canvasTex || (typeof canvasTex === 'function' ? canvasTex : null);
  const SEED122 = 0.371122;
  const POS = [], NOR = [], COL = [], SED = [], ARM = [], IDX = [], UV = []; // v6: UV-проекция под PBR (до merge)
  const uvScale122 = 0.9; // v6: тайлинг трипланара~ (UV*uvScale + world-derived смещение ниже)
  function heroUV122(x, y, z, u, v) {
    // v7 Phase5: UV-острова. Череп (y>1.53) -> остров [0.03..0.47]x[0.02..0.48] (там sutures в картах);
    // остальное -> правая зона [0.52..0.98]x[0.02..0.98] с frac-обёрткой (без швов на стыках примитивов).
    const uu = isFinite(u) ? u : 0, vv = isFinite(v) ? v : 0;
    if (y > 1.53) return [0.03 + 0.44 * Math.abs(uu), 0.02 + 0.46 * Math.abs(vv)];
    const fr = t => t - Math.floor(t);
    return [0.52 + 0.46 * fr(uu * uvScale122 + (x * 1.7 + z * 2.3) * 0.35), 0.02 + 0.96 * fr(vv * uvScale122 + (y * 3.1 + x * 1.3) * 0.55)];
  }
  const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
  const clamp122 = (v, a, b) => Math.max(a, Math.min(b, v));
  const HEAD_YAW122 = 0.42; // голова вполоборота к поднятой (правой) руке
  const HEAD_PITCH122 = -0.17; // ~10° лицо вверх к сцене
  // ===== PHASE 1 (v7): центральная анатомическая конфигурация — единый источник точек/размеров =====
  const SY7 = 1.0; // геометрия строится сразу на 1.800 (group scale = 1)
  const ANAT122 = {
    height: 1.800,
    skull: { top: 1.800, base: 1.575, h: 0.225, w: 0.155, d: 0.185, vaultH: 0.145, faceH: 0.080, zygW: 0.125, mandW: 0.105, mandH: 0.060, orbitW: 0.038, orbitH: 0.045, orbitD: 0.025 },
    neck: { start: 1.575, end: 1.470, len: 0.105 },
    spine: { thoracicStart: 1.470, thoracicEnd: 1.200, lumbarStart: 1.200, lumbarEnd: 1.040, lenLumbar: 0.160, sacrumTop: 1.095 },
    sternum: { top: 1.462, bottom: 1.207, len: 0.255 },
    shoulderY: 1.505, shoulderHalf: 0.2275,
    pelvis: { centerY: 0.992, w: 0.305, h: 0.205, d: 0.145 },
    legs: { hipY: 0.965, kneeY: 0.560, ankleY: 0.098, hipX: 0.0925, kneeX: 0.175, ankleX: 0.245 },
    armsR: { sh: [-0.205, 1.518, 0.005], el: [-0.372, 1.758, 0.035], wr: [-0.430, 2.000, 0.085] },
    armsL: { sh: [0.205, 1.518, 0.005], el: [0.290, 1.272, 0.050] },
    ribFull: { hi: 0.020, thick: 0.012 },
    footLen: 0.255
  };
  const LM122 = { // анатомические ориентиры (мировые, локальные)
    skullTop: V3(0, ANAT122.skull.top, -0.004), skullBase: V3(0, ANAT122.skull.base, -0.004),
    cervicalStart: V3(0, ANAT122.neck.start, -0.020), cervicalEnd: V3(0, ANAT122.neck.end, -0.030),
    thoracicStart: V3(0, ANAT122.spine.thoracicStart, -0.040), thoracicEnd: V3(0, ANAT122.spine.thoracicEnd, -0.052),
    lumbarStart: V3(0, ANAT122.spine.lumbarStart, -0.052), lumbarEnd: V3(0, ANAT122.spine.lumbarEnd, -0.042),
    sternumTop: V3(0, ANAT122.sternum.top, 0.118), sternumBottom: V3(0, ANAT122.sternum.bottom, 0.104),
    clavicleLeft: V3(0.195, 1.507, 0.072), clavicleRight: V3(-0.195, 1.507, 0.072),
    shoulderLeft: V3(0.205, 1.518, 0.005), shoulderRight: V3(-0.205, 1.518, 0.005),
    elbowLeft: V3(0.290, 1.272, 0.050), elbowRight: V3(-0.372, 1.758, 0.035),
    wristRight: V3(-0.430, 2.000, 0.085),
    pelvisCenter: V3(0, ANAT122.pelvis.centerY, -0.010),
    hipLeft: V3(0.0925, 0.965, 0.000), hipRight: V3(-0.0925, 0.965, 0.000),
    kneeLeft: V3(0.175, 0.560, 0.020), kneeRight: V3(-0.175, 0.560, 0.020),
    ankleLeft: V3(0.245, 0.098, 0.010), ankleRight: V3(-0.245, 0.098, 0.010),
    footLeft: V3(0.245, 0.0, 0.120), footRight: V3(-0.245, 0.0, 0.120)
  };
  LM122.wristLeft = null; // заполняется из sign-геометрии ниже (тот же signQ-фрейм)
  function pushVertArr(x, y, z, nx, ny, nz, ao, armR, u, v) {
    POS.push(x, y, z); NOR.push(nx, ny, nz); COL.push(ao, ao, ao); SED.push(SEED122); ARM.push(armR || 0);
    const uv2 = heroUV122(x, y, z, u, v); UV.push(uv2[0], uv2[1]);
    return POS.length / 3 - 1;
  }
  function addGeo(geo, matrix, ao, armR) { // v7 Phase6: валидация контракта атрибутов перед merge
    let g = geo;
    if (matrix) g.applyMatrix4(matrix);
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.position || !g.attributes.normal) { console.warn('hero122: пропуск геометрии без position/normal'); return g; }
    if (!g.attributes.uv) console.warn('hero122: геометрия без UV — PBR-деталь будет грубой');
    { const pa0 = g.attributes.position; for (let vi = 0; vi < pa0.count; vi++) { if (!isFinite(pa0.getX(vi)) || !isFinite(pa0.getY(vi)) || !isFinite(pa0.getZ(vi))) { console.warn('hero122: пропуск геометрии с NaN'); return g; } } }
    const pa = g.attributes.position, na = g.attributes.normal, ua = g.attributes.uv;
    const off = POS.length / 3;
    for (let i = 0; i < pa.count; i++) pushVertArr(pa.getX(i), pa.getY(i), pa.getZ(i), na.getX(i), na.getY(i), na.getZ(i), ao, armR, ua ? ua.getX(i) : 0, ua ? ua.getY(i) : 0); // v6: UV под карты
    if (g.index) { const ia = g.index.array; for (let i = 0; i < ia.length; i++) IDX.push(ia[i] + off); }
    else for (let i = 0; i < pa.count; i++) IDX.push(i + off);
    return g;
  }
  function matTRS(p, eul, s) {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(eul[0] || 0, eul[1] || 0, eul[2] || 0));
    return new THREE.Matrix4().compose(p, q, s || V3(1, 1, 1));
  }
  const hyr = (x, y, z) => { // yaw вокруг шейной оси + pitch вокруг (0,1.60,-0.01)
    const c = Math.cos(HEAD_YAW122), sn = Math.sin(HEAD_YAW122);
    const nx = x * c + (z + 0.004) * sn, nz0 = -x * sn + (z + 0.004) * c - 0.004;
    const cp = Math.cos(HEAD_PITCH122), sp = Math.sin(HEAD_PITCH122);
    const dy = y - 1.575, dz = nz0 + 0.010;
    return V3(nx, 1.575 + dy * cp - dz * sp, -0.010 + dy * sp + dz * cp); // v7.1 шейный пивот 1.575
  };
  function headXformGeo(g) { // та же трансформация, что hyr, для готовой геометрии в head-local координатах
    g.translate(0, 0, 0.004); g.rotateY(HEAD_YAW122); g.translate(0, 0, -0.004);
    g.translate(0, -1.575, 0.010); g.rotateX(HEAD_PITCH122); g.translate(0, 1.575, -0.010); // v7.1
    return g;
  }
  function jawOpenPoint(p) { // челюсть открыта на ~10° вокруг оси суставов (y=1.615, z=-0.005)
    const th = 0.18, c = Math.cos(th), sn = Math.sin(th); // v5: ~10°
    const dy = p.y - 1.615, dz = p.z + 0.005;
    return V3(p.x, 1.615 + dy * c - dz * sn, -0.005 + dy * sn + dz * c);
  }
  function jawOpenGeo(g) {
    g.translate(0, -1.615, 0.005); g.rotateX(0.18); g.translate(0, 1.615, -0.005); // v5: ~10°
    return g;
  }
  // длинная кость: профиль LatheGeometry с вздутыми эпифизами на концах и узким диафизом
  function addLatheBone(a, b, rMid, rA, rB, radial, ao, armR) {
    const len = a.distanceTo(b);
    const prof = [[0.0001, 0], [rA * 0.72, 0], [rA, len * 0.045], [rMid * 1.18, len * 0.16], [rMid, len * 0.5], [rMid * 1.18, len * 0.84], [rB, len * 0.955], [rB * 0.72, len], [0.0001, len]]
      .map(p => new THREE.Vector2(p[0], p[1]));
    const geo = new THREE.LatheGeometry(prof, radial || 12);
    geo.translate(0, -len / 2, 0);
    const dir = b.clone().sub(a).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(V3(0, 1, 0), dir);
    const mid = a.clone().add(b).multiplyScalar(0.5);
    addGeo(geo, new THREE.Matrix4().compose(mid, q, V3(1, 1, 1)), ao, armR);
  }
  function addJointSphere(p, r, ao, armR) {
    addGeo(new THREE.SphereGeometry(r, 12, 10), matTRS(p, [0, 0, 0], V3(1, 1, 1)), ao, armR);
  }
  function addScaledSphere(p, eul, s, wSeg, hSeg, ao, armR) {
    addGeo(new THREE.SphereGeometry(1, wSeg || 14, hSeg || 10), matTRS(p, eul || [0, 0, 0], s), ao, armR);
  }
  function addTube(points, radius, tubular, radial, ao, armR) {
    const curve = new THREE.CatmullRomCurve3(points);
    addGeo(new THREE.TubeGeometry(curve, tubular || 20, radius, radial || 8, false), null, ao, armR);
  }
  // v6: эллиптическое сечение для рёбер (широкое вертикально, тонкое вглубь) — кастомный tube.
  function addEllipticalTube(points, ry, rz, tubular, radial, ao, armR) {
    const curve = new THREE.CatmullRomCurve3(points);
    const frames = curve.computeFrenetFrames(tubular || 24, false);
    const posA = [], norA = [], uvA = [], idxA = [];
    const P = new THREE.Vector3(), N = new THREE.Vector3(), B = new THREE.Vector3(), nrm = new THREE.Vector3(), vtx = new THREE.Vector3();
    const tub = tubular || 24, rad = radial || 10;
    for (let i = 0; i <= tub; i++) {
      curve.getPointAt(i / tub, P);
      N.copy(frames.normals[Math.min(i, tub)]); B.copy(frames.binormals[Math.min(i, tub)]);
      for (let j = 0; j <= rad; j++) {
        const a = j / rad * Math.PI * 2;
        const cy = Math.cos(a), sz = Math.sin(a);
        // локальные оси: N ~ вертикаль сечения, B ~ толщина; эллипс ry (высота) x rz (глубина).
        nrm.set(0,0,0).addScaledVector(N, cy / Math.max(ry, 1e-5)).addScaledVector(B, sz / Math.max(rz, 1e-5)).normalize();
        vtx.copy(P).addScaledVector(N, cy * ry).addScaledVector(B, sz * rz);
        posA.push(vtx.x, vtx.y, vtx.z); norA.push(nrm.x, nrm.y, nrm.z); uvA.push(i / tub, j / rad);
      }
    }
    for (let i = 0; i < tub; i++) for (let j = 0; j < rad; j++) {
      const a = (rad + 1) * i + j, b = (rad + 1) * (i + 1) + j, c = b + 1, d = a + 1;
      idxA.push(a, d, b, b, d, c); // v6.3: winding под фазу (cos,sin) — иначе нормали внутрь и пересвет
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(posA, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(norA, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvA, 2));
    g.setIndex(idxA);
    addGeo(g, null, ao, armR);
  }
  // v6: двухдольковый мыщелок сустава (knobby epiphysis) — две сферы side-by-side + центральный вал.
  function addCondylePair(center, axisX, axisY, axisZ, r, gap, ao, armR) {
    const ax = V3(axisX, axisY, axisZ).normalize();
    const p1 = center.clone().add(ax.clone().multiplyScalar(-gap * 0.5));
    const p2 = center.clone().add(ax.clone().multiplyScalar(gap * 0.5));
    addScaledSphere(p1, [0,0,0], V3(r, r * 0.92, r * 0.95), 14, 10, ao, armR);
    addScaledSphere(p2, [0,0,0], V3(r, r * 0.92, r * 0.95), 14, 10, ao, armR);
    addScaledSphere(center, [0,0,0], V3(r * 1.05, r * 0.80, r * 0.85), 12, 10, Math.max(0.2, ao - 0.06), armR);
  }

  // ===== PHASE 2-4 (v7): реконструированная анатомия от LM122/ANAT122 =====
  function radiusAt122(prof, t) {
    if (t <= prof[0][0]) return prof[0].slice(1);
    for (let i = 1; i < prof.length; i++) {
      if (t <= prof[i][0]) {
        const t0 = prof[i - 1][0], t1 = prof[i][0], f = t1 > t0 ? (t - t0) / (t1 - t0) : 0;
        return [prof[i - 1][1] + (prof[i][1] - prof[i - 1][1]) * f, prof[i - 1][2] + (prof[i][2] - prof[i - 1][2]) * f];
      }
    }
    return prof[prof.length - 1].slice(1);
  }
  // swept-кость: CatmullRom центрлайн + эллиптический профиль по t, торцы закрыты веерами
  function addSweptProfile(points, prof, tubular, radial, ao, armR) {
    const curve = new THREE.CatmullRomCurve3(points);
    const tub = tubular || 18, rad = radial || 12;
    const frames = curve.computeFrenetFrames(tub, false);
    const posA = [], norA = [], uvA = [], idxA = [];
    const P = new THREE.Vector3(), N = new THREE.Vector3(), B = new THREE.Vector3(), T = new THREE.Vector3(), nrm = new THREE.Vector3(), vtx = new THREE.Vector3();
    for (let i = 0; i <= tub; i++) {
      const t = i / tub;
      curve.getPointAt(t, P); curve.getTangentAt(t, T);
      N.copy(frames.normals[Math.min(i, tub)]); B.copy(frames.binormals[Math.min(i, tub)]);
      const rr = radiusAt122(prof, t), ry = Math.max(rr[0], 1e-4), rz = Math.max(rr[1], 1e-4);
      for (let j = 0; j <= rad; j++) {
        const a = j / rad * Math.PI * 2, cy = Math.cos(a), sz = Math.sin(a);
        nrm.set(0, 0, 0).addScaledVector(N, cy / ry).addScaledVector(B, sz / rz).normalize();
        vtx.copy(P).addScaledVector(N, cy * ry).addScaledVector(B, sz * rz);
        posA.push(vtx.x, vtx.y, vtx.z); norA.push(nrm.x, nrm.y, nrm.z); uvA.push(t, j / rad);
      }
    }
    for (let i = 0; i < tub; i++) for (let j = 0; j < rad; j++) {
      const a = (rad + 1) * i + j, b = (rad + 1) * (i + 1) + j, c = b + 1, d = a + 1;
      idxA.push(a, d, b, b, d, c);
    }
    const capStart = posA.length / 3;
    curve.getPointAt(0, P); curve.getTangentAt(0, T);
    posA.push(P.x, P.y, P.z); norA.push(-T.x, -T.y, -T.z); uvA.push(0, 0.5);
    for (let j = 0; j < rad; j++) idxA.push(capStart, j + 1, j);
    const capEnd = posA.length / 3, ringEnd = tub * (rad + 1);
    curve.getPointAt(1, P); curve.getTangentAt(1, T);
    posA.push(P.x, P.y, P.z); norA.push(T.x, T.y, T.z); uvA.push(1, 0.5);
    for (let j = 0; j < rad; j++) idxA.push(capEnd, ringEnd + j, ringEnd + j + 1);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(posA, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(norA, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvA, 2));
    g.setIndex(idxA);
    addGeo(g, null, ao, armR);
  }
  function addSweptBone(a, mid, b, rA, rMid, rB, ao, armR) {
    const pts = mid ? [a, mid, b] : [a, a.clone().add(b).multiplyScalar(0.5), b];
    addSweptProfile(pts, [[0, rA, rA * 0.92], [0.18, rMid * 1.14, rMid * 1.05], [0.5, rMid, rMid * 0.92], [0.82, rMid * 1.14, rMid * 1.05], [1, rB, rB * 0.92]], 18, 12, ao, armR);
  }
  function addVertebra(y, z, r, h, procLen, ao) {
    addGeo(new THREE.CylinderGeometry(r, r * 1.05, h, 16), matTRS(V3(0, y, z), [0, 0, 0], V3(1.18, 1, 0.88)), ao, 0);
    addGeo(new THREE.BoxGeometry(r * 1.5, h * 0.8, r * 0.9), matTRS(V3(0, y, z - r * 0.95), [0, 0, 0], V3(1, 1, 1)), Math.max(0.3, ao - 0.12), 0);
    addGeo(new THREE.ConeGeometry(r * 0.34, procLen, 8), matTRS(V3(0, y - procLen * 0.18, z - r * 0.95 - procLen * 0.42), [2.25, 0, 0], V3(1, 1, 1)), Math.max(0.3, ao - 0.1), 0);
    [-1, 1].forEach(s => addGeo(new THREE.ConeGeometry(r * 0.22, r * 1.5, 7), matTRS(V3(s * r * 1.35, y, z - r * 0.75), [0, 0, -s * 1.85], V3(1, 1, 1)), Math.max(0.3, ao - 0.14), 0));
  }

  // ---------- ЧЕРЕП v7: параметрический свод+лицо 0.225x0.155x0.185, орбиты, скулы, челюсть, зубы ----------
  {
    const cyC = (ANAT122.skull.top + ANAT122.skull.base) / 2, czC = -0.004;
    const RX = ANAT122.skull.w / 2, RY = ANAT122.skull.h / 2, RZ = ANAT122.skull.d / 2;
    const POL = 30, RAD = 40;
    const posA = [], uvA = [], idxA = [];
    const vv = new THREE.Vector3();
    const gss = (cx, cy, cz, r) => { const dx = vv.x - cx, dy = vv.y - cy, dz = vv.z - cz; return Math.exp(-(dx * dx + dy * dy + dz * dz) / (r * r)); };
    for (let i = 0; i <= POL; i++) {
      const phi = i / POL * Math.PI;
      for (let j = 0; j <= RAD; j++) {
        const th = j / RAD * Math.PI * 2;
        vv.set(Math.sin(phi) * Math.cos(th), Math.cos(phi), Math.sin(phi) * Math.sin(th));
        let push = 0;
        push += 0.10 * (gss(0.40, 0.14, 0.82, 0.38) + gss(-0.40, 0.14, 0.82, 0.38)); // v7.1 бровь над орбитами 1.674
        push -= 0.34 * (gss(0.42, -0.10, 0.92, 0.26) + gss(-0.42, -0.10, 0.92, 0.26)); // v7.1 глазницы на 1.674
        push -= 0.10 * (gss(0.96, 0.30, -0.05, 0.40) + gss(-0.96, 0.30, -0.05, 0.40));
        push += 0.12 * (gss(0.74, -0.22, 0.62, 0.30) + gss(-0.74, -0.22, 0.62, 0.30)); // v7.1 скулы 1.66
        push += 0.07 * gss(0, 0.08, 0.99, 0.20);
        push -= 0.26 * gss(0, -0.52, 0.92, 0.15); // v7.1 нос 1.624
        push -= 0.10 * (gss(0.05, -0.58, 0.90, 0.11) + gss(-0.05, -0.58, 0.90, 0.11)); // v7.1
        vv.multiplyScalar(1 + push);
        let px = vv.x * RX, py = vv.y * RY * 0.92 + cyC, pz = vv.z * RZ + czC; // v7.2 чуть ниже свод (top ~1.79)
        const fy = clamp122((cyC - py) / RY, 0, 1);
        if (py < cyC) px *= (1 - 0.32 * fy * fy);
        if (pz > czC && py < cyC) pz += 0.007 * fy;
        if (pz < czC && py < cyC - 0.05) py *= 1.0;
        posA.push(px, py, pz); uvA.push(j / RAD, 1 - i / POL);
      }
    }
    const W = RAD + 1;
    for (let i = 0; i < POL; i++) for (let j = 0; j < RAD; j++) {
      const a = i * W + j, b = a + 1, c = a + W, d = c + 1;
      idxA.push(a, b, c, b, d, c);
    }
    const hg = new THREE.BufferGeometry();
    hg.setAttribute('position', new THREE.Float32BufferAttribute(posA, 3));
    hg.setAttribute('uv', new THREE.Float32BufferAttribute(uvA, 2));
    hg.setIndex(idxA);
    hg.computeVertexNormals();
    headXformGeo(hg);
    addGeo(hg, null, 1.0, 0);
  }
  // орбиты: тёмная внутренняя геометрия (окна 0.038x0.045, глубина за стенкой черепа)
  [-1, 1].forEach(s => {
    addScaledSphere(hyr(s * 0.032, 1.674, 0.070), [HEAD_PITCH122, HEAD_YAW122, 0], V3(0.019, 0.0225, 0.0125), 16, 12, 0.04, 0);
  });
  addScaledSphere(hyr(0, 1.624, 0.080), [HEAD_PITCH122, HEAD_YAW122, 0], V3(0.011, 0.016, 0.009), 12, 10, 0.04, 0);
  addScaledSphere(hyr(0, 1.606, 0.048), [HEAD_PITCH122, HEAD_YAW122, 0], V3(0.042, 0.022, 0.032), 14, 10, 0.92, 0); // v7.2 maxilla компактнее
  [-1, 1].forEach(s => {
    addTube([hyr(s * 0.056, 1.662, 0.040), hyr(s * 0.064, 1.658, -0.004), hyr(s * 0.056, 1.654, -0.034)], 0.006, 12, 7, 0.88, 0);
  });
  // зубы: разнокалиберные блоки по дуге (детерминированная вариация)
  for (let i = 0; i < 12; i++) {
    const fx = (i - 5.5) / 5.5;
    const tw = 0.0082 + ((i * 37) % 5) * 0.0007, th2 = 0.017 + ((i * 53) % 5) * 0.0016;
    const tg = new THREE.BoxGeometry(tw, th2, 0.009);
    tg.rotateY(-fx * 0.42); tg.translate(fx * 0.038, 1.606 - Math.abs(fx) * 0.006, 0.066 - Math.abs(fx) * 0.013);
    headXformGeo(tg);
    addGeo(tg, null, 1.0, 0);
  }
  {
    const raw = [V3(-0.052, 1.618, -0.005), V3(-0.058, 1.594, 0.026), V3(-0.044, 1.578, 0.062), V3(0, 1.576, 0.074), V3(0.044, 1.578, 0.062), V3(0.058, 1.594, 0.026), V3(0.052, 1.618, -0.005)];
    const pts = raw.map(p => { const j = jawOpenPoint(p); return hyr(j.x, j.y, j.z); });
    addTube(pts, 0.0115, 24, 8, 0.90, 0); // v7.2 тело челюсти массивнее
    [-1, 1].forEach(s => {
      const jp = jawOpenPoint(V3(s * 0.052, 1.616, -0.002));
      addScaledSphere(hyr(jp.x, jp.y, jp.z), [HEAD_PITCH122, HEAD_YAW122, 0], V3(0.015, 0.021, 0.017), 12, 10, 0.88, 0);
    });
    for (let i = 0; i < 12; i++) {
      const fx = (i - 5.5) / 5.5;
      const tw = 0.0078 + ((i * 29) % 5) * 0.0006, th2 = 0.014 + ((i * 41) % 5) * 0.0013;
      const tg = new THREE.BoxGeometry(tw, th2, 0.0085);
      tg.rotateY(-fx * 0.42); tg.translate(fx * 0.036, 1.590 - Math.abs(fx) * 0.005, 0.062 - Math.abs(fx) * 0.011);
      jawOpenGeo(tg); headXformGeo(tg);
      addGeo(tg, null, 0.98, 0);
    }
  }

  // ---------- ПОЗВОНОЧНИК v7: 7 cervical + 12 thoracic + 5 lumbar ----------
  {
    for (let i = 0; i < 7; i++) addVertebra(1.4625 - i * 0.015, -0.026 - i * 0.0008, 0.0125, 0.010, 0.020, i % 2 ? 0.62 : 0.88);
    for (let i = 0; i < 12; i++) {
      const t = i / 11, r = 0.015 + t * 0.004;
      addVertebra(1.45875 - i * 0.0225, -0.032 - 0.018 * Math.sin(Math.PI * (0.15 + t * 0.7)), r, 0.016, 0.030, i % 2 ? 0.62 : 0.90);
    }
    for (let i = 0; i < 5; i++) {
      const t = i / 4, r = 0.020 + t * 0.005;
      addVertebra(1.184 - i * 0.032, -0.050 + t * 0.008, r, 0.024, 0.026, i % 2 ? 0.64 : 0.92);
    }
  }
  // ---------- РЁБРА v7: 12 пар, индивидуальные дуги, сечение FULL 0.018-0.022 x 0.010-0.014 ----------
  {
    const halfW = [0.118, 0.126, 0.150, 0.160, 0.165, 0.158, 0.149, 0.140, 0.124, 0.113, 0.091, 0.079];
    const secH = [0.016, 0.017, 0.020, 0.021, 0.022, 0.021, 0.020, 0.020, 0.018, 0.017, 0.016, 0.015];
    const secT = [0.010, 0.011, 0.013, 0.014, 0.014, 0.013, 0.013, 0.012, 0.012, 0.011, 0.010, 0.010];
    for (let i = 0; i < 12; i++) {
      const yv = 1.469 - (i + 0.5) * 0.0225;
      const w = halfW[i], d = Math.min(w * 0.68, 0.1175);
      const drop = 0.052 + i * 0.0045, dropF = 0.088 + i * 0.006;
      [-1, 1].forEach(s => {
        const pts = [
          V3(s * 0.034, yv, -0.052),
          V3(s * w * 0.68, yv - drop * 0.35, -d * 0.72),
          V3(s * w, yv - drop, -d * 0.08),
          V3(s * w * 0.62, yv - dropF, d * 0.86)
        ];
        if (i < 7) pts.push(V3(s * 0.030, LM122.sternumTop.y - 0.02 - i * 0.030, 0.126)); // v7.1 к передней грудине
        else if (i < 10) pts.push(V3(s * w * 0.70, yv - dropF - 0.018, d * 0.72));
        else pts.push(V3(s * w * 0.78, yv - dropF - 0.006, d * 0.42));
        addEllipticalTube(pts, secH[i] * 0.68, secT[i] * 0.62, 26, 10, 0.74, 0); // v7.1 полуоси: FULL ~0.020-0.030 виз. масса (спека 1.3 пример — компромисс читаемости)
      });
    }
  }
  // грудина v7: manubrium + тело + xiphoid (0.255 длина суммарно)
  addScaledSphere(V3(0, 1.437, 0.132), [0.08, 0, 0], V3(0.0225, 0.028, 0.0125), 14, 10, 0.94, 0); // v7.1 manubrium W0.045
  addScaledSphere(V3(0, 1.330, 0.136), [0.10, 0, 0], V3(0.018, 0.082, 0.011), 14, 12, 0.96, 0); // v7.1 тело грудины
  addGeo(new THREE.ConeGeometry(0.009, 0.034, 10), matTRS(V3(0, 1.224, 0.124), [Math.PI + 0.15, 0, 0], V3(1, 1, 0.6)), 0.88, 0); // v7.1 xiphoid
  // ключицы v7: span 0.390 (концы ±0.195), Ø ~0.020
  [-1, 1].forEach(s => {
    addTube([V3(s * 0.022, 1.470, 0.118), V3(s * 0.102, 1.510, 0.096), V3(s * 0.195, 1.507, 0.072)], 0.010, 14, 8, 0.95, 0); // v7.1 med к manubrium
  });
  // лопатки v7: тело + spine + acromion + coracoid
  [-1, 1].forEach(s => {
    const shp = new THREE.Shape();
    shp.moveTo(0, 0.100);
    shp.quadraticCurveTo(0.075, 0.030, 0.078, -0.045);
    shp.quadraticCurveTo(0.050, -0.100, 0.008, -0.115);
    shp.quadraticCurveTo(-0.045, -0.060, -0.055, 0.020);
    shp.quadraticCurveTo(-0.040, 0.085, 0, 0.100);
    const eg = new THREE.ExtrudeGeometry(shp, { depth: 0.010, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.005, bevelSegments: 1, curveSegments: 10 });
    eg.translate(0, 0, -0.005);
    addGeo(eg, matTRS(V3(s * 0.100, 1.392, -0.130), [-0.15, s * 0.35, -s * 0.20], V3(0.82, 0.88, 0.38)), 0.62, 0); // v7.2 лопатка меньше/ниже/прижата
    addTube([V3(s * 0.060, 1.452, -0.132), V3(s * 0.128, 1.466, -0.118), V3(s * 0.185, 1.505, -0.060)], 0.008, 10, 7, 0.85, 0); // v7.2 spine лопатки ниже
    addScaledSphere(V3(s * 0.190, 1.508, -0.045), [0, 0, 0], V3(0.020, 0.014, 0.020), 10, 8, 0.85, 0);
    addTube([V3(s * 0.185, 1.500, -0.040), V3(s * 0.150, 1.488, 0.020), V3(s * 0.120, 1.480, 0.055)], 0.008, 10, 7, 0.82, 0);
  });

  // ---------- ТАЗ v7: объёмный 0.305x0.205x0.145, foramina, гребни, sacrum/coccyx, acetabula ----------
  {
    const shp = new THREE.Shape();
    shp.moveTo(-0.141, 0.070);
    shp.quadraticCurveTo(-0.092, 0.1025, 0, 0.097);
    shp.quadraticCurveTo(0.092, 0.1025, 0.141, 0.070);
    shp.quadraticCurveTo(0.150, 0.018, 0.123, -0.032);
    shp.quadraticCurveTo(0.100, -0.079, 0.050, -0.087);
    shp.quadraticCurveTo(0, -0.096, -0.050, -0.087);
    shp.quadraticCurveTo(-0.100, -0.079, -0.123, -0.032);
    shp.quadraticCurveTo(-0.150, 0.018, -0.141, 0.070);
    [-1, 1].forEach(s => {
      const hole = new THREE.Path();
      hole.absellipse(s * 0.076, -0.050, 0.023, 0.031, 0, Math.PI * 2, true, -s * 0.35);
      shp.holes.push(hole);
    });
    const eg = new THREE.ExtrudeGeometry(shp, { depth: 0.115, bevelEnabled: true, bevelThickness: 0.014, bevelSize: 0.012, bevelSegments: 2, curveSegments: 16 });
    eg.translate(0, ANAT122.pelvis.centerY, -0.062);
    addGeo(eg, null, 0.82, 0);
    addGeo(new THREE.CylinderGeometry(0.046, 0.020, 0.140, 12), matTRS(V3(0, 1.022, -0.062), [0.25, 0, 0], V3(1, 1, 0.55)), 0.68, 0);
    addGeo(new THREE.ConeGeometry(0.016, 0.055, 10), matTRS(V3(0, 0.935, -0.078), [2.75, 0, 0], V3(1, 1, 0.7)), 0.70, 0);
    [-1, 1].forEach(s => {
      addTube([V3(s * 0.138, 1.062, -0.005), V3(s * 0.085, 1.092, -0.035), V3(s * 0.010, 1.088, -0.045)], 0.010, 12, 7, 0.90, 0);
      addScaledSphere(V3(s * 0.0925, 0.965, -0.004), [0, 0, 0], V3(0.030, 0.030, 0.022), 12, 10, 0.30, 0);
    });
    addTube([V3(0, 1.040, 0.045), V3(0, 0.975, 0.058), V3(0, 0.915, 0.046)], 0.012, 10, 8, 0.88, 0);
  }

  // ---------- НОГИ v7: femur swept + head/neck/trochanters/condyles, tibia crest, fibula, ankle, ступня полная ----------
  [-1, 1].forEach(s => {
    const hipJ = V3(s * ANAT122.legs.hipX, ANAT122.legs.hipY, 0.000);
    const knee = V3(s * ANAT122.legs.kneeX, ANAT122.legs.kneeY, 0.020);
    const ankle = V3(s * ANAT122.legs.ankleX, ANAT122.legs.ankleY, 0.010);
    const femHead = V3(s * 0.085, 0.972, 0.002);
    const femMid = V3(s * 0.148, 0.762, 0.016);
    addSweptProfile([femHead, V3(s * 0.112, 0.945, 0.002), femMid, knee], [[0, 0.026, 0.024], [0.16, 0.023, 0.021], [0.38, 0.016, 0.015], [0.72, 0.017, 0.016], [0.92, 0.028, 0.026], [1, 0.030, 0.027]], 22, 14, 0.90, 0);
    addScaledSphere(femHead, [0, 0, 0], V3(0.027, 0.027, 0.027), 14, 10, 0.92, 0);
    addScaledSphere(V3(s * 0.110, 0.948, -0.004), [0, 0, s * 0.3], V3(0.023, 0.031, 0.024), 12, 10, 0.88, 0);
    addScaledSphere(V3(s * 0.088, 0.928, -0.012), [0, 0, 0], V3(0.014, 0.017, 0.014), 10, 8, 0.80, 0);
    [-1, 1].forEach(m => addScaledSphere(V3(knee.x + m * 0.0175, knee.y - 0.002, knee.z + 0.002), [0, 0, 0], V3(0.020, 0.025, 0.0275), 14, 10, 0.92, 0));
    addScaledSphere(V3(knee.x, knee.y + 0.010, knee.z + 0.034), [0, 0, 0], V3(0.0175, 0.0225, 0.010), 14, 10, 0.98, 0);
    addScaledSphere(V3(knee.x, knee.y - 0.020, knee.z + 0.002), [0, 0, 0], V3(0.032, 0.016, 0.028), 14, 10, 0.90, 0);
    const tibA = V3(knee.x - s * 0.010, knee.y - 0.026, knee.z + 0.004), tibB = V3(ankle.x - s * 0.007, ankle.y + 0.008, ankle.z + 0.003);
    const tibMid = tibA.clone().add(tibB).multiplyScalar(0.5); tibMid.z += 0.004;
    addSweptBone(tibA, tibMid, tibB, 0.027, 0.014, 0.021, 0.90, 0);
    addTube([V3(tibA.x, tibA.y - 0.03, tibA.z + 0.020), V3(tibMid.x, tibMid.y + 0.02, tibMid.z + 0.016), V3(tibB.x + s * 0.006, tibB.y + 0.07, tibB.z + 0.013)], 0.0055, 12, 6, 0.92, 0);
    const fibA = V3(knee.x + s * 0.040, knee.y - 0.034, knee.z - 0.008), fibB = V3(ankle.x + s * 0.030, ankle.y + 0.004, ankle.z - 0.004);
    addScaledSphere(fibA, [0, 0, 0], V3(0.0125, 0.0125, 0.0125), 10, 8, 0.86, 0);
    addSweptBone(fibA, fibA.clone().add(fibB).multiplyScalar(0.5), fibB, 0.010, 0.007, 0.011, 0.82, 0);
    addScaledSphere(V3(fibB.x, fibB.y - 0.014, fibB.z), [0, 0, 0], V3(0.0125, 0.017, 0.013), 10, 8, 0.90, 0);
    addScaledSphere(V3(ankle.x - s * 0.022, ankle.y - 0.010, ankle.z + 0.002), [0, 0, 0], V3(0.015, 0.022, 0.016), 12, 10, 0.92, 0);
    addJointSphere(ankle, 0.024, 0.88, 0);
    // ступня: calcaneus/talus/navicular/cuboid/3 cuneiform/5 metatarsals/пальцы 3 сегмента, длина ~0.255
    const fyaw = s * 0.38;
    const fwd = V3(Math.sin(fyaw), 0, Math.cos(fyaw)), rgt = V3(Math.cos(fyaw), 0, -Math.sin(fyaw));
    const FP = (along, side, y) => V3(ankle.x + fwd.x * along + rgt.x * side, y, ankle.z + fwd.z * along + rgt.z * side);
    addScaledSphere(FP(-0.030, 0, 0.040), [0.5, fyaw, 0], V3(0.026, 0.032, 0.044), 12, 10, 0.82, 0);
    addScaledSphere(FP(0.016, 0, 0.054), [0, fyaw, 0], V3(0.029, 0.026, 0.037), 12, 10, 0.88, 0);
    addScaledSphere(FP(0.058, 0, 0.046), [0, fyaw, 0], V3(0.025, 0.019, 0.021), 10, 8, 0.86, 0);
    addScaledSphere(FP(0.062, -s * 0.030, 0.040), [0, fyaw, 0], V3(0.021, 0.017, 0.023), 10, 8, 0.84, 0);
    for (let ci = 0; ci < 3; ci++) addScaledSphere(FP(0.096, (ci - 1) * 0.024, 0.038), [0, fyaw, 0], V3(0.013, 0.012, 0.017), 10, 8, 0.88, 0);
    const toeLen = [0.088, 0.076, 0.068, 0.057, 0.046];
    for (let ti = 0; ti < 5; ti++) {
      const off = -s * (0.030 - ti * 0.015);
      const mBase = FP(0.048, off * 0.8, 0.042), mTip = FP(0.138, off, 0.018);
      addLatheBone(mBase, mTip, 0.0095, 0.0125, 0.0105, 8, 0.88, 0);
      const base = FP(0.138, off, 0.016);
      const d1 = fwd.clone().multiplyScalar(0.88).add(rgt.clone().multiplyScalar(off * 1.1)).normalize();
      const j1 = base.clone().add(d1.clone().multiplyScalar(toeLen[ti] * 0.46)); j1.y = 0.013;
      const d2 = fwd.clone().multiplyScalar(0.94).add(rgt.clone().multiplyScalar(off * 1.6)).normalize();
      const j2 = j1.clone().add(d2.clone().multiplyScalar(toeLen[ti] * 0.32)); j2.y = 0.010;
      const tip = j2.clone().add(d2.multiplyScalar(toeLen[ti] * 0.22)); tip.y = 0.009;
      addLatheBone(base, j1, 0.0085, 0.0105, 0.008, 8, 0.88, 0);
      addLatheBone(j1, j2, 0.0068, 0.008, 0.0062, 8, 0.90, 0);
      addLatheBone(j2, tip, 0.0052, 0.0062, 0.0038, 8, 0.92, 0);
    }
  });

  // ---------- РУКИ v7: знак-фрейм как раньше, humerus swept, elbow assembly, radius/ulna, кисти carpals+metacarpals+фаланги ----------
  const signQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.06, 0.15, 0.28));
  const sX = V3(1, 0, 0).applyQuaternion(signQ), sY = V3(0, 1, 0).applyQuaternion(signQ), sZ = V3(0, 0, 1).applyQuaternion(signQ);
  const signC = V3(0.50, 0.84, 0.21);
  const signTopC = signC.clone().add(sY.clone().multiplyScalar(0.18));
  const gripC = signTopC.clone().add(sX.clone().multiplyScalar(-0.10));
  const palmL = gripC.clone().add(sZ.clone().multiplyScalar(-0.018)).add(sY.clone().multiplyScalar(-0.040));
  const wrL = palmL.clone().add(V3(0.015, 0.052, -0.035));
  LM122.wristLeft = wrL.clone();
  const shR = LM122.shoulderRight.clone(), elR = LM122.elbowRight.clone(), wrR = LM122.wristRight.clone();
  const shL = LM122.shoulderLeft.clone(), elL = LM122.elbowLeft.clone();
  // поднятая правая рука
  addScaledSphere(shR, [0, 0, 0], V3(0.024, 0.024, 0.024), 14, 10, 0.92, 1);
  addScaledSphere(V3(shR.x - 0.012, shR.y + 0.014, shR.z - 0.004), [0, 0, 0], V3(0.016, 0.020, 0.018), 12, 10, 0.90, 1);
  addScaledSphere(V3(shR.x + 0.010, shR.y + 0.002, shR.z + 0.014), [0, 0, 0], V3(0.012, 0.015, 0.013), 10, 8, 0.88, 1);
  addSweptBone(shR, shR.clone().add(elR).multiplyScalar(0.5), elR, 0.022, 0.0135, 0.020, 0.90, 1);
  {
    const dir = wrR.clone().sub(elR).normalize();
    let perp = V3(0, 0, 1).cross(dir).clone(); if (perp.lengthSq() < 0.01) perp = V3(1, 0, 0); perp.normalize();
    [-0.0135, 0.0135].forEach(off => addScaledSphere(elR.clone().add(perp.clone().multiplyScalar(off)).add(V3(0, 0, 0.004)), [0, 0, 0], V3(0.014, 0.014, 0.015), 12, 10, 0.92, 1));
    addScaledSphere(elR.clone().add(dir.clone().multiplyScalar(-0.012)).add(V3(0, 0, -0.010)), [0, 0, 0], V3(0.013, 0.017, 0.013), 12, 10, 0.90, 1);
    const rA = elR.clone().add(perp.clone().multiplyScalar(0.016)), rB = wrR.clone().add(perp.clone().multiplyScalar(0.013));
    const uA = elR.clone().add(perp.clone().multiplyScalar(-0.016)), uB = wrR.clone().add(perp.clone().multiplyScalar(-0.013));
    addSweptBone(rA, rA.clone().add(rB).multiplyScalar(0.5), rB, 0.011, 0.009, 0.0175, 0.90, 1);
    addSweptBone(uA, uA.clone().add(uB).multiplyScalar(0.5), uB, 0.013, 0.010, 0.011, 0.88, 1);
    addScaledSphere(uA.clone().add(dir.clone().multiplyScalar(-0.010)), [0, 0, 0], V3(0.014, 0.018, 0.014), 12, 10, 0.90, 1);
    addScaledSphere(rA.clone().add(dir.clone().multiplyScalar(0.006)), [0, 0, 0], V3(0.011, 0.010, 0.011), 10, 8, 0.92, 1);
  }
  { // правая кисть: carpals + metacarpals + 3-сегментные пальцы + thumb
    const dir = wrR.clone().sub(elR).normalize();
    const palmC = wrR.clone().add(dir.clone().multiplyScalar(0.045));
    const q = new THREE.Quaternion().setFromUnitVectors(V3(0, 1, 0), dir);
    addGeo(new THREE.SphereGeometry(1, 14, 10), new THREE.Matrix4().compose(palmC, q, V3(0.043, 0.055, 0.018)), 0.90, 1);
    const spread = V3(-dir.y, dir.x, 0).normalize();
    [[-0.014, 0], [0.002, 0.006], [0.016, -0.004]].forEach(cc => addScaledSphere(wrR.clone().add(dir.clone().multiplyScalar(0.018)).add(spread.clone().multiplyScalar(cc[0])).add(V3(0, 0, cc[1])), [0, 0, 0], V3(0.011, 0.011, 0.010), 10, 8, 0.88, 1));
    const flen = [[0.030, 0.026, 0.020], [0.034, 0.028, 0.022], [0.032, 0.026, 0.020], [0.026, 0.022, 0.017]];
    for (let i = 0; i < 4; i++) {
      const off = (i - 1.5) * 0.016;
      const mc0 = palmC.clone().add(dir.clone().multiplyScalar(0.028)).add(spread.clone().multiplyScalar(off));
      const mc1 = mc0.clone().add(dir.clone().multiplyScalar(0.030)).add(spread.clone().multiplyScalar(off * 0.35));
      addLatheBone(mc0, mc1, 0.0072, 0.0088, 0.0078, 8, 0.92, 1);
      const d1 = dir.clone().add(spread.clone().multiplyScalar(off * 2.0)).normalize();
      const j1 = mc1.clone().add(d1.clone().multiplyScalar(flen[i][0]));
      const d2 = d1.clone().add(V3(0, 0, 0.28)).normalize();
      const j2 = j1.clone().add(d2.clone().multiplyScalar(flen[i][1]));
      const tip = j2.clone().add(d2.multiplyScalar(flen[i][2]));
      addLatheBone(mc1, j1, 0.0070, 0.0088, 0.0068, 8, 0.92, 1);
      addLatheBone(j1, j2, 0.0058, 0.0068, 0.0054, 8, 0.92, 1);
      addLatheBone(j2, tip, 0.0050, 0.0054, 0.0036, 8, 0.92, 1);
    }
    const medial = spread.clone().multiplyScalar(-1);
    const th0 = palmC.clone().add(medial.clone().multiplyScalar(0.038)).add(V3(0, 0, 0.008));
    const thDir = dir.clone().multiplyScalar(0.5).add(medial.clone().multiplyScalar(0.85)).add(V3(0, 0, 0.20)).normalize();
    const th1 = th0.clone().add(thDir.clone().multiplyScalar(0.030));
    const th2 = th1.clone().add(thDir.clone().multiplyScalar(0.026));
    const thTip = th2.clone().add(thDir.clone().multiplyScalar(0.020));
    addLatheBone(th0, th1, 0.0082, 0.0102, 0.0088, 8, 0.92, 1);
    addLatheBone(th1, th2, 0.0068, 0.0078, 0.0064, 8, 0.92, 1);
    addLatheBone(th2, thTip, 0.0056, 0.0062, 0.0040, 8, 0.92, 1);
  }
  // опущенная левая рука
  const leftArmStart = ARM.length;
  addScaledSphere(shL, [0, 0, 0], V3(0.024, 0.024, 0.024), 14, 10, 0.92, 0);
  addScaledSphere(V3(shL.x + 0.012, shL.y + 0.014, shL.z - 0.004), [0, 0, 0], V3(0.016, 0.020, 0.018), 12, 10, 0.90, 0);
  addScaledSphere(V3(shL.x - 0.010, shL.y + 0.002, shL.z + 0.014), [0, 0, 0], V3(0.012, 0.015, 0.013), 10, 8, 0.88, 0);
  addSweptBone(shL, shL.clone().add(elL).multiplyScalar(0.5), elL, 0.022, 0.0135, 0.020, 0.90, 0);
  {
    const dir = wrL.clone().sub(elL).normalize();
    let perp = V3(0, 0, 1).cross(dir).clone(); if (perp.lengthSq() < 0.01) perp = V3(1, 0, 0); perp.normalize();
    [-0.0135, 0.0135].forEach(off => addScaledSphere(elL.clone().add(perp.clone().multiplyScalar(off)).add(V3(0, 0, 0.004)), [0, 0, 0], V3(0.014, 0.014, 0.015), 12, 10, 0.92, 0));
    addScaledSphere(elL.clone().add(dir.clone().multiplyScalar(-0.012)).add(V3(0, 0, -0.010)), [0, 0, 0], V3(0.013, 0.017, 0.013), 12, 10, 0.90, 0);
    const rA = elL.clone().add(perp.clone().multiplyScalar(0.016)), rB = wrL.clone().add(perp.clone().multiplyScalar(0.013));
    const uA = elL.clone().add(perp.clone().multiplyScalar(-0.016)), uB = wrL.clone().add(perp.clone().multiplyScalar(-0.013));
    addSweptBone(rA, rA.clone().add(rB).multiplyScalar(0.5), rB, 0.011, 0.009, 0.0175, 0.90, 0);
    addSweptBone(uA, uA.clone().add(uB).multiplyScalar(0.5), uB, 0.013, 0.010, 0.011, 0.88, 0);
    addScaledSphere(uA.clone().add(dir.clone().multiplyScalar(-0.010)), [0, 0, 0], V3(0.014, 0.018, 0.014), 12, 10, 0.90, 0);
    addScaledSphere(rA.clone().add(dir.clone().multiplyScalar(0.006)), [0, 0, 0], V3(0.011, 0.010, 0.011), 10, 8, 0.92, 0);
    [[-0.013, 0], [0.002, 0.005], [0.015, -0.003]].forEach(cc => addScaledSphere(wrL.clone().add(dir.clone().multiplyScalar(0.016)).add(perp.clone().multiplyScalar(cc[0])).add(V3(0, 0, cc[1])), [0, 0, 0], V3(0.010, 0.010, 0.009), 10, 8, 0.88, 0));
  }
  addScaledSphere(palmL, [HEAD_PITCH122, 0, 0], V3(0.040, 0.050, 0.019), 14, 10, 0.90, 0);
  for (let i = 0; i < 4; i++) {
    const fx = (i - 1.5) * 0.019;
    const mc0 = palmL.clone().add(sX.clone().multiplyScalar(fx)).add(sY.clone().multiplyScalar(0.018)).add(sZ.clone().multiplyScalar(-0.004));
    const base = gripC.clone().add(sX.clone().multiplyScalar(fx)).add(sZ.clone().multiplyScalar(0.008)).add(sY.clone().multiplyScalar(-0.014));
    addLatheBone(mc0, base, 0.0070, 0.0086, 0.0076, 8, 0.92, 0);
    const joint = base.clone().add(sZ.clone().multiplyScalar(0.026)).add(sY.clone().multiplyScalar(-0.010));
    const mid2 = joint.clone().add(sY.clone().multiplyScalar(-0.026)).add(sZ.clone().multiplyScalar(0.004));
    const tip = mid2.clone().add(sY.clone().multiplyScalar(-0.026)).add(sX.clone().multiplyScalar(0.004));
    addLatheBone(base, joint, 0.0072, 0.0090, 0.0068, 8, 0.92, 0);
    addLatheBone(joint, mid2, 0.0058, 0.0068, 0.0054, 8, 0.92, 0);
    addLatheBone(mid2, tip, 0.0050, 0.0054, 0.0036, 8, 0.92, 0);
  }
  {
    const base = gripC.clone().add(sX.clone().multiplyScalar(-0.055)).add(sZ.clone().multiplyScalar(-0.016)).add(sY.clone().multiplyScalar(-0.010));
    const mid2 = base.clone().add(sY.clone().multiplyScalar(0.030)).add(sZ.clone().multiplyScalar(0.002));
    const tip = mid2.clone().add(sY.clone().multiplyScalar(0.028)).add(sZ.clone().multiplyScalar(0.004));
    addLatheBone(base, mid2, 0.0078, 0.0098, 0.0076, 8, 0.92, 0);
    addLatheBone(mid2, tip, 0.0062, 0.0070, 0.0044, 8, 0.92, 0);
  }
  ARM.fill(-1,leftArmStart);

  // ---------- AO пост-обработка: глазницы/нос/рот + внутренняя клетка рёбер ----------
  {
    const spots = [
      { c: hyr(0.032, 1.672, 0.078), r: 0.036, f: 0.985 }, // v7 орбиты по спеке
      { c: hyr(-0.032, 1.672, 0.078), r: 0.036, f: 0.985 }, // v7
      { c: hyr(0, 1.622, 0.086), r: 0.024, f: 0.985 }, // v7 нос
      { c: hyr(0, 1.600, 0.075), r: 0.044, f: 0.88 } // v6 рот глубже
    ];
    for (let i = 0; i < POS.length; i += 3) {
      const x = POS[i], y = POS[i + 1], z = POS[i + 2];
      let mul = 1;
      for (const sp of spots) {
        const dd = Math.hypot(x - sp.c.x, y - sp.c.y, z - sp.c.z);
        if (dd < sp.r) { const t = 1 - dd / sp.r; mul *= (1 - sp.f * t * t); }
      }
      if (y > 1.10 && y < 1.54 && z < -0.015 && Math.abs(x) < 0.17) mul *= 0.34; // v6: клетка/позвоночник ~#080709
      if (y > 1.00 && y < 1.56 && Math.abs(x) < 0.045 && z < -0.020) mul *= 0.55; // v6: межпозвоночные щели темнее
      if (y > 0.885 && y < 1.00 && Math.abs(Math.abs(x) - 0.076) < 0.028 && Math.abs(y - 0.942) < 0.036 && z > -0.07 && z < 0.06) mul *= 0.42; // v7 foramina
      if (mul !== 1) { COL[i] *= mul; COL[i + 1] *= mul; COL[i + 2] *= mul; }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(POS, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(NOR, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(COL, 3));
  geo.setAttribute('aSeed', new THREE.Float32BufferAttribute(SED, 1));
  geo.setAttribute('aArmR', new THREE.Float32BufferAttribute(ARM, 1));
  if (UV.length) geo.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2)); // v6: UV под PBR-карты
  geo.setIndex(IDX);
  geo.computeBoundingBox(); geo.computeBoundingSphere();
  const tris122 = Math.round(IDX.length / 3);

  // ---------- ШЕЙДЕРНЫЙ groove (prepare под InstancedMesh: displacement до instanceMatrix) ----------
  const U122 = { uTime: { value: 0 }, uKick: { value: 0 }, uSnare: { value: 0 }, uFlameIntensity: { value: 0 }, uWalk: { value: 0 }, uWalkPhase: { value: 0 } }; // v7.6: ходьба (показ)
  const heroVert122 = [
    '#include <begin_vertex>',
    'float heroH122 = clamp(position.y / 1.80, 0.0, 1.0);',
    'vHeroLocal122 = position; vHeroH122 = heroH122; vHeroArmR122 = aArmR; vHeroSeed122 = aSeed;',
    'float heroPh122 = aSeed * 6.28318;',
    'transformed.y -= uKick * 0.18 * smoothstep(0.10, 0.45, heroH122);', // foot-lock: при h<=0.10 сдвига нет
    'transformed.z += uKick * 0.16 * pow(heroH122, 1.6);', // headbang/pitch корпуса вперёд
    'float heroArmM122 = max(0.0,aArmR) * smoothstep(0.65, 0.80, heroH122);',
    'float heroPump122 = clamp(uSnare * 0.85 + uKick * 0.55, 0.0, 1.15);',
    'transformed.y += heroPump122 * 0.055 * heroArmM122 * (0.75 + 0.25 * sin(uTime * 9.0 + heroPh122));',
    'transformed.x += heroPump122 * 0.030 * heroArmM122 * sin(uTime * 7.3 + heroPh122 * 1.7);',
    'transformed.x += sin(uTime * 0.9 + heroPh122) * 0.006 * smoothstep(0.3, 1.0, heroH122);',
    'transformed.z += sin(uTime * 0.7 + heroPh122 * 1.3) * 0.004 * heroH122;',
    'float walkSide122 = position.x > 0.0 ? 0.0 : 3.14159;', // v7.6: чередование ног (левая/правая фазы)
    'float walkLift122 = (1.0 - smoothstep(0.86, 0.98, position.y)) * (1.0 - smoothstep(0.30, 0.42, abs(position.x)));', // только ноги, не знак/корпус
    'transformed.x += uWalk * 0.17 * sin(uWalkPhase + walkSide122) * walkLift122;',
    'transformed.y += uWalk * 0.075 * max(0.0, sin(uWalkPhase + walkSide122 + 1.5708)) * walkLift122;'
  ].join('\n');
  const heroVertHead122 = [
    'attribute float aSeed; attribute float aArmR;',
    'uniform float uTime; uniform float uKick; uniform float uSnare; uniform float uFlameIntensity; uniform float uWalk; uniform float uWalkPhase;',
    'varying vec3 vHeroLocal122; varying float vHeroH122; varying float vHeroArmR122; varying float vHeroSeed122;'
  ].join('\n');
  function injectGroove122(shader, rim122) {
    shader.uniforms.uTime = U122.uTime; shader.uniforms.uKick = U122.uKick; shader.uniforms.uSnare = U122.uSnare; shader.uniforms.uFlameIntensity = U122.uFlameIntensity; shader.uniforms.uWalk = U122.uWalk; shader.uniforms.uWalkPhase = U122.uWalkPhase;
    shader.vertexShader = heroVertHead122 + '\n' + shader.vertexShader.replace('#include <begin_vertex>', heroVert122);
    if (rim122) {
      shader.fragmentShader = [
        'uniform float uTime; uniform float uKick; uniform float uSnare; uniform float uFlameIntensity;',
        'varying vec3 vHeroLocal122; varying float vHeroH122; varying float vHeroArmR122; varying float vHeroSeed122;',
        'float heroGrain122(vec3 p){ float g1 = sin(p.x * 121.0 + sin(p.y * 97.0) * 1.7 + sin(p.z * 131.0) * 1.7); float g2 = sin(dot(floor(p * 46.0), vec3(12.9898, 78.233, 37.719)) * 43758.5453); return clamp(0.5 + 0.32 * g1 + 0.18 * g2, 0.0, 1.0); }'
      ].join('\n') + '\n' + shader.fragmentShader
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor + (heroGrain122(vHeroLocal122) - 0.5) * 0.12, 0.38, 1.0); // v6.2: полishing condyles, без зеркального пересвета рёбер')
        .replace('#include <emissivemap_fragment>', [
          '#include <emissivemap_fragment>',
          '{',
          '  vec3 heroN122 = normalize(normal);',
          '  vec3 heroV122 = normalize(vViewPosition);',
          '  float heroRim122 = pow(1.0 - max(dot(heroN122, heroV122), 0.0), 2.8);',
          '  float heroSide122 = smoothstep(0.45, -0.45, heroN122.x); // экранно-левая грань: crimson, правая: cool steel',
          '  vec3 heroRimCol122 = mix(vec3(0.35, 0.45, 0.65), vec3(1.0, 0.14, 0.08), heroSide122); // v6: crimson per ref',
          '  float heroRimI122 = clamp((0.65 + 0.50 * clamp(uKick, 0.0, 1.0) + 0.40 * clamp(uFlameIntensity, 0.0, 1.0)) * mix(0.45, 1.45, heroSide122), 0.0, 1.6);', // v5: rim жёстче
          '  float heroKey122 = pow(max(dot(normalize(normal), normalize(vec3(0.25, 0.75, 0.65))), 0.0), 3.0);', // v6 front-top cool key (view-ish approx via local normal)
          '  totalEmissiveRadiance += vec3(0.75, 0.78, 0.85) * heroKey122 * 0.055 * (0.75 + 0.25 * heroGrain122(vHeroLocal122)); // v6.1 не пересвечивать рёбра',
          '  totalEmissiveRadiance += heroRimCol122 * heroRim122 * heroRimI122;',
          '  vec3 heroEyeP122 = vHeroLocal122;', // v7.3: горящие глаза — обратная развёртка позы головы (yaw 0.42/pitch -0.17) в head-local
          '  { float ep122 = 0.17; float ey122 = heroEyeP122.y - 1.575; float ez122 = heroEyeP122.z - 0.010;',
          '    heroEyeP122.y = 1.575 + ey122 * cos(ep122) - ez122 * sin(ep122);',
          '    heroEyeP122.z = 0.010 + ey122 * sin(ep122) + ez122 * cos(ep122); }',
          '  { float ew122 = 0.42; float ex122 = heroEyeP122.x; float ez122 = heroEyeP122.z - 0.004;',
          '    heroEyeP122.x = ex122 * cos(ew122) - ez122 * sin(ew122);',
          '    heroEyeP122.z = 0.004 + ex122 * sin(ew122) + ez122 * cos(ew122); }',
          '  float heroEyeBoost122 = (0.85 + 0.15 * sin(uTime * 21.0 + vHeroSeed122 * 40.0) + 0.08 * sin(uTime * 47.0)) * (1.10 + 0.55 * clamp(uKick, 0.0, 1.0) + 0.35 * clamp(uFlameIntensity, 0.0, 1.0));',
          '  for (int ei122 = 0; ei122 < 2; ei122++) {',
          '    float es122 = ei122 == 0 ? -1.0 : 1.0;',
          '    float eph122 = heroEyeBoost122 + (ei122 == 0 ? 0.10 * sin(uTime * 29.0) : 0.10 * sin(uTime * 29.0 + 2.1));',
          '    vec3 ed122 = (heroEyeP122 - vec3(es122 * 0.032, 1.674, 0.070)) / vec3(0.030, 0.034, 0.045);',
          '    float em122 = smoothstep(1.05, 0.25, length(ed122));',
          '    vec3 ec122 = (heroEyeP122 - vec3(es122 * 0.032, 1.674, 0.072)) / vec3(0.016, 0.019, 0.026);',
          '    float ek122 = smoothstep(1.0, 0.15, length(ec122));',
          '    totalEmissiveRadiance += vec3(1.0, 0.16, 0.03) * em122 * 1.35 * eph122;', // край гнезда: тёмно-красное пламя
          '    totalEmissiveRadiance += vec3(1.0, 0.55, 0.10) * ek122 * 2.6 * eph122;', // ядро: горячий оранжевый
          '  }',
          '}'
        ].join('\n'));
    }
  }

  // ---------- v6: процедурные PBR-карты кости 1024 (albedo/normal/bump/rough/ao) ----------
  function makeHeroBoneMaps122() {
    if (!mkCanvas || !mkTex) return null;
    try {
      const S6 = 1024; // v7.20: 2048 отклонены — CPU-генерация нормали вешает загрузку (проверено CDP, таймаут)
      // детерминированный RNG (стабильность билда/превью)
      let sd6 = 987654321;
      const rnd6 = () => { sd6 = (sd6 * 16807) % 2147483647; return sd6 / 2147483647; };
      function canvas6(){ return mkCanvas(S6, S6); }
      function ctx6(cv){ return cv.getContext('2d'); }
      function makeNormalFromHeight6(hc, strength) {
        const w = hc.width, h = hc.height;
        const src = hc.getContext('2d').getImageData(0, 0, w, h).data;
        const out = mkCanvas(w, h), g = out.getContext('2d');
        const img = g.createImageData(w, h), dst = img.data;
        const hv = (x, y) => src[((((y + h) % h) * w) + ((x + w) % w)) * 4] / 255;
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
          const dx = (hv(x + 1, y) - hv(x - 1, y)) * strength;
          const dy = (hv(x, y + 1) - hv(x, y - 1)) * strength;
          const inv = 1 / Math.sqrt(dx * dx + dy * dy + 1);
          const j = (y * w + x) * 4;
          dst[j] = (-dx * inv * 0.5 + 0.5) * 255;
          dst[j + 1] = (dy * inv * 0.5 + 0.5) * 255;
          dst[j + 2] = inv * 255;
          dst[j + 3] = 255;
        }
        g.putImageData(img, 0, 0);
        return out;
      }
      // --- height: трабекулярное зерно + продольные борозды + поры + швы черепа ---
      const heightCv = canvas6(), hg = ctx6(heightCv);
      hg.fillStyle = '#8a8a8a'; hg.fillRect(0, 0, S6, S6);
      // многооктавные пятна
      for (let o = 0; o < 4; o++) {
        const n = 900 - o * 160, rad = 26 - o * 5;
        for (let i = 0; i < n; i++) {
          const x = rnd6() * S6, y = rnd6() * S6, r = 2 + rnd6() * rad;
          const gr = hg.createRadialGradient(x, y, 0, x, y, r);
          const dark = rnd6() < 0.5;
          gr.addColorStop(0, dark ? 'rgba(52,52,52,0.20)' : 'rgba(215,215,215,0.16)');
          gr.addColorStop(1, 'rgba(128,128,128,0)');
          hg.fillStyle = gr; hg.beginPath(); hg.arc(x, y, r, 0, 6.283); hg.fill();
        }
      }
      // продольные страпы (вдоль U — для lathe/tube это вдоль кости)
      hg.lineWidth = 1;
      for (let i = 0; i < 1400; i++) {
        const x = rnd6() * S6, y = rnd6() * S6, len = 20 + rnd6() * 140;
        hg.strokeStyle = rnd6() < 0.55 ? 'rgba(60,60,60,0.13)' : 'rgba(205,205,205,0.10)';
        hg.beginPath(); hg.moveTo(x, y);
        hg.lineTo(x + (rnd6() - 0.5) * 10, y + len); hg.stroke();
      }
      // сосудистые поры: тёмные ямки с бликом рядом
      for (let i = 0; i < 2600; i++) {
        const x = rnd6() * S6, y = rnd6() * S6, r = 0.8 + rnd6() * 3.2;
        hg.fillStyle = 'rgba(28,28,28,0.55)';
        hg.beginPath(); hg.arc(x, y, r, 0, 6.283); hg.fill();
        hg.fillStyle = 'rgba(220,220,220,0.28)';
        hg.beginPath(); hg.arc(x + r * 0.7, y - r * 0.7, r * 0.45, 0, 6.283); hg.fill();
      }
      // микротрещины
      hg.lineWidth = 1;
      for (let i = 0; i < 240; i++) {
        let x = rnd6() * S6, y = rnd6() * S6;
        hg.strokeStyle = 'rgba(35,35,35,0.5)';
        hg.beginPath(); hg.moveTo(x, y);
        const seg = 3 + (rnd6() * 5 | 0);
        for (let k = 0; k < seg; k++) { x += (rnd6() - 0.5) * 46; y += (rnd6() - 0.5) * 46; hg.lineTo(x, y); }
        hg.stroke();
      }
      // черепные швы: зигзаг-линии (попадают в основном на череп UV-области; на костях дают тонкую фактуру)
      hg.strokeStyle = 'rgba(40,40,40,0.65)'; hg.lineWidth = 2;
      function suture6(x0, y0, x1, y1, amp, step) {
        hg.beginPath(); hg.moveTo(x0, y0);
        const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy) || 1;
        const nx = -dy / len, ny = dx / len, nseg = Math.max(2, Math.floor(len / step));
        for (let i = 1; i <= nseg; i++) {
          const t = i / nseg, off = (i % 2 ? amp : -amp) * (0.4 + rnd6() * 0.6);
          hg.lineTo(x0 + dx * t + nx * off, y0 + dy * t + ny * off);
        }
        hg.stroke();
      }
      // v7: швы ТОЛЬКО в черепном UV-острове (canvas rect x40..470, y560..980; flipY учтён диапазоном)
      suture6(60, 620, 460, 655, 8, 22);
      suture6(255, 575, 248, 900, 7, 20);
      suture6(90, 860, 440, 835, 7, 22);
      const normalCv = makeNormalFromHeight6(heightCv, 2.6);
      // --- albedo: aged ivory-ash -> charcoal-brown в углублениях (пятна + поры темнят) ---
      const albCv = canvas6(), ag = ctx6(albCv);
      ag.fillStyle = '#8c8884'; ag.fillRect(0, 0, S6, S6); // v7 main bone surface по спеке §12
      for (let i = 0; i < 1500; i++) {
        const x = rnd6() * S6, y = rnd6() * S6, r = 6 + rnd6() * 90;
        const gr = ag.createRadialGradient(x, y, 0, x, y, r);
        const pick = rnd6();
        const col = pick < 0.38 ? 'rgba(162,154,144,' : (pick < 0.72 ? 'rgba(81,75,73,' : 'rgba(23,20,22,'); // v7 шкала: ridge #a29a90 / recess #514b49 / cavity #171416
        gr.addColorStop(0, col + (0.05 + rnd6() * 0.16).toFixed(3) + ')');
        gr.addColorStop(1, 'rgba(0,0,0,0)');
        ag.fillStyle = gr; ag.beginPath(); ag.arc(x, y, r, 0, 6.283); ag.fill();
      }
      // тёмные сосудистые пятна/прожилки
      for (let i = 0; i < 700; i++) {
        const x = rnd6() * S6, y = rnd6() * S6, len = 16 + rnd6() * 120;
        ag.strokeStyle = 'rgba(24,20,20,' + (0.05 + rnd6() * 0.16).toFixed(3) + ')';
        ag.lineWidth = 0.8 + rnd6() * 2.2;
        ag.beginPath(); ag.moveTo(x, y); ag.lineTo(x + (rnd6() - 0.5) * 22, y + len); ag.stroke();
      }
      // поры темнят albedo синхронно с height
      for (let i = 0; i < 2200; i++) {
        const x = rnd6() * S6, y = rnd6() * S6, r = 0.8 + rnd6() * 3.0;
        ag.fillStyle = 'rgba(18,16,16,0.34)';
        ag.beginPath(); ag.arc(x, y, r, 0, 6.283); ag.fill();
      }
      // --- roughness: condyles глянцевее (тёмные области), shafts матовые (светлые) ---
      const rghCv = canvas6(), rg = ctx6(rghCv);
      rg.fillStyle = '#c8c8c8'; rg.fillRect(0, 0, S6, S6); // ~0.78 matte base
      for (let i = 0; i < 1200; i++) {
        const x = rnd6() * S6, y = rnd6() * S6, r = 4 + rnd6() * 70;
        const gr = rg.createRadialGradient(x, y, 0, x, y, r);
        const polished = rnd6() < 0.38;
        gr.addColorStop(0, polished ? 'rgba(70,70,70,0.28)' : 'rgba(235,235,235,0.20)');
        gr.addColorStop(1, 'rgba(128,128,128,0)');
        rg.fillStyle = gr; rg.beginPath(); rg.arc(x, y, r, 0, 6.283); rg.fill();
      }
      // продольные полированные дорожки (как на condyle-бликах)
      for (let i = 0; i < 260; i++) {
        const x = rnd6() * S6, y = rnd6() * S6, len = 30 + rnd6() * 160;
        rg.strokeStyle = 'rgba(80,80,80,' + (0.10 + rnd6() * 0.22).toFixed(3) + ')';
        rg.lineWidth = 1 + rnd6() * 4;
        rg.beginPath(); rg.moveTo(x, y); rg.lineTo(x + (rnd6() - 0.5) * 14, y + len); rg.stroke();
      }
      // --- AO-карта (умножается на vertex AO): крупное пятнистое затемнение углублений ---
      const aoCv = canvas6(), aoG = ctx6(aoCv);
      aoG.fillStyle = '#f2f2f2'; aoG.fillRect(0, 0, S6, S6);
      for (let i = 0; i < 800; i++) {
        const x = rnd6() * S6, y = rnd6() * S6, r = 8 + rnd6() * 110;
        const gr = aoG.createRadialGradient(x, y, 0, x, y, r);
        gr.addColorStop(0, 'rgba(8,7,9,' + (0.04 + rnd6() * 0.22).toFixed(3) + ')');
        gr.addColorStop(1, 'rgba(0,0,0,0)');
        aoG.fillStyle = gr; aoG.beginPath(); aoG.arc(x, y, r, 0, 6.283); aoG.fill();
      }
      function tex6(cv, srgb, rep) {
        const t = mkTex(cv, !!srgb, 16); // v7.16: анизотропия карт героя 8->16 (аудит-2027 §6)
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        if (rep) t.repeat.set(rep[0], rep[1]);
        return t;
      }
      return {
        map: tex6(albCv, true, [1, 1]),
        normalMap: tex6(normalCv, false, [1, 1]),
        bumpMap: tex6(heightCv, false, [1, 1]),
        roughnessMap: tex6(rghCv, false, [1, 1]),
        aoMap: tex6(aoCv, false, [1, 1])
      }; // v7: repeat 1 — UV-острова не повторяются
    } catch (e) { return null; }
  }
  const heroBoneMaps122 = makeHeroBoneMaps122();
  const boneMat122 = new THREE.MeshStandardMaterial({
    color: heroBoneMaps122 ? 0xffffff : new THREE.Color(0x8c8884), // v7: палитра §12 живёт в albedo, мультипликатор белый
    map: heroBoneMaps122 ? heroBoneMaps122.map : null,
    normalMap: heroBoneMaps122 ? heroBoneMaps122.normalMap : null,
    normalScale: new THREE.Vector2(0.9, 0.9), // v7.20: деталь 2048-карт читается сильнее; v6.1 была 0.7
    bumpMap: heroBoneMaps122 ? heroBoneMaps122.bumpMap : null,
    bumpScale: 0.02, // v7.20
    roughnessMap: heroBoneMaps122 ? heroBoneMaps122.roughnessMap : null,
    roughness: 0.85, metalness: 0.0, vertexColors: true, flatShading: false, side: THREE.DoubleSide, envMapIntensity: 0.55, // v7.20 MAX++: богаче IBL-отражения кости
    aoMap: heroBoneMaps122 ? heroBoneMaps122.aoMap : null,
    aoMapIntensity: 0.7
  });
  boneMat122.onBeforeCompile = (sh) => injectGroove122(sh, true);
  boneMat122.customProgramCacheKey = () => 'heroSkeleton122v7';
  const mesh = new THREE.Mesh(geo, boneMat122);
  mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false;
  mesh.name = 'heroSkeleton';

  // ---------- БАННЕР AMWAPOSOL 0.82x0.36: только текст, рамка emissive #ff1e2e x1.5 (проп, отдельно от tris скелета) ----------
  let signMesh = null, signMat122 = null;
  try {
    let signTex122 = null, signEmissiveTex122 = null;
    if (mkCanvas && mkTex) {
      const cv = mkCanvas(1024, 512); const c2 = cv.getContext('2d');
      c2.fillStyle = '#0a0a0b'; c2.fillRect(0, 0, 1024, 512);
      c2.shadowColor = '#ff1e2e'; c2.shadowBlur = 18; c2.strokeStyle = '#ff1e2e'; c2.lineWidth = 5;
      c2.strokeRect(16, 16, 992, 480); c2.shadowBlur = 0;
      c2.fillStyle = '#f4f4ef'; c2.textAlign = 'center'; c2.textBaseline = 'middle';
      let fs122 = 168; c2.font = '900 ' + fs122 + 'px "Arial Narrow", Arial, sans-serif';
      while (c2.measureText && c2.measureText('AMWAPOSOL').width > 920 && fs122 > 40) { fs122 -= 6; c2.font = '900 ' + fs122 + 'px "Arial Narrow", Arial, sans-serif'; }
      c2.fillText('AMWAPOSOL', 512, 262);
      signTex122 = mkTex(cv, true, 4);
      const ev = mkCanvas(1024, 512); const eg = ev.getContext('2d');
      eg.fillStyle = '#000000'; eg.fillRect(0, 0, 1024, 512);
      eg.shadowColor = '#ffffff'; eg.shadowBlur = 14; eg.strokeStyle = '#ffffff'; eg.lineWidth = 6;
      eg.strokeRect(16, 16, 992, 480);
      signEmissiveTex122 = mkTex(ev, false, 4);
    }
    signMat122 = new THREE.MeshStandardMaterial({
      map: signTex122, color: signTex122 ? 0xffffff : 0x0a0a0c,
      emissive: 0xff1e2e, emissiveMap: signEmissiveTex122, emissiveIntensity: signEmissiveTex122 ? 1.5 : 0.0,
      roughness: 0.38, metalness: 0.05, envMapIntensity: 0.8, side: THREE.DoubleSide
    });
    signMat122.onBeforeCompile = (sh) => injectGroove122(sh, false);
    signMat122.customProgramCacheKey = () => 'heroSign122v4';
    const signGeo = new THREE.BoxGeometry(0.82, 0.36, 0.015);
    const sm = matTRS(signC, [-0.06, 0.15, 0.28], V3(1, 1, 1));
    signGeo.applyMatrix4(sm);
    const sCnt = signGeo.attributes.position.count;
    signGeo.setAttribute('aSeed', new THREE.Float32BufferAttribute(new Float32Array(sCnt).fill(SEED122), 1));
    signGeo.setAttribute('aArmR', new THREE.Float32BufferAttribute(new Float32Array(sCnt).fill(0), 1));
    signMesh = new THREE.Mesh(signGeo, signMat122);
    signMesh.castShadow = true; signMesh.frustumCulled = false; signMesh.name = 'heroSign';
  } catch (e) { signMesh = null; }

  // ---------- ФЛАГ ВЛАДЕЛЬЦА v7.5: багдроп-арт (deps.flagTexture) на развевающейся ткани, древко в поднятой руке ----------
  let flagGroup122 = null, flagClothMat122 = null;
  try {
    const flagTexDep122 = hp.flagTexture || null;
    if (flagTexDep122) {
      const grip122 = new THREE.Vector3(-0.455, 2.045, 0.088); // ладонь поднятой (-X) руки
      const poleDir122 = new THREE.Vector3(-0.22, 1, 0.10).normalize();
      flagGroup122 = new THREE.Group(); flagGroup122.name = 'heroFlagGroup122';
      const poleGeo122 = new THREE.CylinderGeometry(0.013, 0.015, 1.18, 10, 6);
      poleGeo122.applyMatrix4(new THREE.Matrix4().compose(grip122.clone().add(poleDir122.clone().multiplyScalar(0.03)), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), poleDir122), new THREE.Vector3(1, 1, 1)));
      { const pc122 = poleGeo122.attributes.position.count;
        poleGeo122.setAttribute('aSeed', new THREE.Float32BufferAttribute(new Float32Array(pc122).fill(SEED122), 1));
        poleGeo122.setAttribute('aArmR', new THREE.Float32BufferAttribute(new Float32Array(pc122).fill(1), 1)); }
      const poleMat122 = new THREE.MeshStandardMaterial({ color: 0x353b46, roughness: 0.38, metalness: 0.75 });
      poleMat122.onBeforeCompile = (sh) => injectGroove122(sh, false); // тот же sway, что у кисти, — древко не отрывается от ладони
      poleMat122.customProgramCacheKey = () => 'heroFlagPole122';
      const poleMesh122 = new THREE.Mesh(poleGeo122, poleMat122);
      poleMesh122.castShadow = true; poleMesh122.frustumCulled = false; poleMesh122.name = 'heroFlagPole';
      flagGroup122.add(poleMesh122);
      const clothVert122 = [
        'uniform float uTime, uKick, uSnare, uFlameIntensity;',
        'varying vec2 vUv75; varying vec3 vN75; varying vec3 vWp75;',
        'vec3 dispAt75(vec2 q){',
        '  float pin = q.x;',
        '  float w1 = sin(q.x * 7.5 - uTime * 6.0) * 0.13;',
        '  float wDiag = cos(q.y * 9.0 + q.x * 11.0 - uTime * 8.0) * 0.045;',
        '  float lagPh = uTime * 3.2 - q.x * 3.2;',
        '  float w2 = sin(lagPh) * (0.09 + 0.10 * clamp(uKick, 0.0, 1.0) + 0.06 * abs(sin(uTime * 7.3)));',
        '  float zz = (w1 + wDiag + w2) * pin * pin;',
        '  float droop = -pow(pin, 1.7) * 0.16 * (1.0 - uKick * 0.35);',
        '  return vec3(q.x * 1.05 * (1.0 - 0.05 * pin), (q.y - 0.5) * 0.60 + droop, zz);',
        '}',
        'void main(){',
        '  vUv75 = uv;',
        '  vec3 p0 = dispAt75(uv);',
        '  vec3 px = dispAt75(uv + vec2(1.0 / 28.0, 0.0));',
        '  vec3 py = dispAt75(uv + vec2(0.0, 1.0 / 16.0));',
        '  vec3 nrm = normalize(cross(px - p0, py - p0));',
        '  vec4 world75 = modelMatrix * vec4(p0, 1.0);',
        '  float heroH75 = clamp(world75.y / 1.80, 0.0, 1.0);', // group на y=0 в галерее/показе — sway как у кости
        '  float ph75 = 2.3325;',
        '  vec3 sway75 = vec3(sin(uTime * 0.9 + ph75) * 0.006 * smoothstep(0.3, 1.0, heroH75),',
        '    -uKick * 0.18 * smoothstep(0.10, 0.45, heroH75) + clamp(uSnare * 0.85 + uKick * 0.55, 0.0, 1.15) * 0.055 * smoothstep(0.65, 0.80, heroH75) * (0.75 + 0.25 * sin(uTime * 9.0 + ph75)),',
        '    uKick * 0.16 * pow(heroH75, 1.6) + sin(uTime * 0.7 + ph75 * 1.3) * 0.004 * heroH75);',
        '  world75.xyz += sway75;',
        '  vWp75 = world75.xyz;',
        '  vN75 = normalize(mat3(modelMatrix) * nrm);',
        '  gl_Position = projectionMatrix * viewMatrix * world75;',
        '}'
      ].join('\n');
      const clothFrag122 = [
        'uniform sampler2D uArtworkMap; uniform float uTime, uKick, uSnare, uFlameIntensity;',
        'varying vec2 vUv75; varying vec3 vN75; varying vec3 vWp75;',
        'void main(){',
        '  vec2 fuv = vUv75; if (!gl_FrontFacing) fuv.x = 1.0 - fuv.x;',
        '  vec3 tex = texture2D(uArtworkMap, fuv).rgb;',
        '  vec3 N = normalize(vN75); if (!gl_FrontFacing) N = -N;',
        '  vec3 V = normalize(cameraPosition - vWp75);',
        '  vec3 L = normalize(vec3(0.35, 0.75, 0.55));',
        '  float dif = max(dot(N, L), 0.0);',
        '  vec3 col = tex * 0.98 * (0.52 + 0.48 * dif);',
        '  float spec = pow(max(dot(reflect(-L, N), V), 0.0), 18.0);',
        '  float sheen = pow(1.0 - abs(dot(N, V)), 2.4);',
        '  col += vec3(1.0, 0.62, 0.38) * spec * 0.32 * (0.7 + uFlameIntensity * 0.5);',
        '  col += vec3(0.85, 0.30, 0.18) * sheen * (0.10 + uFlameIntensity * 0.3 + uSnare * 0.1);',
        '  gl_FragColor = vec4(col, 1.0);',
        '  #include <tonemapping_fragment>',
        '  #include <colorspace_fragment>',
        '}'
      ].join('\n');
      flagClothMat122 = new THREE.ShaderMaterial({ uniforms: { uArtworkMap: { value: flagTexDep122 }, uTime: U122.uTime, uKick: U122.uKick, uSnare: U122.uSnare, uFlameIntensity: U122.uFlameIntensity }, vertexShader: clothVert122, fragmentShader: clothFrag122, side: THREE.DoubleSide });
      const clothGeo122 = new THREE.PlaneGeometry(1, 1, 28, 16); clothGeo122.translate(0.5, 0, 0);
      const clothMesh122 = new THREE.Mesh(clothGeo122, flagClothMat122);
      clothMesh122.position.copy(grip122).add(poleDir122.clone().multiplyScalar(0.22));
      { const fly122 = new THREE.Vector3(-1, 0, 0.18).normalize(); // ткань летит влево от древка, край полотна — строго вдоль древка
        const zAx122 = new THREE.Vector3().crossVectors(fly122, poleDir122).normalize();
        const xAx122 = new THREE.Vector3().crossVectors(poleDir122, zAx122).normalize();
        clothMesh122.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(xAx122, poleDir122.clone(), zAx122)); }
      clothMesh122.frustumCulled = false; clothMesh122.renderOrder = 4; clothMesh122.name = 'heroFlagCloth';
      flagGroup122.add(clothMesh122);
    }
  } catch (e) { flagGroup122 = null; flagClothMat122 = null; }

  // ---------- ЯЗЫКИ ПЛАМЕНИ ИЗ ГЛАЗ v7.4: латhe-капли по направлению взгляда, аним. длина/изгиб/мерцание ----------
  let flameMesh = null, flameMat122 = null, flameGeoCrowd122 = null;
  try {
    const FL122 = 0.16;
    const prof122 = [[0.0012, 0], [0.010, 0.012], [0.0175, 0.038], [0.0145, 0.072], [0.0085, 0.105], [0.0032, 0.132], [0.0006, 0.152]];
    const oneFlame122 = new THREE.LatheGeometry(prof122.map(p => new THREE.Vector2(p[0], p[1])), 10);
    {
      const fp122 = oneFlame122.attributes.position, ft122 = new Float32Array(fp122.count);
      for (let i = 0; i < fp122.count; i++) ft122[i] = Math.min(1, Math.max(0, fp122.getY(i) / FL122));
      oneFlame122.setAttribute('aFlameT', new THREE.BufferAttribute(ft122, 1));
    }
    const parts122 = [];
    [-1, 1].forEach((s, ei) => {
      const g122 = oneFlame122.clone();
      const n122 = g122.attributes.position.count;
      const dir122 = new THREE.Vector3(s * 0.10, 0.42, 1).normalize();
      dir122.applyAxisAngle(new THREE.Vector3(0, 1, 0), HEAD_YAW122);
      dir122.applyAxisAngle(new THREE.Vector3(1, 0, 0), HEAD_PITCH122);
      const pos122 = hyr(s * 0.032, 1.674, 0.074);
      const quat122 = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir122);
      g122.applyMatrix4(new THREE.Matrix4().compose(pos122, quat122, new THREE.Vector3(1, 1, 1)));
      g122.setAttribute('aFlameSeed', new THREE.Float32BufferAttribute(new Float32Array(n122).fill(ei), 1));
      g122.setAttribute('aSeed', new THREE.Float32BufferAttribute(new Float32Array(n122).fill(SEED122), 1));
      { const fb122 = new Float32Array(n122 * 3), fd122 = new Float32Array(n122 * 3);
        for (let i = 0; i < n122; i++) { fb122[i * 3] = pos122.x; fb122[i * 3 + 1] = pos122.y; fb122[i * 3 + 2] = pos122.z; fd122[i * 3] = dir122.x; fd122[i * 3 + 1] = dir122.y; fd122[i * 3 + 2] = dir122.z; }
        g122.setAttribute('aFlameBase', new THREE.BufferAttribute(fb122, 3));
        g122.setAttribute('aFlameDir', new THREE.BufferAttribute(fd122, 3)); }
      parts122.push(g122);
    });
    const mergedFlame122 = new THREE.BufferGeometry();
    {
      const attrs122 = ['position', 'normal', 'uv', 'aFlameT', 'aFlameSeed', 'aSeed', 'aFlameBase', 'aFlameDir'];
      const arrays122 = {}; attrs122.forEach(a => arrays122[a] = []);
      const idx122 = []; let off122 = 0;
      parts122.forEach(g122 => {
        attrs122.forEach(a => { const arr = g122.attributes[a].array; for (let i = 0; i < arr.length; i++) arrays122[a].push(arr[i]); });
        const ia122 = g122.index.array; for (let i = 0; i < ia122.length; i++) idx122.push(ia122[i] + off122);
        off122 += g122.attributes.position.count;
      });
      const sz122 = { position: 3, normal: 3, uv: 2, aFlameT: 1, aFlameSeed: 1, aSeed: 1, aFlameBase: 3, aFlameDir: 3 };
      attrs122.forEach(a => mergedFlame122.setAttribute(a, new THREE.Float32BufferAttribute(arrays122[a], sz122[a])));
      mergedFlame122.setIndex(idx122);
      mergedFlame122.computeBoundingBox(); mergedFlame122.computeBoundingSphere();
    }
    const flameVert122 = [
      'attribute float aFlameT; attribute float aFlameSeed; attribute float aSeed;',
      'attribute vec3 aFlameBase; attribute vec3 aFlameDir;',
      'uniform float uTime; uniform float uKick; uniform float uFlameIntensity;',
      'varying float vT122; varying float vFlick122; varying vec3 vNorm122; varying vec3 vView122;',
      'void main(){',
      '  vT122 = aFlameT;',
      '  float ph122 = uTime * 15.0 + aSeed * 18.85 + aFlameSeed * 21.0;',
      '  float lenS122 = 0.82 + 0.22 * sin(ph122) + 0.10 * sin(ph122 * 2.7 + 1.3) + 0.38 * clamp(uKick, 0.0, 1.0) + 0.25 * clamp(uFlameIntensity, 0.0, 1.0);',
      '  vFlick122 = clamp(lenS122, 0.45, 1.9);',
      '  vec3 p122 = position;',
      '  float heroH122 = clamp(position.y / 1.80, 0.0, 1.0);', // v7.4: тот же sway/headbang, что у кости, — пламя сидит в глазницах
      '  float heroPh122 = aSeed * 6.28318;',
      '  p122.y -= uKick * 0.18 * smoothstep(0.10, 0.45, heroH122);',
      '  p122.z += uKick * 0.16 * pow(heroH122, 1.6);',
      '  p122.x += sin(uTime * 0.9 + heroPh122) * 0.006 * smoothstep(0.3, 1.0, heroH122);',
      '  p122.z += sin(uTime * 0.7 + heroPh122 * 1.3) * 0.004 * heroH122;',
      '  float along122 = dot(position - aFlameBase, aFlameDir);',
      '  p122 += aFlameDir * (along122 * (lenS122 - 1.0));', // длина языка от базы глаза
      '  float bend122 = aFlameT * aFlameT;',
      '  p122.x += sin(uTime * 11.0 + ph122 * 0.7 + aFlameT * 7.0) * 0.016 * bend122;', // изгиб кончика
      '  p122.z += cos(uTime * 9.0 + ph122 * 0.6 + aFlameT * 6.0) * 0.011 * bend122;',
      '  #ifdef USE_INSTANCING',
      '    vec4 wp122 = modelMatrix * instanceMatrix * vec4(p122, 1.0);',
      '  #else',
      '    vec4 wp122 = modelMatrix * vec4(p122, 1.0);',
      '  #endif',
      '  vNorm122 = normalize(mat3(modelMatrix) * normal);',
      '  vec4 mv122 = viewMatrix * wp122;',
      '  vView122 = -mv122.xyz;',
      '  gl_Position = projectionMatrix * mv122;',
      '}'
    ].join('\n');
    const flameFrag122 = [
      'uniform float uTime; uniform float uKick; uniform float uFlameIntensity;',
      'varying float vT122; varying float vFlick122; varying vec3 vNorm122; varying vec3 vView122;',
      'void main(){',
      '  float core122 = pow(clamp(1.0 - vT122, 0.0, 1.0), 1.35);',
      '  vec3 col122 = mix(vec3(1.0, 0.82, 0.38), vec3(1.0, 0.42, 0.07), smoothstep(0.0, 0.55, vT122));',
      '  col122 = mix(col122, vec3(0.85, 0.10, 0.02), smoothstep(0.5, 1.0, vT122));',
      '  float soft122 = pow(abs(dot(normalize(vNorm122), normalize(vView122))), 0.65);',
      '  float a122 = core122 * (0.35 + 0.65 * soft122) * clamp(vFlick122, 0.0, 1.6);',
      '  gl_FragColor = vec4(col122 * (0.75 + 0.9 * vFlick122), a122);',
      '  #include <tonemapping_fragment>',
      '  #include <colorspace_fragment>',
      '}'
    ].join('\n');
    flameMat122 = new THREE.ShaderMaterial({ uniforms: { uTime: U122.uTime, uKick: U122.uKick, uSnare: U122.uSnare, uFlameIntensity: U122.uFlameIntensity }, vertexShader: flameVert122, fragmentShader: flameFrag122, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    flameMesh = new THREE.Mesh(mergedFlame122, flameMat122);
    flameMesh.renderOrder = 9; flameMesh.frustumCulled = false; flameMesh.name = 'heroEyeFlames';
    flameGeoCrowd122 = mergedFlame122.clone();
  } catch (e) { flameMesh = null; flameMat122 = null; flameGeoCrowd122 = null; }

  // ---------- ТЛЕЮЩИЕ ИСКРЫ: 20 точек 0.015м от плеч/черепа вверх ----------
  let emberPts = null, emberMat122 = null;
  try {
    const EN = 20, ePos = [], eSeed = [];
    let es = 1234567; const ernd = () => { es = (es * 16807) % 2147483647; return (es - 1) / 2147483646; };
    for (let i = 0; i < EN; i++) {
      const top = i < 6;
      ePos.push(top ? (ernd() - 0.5) * 0.16 : (ernd() < 0.5 ? -1 : 1) * (0.10 + ernd() * 0.16),
        top ? 1.72 + ernd() * 0.08 : 1.44 + ernd() * 0.16,
        (ernd() - 0.5) * 0.16);
      eSeed.push(ernd());
    }
    const eGeo = new THREE.BufferGeometry();
    eGeo.setAttribute('position', new THREE.Float32BufferAttribute(ePos, 3));
    eGeo.setAttribute('aSeed', new THREE.Float32BufferAttribute(eSeed, 1));
    emberMat122 = new THREE.ShaderMaterial({
      uniforms: { uTime: U122.uTime, uKick: U122.uKick, uScale: { value: 900 } },
      vertexShader: [
        'attribute float aSeed;',
        'uniform float uTime; uniform float uKick; uniform float uScale;',
        'varying float vLife; varying float vSeed;',
        'void main(){',
        '  float speed = 0.045 + fract(aSeed * 7.31) * 0.040;',
        '  float life = fract(uTime * speed + aSeed * 9.17);',
        '  vLife = life; vSeed = aSeed;',
        '  vec3 p = position;',
        '  p.y += life * (0.40 + fract(aSeed * 3.7) * 0.28);',
        '  p.x += sin(uTime * (0.8 + fract(aSeed * 5.3)) + aSeed * 40.0 + life * 5.0) * 0.035 * life;',
        '  p.z += cos(uTime * 0.7 + aSeed * 31.0) * 0.025 * life;',
        '  float hE = clamp(p.y / 1.80, 0.0, 1.0);',
        '  p.y -= uKick * 0.11 * smoothstep(0.10, 0.45, hE);',
        '  vec4 mv = modelViewMatrix * vec4(p, 1.0);',
        '  gl_PointSize = clamp(uScale * 0.015 * (1.0 - life * 0.55) / max(0.1, -mv.z), 1.0, 16.0);',
        '  gl_Position = projectionMatrix * mv;',
        '}'
      ].join('\n'),
      fragmentShader: [
        'uniform float uKick;',
        'varying float vLife; varying float vSeed;',
        'void main(){',
        '  vec2 cE = gl_PointCoord - 0.5;',
        '  float aE = smoothstep(0.5, 0.05, length(cE));',
        '  float fadeE = smoothstep(0.0, 0.15, vLife) * (1.0 - smoothstep(0.55, 1.0, vLife));',
        '  vec3 colE = mix(vec3(1.0, 0.16, 0.04), vec3(1.0, 0.62, 0.12), fract(vSeed * 13.7));',
        '  colE *= 0.75 + uKick * 0.9;',
        '  gl_FragColor = vec4(colE, aE * fadeE * 0.85);',
        '  #include <tonemapping_fragment>',
        '  #include <colorspace_fragment>',
        '}'
      ].join('\n'),
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
    });
    emberPts = new THREE.Points(eGeo, emberMat122);
    emberPts.frustumCulled = false; emberPts.renderOrder = 8; emberPts.name = 'heroEmbers';
  } catch (e) { emberPts = null; }

  // ---------- контактная тень + рубиновое отражение баннера на мокром асфальте ----------
  let shadowMesh = null, reflectMesh = null;
  try {
    if (mkCanvas && mkTex) {
      const sc2 = mkCanvas(128, 128); const sg = sc2.getContext('2d');
      const grd = sg.createRadialGradient(64, 64, 4, 64, 64, 62);
      grd.addColorStop(0, 'rgba(0,0,0,0.62)'); grd.addColorStop(0.6, 'rgba(0,0,0,0.30)'); grd.addColorStop(1, 'rgba(0,0,0,0)');
      sg.fillStyle = grd; sg.fillRect(0, 0, 128, 128);
      const sGeo = new THREE.PlaneGeometry(1.25, 0.85); sGeo.rotateX(-Math.PI / 2);
      shadowMesh = new THREE.Mesh(sGeo, new THREE.MeshBasicMaterial({ map: mkTex(sc2, false, 4), transparent: true, depthWrite: false, opacity: 0.9 }));
      shadowMesh.position.set(0, 0.006, 0.07); shadowMesh.renderOrder = 1; shadowMesh.name = 'heroContactShadow';
      const rcv = mkCanvas(128, 128); const rg2 = rcv.getContext('2d');
      const rgrd = rg2.createRadialGradient(64, 64, 2, 64, 64, 62);
      rgrd.addColorStop(0, 'rgba(255,26,42,0.50)'); rgrd.addColorStop(0.55, 'rgba(255,26,42,0.16)'); rgrd.addColorStop(1, 'rgba(255,26,42,0)');
      rg2.fillStyle = rgrd; rg2.fillRect(0, 0, 128, 128);
      const rGeo = new THREE.PlaneGeometry(1.30, 0.80); rGeo.rotateX(-Math.PI / 2);
      reflectMesh = new THREE.Mesh(rGeo, new THREE.MeshBasicMaterial({ map: mkTex(rcv, false, 4), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.85 }));
      reflectMesh.position.set(0.48, 0.009, 0.30); reflectMesh.renderOrder = 2; reflectMesh.name = 'heroSignReflection';
    }
  } catch (e) { shadowMesh = null; reflectMesh = null; }

  const group = new THREE.Group();
  group.name = 'heroSkeletonGroup';
  group.add(mesh);
  if (signMesh) group.add(signMesh);
  if (flameMesh) group.add(flameMesh);
  if (flagGroup122) group.add(flagGroup122);
  if (emberPts) group.add(emberPts);
  if (shadowMesh) group.add(shadowMesh);
  if (reflectMesh) group.add(reflectMesh);
  group.scale.set(1, 1, 1); // v7 Phase1: корень 1.0, геометрия сразу на 1.800
  const bb = geo.boundingBox;
  return {
    group, mesh, signMesh, embers: emberPts, emberMat: emberMat122, shadowMesh, reflectMesh,
    material: boneMat122, signMaterial: signMat122, uniforms: U122, boneMaps: heroBoneMaps122, flameMesh, flameMat: flameMat122, flameGeoCrowd: flameGeoCrowd122, flagGroup: flagGroup122, flagClothMat: flagClothMat122, // v6 PBR
    info: {
      tris: tris122,
      height: bb ? +((bb.max.y - bb.min.y)).toFixed(3) : 0, // v7: bbox без скейла (поднятая кисть выше анатомической высоты)
      topY: bb ? +(bb.max.y).toFixed(3) : 0,
      width: bb ? +(bb.max.x - bb.min.x).toFixed(3) : 0,
      depth: bb ? +(bb.max.z - bb.min.z).toFixed(3) : 0,
      signTris: signMesh ? Math.round((signMesh.geometry.index ? signMesh.geometry.index.count : signMesh.geometry.attributes.position.count) / 3) : 0,
      embers: emberPts ? emberPts.geometry.attributes.position.count : 0
    }
  };
}

  // === PATCH122 HERO BUILDER END ===
  function buildCityEnvironmentTex() {
    try {
      const sc = new THREE.Scene();
      const geo = new THREE.SphereGeometry(10, 16, 12);
      const cols = [];
      const pa = geo.attributes.position;
      const cTop = new THREE.Color(0x39434f), cHor = new THREE.Color(0x8b95a1), cGnd = new THREE.Color(0x2c2c2c);
      const tmp = new THREE.Color();
      if (pa && pa.getY) {
        for (let i = 0; i < pa.count; i++) {
          const y = pa.getY(i) / 10;
          if (y > 0) tmp.copy(cHor).lerp(cTop, Math.pow(y, 0.7));
          else tmp.copy(cHor).lerp(cGnd, Math.min(1, -y * 2));
          cols.push(tmp.r, tmp.g, tmp.b);
        }
        geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
      }
      const sky = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ side: THREE.BackSide, vertexColors: true }));
      sc.add(sky);
      const gnd = new THREE.Mesh(new THREE.CircleGeometry(9, 16), new THREE.MeshBasicMaterial({ color: 0x35383c }));
      gnd.rotation.x = -Math.PI / 2; gnd.position.y = -2;
      sc.add(gnd);
      const glow = new THREE.Mesh(new THREE.PlaneGeometry(3, 2), new THREE.MeshBasicMaterial({ color: 0xffb36b }));
      glow.position.set(6, 1, -6);
      if (glow.lookAt) glow.lookAt(0, 0, 0);
      sc.add(glow);
      const pm = new THREE.PMREMGenerator(renderer);
      const tex = pm.fromScene(sc, 0.04).texture;
      pm.dispose();
      return tex;
    } catch (e) { return null; }
  }
  let crowdPersons = [], crowdMeshes = [], performerHead = null, crowdAO = null, crowdPoster = null;
  let soulMat = null, soulPoints = null; // патч31: эфирная толпа частиц
  let flameMat = null, flamePoints = null; // патч43/48: билборд-пламя удалено патчем48 (debug flames=0)
  let shellMat = null, ghostMesh = null, glowMesh = null;

  // Joint-local geometry: the three meshes for any part share exactly the same pivots.
  function makeAudience(level) {
    const fine=level===2, near=level>0, n=[5,8,14][level];
    const parts={}, V=(...a)=>new THREE.Vector3(...a);
    let part;
    function start(name){part=parts[name]={p:[],n:[],a:[],idx:[]};}
    function add(g,x=0,y=0,z=0,shade=1,rx=0,ry=0,rz=0){
      g.rotateX(rx);g.rotateY(ry);g.rotateZ(rz);g.translate(x,y,z);
      const pa=g.attributes.position,na=g.attributes.normal,off=part.p.length/3;
      for(let i=0;i<pa.count;i++){
        part.p.push(pa.getX(i),pa.getY(i),pa.getZ(i));
        part.n.push(na.getX(i),na.getY(i),na.getZ(i));part.a.push(shade);
      }
      const ii=g.index;
      for(let i=0;i<(ii?ii.count:pa.count);i++)part.idx.push(off+(ii?ii.getX(i):i));
      g.dispose();
    }
    function bulb(x,y,z,w,h,d,shade=1,tilt=0,seg=n){
      add(new THREE.SphereGeometry(1,seg,Math.max(3,Math.floor(seg*.67))).scale(w,h,d),x,y,z,shade,0,0,tilt);
    }
    function curve(points,r,shade=1,steps=near?8:4,rad=fine?8:near?5:3){
      add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map(q=>V(...q))),steps,r,rad,false),0,0,0,shade);
    }
    function shaft(x,z,len,r,end,shade=1,slant=0){
      const shape=near?[[0,0],[end*.88,0],[end,.045],[end*.8,.105],[r,.24],[r*.89,.55],[r,.77],[end*.85,.91],[end,.96],[end*.78,1],[0,1]]:[[end,0],[r,.22],[r,.76],[end,1]];
      const g=new THREE.LatheGeometry(shape.map(([w,y])=>new THREE.Vector2(w,len*y)),n);
      const pa=g.attributes.position;
      for(let i=0;i<pa.count;i++){
        const f=pa.getY(i)/len;pa.setX(i,pa.getX(i)+Math.sin(f*Math.PI)*slant);
        pa.setZ(i,pa.getZ(i)*.88+Math.sin(f*Math.PI)*r*.34);
      }
      add(g,x,0,z,shade);
    }
    start('skull');
    // Sculpted cranial vault, recessed orbits, temples, zygomatic arches and nasal aperture.
    const rad=[12,24,52][level], vault=new THREE.SphereGeometry(1,rad,Math.floor(rad*.76));
    const pos=vault.attributes.position;
    for(let i=0;i<pos.count;i++){
      const x=pos.getX(i),y=pos.getY(i),z=pos.getZ(i),ax=Math.abs(x);
      const bell=(a,b,w,h)=>Math.exp(-((ax-a)**2/w**2+(y-b)**2/h**2))*Math.max(z,0);
      const eye=bell(.41,-.16,.31,.26),brow=bell(.43,.11,.44,.17),temple=bell(.82,-.10,.28,.26);
      const chin=Math.max(0,-y-.18);
      pos.setXYZ(i,x*(.091-.032*chin-.012*temple),.125+y*.107,
        -.018+z*.108+.013*brow-.045*eye+.014*bell(.68,-.38,.26,.18)-.023*bell(0,-.49,.18,.26)+.035*chin);
    }
    vault.computeVertexNormals();add(vault);
    for(const s of [-1,1]){
      bulb(.036*s,.107,.068,.025,.024,.016,.045,-s*.13);
      bulb(.036*s,.106,.084,.0075,.009,.005,-1);
      if(near){
        curve([[.009*s,.125,.089],[.034*s,.136,.092],[.057*s,.127,.078],[.066*s,.107,.063]],.007,1.04);
        curve([[.009*s,.108,.086],[.022*s,.085,.085],[.051*s,.084,.078],[.067*s,.097,.063],[.073*s,.092,.012]],.0065,.88);
        curve([[.069*s,.11,.008],[.079*s,.079,.031],[.063*s,.069,.056],[.036*s,.062,.073]],.009,.9);
        bulb(s*.077,.08,-.021,.012,.02,.016,.65);
      }
      bulb(s*.008,.074,.092,.008,.015,.006,.05,s*.24);
      if(fine){
        curve([[s*.006,.207,-.078],[s*.036,.181,-.096],[s*.042,.175,-.095],[s*.053,.157,-.099],[s*.071,.142,-.081]],.0011,.39,15,4);
        curve([[s*.01,.171,-.117],[s*.023,.16,-.116],[s*.044,.13,-.111],[s*.064,.096,-.085]],.001,.5,14,4);
      }
    }
    bulb(0,.098,.089,.009,.024,.011,.97);
    bulb(0,.058,.068,.044,.019,.027,.88);
    bulb(0,.036,.056,.046,.023,.023,.08);
    if(fine)curve([[0,.231,-.028],[.004,.218,-.07],[-.002,.199,-.097],[.004,.177,-.114],[-.002,.161,-.12],[0,.146,-.124]],.001,.43,20,4);
    for(let row=0;row<2;row++){
      if(row){
        start('jaw');
        curve([[-.063,.083,0],[-.062,.039,.017],[-.044,.016,.051],[0,.008,.082],[.044,.016,.051],[.062,.039,.017],[.063,.083,0]],.011,.86,near?24:8);
        bulb(0,.011,.078,.028,.013,.012,.96);
      }
      if(near)for(let k=-6;k<6;k++){
        const a=(k+.5)*.181;
        bulb(Math.sin(a)*.045,row?.024:.042,.052+.037*Math.cos(a),.0043,.009,.005,1.14,0,fine?8:5);
      }
    }
    start('chest');
    // Ribs sweep from the thoracic vertebrae down to the sternum.
    const count=fine?12:near?11:9;
    for(let i=0;i<count;i++){
      const u=i/(count-1),y=.373-u*.241,w=.094+.09*Math.sin(.28+u*2.35),d=.084+.044*Math.sin(u*2.55);
      for(const s of [-1,1]){
        const rib=[[s*.014,y,-.074],[s*w*.61,y+.004,-d*.83],[s*w,y-.032,-.01],[s*w*.82,y-.062,d*.64],[s*(u>.75?w*.52:.017),y-.07-u*.026,d*.96]];
        curve(rib,near?.0082:.0101,.78+.17*Math.sin(u*3.1),[5,10,19][level]);
      }
    }
    for(let i=0;i<(near?18:9);i++){
      const u=i/(near?17:8),y=-.087+u*.571,z=-.049-.04*Math.sin(u*3.4);
      bulb(0,y,z,.027-u*.01,near?.019:.036,.022,.78,0,fine?10:6);
      if(near){
        bulb(0,y,z-.024,.01,.012,.023,.93,0,7);
        if(fine)bulb(0,y,z-.007,.038,.009,.011,.83,0,8);
      }
    }
    bulb(0,.239,.116,.021,.111,.014,1);
    for(const s of [-1,1]){
      curve([[0,.342,.107],[s*.088,.371,.086],[s*.164,.393,.038],[s*.203,.37,.002]],.012,.98);
      bulb(s*.201,.373,0,.03,.028,.028,.84);
      if(near){
        const blade=new THREE.Shape();blade.moveTo(-.051,.045);blade.quadraticCurveTo(-.06,.02,-.018,-.103);blade.quadraticCurveTo(.019,-.054,.064,.043);blade.quadraticCurveTo(.026,.066,-.051,.045);
        const bg=new THREE.ExtrudeGeometry(blade,{depth:.008,bevelSegments:2,bevelThickness:.004,bevelSize:.004,curveSegments:fine?6:3});
        bg.scale(s,1,1);add(bg,s*.097,.303,-.111,.84,0,s*.32,s*-.16);
        curve([[s*.048,.321,-.135],[s*.106,.326,-.121],[s*.156,.35,-.091],[s*.195,.373,-.032]],.009,1.05);
      }
    }
    start('hips');
    for(const s of [-1,1]){
      bulb(s*.093,.042,-.023,.074,.075,.025,.88,-s*.5);
      curve([[s*.039,.071,-.034],[s*.121,.096,-.031],[s*.143,.049,.004],[s*.112,-.013,.018],[s*.067,-.063,.057],[0,-.037,.067]],.018,.92,near?16:6);
      curve([[s*.113,.004,.002],[s*.052,.004,.045],[0,-.037,.067]],.014,.72);
    }
    bulb(0,.042,-.043,.05,.074,.023,.68);
    start('upper');shaft(0,0,.298,.0145,.024,1,.005);bulb(0,.296,0,.024,.02,.022,.87);
    start('lower');shaft(-.012,0,.259,.009,.014,.96,-.006);shaft(.012,.002,.259,.009,.013,.84,.005);
    start('thigh');shaft(0,0,.441,.019,.031,.96,.01);bulb(0,.44,0,.036,.029,.03,.98);
    start('shin');shaft(-.006,0,.451,.017,.025,.95);shaft(.019,-.009,.451,.008,.012,.79,.006);
    start('foot');bulb(0,-.034,0,.038,.037,.057,.83);
    for(let i=0;i<5;i++){const x=(i-2)*.017;curve([[x*.43,-.024,.012],[x,-.045,.103],[x*1.14,-.066,.18-Math.abs(x)]],.008,.91,3,4);}
    for(let fist=0;fist<3;fist++){
      start(fist===2?'horns':fist?'grasp':'hand');
      bulb(0,.008,0,.028,.018,.019,.9);
      for(let i=0;i<4;i++){
        const x=(i-1.5)*.016,tip=.137-.012*Math.abs(i-1);
        curve([[x*.62,.01,0],[x,.048,0],[x,.067,0]],.0066,.98,3,5);
        const folded=fist===1 || (fist===2 && (i===1 || i===2));
        const path=folded?[[x,.064,0],[x,.084,.026],[x,.076,.05],[x,.049,.046]]:[[x,.064,0],[x*1.32,.097,.009],[x*1.56,tip,.027]];
        curve(path,.0059,1,near?6:3,5);
        if(near){bulb(x,.065,0,.009,.009,.009,1,0,6);bulb(...path[1],.007,.007,.007,.91,0,6);}
      }
      curve([[.019,.018,0],[.041,.039,.019],[fist?.018:.059,.063,.029]],.008,.89,5,5);
    }
    const result={};
    for(const [name,b] of Object.entries(parts)){
      const geo=new THREE.BufferGeometry();
      geo.setAttribute('position',new THREE.Float32BufferAttribute(b.p,3));
      geo.setAttribute('normal',new THREE.Float32BufferAttribute(b.n,3));
      geo.setAttribute('mineral',new THREE.Float32BufferAttribute(b.a,1));geo.setIndex(b.idx);
      geo.computeBoundingSphere();result[name]=geo;
    }
    return result;
  }

  let audienceRig=null;
  function buildAudienceRig(){
    const cv=makeCanvas(512,512),ctx=cv.getContext('2d'),im=ctx.createImageData(512,512);
    let seed=127;
    function random(){seed=(1664525*seed+1013904223)>>>0;return seed/4294967296;}
    const field=new Float32Array(512*512);
    for(const scale of [64,32,16,8,4,2,1]){
      const size=512/scale, cells=Float32Array.from({length:size*size},random);
      const sample=(x,y)=>cells[(y%size)*size+x%size];
      for(let y=0;y<512;y++)for(let x=0;x<512;x++){
        const i=Math.floor(x/scale),j=Math.floor(y/scale),u=x/scale-i,v=y/scale-j;
        field[y*512+x]+=lerp(lerp(sample(i,j),sample(i+1,j),u),lerp(sample(i,j+1),sample(i+1,j+1),u),v)-.5;
      }
    }
    for(let i=0;i<field.length;i++){
      const pore=random();
      im.data.set([clamp(181+field[i]*39,0,255),pore<.047?38:clamp(218+field[i]*25+20*pore,0,255),0,255],i*4);
    }
    ctx.putImageData(im,0,0);
    for(let i=0;i<56;i++){
      let x=random()*512,y=random()*512,angle=random()*6.28;
      ctx.beginPath();ctx.moveTo(x,y);
      for(let j=0;j<13;j++){angle+=random()-.5;x+=Math.cos(angle)*4;y+=Math.sin(angle)*4;ctx.lineTo(x,y);}
      ctx.lineWidth=.5+random();ctx.strokeStyle='rgba(43,38,0,0.42)';ctx.stroke();
    }
    const map=new THREE.CanvasTexture(cv);map.wrapS=map.wrapT=THREE.RepeatWrapping;
    const material=new THREE.ShaderMaterial({uniforms:{patina:{value:map},pulse:{value:0},fire:{value:0}},side:THREE.DoubleSide,
      vertexShader:"attribute float mineral;\nvarying vec3 vLocal,vSurface,vNormalW,vPoint;\nvarying float vBone;\nvoid main(){\n  vec4 wp=modelMatrix*instanceMatrix*vec4(position,1.);\n  vPoint=wp.xyz;\n  vLocal=position;vSurface=normal;\n  vNormalW=normalize(mat3(modelMatrix)*mat3(instanceMatrix)*normal);\n  vBone=mineral;\n  gl_Position=projectionMatrix*viewMatrix*wp;\n}",fragmentShader:"uniform sampler2D patina;\nuniform float pulse, fire;\nvarying vec3 vLocal,vSurface,vNormalW,vPoint;\nvarying float vBone;\nvoid main(){\n  vec3 n=normalize(vNormalW)*(gl_FrontFacing?1.:-1.);\n  vec3 viewDir=normalize(cameraPosition-vPoint);\n  vec3 weights=pow(abs(vSurface),vec3(3.));\n  weights/=max(dot(weights,vec3(1.)),.001);\n  vec3 q=vLocal*5.2;\n  vec3 detail=texture2D(patina,q.xy).rgb*weights.z+texture2D(patina,q.yz).rgb*weights.x+texture2D(patina,q.zx).rgb*weights.y;\n  vec3 alabaster=mix(vec3(.255,.205,.152),vec3(.80,.78,.70),detail.r);\n  alabaster*=mix(.48,1.05,detail.g);\n  float occlusion=clamp(vBone,0.,1.15);\n  float facing=max(dot(n,viewDir),0.);\n  float rim=pow(1.-facing,3.);\n  vec3 key=normalize(vec3(-.48,.88,-.36));\n  vec3 back=normalize(vec3(.32,.54,.91));\n  float a=max(dot(n,key),0.),b=max(dot(n,back),0.);\n  vec3 cold=vec3(.48,.66,1.);\n  vec3 hot=vec3(1.,.21,.055);\n  float stage=.55+.47*pulse+.24*fire;\n  vec3 indirect=mix(vec3(.045,.033,.036),vec3(.225,.247,.305),clamp(.5+.5*n.y,0.,1.));\n  vec3 c=alabaster*occlusion*(indirect+cold*a*.91+hot*b*stage*.80);\n  c+=occlusion*(.22*cold*pow(max(dot(n,normalize(key+viewDir)),0.),20.)+rim*(.21*cold+.67*hot*b*stage));\n  if(vBone<0.)c=vec3(1.,.14,.012)*(1.6+pulse*1.35)+vec3(1.,.65,.21)*pow(facing,4.);\n  float dist=length(cameraPosition-vPoint);\n  c=mix(c,vec3(.035,.025,.032),.42*smoothstep(9.,31.,dist));\n  gl_FragColor=vec4(c,1.);\n  #include <tonemapping_fragment>\n  #include <colorspace_fragment>\n}"});
    const levels=[];
    for(let level=0;level<3;level++){
      const meshes={};
      for(const [name,geo] of Object.entries(makeAudience(level))){
        const m=new THREE.InstancedMesh(geo,material,2*crowdPersons.length);
        m.name='Audience '+name+' '+level;m.count=0;m.frustumCulled=false;
        m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);cityGroup.add(m);meshes[name]=m;
      }
      levels.push(meshes);
    }
    if(ghostMesh)ghostMesh.visible=false;
    if(glowMesh)glowMesh.visible=false;
    const stats={count:crowdPersons.length,visible:0,levels:[0,0,0]};
    window.__heroCrowd122=stats;
    return {levels,material,stats};
  }

  function poseAudience(t){
    if(!audienceRig)return;
    const {levels,material}=audienceRig,g=groove;
    const state=poseAudience.pool||(poseAudience.pool={
      m:Array.from({length:16},()=>new THREE.Matrix4()),e:new THREE.Euler(),
      v:Array.from({length:10},()=>new THREE.Vector3()), q:new THREE.Quaternion(),up:new THREE.Vector3(0,1,0),
      one:new THREE.Vector3(1,1,1),local:new THREE.Matrix4(),dir:new THREE.Vector3(),cam:new THREE.Vector3()
    });
    const [root,pelvis,chest,head,jaw,upper,lower,hand,leg,foot,prop,cloth,turn]=state.m;
    const [hip,ankle,knee,mid,bend,grip,axis]=state.v;
    const {local,q,e,dir}=state;
    for(const tier of levels)for(const m of Object.values(tier))m.count=0;
    material.uniforms.pulse.value=g.kick*.74+g.clap*.26;
    material.uniforms.fire.value=flameEnvGlobal||0;
    const wave=flagClothMesh?.geometry.attributes.aWave;
    const direction=camera?camera.getWorldDirection(state.cam):state.cam.set(0,0,1);
    const eye=camera?camera.position:state.up;
    const fovScale=camera?Math.tan(camera.fov*Math.PI/360)*camera.aspect+.28:2;
    const music=.22+.78*g.drive;
    const clock=g.phase*Math.PI;
    let group;
    function put(name,matrix){const mesh=group[name];mesh.setMatrixAt(mesh.count++,matrix);}
    function joint(out,parent,x,y,z,rx=0,ry=0,rz=0){
      local.makeRotationFromEuler(e.set(rx,ry,rz,'YXZ')).setPosition(x,y,z);
      return out.multiplyMatrices(parent,local);
    }
    function limb(start,end,name){
      dir.subVectors(end,start).normalize();q.setFromUnitVectors(state.up,dir);
      local.compose(start,q,state.one);leg.multiplyMatrices(root,local);put(name,leg);
    }
    for(let i=0;i<crowdPersons.length;i++){
      const p=crowdPersons[i],s=(i*.61803398875)%1,style=i%6;
      const dx=p.x-eye.x,dz=p.z-eye.z,dist=Math.hypot(dx,dz);
      const alongView=dx*direction.x+dz*direction.z;
      const sideView=Math.abs(dx*direction.z-dz*direction.x);
      const visible=alongView>-1.2 && sideView<1.6+Math.max(0,alongView+1.25)*fovScale;
      const carrier=p.flagIdx93!==undefined, poster=p.posterIdx!==undefined;
      if(!visible&&!carrier&&!poster)continue;
      let level=dist<(mobileLite?1.7:3.4)?2:dist<(mobileLite?5:8.5)?1:0;
      if(p.rigLevel!==undefined&&Math.abs(dist-(level===2||p.rigLevel===2?(mobileLite?1.7:3.4):(mobileLite?5:8.5)))<.24)level=p.rigLevel;
      p.rigLevel=level; group=levels[level];
      const ph=clock-(.035*(88-p.z)+.28*s),beat=ph*2;
      const waveLR=Math.sin(ph), peak=.5+.5*Math.cos(beat-.25);
      const grooveHit=music*(.68*peak+.32*g.kick);
      const counter=Math.sin(ph*.5+p.ph);
      const push=music*(.38+.62*(.5+.5*Math.sin(ph*.25+p.ph)));
      const weight=.049*waveLR*music+.013*counter;
      const yaw=p.ry+.15*counter+.12*Math.sin(ph*.5+i)*music;
      root.makeRotationY(yaw).scale(axis.set(p.sXZ,p.sY,p.sXZ)).setPosition(p.x,p.baseY||0,p.z);
      const y=.925-(.057+.058*s)*grooveHit-.014*(1+counter);
      joint(pelvis,root,weight,y,0,.03,0,-.055*waveLR*music);put('hips',pelvis);
      for(let side=-1;side<=1;side+=2){
        hip.set(.096*side,0,0).applyAxisAngle(axis.set(0,0,1),-.055*waveLR*music);hip.x+=weight;hip.y+=y;
        ankle.set(side*(.174+.045*s),.073,side*.052*Math.sin(i));
        axis.subVectors(ankle,hip);const length=axis.length();axis.normalize();
        const along=(length*length+.441*.441-.451*.451)/(2*length);
        mid.copy(hip).addScaledVector(axis,along);
        bend.set(side*.24,0,1);bend.addScaledVector(axis,-bend.dot(axis)).normalize();
        knee.copy(mid).addScaledVector(bend,Math.sqrt(Math.max(0,.441*.441-along*along)));
        limb(hip,knee,'thigh');limb(knee,ankle,'shin');
        joint(foot,root,ankle.x,ankle.y,ankle.z,0,side*.15);put('foot',foot);
      }
      const torso=.075+grooveHit*(style===2?.32:.16)+.055*counter;
      joint(chest,pelvis,0,.16,0,torso,.17*waveLR*music,-.084*waveLR*music);put('chest',chest);
      const look=(s-.5)*.8+.41*Math.sin(ph*.27+p.ph)+(style===3?.47*counter:0);
      joint(head,chest,0,.463,-.036,-.17+.24*music*Math.cos(beat-.66)+.055*counter,look,.085*counter);put('skull',head);
      joint(turn,head,0,.08,0,.045+.20*push*peak+.12*g.clap);
      joint(jaw,turn,0,-.08,0);put('jaw',jaw);
      for(let side=-1;side<=1;side+=2){
        const holding=side<0&&(carrier||poster);
        if(style===5 && !carrier && !poster){
          // Solve a two-link chain from the shoulder to the palm. Hands touch on the downbeat.
          const open=(1-Math.pow(.5+.5*Math.cos(beat),3))*music;
          hip.set(side*.201,.373,0);
          ankle.set(side*(.021+.293*open),.522+.054*counter,.371-.12*open);
          axis.subVectors(ankle,hip);
          const length=axis.length(),along=(length*length+.298*.298-.259*.259)/(2*length);
          axis.normalize();bend.set(side*.85,-1,.12);bend.addScaledVector(axis,-bend.dot(axis)).normalize();
          mid.copy(hip).addScaledVector(axis,along).addScaledVector(bend,Math.sqrt(Math.max(0,.298*.298-along*along)));
          dir.subVectors(mid,hip).normalize();q.setFromUnitVectors(state.up,dir);
          local.compose(hip,q,state.one);upper.multiplyMatrices(chest,local);put('upper',upper);
          dir.subVectors(ankle,mid).normalize();q.setFromUnitVectors(state.up,dir);
          local.compose(mid,q,state.one);lower.multiplyMatrices(chest,local);put('lower',lower);
          joint(hand,chest,ankle.x,ankle.y,ankle.z,.17,-side*1.57,side*.08);put('hand',hand);continue;
        }
        const swing=side*waveLR;
        let lift=.25+.42*(1-push),forward=.20+.18*counter,flex=.22+.4*(1-peak);
        if(holding){
          lift=.26+.26*music+.19*swing;forward=.23+.17*music*Math.sin(ph+.32);flex=.36+.23*peak;
        }else if(style===0){
          lift=.34+.59*(1-peak)*music;forward=.29+.28*swing*music;flex=.24+.91*(1-peak)*music;
        }else if(style===1||style===5){
          const drive=.5+.5*Math.cos(ph+(side>0?Math.PI:0));
          lift=.30+1.54*(1-drive)*music;forward=.39+.33*drive;flex=.32+.91*(1-drive);
        }else if(style===2){
          lift=1.44+.62*swing*music;forward=.68+.23*counter;flex=1.12+.36*peak;
        }else if(style===3){
          lift=.55+.47*music*Math.sin(ph+.6*side);forward=.34+.39*Math.sin(beat-.35)*music;flex=.45+.4*peak;
        }else{
          lift=.34+.78*(1-peak);forward=.22+.24*peak;flex=.36+.58*(1-peak);
        }
        // All segments pivot rigidly at the end of their parent bone.
        joint(upper,chest,side*.201,.373,0,forward,0,-side*lift);put('upper',upper);
        joint(lower,upper,0,.298,0,-flex*.50,0,side*flex*.87);put('lower',lower);
        joint(hand,lower,0,.259,0,.19*Math.sin(beat-.35),side*.16,side*.1*counter);
        put(holding || style===1?'grasp':(style===3 || (side>0 && style===0))?'horns':'hand',hand);
        if(!holding)continue;
        grip.set(0,.058,.022).applyMatrix4(hand);
        if(!p.grip)p.grip=new THREE.Vector3();p.grip.copy(grip);
        const sideFlag=p.flagSide93||1;
        const tilt=carrier?sideFlag*.16+music*(.46*Math.sin(ph-.38)+.13*Math.sin(beat-.62)):music*.23*waveLR;
        prop.makeRotationFromEuler(e.set(.08+.18*music*Math.sin(ph+.7),yaw+.10*counter,tilt,'YXZ'));
        prop.scale(axis.set(p.sXZ,p.sY,p.sXZ)).setPosition(grip);
        if(carrier&&flagPoleMesh&&flagClothMesh){
          const delta=clamp(t-(p.lastFlagTime??t),.006,.14);
          const vel=clamp((tilt-(p.lastTilt??tilt))/delta,-4,4);
          p.lastFlagTime=t;p.lastTilt=tilt;
          p.flow=lerp(p.flow||0,vel,1-Math.exp(-delta*9));
          if(wave)wave.setX(p.flagIdx93,p.flow);
          joint(cloth,prop,0,-.12,0);flagPoleMesh.setMatrixAt(p.flagIdx93,cloth);
          joint(cloth,prop,0,1.955,0);flagClothMesh.setMatrixAt(p.flagIdx93,cloth);
        }else if(poster&&crowdPoster){
          joint(cloth,prop,0,.18,0);crowdPoster.setMatrixAt(p.posterIdx,cloth);
        }
      }
    }
    for(const tier of levels)for(const mesh of Object.values(tier)){
      mesh.visible=mesh.count>0;
      if(mesh.visible)mesh.instanceMatrix.needsUpdate=true;
    }
    for(let i=0;i<levels.length;i++)audienceRig.stats.levels[i]=levels[i].skull.count;
    audienceRig.stats.visible=levels[0].skull.count+levels[1].skull.count+levels[2].skull.count;
    if(wave)wave.needsUpdate=true;
    for(const mesh of [crowdPoster,flagPoleMesh,flagClothMesh])if(mesh)mesh.instanceMatrix.needsUpdate=true;
  }

  let crowdMistTexs = []; // патч35: текстуры красного тумана у ног толпы // патч32: призрачная Fresnel-оболочка + свет под ногами
  function buildFinale(maxAniso) {
    const axisX = sectionAt(160).cx;
    const columnSpan=27.3, columnRadius=.95, facadeScale=1.08;
    const screenWidth=(columnSpan+2*columnRadius)*facadeScale;
    const screenEdge=screenWidth/2+.24;
    cityEnvTex = buildCityEnvironmentTex();
    /* --- земля площади (гранитные плиты под асфальтовой текстурой) --- */
    {
      const stoneMaps = {
        map: cityTex('stone_color.jpg', true, maxAniso),
        normalMap: cityTex('stone_normal.jpg', false, maxAniso),
        roughnessMap: cityTex('stone_roughness.jpg', false, maxAniso),
      };
      const g = new THREE.PlaneGeometry(96, 84);
      const uv = g.attributes.uv;
      if (uv && uv.setXY) for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 46, uv.getY(i) * 40); // v7.17: мельче тексель площади — резче камень
      const ground = new THREE.Mesh(g, new THREE.MeshStandardMaterial({
        map: stoneMaps.map, normalMap: stoneMaps.normalMap, roughnessMap: stoneMaps.roughnessMap,
        color: 0x141820, roughness: 1.0, metalness: 0.0, envMapIntensity: 0.085,
        aoMap: cityNoiseTexture(), aoMapIntensity: 0.35, bumpMap: cityNoiseTexture(), bumpScale: 0.15,
      }));
      ground.rotation.x = -Math.PI / 2;
      ground.position.set(axisX, -0.02, 186);
      ground.receiveShadow = true;
      cityGroup.add(ground);
    }
    const plasterMaps = {
      map: cityTex('plaster_color.jpg', true, maxAniso),
      normalMap: cityTex('plaster_normal.jpg', false, maxAniso),
      roughnessMap: cityTex('plaster_roughness.jpg', false, maxAniso),
    };
    const stoneMaps2 = {
      map: cityTex('stone_color.jpg', true, maxAniso),
      normalMap: cityTex('stone_normal.jpg', false, maxAniso),
      roughnessMap: cityTex('stone_roughness.jpg', false, maxAniso),
    };
    const wallMat = new THREE.MeshStandardMaterial({
      map: plasterMaps.map, normalMap: plasterMaps.normalMap, roughnessMap: plasterMaps.roughnessMap,
      color: 0x1c202a, roughness: 1.0, metalness: 0, envMapIntensity: 0.12,
      aoMap: cityNoiseTexture(), aoMapIntensity: 0.4, bumpMap: cityNoiseTexture(), bumpScale: 0.2, fog: false,
    });
    // Tileable mineral grain, metal leaf and mortar. Keep colour and surface data separate.
    function monumentFinish(kind,repeatX,repeatY){
      const size=mobileLite?256:512, total=size*size;
      let seed=kind==='gold'?117:kind==='granite'?273:351;
      const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296};
      const grain=new Float32Array(total);
      for(const count of [4,8,16,32,64,128]){
        const cells=Float32Array.from({length:count*count},rand);
        const at=(x,y)=>cells[(y%count)*count+x%count];
        for(let y=0;y<size;y++){
          const v=y/size*count,j=Math.floor(v),fy=sstep(0,1,v-j);
          for(let x=0;x<size;x++){
            const u=x/size*count,i=Math.floor(u),fx=sstep(0,1,u-i);
            grain[y*size+x]+=lerp(lerp(at(i,j),at(i+1,j),fx),lerp(at(i,j+1),at(i+1,j+1),fx),fy)-.5;
          }
        }
      }
      const panels=Array.from({length:3},()=>{const cv=makeCanvas(size,size),ctx=cv.getContext('2d');return {cv,ctx,img:ctx.createImageData(size,size)}});
      const paint=panels[0].img.data, rough=panels[1].img.data, height=panels[2].img.data;
      const edge=n=>Math.abs(n-Math.round(n));
      for(let y=0;y<size;y++)for(let x=0;x<size;x++){
        const i=y*size+x,j=i*4,g=grain[i],fleck=rand(),u=x/size,v=y/size;
        let red,green,blue,h,r;
        if(kind==='gold'){
          const seam=1-sstep(0,.026,Math.min(edge(u*4),edge(v*6)));
          const weather=18*g+9*fleck-31*seam;
          red=222+weather*.72;green=171+weather*.78;blue=77+weather*.65;
          h=126+6*g+6*fleck-27*seam;r=106+18*g+20*seam+11*fleck;
        }else if(kind==='granite'){
          const pigment=g*22+(fleck-.5)*53+(fleck>.94?66:fleck<.11?-36:0);
          red=108+pigment*.83;green=68+pigment*.77;blue=61+pigment*.7;
          h=129+g*6+fleck*12;r=102+g*17+fleck*31;
        }else{
          const seam=1-sstep(0,.022,Math.min(edge(u*3+Math.floor(v*6)*.5),edge(v*6)));
          const vein=1-sstep(.01,.12,Math.abs(g-.35));
          const value=166+g*18+fleck*15-8*vein-29*seam;
          red=value+8;green=value;blue=value-12;
          h=130+g*9+fleck*12-34*seam;r=201+g*15+14*seam;
        }
        paint[j]=red;paint[j+1]=green;paint[j+2]=blue;paint[j+3]=255;
        height[j]=height[j+1]=height[j+2]=h;height[j+3]=255;
        rough[j]=rough[j+1]=rough[j+2]=r;rough[j+3]=255;
      }
      for(const p of panels)p.ctx.putImageData(p.img,0,0);
      const tex=(i,color)=>{const t=canvasTex(panels[i].cv,color,maxAniso);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.repeat.set(repeatX,repeatY);return t;};
      return {map:tex(0,true),roughnessMap:tex(1,false),bumpMap:tex(2,false)};
    }
    const masonry=monumentFinish('stone',3,2);
    const marbleMat=new THREE.MeshStandardMaterial({...masonry,bumpScale:.043,roughness:1,metalness:.015,envMapIntensity:.35,fog:false});
    const graniteMat=new THREE.MeshStandardMaterial({...stoneMaps2,color:0x796858,roughness:.92,metalness:.03,envMapIntensity:.28,fog:false});
    const goldMat=new THREE.MeshStandardMaterial({...monumentFinish('gold',8,3),color:0xfff1de,bumpScale:.045,metalness:.83,roughness:1,envMapIntensity:1.04,fog:false});
    goldMat.emissiveMap=goldMat.map;goldMat.emissive.setHex(0xfaa443);goldMat.emissiveIntensity=.085;

    const bronzeMat = new THREE.MeshStandardMaterial({ color: 0x9a7a34, metalness: 0.95, roughness: 0.48, envMapIntensity: 1.2, fog: false });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x39423e, roughness: 0.82, metalness: 0.08, envMapIntensity: 0.4, fog: false });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x11161d, roughness: 0.12, metalness: 0.1, envMapIntensity: 1.4 });
    const glassList = [], litList = [];
    // Rounded bevels with continuous normals and planar UVs. Reuse identical parts.
    const bevelCache = new Map();
    function bevelBox(w,h,d) {
      const key = [w,h,d].join('/');
      if (bevelCache.has(key)) return bevelCache.get(key);
      const n = mobileLite ? 3 : 7;
      const g = new THREE.BoxGeometry(w,h,d,n,n,n);
      const half = [w/2,h/2,d/2], r = Math.min(0.095, Math.min(w,h,d)*0.115);
      const {position,normal,uv} = g.attributes;
      const v = new THREE.Vector3(), core = v.clone(), dir = v.clone();
      for (let i=0; i<position.count; i++) {
        v.fromBufferAttribute(position,i);
        for (let j=0;j<3;j++) {
          const t = v.getComponent(j), s = Math.sign(t);
          const k = Math.round((1-Math.abs(t)/half[j])*n/2);
          const edge = s*(half[j]-r);
          core.setComponent(j, edge);
          dir.setComponent(j, s*(1-2*k/(n-1)));
        }
        dir.normalize();
        v.copy(core).addScaledVector(dir,r);
        position.setXYZ(i,v.x,v.y,v.z);
        const face = Math.floor(i/((n+1)*(n+1)));
        const a = face<2 ? 2 : 0, b = face===2 || face===3 ? 2 : 1;
        uv.setXY(i,0.5+[ -1,1,1,1,1,-1 ][face]*v.getComponent(a)/(2*half[a]),
          0.5+(face===2?-1:1)*v.getComponent(b)/(2*half[b]));
        normal.setXYZ(i,dir.x,dir.y,dir.z);
      }
      bevelCache.set(key,g);
      return g;
    }
    function fbox(parent, w, h, d, x, y, z, mat) {
      const m = new THREE.Mesh(bevelBox(w, h, d), mat);
      m.position.set(x, y, z);
      m.receiveShadow = true; m.castShadow = true;
      parent.add(m);
      return m;
    }
    /* --- фланговые здания у выхода на площадь --- */
    [-1, 1].forEach(side => {
      const g = new THREE.BoxGeometry(7, 17, 14);
      scaleBoxUV(g, 7, 17, 14, 2.6);
      const b = new THREE.Mesh(g, new THREE.MeshStandardMaterial({
        map: plasterMaps.map, normalMap: plasterMaps.normalMap, normalScale:new THREE.Vector2(.26,.26),
        color: 0x222631, roughness: 1.0, metalness: 0.0, envMapIntensity: 0.09,
        aoMap: cityNoiseTexture(), aoMapIntensity:.12,
      }));
      b.position.set(axisX + side * (screenEdge+3.85), 8.5, 165);
      b.castShadow = true; b.receiveShadow = true;
      cityGroup.add(b);
      for (let fy = 2.6; fy < 15.5; fy += 3.05) {
        for (let wz = 159.5; wz < 171; wz += 2.1) {
          if (srand() < 0.25) continue;
          (srand() < 0.2 ? litList : glassList).push({ x: axisX + side * (screenEdge+.3), y: fy, z: wz, ry: side < 0 ? Math.PI / 2 : -Math.PI / 2, sx: 1, sy: 1 });
        }
      }
    });
    {
      const flankWinDefs = glassList.map(w => ({ w: w, lit: 0 })).concat(litList.map(w => ({ w: w, lit: 1 })));
      const fwMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0xffffff }), Math.max(1, flankWinDefs.length));
      const dFl = new THREE.Object3D();
      const cFl = new THREE.Color();
      flankWinDefs.forEach((e, i) => {
        dFl.position.set(e.w.x, e.w.y, e.w.z);
        dFl.rotation.set(0, e.w.ry, 0);
        dFl.scale.set(1.05, 1.55, 1);
        dFl.updateMatrix(); fwMesh.setMatrixAt(i, dFl.matrix);
        cFl.setHex(e.lit ? 0xffb45e : 0x232b36); fwMesh.setColorAt(i, cFl);
      });
      fwMesh.instanceMatrix.needsUpdate = true;
      if (fwMesh.instanceColor) fwMesh.instanceColor.needsUpdate = true;
      cityGroup.add(fwMesh);
    }
    /* --- Исаакиевский собор (главная визуальная ось финала) --- */
    (function cathedral() {
      cathedralGroup = new THREE.Group();
      cathedralGroup.position.set(axisX, 0, 202); // v7.22: позиция/масштаб собора возвращены — колонны больше не закрывают LED-экран; увеличены только купола
      cathedralGroup.scale.set(facadeScale,facadeScale,facadeScale);
      cityGroup.add(cathedralGroup);
      const cathSpot = new THREE.SpotLight(0xffd9a8, 210, 170, 0.34, 0.5, 1.4);
      cathSpot.position.set(axisX - 18, 4, 168);
      cathSpot.target.position.set(axisX, 42, 202);
      cityGroup.add(cathSpot); cityGroup.add(cathSpot.target);
      cathSpot.intensity=395; cathSpot.angle=.43; cathSpot.penumbra=.86;
      const cathSpot2 = new THREE.SpotLight(0xffe2b8, 170, 170, 0.34, 0.55, 1.4);
      cathSpot2.position.set(axisX + 18, 4, 168);
      cathSpot2.target.position.set(axisX, 42, 202);
      cathSpot2.color.setHex(0x9dbfee); cathSpot2.intensity=245; cathSpot2.angle=.46; cathSpot2.penumbra=.82;
      clubLights.spots.push(cathSpot2); cathSpot2.userData.base = 170; cathSpot2.userData.clubMix = 0.38; // патч47
      const cathRim = new THREE.SpotLight(0xcfe0ff, 260, 220, 0.42, 0.6, 1.3);
      cathRim.position.set(axisX + 34, 64, 232);
      cathRim.target.position.set(axisX, 38, 202);
      cityGroup.add(cathRim); cityGroup.add(cathRim.target);
      cathRim.intensity=410;
      const facadeLights=[];
      for(const x of [-10.5,0,10.5]){
        const up=new THREE.SpotLight(0xffd5a5,117,35,.58,.84,1.44);
        up.position.set(axisX+x,5.2,170);
        up.target.position.set(axisX+x*.79,17.4,179);
        cityGroup.add(up,up.target);facadeLights.push(up);
      }
      cathedralGroup.userData.facadeLights=facadeLights;
      // патч27: лучи прожекторов в небо над собором
      const beamMat = makeVolumetricMat58(0xdceaff, 0.065); // патч58: Fresnel + fade вместо плоского basic
      clubLights.mats.push({ mat: beamMat, base: 0.065, mix: 0.5 }); // патч47
      [[-16, 0.30], [-7, 0.16], [7, -0.16], [16, -0.30]].forEach((bm, bi) => { // патч47: качание лучей
        const cone = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 3.2, 105, 12, 1, true), beamMat);
        cone.position.set(axisX + bm[0], 58, 196);
        cone.rotation.z = bm[1];
        clubLights.beams.push({ mesh: cone, base: bm[1], ph: bi * 1.7 }); // патч47
        cone.renderOrder = 8;
        cityGroup.add(cone);
      });
      const G = cathedralGroup;
      // патч25: светлый известняк без «кирпичной» текстуры, красный полированный гранит, тёмная бронза рельефа
      const cathStoneMat=new THREE.MeshStandardMaterial({...masonry,color:0xafa79b,roughness:1,bumpScale:.06,metalness:.025,envMapIntensity:.38,fog:false});
      const cathGraniteMat=new THREE.MeshPhysicalMaterial({...monumentFinish('granite',2,5),roughness:1,bumpScale:.022,metalness:.05,clearcoat:.22,clearcoatRoughness:.35,envMapIntensity:.6,fog:false});
      const cathReliefMat=new THREE.MeshStandardMaterial({color:0x75634a,metalness:.61,roughness:.53,envMapIntensity:.62,bumpMap:masonry.bumpMap,bumpScale:.025,fog:false});
      const cathDarkGlassMat = new THREE.MeshStandardMaterial({ color: 0x1a2733, roughness: 0.18, metalness: 0.2, envMapIntensity: 1.5, fog: false });
      fbox(G, 54, 1.0, 46, 0, 0.5, 0, graniteMat);
      fbox(G, 50, 1.0, 42, 0, 1.5, 0, graniteMat);
      fbox(G, 46, 1.4, 38, 0, 2.7, 0, graniteMat);
      fbox(G, 40, 12, 34, 0, 10.9, 0, cathStoneMat); // v7.23: стена между фронтоном и куполами убрана
      fbox(G, 40.6, 3, 34.6, 0, 4.9, 0, graniteMat);
      fbox(G, 41.6, 1.8, 35.6, 0, 17.8, 0, marbleMat); // v7.23
      // v7.23: верхний объём убран — купола сразу за треугольником
      fbox(G, 30, 1.2, 26, 0, 19.3, 0, marbleMat); // v7.23 терраса барабана
      const drumBase = new THREE.Mesh(new THREE.CylinderGeometry(9.6, 9.9, 3, 8), cathStoneMat);
      drumBase.position.set(0, 20.5, 0); drumBase.rotation.y = Math.PI / 8; drumBase.scale.set(1.22, 1, 1.22); // v7.21 шире барабан
      drumBase.castShadow = true; G.add(drumBase);
      const drum = new THREE.Mesh(new THREE.CylinderGeometry(8.2, 8.6, 8.5, 64), cathStoneMat);
      drum.position.set(0, 26.5, 0); drum.scale.set(1.3, 1.12, 1.3); drum.castShadow = true; G.add(drum); // v7.21 барабан шире под увеличенный купол
      const domeControl = [[8.6, 0], [8.75, 1.0], [8.55, 2.6], [8.0, 4.6], [7.0, 6.8], [5.7, 8.8], [4.3, 10.6], [3.0, 12.0], [2.35, 13.0]]
        .map(p => new THREE.Vector2(p[0], p[1]));
      const domeProfile = new THREE.SplineCurve(domeControl).getPoints(mobileLite ? 16 : 36);
      const dome = new THREE.Mesh(new THREE.LatheGeometry(domeProfile, mobileLite ? 48 : 96), goldMat);
      dome.position.set(0, 31.5, 0); dome.scale.set(1.38, 1.38, 1.38); dome.castShadow = true; G.add(dome); // v7.21 главный купол x1.38 — виден после колон и треугольника
      const lantern = new THREE.Mesh(new THREE.CylinderGeometry(2.5, 2.7, 2.2, 16), marbleMat);
      lantern.position.set(0, 50.4, 0); lantern.scale.set(1.3, 1.15, 1.3); G.add(lantern); // v7.21 фонарь на выросшем куполе
      const lantDome = new THREE.Mesh(new THREE.SphereGeometry(2.5, 48, 20, 0, Math.PI * 2, 0, Math.PI / 2), goldMat);
      lantDome.position.set(0, 51.5, 0); lantDome.scale.set(1.3, 1.55, 1.3); G.add(lantDome); // v7.21
      fbox(G, 0.2, 4.2, 0.2, 0, 56.9, 0, goldMat); // v7.23
      fbox(G, 2.2, 0.2, 0.2, 0, 57.5, 0, goldMat); // v7.23
      [[-14.3, -11.3], [14.3, -11.3], [-14.3, 11.3], [14.3, 11.3]].forEach(cn => {
        const d = new THREE.Mesh(new THREE.CylinderGeometry(3.3, 3.6, 3.6, 18), cathStoneMat);
        d.position.set(cn[0], 20.8, cn[1]); d.castShadow = true; G.add(d);
        const sd = new THREE.Mesh(new THREE.LatheGeometry(domeProfile.map(p => new THREE.Vector2(p.x * 0.52, p.y * 0.52)), mobileLite ? 32 : 56), goldMat);
        sd.position.set(cn[0], 22.6, cn[1]); sd.castShadow = true; G.add(sd);
        const crown=new THREE.Mesh(new THREE.CylinderGeometry(0.78,1.28,0.52,28),goldMat);
        crown.position.set(cn[0],29.53,cn[1]);G.add(crown);
        fbox(G, 0.12, 2.0, 0.12, cn[0], 30.6, cn[1], goldMat); // v7.23
        fbox(G, 1.1, 0.12, 0.12, cn[0], 31.1, cn[1], goldMat); // v7.23
      });
      // v7.23 крыша убрана вместе со стеной
      /* колоннады и портики */
      const colGeo = new THREE.CylinderGeometry(0.85, 0.95, 11.5, 36);
      colGeo.translate(0, 5.75, 0);
      const capGeo2 = new THREE.CylinderGeometry(1.08, 0.95, 0.55, 36);
      const porticoCols = [];
      function portico(dir, axis) {
        const isSide = axis === 'x';
        const n = isSide ? 6 : 8;
        const spread = isSide ? 19.5 : columnSpan;
        const colR = isSide ? 0.75 : 0.85;
        const colH = isSide ? 10 : 11.5;
        const distOut = isSide ? 23.2 : 20.5;
        for (let i = 0; i < n; i++) {
          const off = -spread / 2 + (spread / Math.max(1, n - 1)) * i;
          const px = axis === 'x' ? dir * distOut : off;
          const pz = axis === 'z' ? dir * distOut : off;
          porticoCols.push({ x: px, y: 3.4, z: pz, r: colR, h: colH });
        }
        const entW = isSide ? 3.4 : 31;
        const entD = isSide ? 24 : 3.4;
        const ent = fbox(G, entW, 1.7, entD, axis === 'x' ? dir * distOut : 0, 3.4 + colH + 0.85, axis === 'z' ? dir * distOut : 0, marbleMat);
        ent.castShadow = true;
        const pedShape = new THREE.Shape();
        const pw = (isSide ? 24 : 31) / 2, ph = isSide ? 3.4 : 4.0;
        pedShape.moveTo(-pw, 0); pedShape.lineTo(pw, 0); pedShape.lineTo(0, ph); pedShape.lineTo(-pw, 0);
        const ped = new THREE.Mesh(new THREE.ExtrudeGeometry(pedShape, { depth: 3.0, bevelEnabled:true,bevelSize:.075,bevelThickness:.075,bevelSegments:3 }), marbleMat);
        const py = 3.4 + colH + 1.7;
        if (axis === 'z') {
          ped.position.set(0, py, dir * (distOut + 1.7));
          if (dir > 0) ped.rotation.y = Math.PI;
        } else {
          ped.rotation.y = dir < 0 ? -Math.PI / 2 : Math.PI / 2;
          ped.position.set(dir * (distOut - 1.7), py, 0);
        }
        ped.castShadow = true;
        G.add(ped);
        for (let sIdx = 0; sIdx < 3; sIdx++) {
          const sw = (isSide ? 38 : 34) + sIdx * 2;
          const sd2 = (isSide ? 34 : 38) + sIdx * 2;
          const step = fbox(G, axis === 'x' ? 1.8 : sw, 1.15, axis === 'z' ? 1.8 : sd2, 0, 0, 0, graniteMat);
          if (axis === 'z') step.position.set(0, 2.82 - sIdx * 1.15, dir * (19.9 + sIdx * 1.7));
          else step.position.set(dir * (20.4 + sIdx * 1.7), 2.82 - sIdx * 1.15, 0);
          step.castShadow = false;
        }
      }
      portico(-1, 'z'); portico(1, 'z'); portico(-1, 'x'); portico(1, 'x');
      const ncol = porticoCols.length;
      const colsMesh = new THREE.InstancedMesh(colGeo, cathGraniteMat, Math.max(1, ncol));
      const capsMesh = new THREE.InstancedMesh(capGeo2, cathGraniteMat, Math.max(1, ncol));
      const dummy = new THREE.Object3D();
      porticoCols.forEach((c, i) => {
        dummy.position.set(c.x, c.y, c.z);
        dummy.rotation.set(0, 0, 0);
        const k = c.h / 11.5;
        dummy.scale.set(c.r / 0.85, k, c.r / 0.85);
        dummy.updateMatrix(); colsMesh.setMatrixAt(i, dummy.matrix);
        dummy.position.set(c.x, c.y + c.h + 0.27, c.z);
        dummy.scale.set(c.r / 0.85, 1, c.r / 0.85);
        dummy.updateMatrix(); capsMesh.setMatrixAt(i, dummy.matrix);
      });
      colsMesh.castShadow = true;
      G.add(colsMesh); G.add(capsMesh);
      /* верхняя колоннада вокруг верхнего объёма */
      const smallColGeo = new THREE.CylinderGeometry(0.3, 0.34, 5.2, 20);
      const smallList = [];
      for (let x = -16; x <= 16.01; x += 2.3) { smallList.push([x, 14.9]); smallList.push([x, -14.9]); }
      for (let z = -13.6; z <= 13.61; z += 2.3) { smallList.push([17.9, z]); smallList.push([-17.9, z]); }
      const smallMesh = new THREE.InstancedMesh(smallColGeo, marbleMat, Math.max(1, smallList.length));
      smallList.forEach((p, i) => {
        dummy.position.set(p[0], 19.8, p[1]);
        dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1);
        dummy.updateMatrix(); smallMesh.setMatrixAt(i, dummy.matrix);
      });
      G.add(smallMesh);
      /* патч25: колоннада барабана (красный гранит) между окнами, балюстрада со статуями, бронзовый рельеф фронтона */
      {
        const drumColGeo = new THREE.CylinderGeometry(0.40, 0.44, 6.4, 24);
        const drumCols = new THREE.InstancedMesh(drumColGeo, cathGraniteMat, 16);
        for (let i = 0; i < 16; i++) {
          const a = (i / 16) * Math.PI * 2 + Math.PI / 16;
          dummy.position.set(Math.sin(a) * 11.3, 27.4, Math.cos(a) * 11.3);
          dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1); dummy.updateMatrix();
          drumCols.setMatrixAt(i, dummy.matrix);
        }
        drumCols.castShadow = true; G.add(drumCols);
        const plat = new THREE.Mesh(new THREE.CylinderGeometry(12.2, 12.0, 0.6, 80), cathStoneMat);
        plat.position.set(0, 32.0, 0); plat.castShadow = true; G.add(plat);
        const balRing = new THREE.Mesh(new THREE.TorusGeometry(11.8, 0.20, 8, 96), cathStoneMat);
        balRing.rotation.x = Math.PI / 2; balRing.position.set(0, 32.6, 0); G.add(balRing);
        const balGeoS = new THREE.CylinderGeometry(0.07, 0.09, 0.95, 6);
        const bals = new THREE.InstancedMesh(balGeoS, cathStoneMat, 36);
        for (let i = 0; i < 36; i++) {
          const a = (i / 36) * Math.PI * 2;
          dummy.position.set(Math.sin(a) * 11.8, 32.1, Math.cos(a) * 11.8);
          dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1); dummy.updateMatrix();
          bals.setMatrixAt(i, dummy.matrix);
        }
        G.add(bals);
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * Math.PI * 2 + Math.PI / 12;
          const st = new THREE.Group();
          st.position.set(Math.sin(a) * 11.8, 32.3, Math.cos(a) * 11.8);
          st.rotation.y = a;
          const robe = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.46, 1.7, 10), cathReliefMat); robe.position.y = 0.85; st.add(robe);
          const chest = new THREE.Mesh(new THREE.SphereGeometry(0.30, 10, 8), cathReliefMat); chest.position.y = 1.82; chest.scale.set(1, 1.15, 0.85); st.add(chest);
          const headS = new THREE.Mesh(new THREE.SphereGeometry(0.20, 10, 8), cathReliefMat); headS.position.y = 2.30; st.add(headS);
          const armS = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 1.05, 8), cathReliefMat); armS.position.set(0.36, 1.98, 0.06); armS.rotation.z = -0.85; st.add(armS);
          G.add(st);
        }
        // Recessed tympanum, fluted perimeter and a cast bronze relief.
        const panel=new THREE.Shape();
        panel.moveTo(-14.35,0);panel.lineTo(14.35,0);panel.lineTo(0,3.54);panel.closePath();
        const reliefBack=new THREE.Mesh(new THREE.ExtrudeGeometry(panel,{depth:.09,bevelEnabled:false}),
          new THREE.MeshStandardMaterial({color:0x34362f,metalness:.43,roughness:.7,envMapIntensity:.35,fog:false}));
        reliefBack.position.set(0,16.76,-22.33);G.add(reliefBack);
        const gilt=new THREE.MeshStandardMaterial({color:0xb98a49,metalness:.65,roughness:.45,envMapIntensity:.8,fog:false});
        const darkMoulding=new THREE.MeshStandardMaterial({color:0x40382e,roughness:.65,fog:false});
        const details=new Map();
        function piece(geo,mat,x,y,z,w,h,d,angle=0,tilt=0){
          let byMaterial=details.get(geo);
          if(!byMaterial){byMaterial=new Map();details.set(geo,byMaterial);}
          if(!byMaterial.has(mat))byMaterial.set(mat,[]);
          dummy.position.set(x,y,z);dummy.scale.set(w,h,d);dummy.rotation.set(tilt,0,angle);
          dummy.updateMatrix();byMaterial.get(mat).push(dummy.matrix.clone());
        }
        const round=new THREE.SphereGeometry(1,12,9),block=new THREE.BoxGeometry(),robeGeo=new THREE.CylinderGeometry(.56,1,1,12);
        const angle=Math.atan2(4,15.5);
        for(const s of [-1,1]){
          for(const [dy,width,depth,mat] of [[-.19,.19,.3,darkMoulding],[0,.24,.50,marbleMat],[.19,.075,.36,gilt]])
            piece(block,mat,s*7.75,18.6+dy,-22.46,16.07,width,depth,-s*angle);
          for(let j=0;j<31;j++){
            const x=.25+j*.5;
            piece(block,marbleMat,s*x,20.23-x*4/15.5,-22.48,.24,.21,.33,-s*angle);
          }
        }
        for(const [y,h,d,mat] of [[14.99,.19,.48,darkMoulding],[15.18,.15,.65,marbleMat],[15.51,.06,.48,gilt],[16.02,.16,.54,darkMoulding],[16.32,.19,.68,marbleMat],[16.58,.15,.82,marbleMat]])
          piece(block,mat,0,y,-22.37,31.42,h,d);
        for(let i=0;i<64;i++)piece(block,marbleMat,-15.1+i*.48,16.14,-22.54,.22,.21,.39);
        // Groups of robed figures taper towards each end of the pediment.
        for(let j=-10;j<=10;j++){
          const x=j*1.23,h=(3.06-.237*Math.abs(x))*(j===0?1:.76+.16*Math.cos(j*2.23)),lean=Math.sin(j*1.71)*.14;
          const base=16.78,mat=j===0?gilt:cathReliefMat;
          piece(robeGeo,mat,x,base+.30*h,-22.47,.38,.59*h,.18,lean);
          piece(round,mat,x+.03,base+.63*h,-22.5,.32,.20*h,.17,-lean);
          piece(round,mat,x-.09,base+.86*h,-22.53,.125*h*.55,.104*h,.132*h*.59);
          for(const s of [-1,1]){
            piece(round,mat,x+s*.38,base+.63*h,-22.54,.078,.20*h,.09,s*(.78+.52*Math.sin(j*3.1+s)));
            piece(round,mat,x+s*.12,base+.29*h,-22.63,.045,.27*h,.046,s*.12+lean);
          }
        }
        for(let k=0;k<8;k++){
          const x=-13.65+k*3.9;
          for(let j=-4;j<=4;j++){
            const a=j*.34;
            piece(round,gilt,x+Math.sin(a)*.99,14.27,-20.5-Math.cos(a)*.99,.11,.31,.095,.23*Math.sin(a),-.2);
          }
          piece(block,marbleMat,x,14.89,-20.5,2.38,.22,2.38);
        }
        // Bronze doors and reveals behind the front colonnade.
        for(let i=-3;i<=3;i++){
          const x=i*3.9;
          piece(block,darkMoulding,x,10.05,-17.29,2.77,8.07,.27);
          piece(block,cathReliefMat,x,14.24,-17.44,3.04,.22,.52);
          piece(block,marbleMat,x,14.48,-17.44,3.34,.17,.59);
          for(const s of [-1,1]){
            piece(block,gilt,x+s*1.22,10.2,-17.47,.07,7.77,.12);
            for(let k=0;k<4;k++){
              const y=7.6+1.79*k;
              piece(block,cathReliefMat,x+s*.59,y,-17.46,1.08,1.58,.12);
              piece(block,darkMoulding,x+s*.59,y,-17.55,.88,1.35,.1);
              piece(round,gilt,x+s*.59,y,-17.63,.18,.23,.09);
            }
          }
        }
        for(const [geometry,byMat] of details)for(const [mat,matrices] of byMat){
          const inst=new THREE.InstancedMesh(geometry,mat,matrices.length);
          matrices.forEach((mx,i)=>inst.setMatrixAt(i,mx));G.add(inst);
        }
      }
      /* окна собора (локальные инстансы) */
      const winL = [];
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        winL.push({ x: Math.sin(a) * 10.94, y: 27.3, z: Math.cos(a) * 10.94, ry: a, sx: 1.1, sy: 3.2, lit: i % 7 === 0 }); // v7.23
      }
      for (let wx = -14; wx <= 14.01; wx += 4) {
        winL.push({ x: wx, y: 12, z: -16.84, ry: Math.PI, sx: 1.6, sy: 5, lit: wx === -2 });
        winL.push({ x: wx, y: 13, z: 17.06, ry: 0, sx: 1.6, sy: 5, lit: false });
        // v7.23: верхний ряд окон убран вместе со стеной
      }
      for (let wz = -12; wz <= 12.01; wz += 4) {
        winL.push({ x: -20.06, y: 13, z: wz, ry: -Math.PI / 2, sx: 1.6, sy: 5, lit: false });
        winL.push({ x: 20.06, y: 13, z: wz, ry: Math.PI / 2, sx: 1.6, sy: 5, lit: wz === 0 });
      }
      const cGlass = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0xffffff }), Math.max(1, winL.length));
      const cFrame = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial({ color: 0x807467, roughness: 0.85, metalness: 0.0, fog: false }), Math.max(1, winL.length));
      const cCol = new THREE.Color();
      winL.forEach((w, i) => {
        const nwx = Math.sin(w.ry), nwz = Math.cos(w.ry);
        dummy.position.set(w.x - nwx * 0.05, w.y, w.z - nwz * 0.05);
        dummy.rotation.set(0, w.ry, 0);
        dummy.scale.set(w.sx + 0.45, w.sy + 0.45, 1);
        dummy.updateMatrix(); cFrame.setMatrixAt(i, dummy.matrix);
        dummy.position.set(w.x, w.y, w.z);
        dummy.rotation.set(0, w.ry, 0);
        dummy.scale.set(w.sx, w.sy, 1);
        dummy.updateMatrix(); cGlass.setMatrixAt(i, dummy.matrix);
        if(w.lit || (i<16 && i%3===1)) cCol.setHex(0xffba70); else cCol.setHex(i<16 ? 0x4c3a2a:0x151b26);
        cGlass.setColorAt(i, cCol);
      });
      if (cGlass.instanceColor) cGlass.instanceColor.needsUpdate = true;
      G.add(cFrame); G.add(cGlass);
      // Architectural details are shared across bays; no per-frame mesh creation.
      {
        const trim = new THREE.MeshStandardMaterial({color:0xc49143, metalness:0.76, roughness:0.32,envMapIntensity:1.18,fog:false});
        const shadowBronze = new THREE.MeshStandardMaterial({color:0x493729, metalness:0.58, roughness:0.48,fog:false});
        const detailRoot=new THREE.Group(); detailRoot.name='Isaac architectural detail'; G.add(detailRoot);
        function bays(geo,mat,n,pose){
          const mesh=new THREE.InstancedMesh(geo,mat,n), o=new THREE.Object3D();
          for(let i=0;i<n;i++){
            const a=i*Math.PI*2/n;
            o.position.set(0,0,0);o.rotation.set(0,a,0);o.scale.setScalar(1);
            pose(o,a,i);o.updateMatrix();mesh.setMatrixAt(i,o.matrix);
          }
          detailRoot.add(mesh);
        }
        const ring=(radius,y,tube,mat)=>{
          const band=new THREE.Mesh(new THREE.TorusGeometry(radius,tube,8,mobileLite?64:112),mat);
          band.rotation.x=Math.PI/2;band.position.y=y;detailRoot.add(band);
        };
        const meridian=new THREE.CatmullRomCurve3(domeProfile.map(q=>new THREE.Vector3(0,31.5+q.y*1.38,q.x*1.38+0.035)));
        bays(new THREE.TubeGeometry(meridian,mobileLite?20:42,0.082,6,false),trim,32,()=>{});
        ring(12.03,32.85,0.13,trim);ring(3.43,49.34,0.16,trim);
        ring(3.36,51.47,0.13,trim);
        ring(11.62,30.77,0.32,marbleMat);ring(11.74,31.23,0.15,shadowBronze);
        ring(11.63,24.07,0.24,marbleMat);ring(11.5,23.64,0.13,shadowBronze);
        const radial=(r,y)=>(o,a)=>o.position.set(Math.sin(a)*r,y,Math.cos(a)*r);
        const arch=new THREE.TorusGeometry(0.75,0.115,7,24,Math.PI);
        bays(arch,marbleMat,16,radial(10.98,28.82));
        bays(new THREE.CircleGeometry(0.67,24,0,Math.PI),cathDarkGlassMat,16,radial(10.96,28.82));
        for(const dx of [-0.74,0,0.74]){
          const mullion=new THREE.BoxGeometry(dx?0.16:0.065,3.38,0.14);
          mullion.translate(dx,0,0);
          bays(mullion,dx?marbleMat:shadowBronze,16,radial(11.01,27.18));
        }
        bays(new THREE.BoxGeometry(1.86,0.19,0.39),marbleMat,16,radial(11.04,25.46));
        bays(new THREE.BoxGeometry(0.21,0.31,0.41),marbleMat,96,radial(11.74,30.35));
        bays(new THREE.CylinderGeometry(0.12,0.15,1.94,12),trim,12,radial(3.41,50.43));
        bays(new THREE.BoxGeometry(0.61,1.43,0.14),cathDarkGlassMat,12,(o,a)=>{
          const b=a+Math.PI/12;o.rotation.y=b;o.position.set(3.43*Math.sin(b),50.43,3.43*Math.cos(b));
        });
        function turned(profile){
          return new THREE.LatheGeometry(profile.map(p=>new THREE.Vector2(...p)),mobileLite?20:36);
        }
        const capital=turned([[0.89,-1.02],[0.94,-0.98],[0.94,-0.90],[0.87,-0.87],[0.94,-0.56],[1.08,-0.27],[1.18,-0.2],[1.2,-0.10],[1.1,-0.06],[1.1,0]]);
        const plinth=turned([[1.18,0],[1.18,0.22],[1.04,0.28],[1.1,0.36],[1.1,0.46],[0.96,0.58],[0.99,0.67],[0.93,0.72]]);
        for(const piece of [capital,plinth])bays(piece,shadowBronze,ncol,(o,a,i)=>{
          const c=porticoCols[i];o.position.set(c.x,c.y+(piece===capital?c.h:0),c.z);o.scale.setScalar(c.r/0.85);
        });
        bays(capital,trim,16,(o,a)=>{
          const b=a+Math.PI/16;o.position.set(11.3*Math.sin(b),30.52,11.3*Math.cos(b));o.scale.setScalar(0.52);
        });
      }
    })();
    /* --- сцена --- */

    (function stage() {
      const S = new THREE.Group();
      S.position.set(axisX, 0, 167);
      cityGroup.add(S);
      const deckMaps91 = (() => { try { // патч91: PBR подиума 1024 — панель 2x2 м: hexa-grip ромбы, швы, скотч-маркеры, потёртости
        const S91 = 1024;
        const alb = makeCanvas(S91, S91), ag = alb.getContext('2d');
        ag.fillStyle = '#121417'; ag.fillRect(0, 0, S91, S91);
        ag.strokeStyle = 'rgba(255,255,255,0.10)'; ag.lineWidth = 3;
        for (let i91 = -S91; i91 < S91 * 2; i91 += 64) { ag.beginPath(); ag.moveTo(i91, 0); ag.lineTo(i91 + S91, S91); ag.stroke(); ag.beginPath(); ag.moveTo(i91 + S91, 0); ag.lineTo(i91, S91); ag.stroke(); }
        for (let i91 = 0; i91 < 260; i91++) { const rx91 = Math.random() * S91, ry91 = Math.random() * S91; ag.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.20)'; ag.beginPath(); ag.ellipse(rx91, ry91, 4 + Math.random() * 16, 2 + Math.random() * 5, Math.random() * 3.2, 0, 6.3); ag.fill(); }
        ag.fillStyle = 'rgba(235,238,242,0.85)';
        [[40, 40], [S91 - 120, 40], [40, S91 - 120], [S91 - 120, S91 - 120]].forEach(c91 => { ag.save(); ag.translate(c91[0] + 40, c91[1] + 10); ag.rotate(-0.6); ag.fillRect(-40, -5, 80, 10); ag.restore(); });
        ag.strokeStyle = 'rgba(0,0,0,0.55)'; ag.lineWidth = 6; ag.strokeRect(3, 3, S91 - 6, S91 - 6);
        ag.strokeStyle = 'rgba(255,255,255,0.10)'; ag.lineWidth = 2; ag.strokeRect(9, 9, S91 - 18, S91 - 18);
        const hgt = makeCanvas(S91, S91), hg = hgt.getContext('2d');
        hg.fillStyle = '#808080'; hg.fillRect(0, 0, S91, S91);
        hg.strokeStyle = 'rgba(255,255,255,0.65)'; hg.lineWidth = 5;
        for (let i91 = -S91; i91 < S91 * 2; i91 += 64) { hg.beginPath(); hg.moveTo(i91, 0); hg.lineTo(i91 + S91, S91); hg.stroke(); hg.beginPath(); hg.moveTo(i91 + S91, 0); hg.lineTo(i91, S91); hg.stroke(); }
        hg.strokeStyle = 'rgba(0,0,0,0.7)'; hg.lineWidth = 8; hg.strokeRect(4, 4, S91 - 8, S91 - 8);
        const src91 = hg.getImageData(0, 0, S91, S91).data;
        const ncv = makeCanvas(S91, S91), ng = ncv.getContext('2d'), img91 = ng.createImageData(S91, S91);
        const H91 = (x, y) => src91[(((y + S91) % S91) * S91 + ((x + S91) % S91)) * 4] / 255;
        for (let y91 = 0; y91 < S91; y91++) for (let x91 = 0; x91 < S91; x91++) { const dx91 = (H91(x91 - 1, y91) - H91(x91 + 1, y91)) * 2.2, dy91 = (H91(x91, y91 - 1) - H91(x91, y91 + 1)) * 2.2; const il91 = 1 / Math.hypot(dx91, dy91, 1), i91 = (y91 * S91 + x91) * 4; img91.data[i91] = (-dx91 * il91 * 0.5 + 0.5) * 255; img91.data[i91 + 1] = (-dy91 * il91 * 0.5 + 0.5) * 255; img91.data[i91 + 2] = (il91 * 0.5 + 0.5) * 255; img91.data[i91 + 3] = 255; }
        ng.putImageData(img91, 0, 0);
        const rgh = makeCanvas(S91, S91), rg = rgh.getContext('2d');
        rg.fillStyle = 'rgb(173,173,173)'; rg.fillRect(0, 0, S91, S91); // матовая зона 0.68
        for (let i91 = 0; i91 < 130; i91++) { const rx91 = Math.random() * S91, ry91 = Math.random() * S91, rr91 = 20 + Math.random() * 70; const grd91 = rg.createRadialGradient(rx91, ry91, 2, rx91, ry91, rr91); grd91.addColorStop(0, 'rgba(64,64,64,0.85)'); grd91.addColorStop(1, 'rgba(64,64,64,0)'); rg.fillStyle = grd91; rg.beginPath(); rg.arc(rx91, ry91, rr91, 0, 6.3); rg.fill(); } // изношенные блестящие пятна 0.25
        const rep91 = (t91) => { t91.wrapS = THREE.RepeatWrapping; t91.wrapT = THREE.RepeatWrapping; t91.repeat.set(8.5, 4.25); return t91; };
        return { map: rep91(canvasTex(alb, true, 8)), normalMap: rep91(canvasTex(ncv, false, 8)), roughnessMap: rep91(canvasTex(rgh, false, 8)) };
      } catch (e) { return null; } })();
      const deckMat = deckMaps91 ? new THREE.MeshStandardMaterial({ map: deckMaps91.map, normalMap: deckMaps91.normalMap, normalScale: new THREE.Vector2(0.9, 0.9), roughnessMap: deckMaps91.roughnessMap, roughness: 1.0, metalness: 0.08, envMapIntensity: 0.7 }) : new THREE.MeshStandardMaterial({ color: 0x121417, roughness: 0.92, metalness: 0.05 }); // патч91: PBR подиума по ТЗ
      const steel = new THREE.MeshStandardMaterial({ color: 0x23262b, roughness: 0.3, metalness: 0.85, envMapIntensity: 0.8 }); // патч91: gunmetal ферм по ТЗ
      deckMat.envMapIntensity=0.11;
      deckMat.metalness=0.015;
      deckMat.onBeforeCompile=shader=>{
        shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',
          'outgoingLight *= 0.76/(1.0+9.0*max(outgoingLight.r,max(outgoingLight.g,outgoingLight.b)));\n#include <opaque_fragment>');
      };
      const d = fbox(S, 17, 1.1, 8.5, 0, 0.55, 0, deckMat);
      d.castShadow = true;
      const screenTex = new THREE.TextureLoader().load('media/posolosop/posoloson_backdrop.png', t93 => { try { console.log('LED_ARTWORK_LOADED:', t93.image.width, t93.image.height); } catch (e93l) {} }); // патч96: арт экрана, лог загрузки по ТЗ
      screenTex.colorSpace = THREE.SRGBColorSpace;
      screenTex.anisotropy = 16; // v7.17 // патч96: ТЗ — anisotropy 8
      screenTex.minFilter = THREE.LinearMipmapLinearFilter; // патч96: ТЗ — мип-фильтр
      const fascia = new THREE.Mesh(new THREE.PlaneGeometry(16.6, 0.85),
        new THREE.MeshBasicMaterial({ map: screenTex, color: 0x777777 }));
      fascia.position.set(0, 0.55, -4.27); fascia.rotation.y = Math.PI;
      S.add(fascia);
      fbox(S, 17, 0.22, 0.05, 0, 0.98, -4.27, new THREE.MeshStandardMaterial({ color: 0x2e3236, metalness: 0.85, roughness: 0.35 })); // патч91: brushed steel бортик по фронту
      fbox(S, 16.8, 0.05, 0.04, 0, 1.07, -4.28, new THREE.MeshStandardMaterial({ color: 0x1a0505, emissive: 0xff3a12, emissiveIntensity: 1.4, roughness: 0.4, metalness: 0.2 })); // патч91: recessed crimson LED-трим по верхней кромке
      for (let vi91 = 0; vi91 < 8; vi91++) fbox(S, 0.55, 0.16, 0.03, -7 + vi91 * 2, 0.28, -4.28, deckMat); // патч91: вент-решётки сабвуферов по фронту
      ledScreenMat91 = new THREE.ShaderMaterial({ // патч96: арт оживает внутри себя — радиальный панч эмблемы, curl-феррофлюид по краям, fwidth-рим; ноль внешних оверлеев, пик <=1.45
        uniforms: { uTex: { value: screenTex }, uArtworkMap: { value: screenTex }, uTime: { value: 0 }, uKick: { value: 0 }, uMid: { value: 0 }, uSnare: { value: 0 } },
        vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: `
          uniform sampler2D uTex; uniform sampler2D uArtworkMap; uniform float uTime, uKick, uMid, uSnare;
          varying vec2 vUv;
          float hash92(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
          float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
            return mix(mix(hash92(i), hash92(i + vec2(1.0, 0.0)), u.x), mix(hash92(i + vec2(0.0, 1.0)), hash92(i + vec2(1.0, 1.0)), u.x), u.y); }
          float fbm92(vec2 p){ float a = 0.5, sm = 0.0; for (int k = 0; k < 4; k++){ sm += a * vnoise(p); p *= 2.03; a *= 0.5; } return sm; }
          vec2 curlN(vec2 p){ float e = 0.12; float ny1 = fbm92(p + vec2(0.0, e)); float ny0 = fbm92(p - vec2(0.0, e)); float nx1 = fbm92(p + vec2(e, 0.0)); float nx0 = fbm92(p - vec2(e, 0.0)); return vec2(ny1 - ny0, nx0 - nx1) / e * 0.22; }
          float lum92(vec3 c){ return dot(c, vec3(0.299, 0.587, 0.114)); }
          void main(){
            // The centre keeps the native aspect ratio of the 1672 x 941 artwork.
            vec2 zuv=(vUv-0.5)*vec2(1.48,0.60)+0.5;
            float wing=smoothstep(.35,.5,abs(vUv.x-.5));
            zuv.x=1.0-abs(1.0-mod(zuv.x,2.0));
            float centerMask = 1.0 - smoothstep(0.14, 0.34, length((zuv - 0.5) * vec2(1.3, 1.0)));
            float luma0 = lum92(texture2D(uArtworkMap, zuv).rgb);
            float isBlackLiquid = (1.0 - smoothstep(0.05, 0.22, luma0)) * (1.0 - centerMask);
            vec2 logoUv = (zuv - 0.5) * (1.0 - uKick * 0.14 * centerMask) + 0.5; // патч97: база — зумнутая координата
            float snrGate = smoothstep(0.45, 0.62, uSnare);
            logoUv.x += sin(floor(vUv.y * 28.0) + uTime * 40.0) * 0.004 * uSnare * snrGate * centerMask;
            vec2 fluidOffset = curlN(zuv * 5.0 + vec2(uTime * 0.4, -uTime * 0.3)) * (0.012 + uKick * 0.022) * isBlackLiquid; // патч97
            vec3 tex = texture2D(uArtworkMap, logoUv + fluidOffset).rgb * (1.0-0.38*wing);
            float lumW = lum92(tex);
            float edge = smoothstep(0.06,0.65,fwidth(lumW)) * centerMask;
            vec3 col = tex;
            float redWave = 0.85 + 0.35 * uKick * sin((vUv.x + vUv.y) * 6.0 - uTime * 2.5);
            float redMask = smoothstep(0.25, 0.42, tex.r);
            col *= mix(1.0, redWave, redMask);
            col += vec3(1.0,0.25,0.035)*edge*(0.12+uKick*0.52);
            col = min(col, vec3(1.45));
            vec2 grid = vUv * vec2(1000.0,228.0);
            vec2 footprint=fwidth(grid);
            float resolved=1.0-smoothstep(0.22,0.64,max(footprint.x,footprint.y));
            float diode=1.0-smoothstep(0.22,0.49,length(fract(grid)-0.5));
            col *= 1.0+resolved*(diode-0.42)*0.20;
            gl_FragColor = vec4(col, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
        extensions: { derivatives: true }
      });
      const scr = new THREE.Mesh(new THREE.PlaneGeometry(screenWidth, 7.2), ledScreenMat91); // v7.23: LED-экран во всю ширину колоннады (между стойками ферм)
      scr.position.set(0, 4.95, 4.35); scr.rotation.y = Math.PI;
      S.add(scr);
      fbox(S, screenWidth+.36, 7.6, 0.3, 0, 4.95, 4.55, steel); // v7.23 корпус под большой экран
      [[-screenEdge,-3.8],[screenEdge,-3.8],[-screenEdge,3.8],[screenEdge,3.8]].forEach(cn=>{
        fbox(S, 0.38, 8.6, 0.38, cn[0], 4.3, cn[1], steel);
      });
      const skirt=new THREE.MeshStandardMaterial({color:0x101119,roughness:.88,envMapIntensity:.12});
      fbox(S,screenWidth+.36,1.14,.55,0,.57,4.53,skirt);
      // Keep the entire front and top of the LED clear. Rear header behind the casing.
      fbox(S,screenWidth+.72,0.28,0.32,0,8.52,4.84,steel);
      for(const x of [-screenEdge,screenEdge]) fbox(S,0.26,0.28,8.65,x,8.64,0.45,steel);
      const canMat = new THREE.MeshStandardMaterial({ color: 0x1c1e22, roughness: 0.35, metalness: 0.85 });
      const lensMat = new THREE.MeshBasicMaterial({ color: 0xfff0c0 });
      const coneMat = makeVolumetricMat58(0xffd9a0, 0.045); // патч58+91: Fresnel-конусы moving-heads, пульс — clubLights по биту
      clubLights.mats.push({ mat: coneMat, base: 0.045, mix: 0.6 }); // патч47
      movingHeads91 = [];
      for (let i = 0; i < 8; i++) {
        const cxp = -7.35 + i * 2.1;
        const headG91 = new THREE.Group();
        headG91.position.set((i<4?-1:1)*(screenEdge-.1),8.34,-3.45+(i%4)*2.12);
        headG91.rotation.order = 'YXZ';
        const can = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.19, 0.42, 10), canMat);
        can.rotation.x = 0.9; headG91.add(can);
        const lens = new THREE.Mesh(new THREE.CircleGeometry(0.13, 10), lensMat);
        lens.position.set(0, -0.13, -0.18); lens.rotation.x = -0.9; lens.rotation.y = Math.PI; headG91.add(lens);
        const beamGeo91 = new THREE.ConeGeometry(1.15, 15, 18, 1, true);
        beamGeo91.translate(0, -7.5, 0); // апекс в приборе, луч локально -Y; группа наклоняет его к собору
        const beam91 = new THREE.Mesh(beamGeo91, coneMat);
        beam91.renderOrder = 8;
        headG91.add(beam91);
        S.add(headG91);
        movingHeads91.push(headG91); // патч91: 8 голов, анимация пан/тилт в updateCrowd
      }
      const spkMat91 = (() => { try { const gcv91 = makeCanvas(256, 256), gg91 = gcv91.getContext('2d'); gg91.fillStyle = '#808080'; gg91.fillRect(0, 0, 256, 256); gg91.fillStyle = '#2a2a2a'; for (let gy91 = 0; gy91 < 16; gy91++) for (let gx91 = 0; gx91 < 16; gx91++) { gg91.beginPath(); gg91.arc(8 + gx91 * 16 + (gy91 % 2 ? 4 : 0), 8 + gy91 * 16, 3.2, 0, 6.3); gg91.fill(); } const gt91 = canvasTex(gcv91, false, 4); gt91.wrapS = THREE.RepeatWrapping; gt91.wrapT = THREE.RepeatWrapping; gt91.repeat.set(3, 2); return new THREE.MeshStandardMaterial({ color: 0x17181a, roughness: 0.4, metalness: 0.55, bumpMap: gt91, bumpScale: 0.4 }); } catch (e) { return new THREE.MeshStandardMaterial({ color: 0x17181a, roughness: 0.4, metalness: 0.55 }); } })(); // патч91: перфорированная решётка (bump) + rough0.4
      // Shared coaxial drivers, facing the audience along local -Z.
      const drivers = [];
      function registerCabinet(mesh,w,h,d){
        mesh.updateMatrix();
        for(const side of [-1,1]){
          const local = new THREE.Matrix4().makeTranslation(side*w*0.25,0,-d*0.5-0.002);
          drivers.push(mesh.matrix.clone().multiply(local).multiply(new THREE.Matrix4().makeScale(h,h,h)));
        }
      }
      [-10.6, 10.6].forEach(sx => {
        for (let i = 0; i < 3; i++) {
          const spk = fbox(S, 2.1, 1.05, 1.5, sx, 0.55 + i * 1.08, -2.6, spkMat91);
          spk.rotation.y = sx < 0 ? 0.3 : -0.3; registerCabinet(spk,2.1,1.05,1.5);
        }
        registerCabinet(fbox(S, 2.4, 1.0, 1.8, sx * 0.74, 0.5, -4.3, spkMat91),2.4,1,1.8);
      });
      {
        const profile = [[0,0.055],[0.06,0.045],[0.105,0.014],[0.12,0.01],[0.295,0.043],[0.315,0.058],[0.332,0.06],[0.353,0.046],[0.365,0.018],[0.39,0.018],[0.39,0]];
        const cone = new THREE.LatheGeometry(profile.slice().reverse().map(q=>new THREE.Vector2(...q)),mobileLite?24:48);
        cone.rotateX(-Math.PI/2);
        const cones = new THREE.InstancedMesh(cone,new THREE.MeshStandardMaterial({color:0x202126,roughness:0.54,metalness:0.18,side:THREE.DoubleSide}),drivers.length);
        const rings = new THREE.InstancedMesh(new THREE.TorusGeometry(0.38,0.012,6,mobileLite?24:48).translate(0,0,-0.021),steel,drivers.length);
        drivers.forEach((m,i)=>{cones.setMatrixAt(i,m);rings.setMatrixAt(i,m);});
        S.add(cones,rings);
      }
      [-5.95, -2.1, 2.1, 5.95].forEach(mx => { // патч91: 4 wedge-монитора между соплами по фронту
        const mon = fbox(S, 0.75, 0.42, 0.55, mx, 1.32, -3.4, spkMat91);
        mon.rotation.x = -0.5;
      });
      [[5.2], [6.6]].forEach(ap => {
        fbox(S, 1.3, 0.85, 0.65, ap[0], 1.52, 3.4, deckMat);
      });
      // патч91: статичная пара конусов удалена — лучи теперь у 8 moving-heads выше
      const spot = new THREE.SpotLight(0xffe6c0, 105, 48, 0.42, 0.9, 1.4) // v7.17: мягче/шире/без горячего пятна;
      spot.position.set(0, 8.4, -3.5);
      spot.target.position.set(0, 1.6, -1.0);
      S.add(spot); S.add(spot.target);
      // Static cool cross-light on the artist and front of the stage.
      if (!mobileLite) {
        const fill = new THREE.SpotLight(0xb7d9ff,68,17,0.65,0.85,1.65);
        fill.position.set(-5.4,6.1,-4.1);
        fill.target.position.set(0,2.1,-1.0);
        S.add(fill,fill.target);
      }
      clubLights.spots.push(spot); spot.userData.base = 118; spot.userData.clubMix = 0.62; // патч47
    })();
    /* --- исполнитель: нейтральный плейсхолдер до получения фотографий пользователя --- */
    (function performer() {
      performerGrp = new THREE.Group();
      performerGrp.position.set(axisX, 1.1, 93.2);
      performerBaseX = axisX;
      performerGrp.rotation.y = Math.PI;
      cityGroup.add(performerGrp);
      const footCV=makeCanvas(128,128), footCtx=footCV.getContext('2d');
      const footFade=footCtx.createRadialGradient(64,64,0,64,64,64);
      footFade.addColorStop(0,'rgba(0,0,0,0.92)');
      footFade.addColorStop(0.42,'rgba(0,0,0,0.64)');
      footFade.addColorStop(1,'rgba(0,0,0,0)');
      footCtx.fillStyle=footFade; footCtx.fillRect(0,0,128,128);
      const footMap=new THREE.CanvasTexture(footCV);
      const contactPlane=new THREE.PlaneGeometry(0.42,0.69);
      performerGrp.userData.contactPads=[0,1].map(()=>{
        const pad=new THREE.Mesh(contactPlane,new THREE.MeshBasicMaterial({
          map:footMap,transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1
        }));
        pad.visible=false; pad.rotation.x=-Math.PI/2;
        cityGroup.add(pad); return pad;
      });
      perfRimLight = new THREE.SpotLight(0xff6a30, 170, 46, 0.46, 0.65, 1.6); // патч50: Rim Light артиста (контровой оранжево-красный сзади-сверху)
      perfRimLight.position.set(axisX, 9.6, 173.5);
      cityGroup.add(perfRimLight); cityGroup.add(perfRimLight.target);
      const sculptGeo = (geo, fn) => {
        try {
          const pa = geo.attributes && geo.attributes.position;
          if (!pa || !pa.array) return geo;
          const v = new THREE.Vector3();
          for (let i = 0; i < pa.count; i++) { v.fromBufferAttribute(pa, i); fn(v); pa.setXYZ(i, v.x, v.y, v.z); }
          if (pa.needsUpdate !== undefined) pa.needsUpdate = true;
          if (geo.computeVertexNormals) geo.computeVertexNormals();
        } catch (e) { /* без деформации лучше, чем сломанный герой */ }
        return geo;
      };
      const skinTexHero = (() => {
        try {
          const cv = makeCanvas(512, 512); const g2 = cv.getContext('2d');
          g2.fillStyle = '#c9976f'; g2.fillRect(0, 0, 512, 512);
          let seedH = 1234567; const rndH = () => { seedH = (seedH * 16807) % 2147483647; return seedH / 2147483647; };
          for (let i = 0; i < 260; i++) {
            const x = rndH() * 512, y = rndH() * 512, r = 12 + rndH() * 46;
            const gr = g2.createRadialGradient(x, y, 0, x, y, r);
            const warm = rndH() < 0.55;
            gr.addColorStop(0, warm ? 'rgba(178,104,72,0.10)' : 'rgba(226,184,150,0.10)');
            gr.addColorStop(1, 'rgba(0,0,0,0)');
            g2.fillStyle = gr; g2.beginPath(); g2.arc(x, y, r, 0, 6.3); g2.fill();
          }
          for (let i = 0; i < 5200; i++) {
            g2.fillStyle = rndH() < 0.5 ? 'rgba(120,70,44,0.16)' : 'rgba(238,205,170,0.14)';
            g2.fillRect(rndH() * 512, rndH() * 512, 1.4, 1.4);
          }
          const map = canvasTex(cv, true, 4); map.repeat.set(2, 2);
          const cvR = makeCanvas(256, 256); const gr2 = cvR.getContext('2d');
          gr2.fillStyle = '#9a9a9a'; gr2.fillRect(0, 0, 256, 256);
          for (let i = 0; i < 2200; i++) {
            const v = 118 + Math.floor(rndH() * 70);
            gr2.fillStyle = 'rgb(' + v + ',' + v + ',' + v + ')';
            gr2.fillRect(rndH() * 256, rndH() * 256, 2, 2);
          }
          const rough = canvasTex(cvR, false, 4); rough.repeat.set(3, 3);
          return { map: map, rough: rough, bump: map };
        } catch (e) { return null; }
      })();
      const skinMatHero = new THREE.MeshPhysicalMaterial({ color: 0xffffff, map: skinTexHero ? skinTexHero.map : null, bumpMap: skinTexHero ? skinTexHero.bump : null, bumpScale: 0.012, roughnessMap: skinTexHero ? skinTexHero.rough : null, roughness: 1.0, metalness: 0.0, sheen: 0.12, sheenRoughness: 0.55, sheenColor: new THREE.Color(0xff9a6a), envMapIntensity: 0.55 });
      const irisTexHero = (() => {
        try {
          const cv = makeCanvas(128, 128); const g2 = cv.getContext('2d');
          const gr = g2.createRadialGradient(64, 64, 4, 64, 64, 62);
          gr.addColorStop(0, '#17100b'); gr.addColorStop(0.28, '#3a2413'); gr.addColorStop(0.62, '#6b4423'); gr.addColorStop(0.85, '#2c1a0e'); gr.addColorStop(1, '#120b06');
          g2.fillStyle = gr; g2.fillRect(0, 0, 128, 128);
          for (let i = 0; i < 90; i++) {
            const a = Math.random() * 6.28, r0 = 10 + Math.random() * 40;
            g2.strokeStyle = 'rgba(20,10,4,0.35)'; g2.beginPath();
            g2.moveTo(64 + Math.cos(a) * r0, 64 + Math.sin(a) * r0);
            g2.lineTo(64 + Math.cos(a) * (r0 + 8), 64 + Math.sin(a) * (r0 + 8)); g2.stroke();
          }
          g2.fillStyle = '#050505'; g2.beginPath(); g2.arc(64, 64, 13, 0, 6.3); g2.fill();
          g2.fillStyle = 'rgba(255,255,255,0.85)'; g2.beginPath(); g2.arc(46, 44, 7, 0, 6.3); g2.fill();
          return canvasTex(cv, true, 4);
        } catch (e) { return null; }
      })();
      const skinMat = skinMatHero;
      const hairMatP = new THREE.MeshStandardMaterial({ color: 0x241a12, roughness: 0.92, metalness: 0.0 });
      const skinPlainMat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, map: skinTexHero ? skinTexHero.map : null, bumpMap: skinTexHero ? skinTexHero.bump : null, bumpScale: 0.012, roughness: 0.62, metalness: 0.0, sheen: 0.12, sheenRoughness: 0.55, sheenColor: new THREE.Color(0xff9a6a), envMapIntensity: 0.5 });
      const normalFromHeight71 = (cv71, strength71) => { // патч71: height-canvas -> normal (Sobel, тайлинг по краям)
        const w71 = cv71.width, h71 = cv71.height, g71 = cv71.getContext('2d');
        const src71 = g71.getImageData(0, 0, w71, h71).data, out71 = makeCanvas(w71, h71), og71 = out71.getContext('2d'), img71 = og71.createImageData(w71, h71);
        const H71 = (x71, y71) => src71[(((y71 + h71) % h71) * w71 + ((x71 + w71) % w71)) * 4] / 255;
        for (let y71 = 0; y71 < h71; y71++) for (let x71 = 0; x71 < w71; x71++) {
          const dx71 = (H71(x71 - 1, y71) - H71(x71 + 1, y71)) * strength71, dy71 = (H71(x71, y71 - 1) - H71(x71, y71 + 1)) * strength71;
          const il71 = 1 / Math.hypot(dx71, dy71, 1), i71 = (y71 * w71 + x71) * 4;
          img71.data[i71] = (dx71 * il71 * 0.5 + 0.5) * 255; img71.data[i71 + 1] = (dy71 * il71 * 0.5 + 0.5) * 255; img71.data[i71 + 2] = (il71 * 0.5 + 0.5) * 255; img71.data[i71 + 3] = 255;
        }
        og71.putImageData(img71, 0, 0); return out71;
      };
      const makeJacketMaps71 = (plain71, S71) => { try { // патч71: PBR ветровки (albedo/normal/roughness); plain — без молнии/логотипа для рукавов и мелких деталей
        const alb = makeCanvas(S71, S71), ag = alb.getContext('2d');
        ag.fillStyle = '#14161a'; ag.fillRect(0, 0, S71, S71);
        ag.strokeStyle = 'rgba(255,255,255,0.05)'; ag.lineWidth = 1;
        for (let x71 = 0; x71 <= S71; x71 += 5) { ag.beginPath(); ag.moveTo(x71, 0); ag.lineTo(x71, S71); ag.stroke(); }
        for (let y71 = 0; y71 <= S71; y71 += 5) { ag.beginPath(); ag.moveTo(0, y71); ag.lineTo(S71, y71); ag.stroke(); }
        if (!plain71) {
          ag.fillStyle = 'rgba(0,0,0,0.20)'; ag.fillRect(0, S71 - 92, S71, 92);
          ag.strokeStyle = 'rgba(255,255,255,0.07)';
          for (let x71 = 0; x71 <= S71; x71 += 9) { ag.beginPath(); ag.moveTo(x71, S71 - 92); ag.lineTo(x71, S71); ag.stroke(); }
          ag.fillStyle = 'rgba(255,255,255,0.06)'; ag.fillRect(0, 0, S71, 64);
          [258, 766].forEach(x71 => { ag.strokeStyle = 'rgba(0,0,0,0.4)'; ag.lineWidth = 3; ag.beginPath(); ag.moveTo(x71, 0); ag.lineTo(x71, S71); ag.stroke(); ag.strokeStyle = 'rgba(220,228,240,0.22)'; ag.lineWidth = 1; ag.setLineDash([7, 5]); ag.beginPath(); ag.moveTo(x71 + 5, 0); ag.lineTo(x71 + 5, S71); ag.stroke(); ag.setLineDash([]); });
          ag.fillStyle = '#0a0b0d'; ag.fillRect(S71 / 2 - 8, 0, 16, S71);
          ag.fillStyle = '#9aa0a8'; for (let y71 = 8; y71 < S71; y71 += 13) ag.fillRect(S71 / 2 - 6, y71, 12, 5);
          if (ag.roundRect) { const slit71 = (cx71, cy71, fl71) => { ag.save(); ag.translate(cx71, cy71); ag.rotate(fl71 * 0.5); ag.fillStyle = 'rgba(0,0,0,0.55)'; ag.beginPath(); ag.roundRect(-52, -6, 104, 12, 6); ag.fill(); ag.restore(); }; slit71(372, 561, 1); slit71(652, 561, -1); }
          ag.save(); ag.translate(432, 253); ag.rotate(-0.08); ag.scale(0.5, 0.5); ag.fillStyle = '#e8ecf2'; ag.beginPath(); ag.moveTo(46, -16); ag.bezierCurveTo(20, -8, -14, 0, -42, 8); ag.bezierCurveTo(-46, 12, -44, 18, -36, 20); ag.bezierCurveTo(-8, 12, 22, 2, 42, -8); ag.closePath(); ag.fill(); ag.restore(); // патч76: logoScale = current * 0.5, хвост вверх-вправо, без зеркала и флипа текстуры
        }
        const hgt = makeCanvas(S71, S71), hg = hgt.getContext('2d');
        hg.fillStyle = '#808080'; hg.fillRect(0, 0, S71, S71);
        hg.strokeStyle = 'rgba(255,255,255,0.17)';
        for (let x71 = 0; x71 <= S71; x71 += 5) { hg.beginPath(); hg.moveTo(x71, 0); hg.lineTo(x71, S71); hg.stroke(); }
        for (let y71 = 0; y71 <= S71; y71 += 5) { hg.beginPath(); hg.moveTo(0, y71); hg.lineTo(S71, y71); hg.stroke(); }
        if (!plain71) {
          hg.fillStyle = 'rgba(255,255,255,0.22)'; for (let x71 = 0; x71 <= S71; x71 += 9) hg.fillRect(x71, S71 - 92, 4, 92);
          hg.fillStyle = 'rgba(0,0,0,0.5)'; hg.fillRect(254, 0, 5, S71); hg.fillRect(762, 0, 5, S71); hg.fillRect(S71 / 2 - 9, 0, 18, S71);
          hg.fillStyle = 'rgba(255,255,255,0.55)'; for (let y71 = 8; y71 < S71; y71 += 13) hg.fillRect(S71 / 2 - 6, y71, 12, 5);
          if (hg.roundRect) { const hslit71 = (cx71, cy71, fl71) => { hg.save(); hg.translate(cx71, cy71); hg.rotate(fl71 * 0.5); hg.fillStyle = 'rgba(0,0,0,0.55)'; hg.beginPath(); hg.roundRect(-52, -6, 104, 12, 6); hg.fill(); hg.restore(); }; hslit71(372, 561, 1); hslit71(652, 561, -1); } // патч76: прорезные карманы — углубление ткани в normal, без выступающей геометрии
        }
        const rgh = makeCanvas(S71, S71), rg = rgh.getContext('2d');
        rg.fillStyle = 'rgb(117,117,117)'; rg.fillRect(0, 0, S71, S71); // патч83: база roughness 0.46 по ТЗ
        if (!plain71) { rg.fillStyle = 'rgba(255,255,255,0.18)'; rg.fillRect(0, S71 - 92, S71, 92); rg.fillStyle = 'rgba(0,0,0,0.3)'; rg.fillRect(S71 / 2 - 8, 0, 16, S71); }
        for (let i71 = 0; i71 < 2200; i71++) { rg.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)'; rg.fillRect(Math.random() * S71, Math.random() * S71, 3, 3); }
        return { map: canvasTex(alb, true, 8), normalMap: canvasTex(normalFromHeight71(hgt, 2.0), false, 8), roughnessMap: canvasTex(rgh, false, 8) };
      } catch (e71) { return null; } };
      const jacketMaps71 = makeJacketMaps71(false, 1024);
      const jacketMat = jacketMaps71 ? new THREE.MeshPhysicalMaterial({ sheen: mobileLite ? 0 : 0.24, sheenColor: new THREE.Color(0x677182), sheenRoughness: 0.78, map: jacketMaps71.map, normalMap: jacketMaps71.normalMap, normalScale: new THREE.Vector2(0.85, 0.85), roughnessMap: jacketMaps71.roughnessMap, roughness: 1.0, metalness: 0.05, envMapIntensity: 0.7, side: THREE.DoubleSide }) : new THREE.MeshStandardMaterial({ color: 0x23262b, roughness: 0.38, metalness: 0.05, envMapIntensity: 0.9 }); // патч71: технический нейлон, PBR 1024 (roughness база 0.48 картой)
      const jacketPlainMaps71 = makeJacketMaps71(true, 512);
      const jacketPlainMat71 = jacketPlainMaps71 ? new THREE.MeshPhysicalMaterial({ sheen: mobileLite ? 0 : 0.24, sheenColor: new THREE.Color(0x677182), sheenRoughness: 0.78, map: jacketPlainMaps71.map, normalMap: jacketPlainMaps71.normalMap, normalScale: new THREE.Vector2(0.85, 0.85), roughnessMap: jacketPlainMaps71.roughnessMap, roughness: 1.0, metalness: 0.05, envMapIntensity: 0.7 }) : jacketMat; // патч71: рукава/капюшон/воротник — чистый рипстоп без молнии торса
      const makePantsMaps71 = (withLogo71) => { try { // патч71: PBR штанов 1024; withLogo — логотип на анатомическом левом бедре (u=0.25, верх)
        const S71 = 1024;
        const alb = makeCanvas(S71, S71), ag = alb.getContext('2d');
        ag.fillStyle = '#0f1012'; ag.fillRect(0, 0, S71, S71);
        for (let i71 = 0; i71 < 5200; i71++) { ag.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.10)'; ag.fillRect(Math.random() * S71, Math.random() * S71, 2.5, 2.5); }
        ag.strokeStyle = 'rgba(0,0,0,0.4)'; ag.lineWidth = 3; ag.beginPath(); ag.moveTo(S71 / 4, 0); ag.lineTo(S71 / 4, S71); ag.stroke(); ag.beginPath(); ag.moveTo(3 * S71 / 4, 0); ag.lineTo(3 * S71 / 4, S71); ag.stroke(); // швы по бокам ног
        if (withLogo71) { ag.save(); ag.translate(S71 / 4, 190); ag.rotate(0.05); ag.fillStyle = '#e8ecf2'; ag.beginPath(); ag.moveTo(-34, 8); ag.bezierCurveTo(0, -20, 28, -18, 38, -3); ag.bezierCurveTo(11, 0, -15, 6, -28, 16); ag.bezierCurveTo(-34, 19, -37, 14, -34, 8); ag.fill(); ag.restore(); }
        const hgt = makeCanvas(S71, S71), hg = hgt.getContext('2d');
        hg.fillStyle = '#808080'; hg.fillRect(0, 0, S71, S71);
        for (let i71 = 0; i71 < 5200; i71++) { hg.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,0.13)' : 'rgba(0,0,0,0.16)'; hg.fillRect(Math.random() * S71, Math.random() * S71, 3, 3); }
        hg.fillStyle = 'rgba(0,0,0,0.5)'; hg.fillRect(S71 / 4 - 3, 0, 5, S71); hg.fillRect(3 * S71 / 4 - 3, 0, 5, S71);
        const rgh = makeCanvas(S71, S71), rg = rgh.getContext('2d');
        rg.fillStyle = 'rgb(217,217,217)'; rg.fillRect(0, 0, S71, S71);
        for (let i71 = 0; i71 < 2600; i71++) { rg.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)'; rg.fillRect(Math.random() * S71, Math.random() * S71, 3, 3); }
        return { map: canvasTex(alb, true, 8), normalMap: canvasTex(normalFromHeight71(hgt, 1.4), false, 8), roughnessMap: canvasTex(rgh, false, 8) };
      } catch (e71) { return null; } };
      const pantsMaps71 = makePantsMaps71(false);
      const pantsMat = pantsMaps71 ? new THREE.MeshPhysicalMaterial({ sheen: mobileLite ? 0 : 0.24, sheenColor: new THREE.Color(0x677182), sheenRoughness: 0.78, map: pantsMaps71.map, normalMap: pantsMaps71.normalMap, normalScale: new THREE.Vector2(0.7, 0.7), roughnessMap: pantsMaps71.roughnessMap, roughness: 1.0, metalness: 0.0, envMapIntensity: 0.5 }) : new THREE.MeshStandardMaterial({ color: 0x17181c, roughness: 0.82 }); // патч71: плотный матовый трикотаж 0.85 картой
      const pantsMapsL71 = makePantsMaps71(true);
      const pantsMatL71 = pantsMapsL71 ? new THREE.MeshPhysicalMaterial({ sheen: mobileLite ? 0 : 0.24, sheenColor: new THREE.Color(0x677182), sheenRoughness: 0.78, map: pantsMapsL71.map, normalMap: pantsMapsL71.normalMap, normalScale: new THREE.Vector2(0.7, 0.7), roughnessMap: pantsMapsL71.roughnessMap, roughness: 1.0, metalness: 0.0, envMapIntensity: 0.5 }) : pantsMat; // патч71: левое бедро (анатомич.) с логотипом
      const shoeMat = new THREE.MeshStandardMaterial({ color: 0x0d0e11, roughness: 0.7, metalness: 0.05 });
      const limb = (r1, r2, len) => { const g = new THREE.CylinderGeometry(r1, r2, len, 10); g.translate(0, -len / 2, 0); return g; };
      performerLegs = [];
      [-1, 1].forEach(sd => {
        const hipG = new THREE.Group(); hipG.position.set(sd * 0.075, 0.95, 0); performerGrp.add(hipG); // патч73: посадка бёдер уже — под полой куртки
        const thighProfP = [[0.037, -0.45], [0.043, -0.36], [0.048, -0.20], [0.050, -0.08], [0.039, 0.05]].map(p => new THREE.Vector2(p[0], p[1])); // патч66+74: бедро отдельно, уже по всему диаметру; верх заходит в таз
        const thigh = new THREE.Mesh(sculptGeo(new THREE.LatheGeometry(thighProfP, 22), v => { if (v.z > 0) v.z += 0.004 * Math.exp(-Math.pow((v.y + 0.22) / 0.12, 2)); const gk71 = Math.exp(-Math.pow((v.y + 0.43) / 0.025, 2)); const rk71 = Math.hypot(v.x, v.z); if (rk71 > 1e-4) { const sk71 = 1 - 0.02 * gk71; v.x *= sk71; v.z *= sk71; if (v.z > 0 && Math.abs(v.x) < 0.014) v.z += 0.0035 * (1 - Math.abs(v.x) / 0.014); } }), sd > 0 ? pantsMatL71 : pantsMat); // патч71+78: бедро уже, стрелка штанов спереди; sd>0 = анатомически левая нога
        thigh.position.set(sd * 0.005, 0, 0); thigh.castShadow = true; hipG.add(thigh); // патч73
        const kneeG = new THREE.Group(); kneeG.position.set(sd * 0.02, -0.45, 0); kneeG.rotation.z = sd * 0.035; hipG.add(kneeG); hipG.userData.knee = kneeG; // патч66+73: коленный шарнир, стойка ровнее
        // патч78: шарики на коленях убраны полностью — колено это просто ткань штанов в месте сгиба
        const shinProfP = [[0.042, -0.47], [0.046, -0.38], [0.047, -0.22], [0.044, -0.08], [0.043, 0.0]].map(p => new THREE.Vector2(p[0], p[1]));
        const shin = new THREE.Mesh(sculptGeo(new THREE.LatheGeometry(shinProfP, 22), v => { if (v.z < 0) v.z -= 0.007 * Math.exp(-Math.pow((v.y + 0.17) / 0.11, 2)); const st71 = Math.sin((v.y + 0.47) * 68) * Math.exp(-Math.pow((v.y + 0.435) / 0.035, 2)); const rs71 = Math.hypot(v.x, v.z); if (rs71 > 1e-4) { const ss71 = 1 + 0.022 * st71; v.x *= ss71; v.z *= ss71; if (v.z > 0 && Math.abs(v.x) < 0.014) v.z += 0.0035 * (1 - Math.abs(v.x) / 0.014); } }), pantsMat); // патч71+78: икра, стрелка штанов спереди голени
        shin.castShadow = true; kneeG.add(shin);
        const ankleCuff72 = new THREE.Mesh(new THREE.CylinderGeometry(0.050, 0.056, 0.06, 14), pantsMat); // патч75+78: манжет штанины поверх кроссовка
        ankleCuff72.position.set(0, -0.448, 0.002); ankleCuff72.castShadow = true; kneeG.add(ankleCuff72);
        const shoeG68 = new THREE.Group(); shoeG68.position.set(sd * 0.008, -0.49, 0.018); shoeG68.rotation.y = -sd * 0.06; kneeG.add(shoeG68); kneeG.userData.shoe = shoeG68; // патч68+75: группа кроссовка под центром голени на голеностопе
        const soleMarker70 = new THREE.Object3D(); soleMarker70.position.set(0, -0.037, 0.01); shoeG68.add(soleMarker70); kneeG.userData.sole = soleMarker70; // патч70: маркер нижней точки подошвы (Ground Contact Solver)
        let shoeBuilt70 = false;
        try { // патч70: анатомический кроссовок — подошва экструзией по контуру стопы, объёмный верх, пятка; без плоских брусков
          const soleShape70 = new THREE.Shape();
          soleShape70.moveTo(-0.046, -0.120);
          soleShape70.quadraticCurveTo(-0.055, -0.148, -0.028, -0.150);
          soleShape70.lineTo(0.028, -0.150);
          soleShape70.quadraticCurveTo(0.055, -0.148, 0.046, -0.120);
          soleShape70.lineTo(0.052, -0.020);
          soleShape70.quadraticCurveTo(0.057, 0.060, 0.048, 0.110);
          soleShape70.quadraticCurveTo(0.040, 0.150, 0.0, 0.155);
          soleShape70.quadraticCurveTo(-0.040, 0.150, -0.048, 0.110);
          soleShape70.quadraticCurveTo(-0.057, 0.060, -0.052, -0.020);
          soleShape70.closePath();
          const soleGeo70 = new THREE.ExtrudeGeometry(soleShape70, { depth: 0.024, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 1, curveSegments: 10 });
          soleGeo70.rotateX(Math.PI / 2);
          const sole70 = new THREE.Mesh(soleGeo70, new THREE.MeshStandardMaterial({ color: 0x0b0c0e, roughness: 0.85, metalness: 0.0 }));
          sole70.position.set(0, -0.006, 0.005); sole70.castShadow = true; shoeG68.add(sole70);
          const shoeTop70 = new THREE.Mesh(new THREE.SphereGeometry(0.062, 18, 12), shoeMat);
          shoeTop70.scale.set(0.92, 0.55, 2.05); shoeTop70.position.set(0, 0.010, 0.008); shoeTop70.castShadow = true; shoeG68.add(shoeTop70);
          const heel70 = new THREE.Mesh(new THREE.SphereGeometry(0.052, 14, 10), shoeMat);
          heel70.scale.set(0.92, 0.72, 0.95); heel70.position.set(0, 0.004, -0.082); heel70.castShadow = true; shoeG68.add(heel70);
          const podMat71 = new THREE.MeshPhysicalMaterial({ color: 0x23262d, roughness: 0.28, metalness: 0.1, envMapIntensity: 1.2 }); // патч71: воздушные подушки VaporMax
          for (let pz71 = -0.115; pz71 <= 0.118; pz71 += 0.047) { [-1, 1].forEach(px71 => { const pod71 = new THREE.Mesh(new THREE.SphereGeometry(0.026, 12, 9), podMat71); pod71.scale.set(0.55, 0.5, 1.25); pod71.position.set(px71 * 0.047, -0.040, pz71); shoeG68.add(pod71); }); }
          // патч72: поднятый язычок кроссовка убран — странно торчал над шнуровкой
          // патч73: торчавший «язык» со шнурками-планками убран полностью — чистый верх кроссовка
          const toe71 = new THREE.Mesh(new THREE.SphereGeometry(0.050, 14, 10), shoeMat); // патч71: зауженный носок
          toe71.scale.set(0.88, 0.5, 1.1); toe71.position.set(0, 0.002, 0.105); toe71.castShadow = true; shoeG68.add(toe71);
          shoeBuilt70 = true;
        } catch (e70) { shoeBuilt70 = false; }
        if (!shoeBuilt70) { const sole68f = new THREE.Mesh(new THREE.BoxGeometry(0.125, 0.028, 0.30), new THREE.MeshStandardMaterial({ color: 0x0b0c0e, roughness: 0.9, metalness: 0.0 })); sole68f.position.set(0, -0.021, 0.005); sole68f.castShadow = true; shoeG68.add(sole68f); const shoeTop68f = new THREE.Mesh(new THREE.SphereGeometry(0.062, 18, 12), shoeMat); shoeTop68f.scale.set(0.92, 0.55, 2.05); shoeTop68f.position.set(0, 0.010, 0.008); shoeTop68f.castShadow = true; shoeG68.add(shoeTop68f); } // патч70: фолбэк патча68
        performerLegs.push(hipG);
      });
      const pelvisP = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.098, 0.15, 16), pantsMat); // патч72+74: поясной блок таза уже — внутри куртки с запасом, без мяча между ног
      pelvisP.position.set(0, 0.875, 0); pelvisP.scale.set(1, 1, 1); pelvisP.castShadow = true;
      performerGrp.add(pelvisP); performerGrp.userData.pelvisP = pelvisP; // патч68: доступ к тазу из updatePerformer (проседание на uKick)
      const upperG = new THREE.Group(); upperG.position.set(0, 0.82, 0); performerGrp.add(upperG); performerGrp.userData.upperG = upperG; // патч68: пивот талии — торс/руки/голова качаются вместе, микрофон следует за ртом
      const makeTorsoGeo71 = (yBot71, yTop71, radAdd71) => { // патч71: параметрический торс: сечения (y, полуширина, глубина, смещение центра) + направленные складки ткани (детерминированно)
        const levels71 = [
          [-0.380, 0.208, 0.210, 0.000], [-0.360, 0.208, 0.210, 0.000], [-0.300, 0.208, 0.209, 0.000], [-0.220, 0.208, 0.208, 0.001],
          [-0.150, 0.208, 0.205, 0.001], [-0.098, 0.208, 0.205, 0.000], [-0.090, 0.208, 0.203, 0.000], [-0.045, 0.208, 0.200, 0.001],
          [0.000, 0.206, 0.190, 0.001], [0.040, 0.206, 0.184, 0.001], [0.120, 0.208, 0.174, 0.002],
          [0.220, 0.194, 0.158, 0.002], [0.340, 0.203, 0.161, 0.004], [0.520, 0.211, 0.167, 0.004], // патч77+81: цельный профиль; пола ниже колен ПРЯМАЯ — ширина подола равна ширине у бёдер, без расширения
          [0.640, 0.216, 0.160, 0.000], [0.720, 0.212, 0.148, -0.004], [0.780, 0.148, 0.112, -0.004], // патч72: плечевой пояс шире, линия плеча ровнее
          [0.808, 0.078, 0.072, -0.002], [0.815, 0.001, 0.001, 0.000]
        ];
        const SEG71 = 64, ROWS71 = Math.max(4, Math.round(44 * (yTop71 - yBot71) / 1.195));
        const band71 = (y, c, w) => { const d = Math.abs(y - c) / w; return d >= 1 ? 0 : 0.5 + 0.5 * Math.cos(d * Math.PI); };
        const prof71 = y => {
          const L = levels71; let i = 0; while (i < L.length - 2 && y > L[i + 1][0]) i++;
          const a = L[i], b = L[i + 1], t = Math.max(0, Math.min(1, (y - a[0]) / Math.max(1e-5, b[0] - a[0]))), s = 0.5 - 0.5 * Math.cos(t * Math.PI);
          return [a[1] + (b[1] - a[1]) * s, a[2] + (b[2] - a[2]) * s, a[3] + (b[3] - a[3]) * s];
        };
        const wr71 = (a, y) => {
          let w = 0;
          w += 0.006 * Math.sin(a * 9 + y * 5) * band71(y, -0.03, 0.09); // патч73: поясная складка у нового подола
          w += 0.005 * Math.sin(a * 5 - y * 20 + 1.3) * (0.6 + 0.4 * Math.sin(a * 2 + 0.7)) * band71(y, 0.35, 0.16);
          w += 0.004 * Math.sin(a * 7 + 2.0) * band71(y, 0.52, 0.13);
          w += 0.0032 * Math.sin(y * 38 + Math.sin(a * 3) * 2.2) * band71(y, 0.66, 0.11);
          w += 0.004 * Math.max(0, Math.sin(a)) * band71(y, 0.45, 0.25);
          return w;
        };
        const pos71 = [], uv71 = [], idx71 = [];
        for (let r71 = 0; r71 <= ROWS71; r71++) {
          const y71 = yBot71 + (r71 / ROWS71) * (yTop71 - yBot71), pr71 = prof71(Math.max(-0.38, Math.min(0.815, y71))), rx71 = Math.max(0.0005, pr71[0] + radAdd71), rz71 = Math.max(0.0005, pr71[1] + radAdd71), cz71 = pr71[2]; // патч73: диапазон от подола -0.09 до ворота 0.815
          for (let s71 = 0; s71 <= SEG71; s71++) {
            const a71 = (s71 / SEG71) * Math.PI * 2, sa = Math.sin(a71), ca = Math.cos(a71);
            const w71 = wr71(a71, y71);
            const px = (rx71 + w71) * sa, pz = cz71 + (rz71 + w71 * 0.9) * ca;
            const py = y71 - Math.abs(sa) * rx71 * 0.17 * Math.max(0, Math.min(1, (y71 - 0.62) / 0.16)); // патч72: покатость плеча уменьшена вдвое
            pos71.push(px, py, pz);
            uv71.push(0.5 + s71 / SEG71, (y71 + 0.38) / 1.195); // патч73
          }
        }
        for (let r71 = 0; r71 < ROWS71; r71++) for (let s71 = 0; s71 < SEG71; s71++) {
          const a0 = r71 * (SEG71 + 1) + s71, b0 = a0 + SEG71 + 1;
          idx71.push(a0, a0 + 1, b0, a0 + 1, b0 + 1, b0);
        }
        const g71 = new THREE.BufferGeometry();
        g71.setAttribute('position', new THREE.Float32BufferAttribute(pos71, 3));
        g71.setAttribute('uv', new THREE.Float32BufferAttribute(uv71, 2));
        g71.setIndex(idx71);
        g71.computeVertexNormals();
        return g71;
      };
      const torso = new THREE.Mesh(makeTorsoGeo71(-0.38, 0.815, 0), jacketMat); // патч71+77: куртка одним цельным мешем от ворота до подола
      torso.position.set(0, 0, 0); torso.scale.set(1, 1, 1); torso.castShadow = true; // патч71: радиусы запечены в геометрию
      performerTorsoM = torso;
      upperG.add(torso); // патч68: торс в верхнем пивоте
      // патч77: отдельная юбка отменена — низ куртки часть цельного торса; резинка-подол на торсе
      const hemBand = new THREE.Mesh(new THREE.TorusGeometry(0.196, 0.016, 8, 40), new THREE.MeshStandardMaterial({ color: 0x14161a, roughness: 0.62, metalness: 0.02 })); // патч68+71: резинка плотно к корпусу, под новые радиусы торса
      hemBand.position.set(0, -0.355, 0); hemBand.rotation.x = Math.PI / 2; hemBand.scale.set(1.0, 1.01, 1); upperG.add(hemBand); // патч71+77: резинка у подола цельного торса
      // патч70: карманы убраны — серые прямоугольники на животе нарушали силуэт (аудит FINAL POLISH п.5)
      // патч76: отдельная коробка молнии убрана — единая непрерывная молния идёт по UV-оси u=0.5 в текстуре торса и юбки (один генератор профиля), сегменты больше не расходятся при поворотах
      const zipSlider69 = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.034, 0.010), new THREE.MeshStandardMaterial({ color: 0x9aa0a8, metalness: 0.9, roughness: 0.22 })); // патч69: бегунок молнии
      zipSlider69.position.set(0, 0.60, 0.165); zipSlider69.rotation.x = -0.05; upperG.add(zipSlider69); // патч70
      // патч71: логотип-свуш теперь в albedo-текстуре торса (анатомически правая грудь), плоскость-наклейка удалена
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.11, 0.09, 12), jacketPlainMat71); // патч71
      collar.position.set(0, 0.78, 0.01); upperG.add(collar); // патч68
      const collarRim69 = new THREE.Mesh(new THREE.TorusGeometry(0.096, 0.013, 8, 20), jacketPlainMat71); // патч69: рельеф воротника-стойки
      collarRim69.position.set(0, 0.822, 0.01); collarRim69.rotation.x = Math.PI / 2; collarRim69.scale.set(1, 0.92, 1); upperG.add(collarRim69);
      const hood71 = new THREE.Group(); hood71.position.set(0, 0.665, -0.028); upperG.add(hood71); // патч71+72: капюшон ниже и ближе к спине — без горба
      const hoodShell71 = new THREE.Mesh(new THREE.SphereGeometry(0.13, 20, 14, 2.86, 3.7, 0.45, 1.75), jacketPlainMat71); // патч72
      hoodShell71.scale.set(0.98, 0.82, 0.88); hoodShell71.castShadow = true; hood71.add(hoodShell71); // патч72: оболочка площе, не выступает за спину
      const hoodRim71 = new THREE.Mesh(new THREE.TorusGeometry(0.112, 0.021, 10, 24), jacketPlainMat71);
      hoodRim71.position.set(0, 0.055, 0.012); hoodRim71.rotation.x = 1.18; hoodRim71.scale.set(1.02, 0.94, 1); hood71.add(hoodRim71);
      const hoodInner71 = new THREE.Mesh(new THREE.CircleGeometry(0.092, 20), new THREE.MeshStandardMaterial({ color: 0x0c0d10, roughness: 0.95 }));
      hoodInner71.position.set(0, 0.02, -0.052); hoodInner71.rotation.x = -0.85; hood71.add(hoodInner71);
      [-1, 1].forEach(ds71 => { const curve71 = new THREE.CatmullRomCurve3([new THREE.Vector3(ds71 * 0.038, 0.805, 0.072), new THREE.Vector3(ds71 * 0.053, 0.725, 0.112), new THREE.Vector3(ds71 * 0.046, 0.645, 0.152), new THREE.Vector3(ds71 * 0.056, 0.585, 0.156)]); const cord71 = new THREE.Mesh(new THREE.TubeGeometry(curve71, 14, 0.0055, 6), new THREE.MeshStandardMaterial({ color: 0x2e3238, roughness: 0.85 })); upperG.add(cord71); }); // патч71: шнурки капюшона со свисанием
      // шарнирные руки: левая с микрофоном у рта, правая качает в зал (анимация — updatePerformer, патч50)
      const handMat68 = skinPlainMat.clone ? skinPlainMat.clone() : skinPlainMat; handMat68.bumpScale = 0.03; handMat68.polygonOffset = true; handMat68.polygonOffsetFactor = 1; handMat68.polygonOffsetUnits = 2; // патч68: единый телесный материал кистей — bump ниже + polygonOffset (без полос/z-fight при повороте камеры)
      const mkArmP = (side, withMic) => {
        const shG = new THREE.Group(); shG.position.set(side * (withMic ? 0.20 : 0.205), withMic ? 0.675 : 0.68, 0); upperG.add(shG); // патч82: пивот утоплен внутрь торса (микрофонная сторона глубже) — рукав выходит из корпуса; патч68+77: плечо в верхнем пивоте
        // патч73: круглые шары на плечах убраны — рукав выходит из торса напрямую
                const upProfP = [[0.043, -0.32], [0.048, -0.26], [0.056, -0.18], [0.063, -0.09], [0.056, -0.03], [0.018, 0.0]].map(p => new THREE.Vector2(p[0], p[1]));
        const upM = new THREE.Mesh(sculptGeo(new THREE.LatheGeometry(upProfP, 22), v => { const g71 = Math.exp(-Math.pow((v.y + 0.055) / 0.018, 2)); const r71 = Math.hypot(v.x, v.z); if (r71 > 1e-4) { const s71 = 1 - 0.10 * g71; v.x *= s71; v.z *= s71; } }), jacketPlainMat71); upM.castShadow = true; shG.add(upM); // патч71: плечевой шов рукава
        const elG = new THREE.Group(); elG.position.set(0, -0.32, 0); shG.add(elG);
        const elbM = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), jacketPlainMat71);
        elbM.castShadow = true; elG.add(elbM);
        const foProfP = [[0.027, -0.30], [0.031, -0.27], [0.039, -0.21], [0.046, -0.13], [0.050, -0.05], [0.045, 0.0]].map(p => new THREE.Vector2(p[0], p[1]));
        const foM = new THREE.Mesh(sculptGeo(new THREE.LatheGeometry(foProfP, 22), v => { if (v.z > 0) v.z -= 0.008 * Math.exp(-Math.pow((v.y + 0.045) / 0.03, 2)); }), jacketPlainMat71); foM.castShadow = true; elG.add(foM); // патч71: залом локтя на внутренней стороне
        const cuff69 = new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.011, 8, 20), jacketPlainMat71); // патч69: объёмная манжета рукава
        cuff69.rotation.x = Math.PI / 2; cuff69.position.set(0, -0.293, 0); elG.add(cuff69);
        const handPartsL = [];
        const palmGeoH = sculptGeo(new THREE.SphereGeometry(0.05, 20, 14), v => { v.x *= 0.84; v.y *= 1.12; v.z *= 0.36; });
        palmGeoH.translate(0, -0.352, 0);
        handPartsL.push({ geo: palmGeoH });
        const curl1 = 0.34, curl2 = 0.55;
        const d1H = [0, -Math.cos(curl1), Math.sin(curl1)];
        for (let i = 0; i < 4; i++) {
          const off = (i - 1.5) * 0.0195;
          const lens = [0.046, 0.040, 0.045, 0.036][i];
          const baseH = [off, -0.400, 0.004];
          const j2H = [baseH[0], baseH[1] + d1H[1] * lens, baseH[2] + d1H[2] * lens];
          const pG = new THREE.CylinderGeometry(0.0098, 0.0083, lens, 8); pG.translate(0, -lens / 2, 0); if (pG.rotateX) pG.rotateX(-curl1);
          handPartsL.push({ geo: pG, x: baseH[0], y: baseH[1], z: baseH[2] });
          handPartsL.push({ geo: new THREE.SphereGeometry(0.0093, 8, 6), x: baseH[0], y: baseH[1], z: baseH[2] });
          const l2H = lens * 0.78;
          const dG = new THREE.CylinderGeometry(0.0083, 0.0060, l2H, 8); dG.translate(0, -l2H / 2, 0); if (dG.rotateX) dG.rotateX(-(curl1 + curl2));
          handPartsL.push({ geo: dG, x: j2H[0], y: j2H[1], z: j2H[2] });
          handPartsL.push({ geo: new THREE.SphereGeometry(0.0078, 8, 6), x: j2H[0], y: j2H[1], z: j2H[2] });
        }
        const thBaseH = [-side * 0.040, -0.330, 0.010];
        const thDirH = new THREE.Vector3(side * 0.42, -0.78, 0.47).normalize();
        const thGeo1H = new THREE.CylinderGeometry(0.0105, 0.0092, 0.038, 8); thGeo1H.translate(0, -0.019, 0);
        if (thGeo1H.rotateX && thGeo1H.rotateZ) { thGeo1H.rotateX(-0.55); thGeo1H.rotateZ(side * 0.45); }
        handPartsL.push({ geo: thGeo1H, x: thBaseH[0], y: thBaseH[1], z: thBaseH[2] });
        const thJH = [thBaseH[0] + thDirH.x * 0.038, thBaseH[1] + thDirH.y * 0.038, thBaseH[2] + thDirH.z * 0.038];
        const thGeo2H = new THREE.CylinderGeometry(0.0092, 0.0072, 0.030, 8); thGeo2H.translate(0, -0.015, 0);
        if (thGeo2H.rotateX && thGeo2H.rotateZ) { thGeo2H.rotateX(-0.85); thGeo2H.rotateZ(side * 0.30); }
        handPartsL.push({ geo: thGeo2H, x: thJH[0], y: thJH[1], z: thJH[2] });
        handPartsL.push({ geo: new THREE.SphereGeometry(0.0082, 8, 6), x: thJH[0], y: thJH[1], z: thJH[2] });
        const handG = new THREE.Group(); handG.position.set(0, -0.30, 0); elG.add(handG); // патч66: кисть — дочерняя группа предплечья (запястье)
        const handM = new THREE.Mesh(mergeParts(handPartsL), handMat68); // патч68
        handM.position.y = 0.30; handM.castShadow = true; if (!withMic) handM.scale.x = -1; handG.add(handM); // патч116: ПРАВАЯ кисть отзеркалена (scale.x=-1, зеркало о плоскости x=0 в кадре handG — центр ладони и запястье на оси предплечья без сдвига) — была левая запечённая кисть без зеркала: большой палец НАРУЖУ (диагностика rhand dx=-29мм); теперь большой палец ВНУТРЬ к корпусу; левая микрофонная кисть (withMic) не тронута
        if (withMic) {
          const sleeveStub109 = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.022, 0.048, 12), handMat68); sleeveStub109.position.set(0, -0.270, 0); elG.add(sleeveStub109); // патч109в: кожный вкладыш внутри рукава, торец на 6мм вглубь от кромки рукава — манжета не пустая и без плоской крышки
          const micG = new THREE.Group(); micG.position.set(0.0383, 0.0724, -0.0359); micG.quaternion.x = -0.13863; micG.quaternion.y = 0.82702; micG.quaternion.z = -0.54479; micG.quaternion.w = -0.00447; handG.add(micG); // патч110: кватернион микрофона перекатан на pi вокруг оси вала — кисть развёрнута тыльной стороной к залу, мировая трансформация микрофона прежняя (IK112, ошибка 0.000мм); патч101: КОМПЕНСАЦИЯ — мировая трансформация микрофона прежняя (капсюль 5.83 см от рта), родитель — та же кисть (parent lock); было патч84: pos(0,-0.044,0.026) rot(-1.20,0,0.58) // патч84: FK по силуэту image-309 — микрофон горизонтально; патч82: add(micG) возвращён из комментария (патч69 съел его — микрофона не было в сцене) + микродоведка FK; капсюль сбоку/снизу от рта
          const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.017, 0.16, 8), new THREE.MeshStandardMaterial({ color: 0x17181a, roughness: 0.45, metalness: 0.3 }));
          handle.position.set(0, -0.07, 0); micG.add(handle);
          const mhead = new THREE.Mesh(new THREE.SphereGeometry(0.033, 12, 10), new THREE.MeshStandardMaterial({ color: 0x232427, roughness: 0.9 }));
          mhead.position.set(0, -0.165, 0); micG.add(mhead);
          handM.visible = false; // патч101: левую кисть собираем заново вокруг вала (правая рука — прежняя запечённая, без изменений)
          const qRot101 = (vx, vy, vz, qx, qy, qz, qw) => { const ux = 2 * (qy * vz - qz * vy), uy = 2 * (qz * vx - qx * vz), uz = 2 * (qx * vy - qy * vx); return [vx + qw * ux + (qy * uz - qz * uy), vy + qw * uy + (qz * ux - qx * uz), vz + qw * uz + (qx * uy - qy * ux)]; }; // патч101: поворот вектора кватернионом (ручная арифметика — работает и в стабе, и в реальном three)
          const qBasis101 = (m00, m01, m02, m10, m11, m12, m20, m21, m22) => { const tr = m00 + m11 + m22; let qx, qy, qz, qw; if (tr > 0) { const sq = Math.sqrt(tr + 1) * 2; qw = sq / 4; qx = (m21 - m12) / sq; qy = (m02 - m20) / sq; qz = (m10 - m01) / sq; } else if (m00 > m11 && m00 > m22) { const sq = Math.sqrt(1 + m00 - m11 - m22) * 2; qw = (m21 - m12) / sq; qx = sq / 4; qy = (m01 + m10) / sq; qz = (m02 + m20) / sq; } else if (m11 > m22) { const sq = Math.sqrt(1 + m11 - m00 - m22) * 2; qw = (m02 - m20) / sq; qx = (m01 + m10) / sq; qy = sq / 4; qz = (m12 + m21) / sq; } else { const sq = Math.sqrt(1 + m22 - m00 - m11) * 2; qw = (m10 - m01) / sq; qx = (m02 + m20) / sq; qy = (m12 + m21) / sq; qz = sq / 4; } const ql = Math.hypot(qx, qy, qz, qw) || 1; return [qx / ql, qy / ql, qz / ql, qw / ql]; }; // патч101: матрица поворота (row-major) -> кватернион [x,y,z,w]
          const qSet101 = (obj101, q101) => { obj101.quaternion.x = q101[0]; obj101.quaternion.y = q101[1]; obj101.quaternion.z = q101[2]; obj101.quaternion.w = q101[3]; }; // патч101: запись кватерниона компонентами
          const axA101 = qRot101(0, -1, 0, micG.quaternion.x, micG.quaternion.y, micG.quaternion.z, micG.quaternion.w); const A101 = new THREE.Vector3(axA101[0], axA101[1], axA101[2]); // патч101: ось вала XLR->гриль в пространстве кисти
          const G101 = micG.position.clone().addScaledVector(A101, 0.07); // патч104: gripCenter — середина рукояти (s=0.07; рукоять s∈[-0.01,0.15], R_mic там 15.5 мм)
          const dY101 = -G101.x * A101.x - G101.y * A101.y - G101.z * A101.z; const Y101 = new THREE.Vector3(-G101.x - A101.x * dY101, -G101.y - A101.y * dY101, -G101.z - A101.z * dY101).normalize(); // патч101: направление к запястью, перпендикулярно валу
          const Z101 = new THREE.Vector3(A101.y * Y101.z - A101.z * Y101.y, A101.z * Y101.x - A101.x * Y101.z, A101.x * Y101.y - A101.y * Y101.x).normalize(); // патч104: ПРАВЫЙ базис (A,Y,cross(A,Y)) БЕЗ переворота Z — переворот одной оси делал матрицу improper и grip уводило на 52° от вала (корень жалоб патчей101-103)
          const cg103 = Math.cos(0.3316), sg103 = Math.sin(0.3316); const Y103 = Y101.clone().multiplyScalar(cg103).addScaledVector(Z101, sg103); const Z103 = Z101.clone().multiplyScalar(cg103).addScaledVector(Y101, -sg103); // патч104: доворот grip +19° вокруг вала в правом базисе (V1 среднего пальца на азимут зала 29.3°; перемычка ладонь-запястье 26.6 мм)
          const gripG101 = new THREE.Group(); gripG101.position.copy(G101); const gq101 = qBasis101(A101.x, Y103.x, Z103.x, A101.y, Y103.y, Z103.y, A101.z, Y103.z, Z103.z); qSet101(gripG101, gq101); handG.add(gripG101); // патч101+103: grip-фрейм кисти (X=вал к грилю, Y=к запястью, Z=фронт)
          const palm101 = new THREE.Mesh(sculptGeo(new THREE.SphereGeometry(0.05, 20, 14), v101 => { const ny101 = v101.y / 0.05; v101.x *= 0.84 * (1 + 0.16 * Math.max(0, -ny101)); v101.y *= (v101.y > 0 ? 0.88 : 0.80); const eg101 = Math.min(1, Math.abs(ny101) * 1.3); v101.z *= (v101.z > 0 ? 0.36 : 0.27) * (1 - 0.28 * eg101); }), handMat68); palm101.position.set(0, 0, -0.0355); palm101.castShadow = true; gripG101.add(palm101); // патч109: ладонь-плита вместо шара: полюс к пальцам -40мм (было -56), спинка площе (z*0.27), шире у костяшек; фронт к валу прежний (зазор +2.0мм) // патч104: центр ладони строго напротив gripCenter: -(R_mic 15.5 + T_palm 18 + зазор 2) = -35.5 мм по -Zg; поверхность ладони в +2.0 мм от рукояти, без проваливания
          const orgA101 = qRot101(-G101.x, -G101.y, -G101.z, -gq101[0], -gq101[1], -gq101[2], gq101[3]); const org101 = new THREE.Vector3(orgA101[0], orgA101[1], orgA101[2]); // патч101: начало кисти (запястье) в grip-координатах
          // патч105: шар запястья удалён как избыточный (перемычка сама стыкуется с рукавом предплечья r27мм; «яйцо» на рендере владельца image-321 оказалось скрытым handM — в сцене его нет, handM.visible=false)
          const knBar101 = new THREE.Mesh(sculptGeo(new THREE.SphereGeometry(0.05, 20, 14), v101 => { v101.x *= 0.70; v101.y *= 0.26; v101.z *= 0.20; }), handMat68); knBar101.position.set(0, -0.022, -0.029); gripG101.add(knBar101); const mound101 = new THREE.Mesh(sculptGeo(new THREE.SphereGeometry(0.05, 18, 12), v101 => { v101.x *= 0.48; v101.y *= 0.30; v101.z *= 0.18; }), handMat68); mound101.position.set(0.022, -0.033, -0.025); gripG101.add(mound101); // патч109в: тенарный бугор (24x15x11мм) — перекрывает ладонь+планку+базу большого пальца (22,-33,-31)мм; без него корень большого пальца висел в воздухе после укорочения ладони; патч114: бугор утоплен заподлицо с тылом; патч115: целиком под тыл (pos z -25мм, толщина 0.18) — ноль выступа на тыле, бугор только со стороны ладони // патч109: костяшечная планка (радиусы 47x13x10мм) — базы пальцев в общей плоскости, вал не тронут (зазор >8мм); патч115: полуширина планки 47->35мм — торцы в контуре плиты ладони, без боковых бугров
          const palmBack101 = new THREE.Vector3(0, 0.044, -0.0355); // патч107: задний полюс ладони (C + 44 мм к запястью) по укороченной геометрии патча107; было патч104 (+56 мм)
          const fd101 = new THREE.Vector3(A101.y, Y103.y, Z103.y).normalize(); const orgExt101 = org101.clone().addScaledVector(fd101, 0.020); const bd101 = palmBack101.clone().sub(orgExt101).normalize(); const bAx101 = bd101.z, bAz101 = -bd101.x, bAl101 = Math.hypot(bAx101, bAz101); const bTh101 = bAl101 < 1e-6 ? 0 : Math.acos(Math.max(-1, Math.min(1, bd101.y))); const bSn101 = bAl101 < 1e-6 ? 0 : Math.sin(bTh101 / 2) / bAl101; // патч109б: старт перемычки на 20мм вглубь рукава по fd101 (диск r14мм внутри рукава); шар запястья убран — куполом торчал из манжеты
                    const bridge101 = new THREE.Mesh(new THREE.CylinderGeometry(0.023, 0.014, Math.max(0.004, orgExt101.distanceTo(palmBack101)), 14), handMat68); bridge101.position.copy(orgExt101).add(palmBack101).multiplyScalar(0.5); qSet101(bridge101, [bAx101 * bSn101, 0, bAz101 * bSn101, Math.cos(bTh101 / 2)]); gripG101.add(bridge101); // патч108: перемычка ладонь->запястье, конец r12мм глубоко в рукаве; было патч106/101
          const seg101 = (parent101, L101, rA101, rB101, ballPos101) => { const g101 = new THREE.CylinderGeometry(rB101, rA101, L101, 12); g101.translate(0, L101 / 2, 0); const m101 = new THREE.Mesh(g101, handMat68); m101.castShadow = true; parent101.add(m101); const s101 = new THREE.Mesh(new THREE.SphereGeometry(rB101, 10, 8), handMat68); if (ballPos101) s101.position.copy(ballPos101); else s101.position.set(0, L101, 0); parent101.add(s101); return m101; }; // патч101: сегмент пальца + шар на суставе; патч109: 12 граней вместо 8
          const tips101 = [];
          // патч104: углы пальцев по аудиту108 — радиус обхвата R_mic(s_i)+R_finger+1.5мм, клиренсы >= +0.8мм при конической рукояти
          [[0.033, [0.040, 0.032, 0.03009], [0.0090, 0.0080, 0.0068], -0.586, 1.7200, 0.4560], [0.011, [0.044, 0.036, 0.03370], [0.0096, 0.0086, 0.0073], -0.778, 1.7453, 0.3316], [-0.011, [0.041, 0.033, 0.03129], [0.0092, 0.0082, 0.0070], -0.678, 1.7104, 0.3860], [-0.033, [0.034, 0.027, 0.02527], [0.0079, 0.0070, 0.0060], -0.394, 1.6680, 0.7000]].forEach(fg101 => { // патч104: [off, L, R, psi2, psi0, psi1] в радианах; патч109: углы аудита110 — кончики +3..6гр. глубже при зазорах >=0.9мм
            const cy101 = Math.cos(fg101[4]), sy101 = Math.sin(fg101[4]); // патч103: psi0 пальца
            const base101 = new THREE.Group(); base101.position.set(fg101[0], -0.022, -0.026); qSet101(base101, qBasis101(1, 0, 0, 0, cy101, -sy101, 0, sy101, cy101)); gripG101.add(base101); // патч103: костяшки следуют за сдвинутой ладонью; база пальца у фронтального края ладони, локальная X = вал (ось сгиба)
            const kn101 = new THREE.Mesh(new THREE.SphereGeometry(fg101[2][0], 10, 8), handMat68); base101.add(kn101); // патч101: костяшка
            seg101(base101, fg101[1][0], fg101[2][0], fg101[2][1]);
            const j2_101 = new THREE.Group(); j2_101.position.set(0, fg101[1][0], 0); j2_101.rotation.x = fg101[5] - fg101[4]; base101.add(j2_101); // патч103: PIP по аудиту105 (psi1-psi0)
            seg101(j2_101, fg101[1][1], fg101[2][1], fg101[2][2]);
            const j3_101 = new THREE.Group(); j3_101.position.set(0, fg101[1][1], 0); j3_101.rotation.x = fg101[3] - fg101[5]; j2_101.add(j3_101); // патч103: DIP по аудиту105 (psi2-psi1, зазор сегмента +0.8 мм)
            seg101(j3_101, fg101[1][2], fg101[2][2], fg101[2][2] * 0.85);
            tips101.push(j3_101);
          });
          const Bt101 = new THREE.Vector3(0.024, -0.002, -0.030); const u0t101 = new THREE.Vector3(0.700, 0.244, -0.671).normalize(); const perpT101 = Math.hypot(u0t101.y, u0t101.z); const betaT101 = Math.atan2(u0t101.x, perpT101); // патч104: база большого пальца на дистально-радиальной поверхности ладони (аудит113); проксимальное направление через фронт вала; патч113: ТЗ владельца (фото image-327, аудит thumb119): ТОЛЬКО большой палец, микрофон/запястье/4 пальца заморожены; корень на внутренней стороне ладони Bt(24,-4,-34)мм сектор -173гр; flexion axis ИНВЕРТИРОВАН (bend +2.4рад, было -2.3 — крюк над указательным); prox 18мм вдоль тыльного края ладони к V1(33.9,-0.1,-48.5) сектор -180гр; dist 36мм огибает рукоятку, подушечка TIP(53.7,13.8,-21.8) сектор +148гр строго напротив index/middle, радиус централи 25.8мм = R_mic+R_thumb+0.0015м; зазоры вал prox +7.8/dist +1.7мм, индекс +2.2мм, средний +3.5мм; патч114 (аудит thumb120): ВЫРАВНИВАНИЕ тыльной поверхности кисти «идеально ровно» — V1(34.8,1.5,-44.9) flush на тыле ладони slabNorm 1.18 (было 1.58: бугор +13.6мм над поверхностью), prox 16мм/dist 32мм, TIP(52.4,13.8,-21.2) сектор +147гр r25.3мм pad напротив пальцев как в патче113, зазоры вал +5.6/+1.2мм, индекс +2.5мм, средний +5.6мм; клин и бугор утоплены заподлицо (см. их строки); патч115 (аудит thumb122): НОЛЬ БУГРОВ на тыле — V1(29.6,0,-35.4) slabNorm 0.50, глубина в плите 9.7мм >= радиуса шара сустава 9мм: проксимальный сегмент (8мм) целиком внутри плиты, снаружи виден только дистальный сегмент от радиального края ладони; TIP(50.6,15.2,-20.3) сектор +143гр r25.4мм pad напротив пальцев, зазоры вал +3.6/+1.3мм, индекс +2.8мм; клин/бугор/планка утоплены под контур плиты (см. строки); было патч114: V1 slabNorm1.18 выступ ~7.5мм
          const yT101 = new THREE.Vector3(0, u0t101.y, u0t101.z).normalize();
          const e2w101 = new THREE.Vector3(0, u0t101.z, -u0t101.y); const e2l101 = e2w101.length() || 1; e2w101.multiplyScalar(1 / e2l101); const e1w101 = new THREE.Vector3(e2w101.y * u0t101.z - e2w101.z * u0t101.y, e2w101.z * u0t101.x - e2w101.x * u0t101.z, e2w101.x * u0t101.y - e2w101.y * u0t101.x); const wedge101 = new THREE.Mesh(sculptGeo(new THREE.SphereGeometry(0.05, 16, 12), v101 => { v101.x *= 0.16; v101.y *= 0.12; v101.z *= 0.26; }), handMat68); wedge101.position.copy(Bt101).addScaledVector(u0t101, 0.004); qSet101(wedge101, qBasis101(e1w101.x, e2w101.x, u0t101.x, e1w101.y, e2w101.y, u0t101.y, e1w101.z, e2w101.z, u0t101.z)); gripG101.add(wedge101); // патч109: тенарный клин вдоль проксимального сегмента (21x14x11мм) — корень большого пальца сливается с ладонью; патч114: клин уменьшен и утоплен — заподлицо с тылом без площадки-лепестка; патч115: ещё меньше (8x6x13мм) и полностью под тыл плиты (offset 4мм) — ноль выступа
          const tBase101 = new THREE.Group(); tBase101.position.copy(Bt101); qSet101(tBase101, qBasis101(1, yT101.x, 0, 0, yT101.y, -yT101.z, 0, yT101.z, yT101.y)); gripG101.add(tBase101); // патч101: локальная X = вал (ось сгиба большого)
          const tEnd1_101 = new THREE.Vector3(u0t101.x * 0.008, perpT101 * 0.008, 0);
          const tKn101 = new THREE.Mesh(new THREE.SphereGeometry(0.0105, 10, 8), handMat68); tBase101.add(tKn101); const tMesh1_101 = seg101(tBase101, 0.008, 0.0105, 0.0090, tEnd1_101); tMesh1_101.rotation.z = -betaT101; // патч101: проксимальный сегмент через фронт вала к суставу
          const tJ101 = new THREE.Group(); tJ101.position.copy(tEnd1_101); tJ101.rotation.x = 2.0; tBase101.add(tJ101); // патч115: сгиб +2.0рад (инвертированный, opposition вниз к противоположной окружности); сустав V1 целиком под тылом плиты ладони — ноль бугров; add(tJ101) перед комментарием (критично, патч112)
          const tMesh2_101 = seg101(tJ101, 0.030, 0.0090, 0.0076, new THREE.Vector3(0.030 * Math.sin(betaT101), 0.030 * Math.cos(betaT101), 0)); tMesh2_101.rotation.z = -betaT101; // патч101: дистальный поверх согнутых пальцев
          handG.userData.grip101 = { tips: tips101, thumb: tJ101, palm: palm101, mic: micG }; // патч101: ссылки grip-кисти (probe/аудит)
        }
        return { sh: shG, el: elG, hand: handG }; // патч66: иерархия плечо→локоть→кисть
      };
      performerArms = { r: mkArmP(-1, false), l: mkArmP(1, true) }; // патч71: АНАТОМИЧЕСКАЯ левая (+x локально) = микрофон (экранно справа из зала); правая (−x) = beat-pump
      const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.06, 0.22, 10), skinPlainMat); // патч66: шея длиннее — лицо и рот выше воротника
      neck.position.set(0, 0.84, 0);
      upperG.add(neck); // патч68: шея в верхнем пивоте
      // патч72: трапециевидный «горб» убран — шея переходит в воротник без выступающего цилиндра
      performerHead = new THREE.Group();
      performerHead.position.set(0, 0.97, 0); // патч66+68: голова поднята на 0.13 над воротником; в upperG это 1.79-0.82
            const headGeoH = sculptGeo(new THREE.SphereGeometry(0.105, 44, 32), v => { // патч69: скулы/углы челюсти/надбровье/подбородок/виски
        const ny = v.y / 0.105;
        v.y *= 1.10;
        const jawT = Math.min(1, Math.max(0, (-ny - 0.05) / 0.85));
        if (v.z > -0.02) { const kw = 1 - 0.26 * jawT * jawT; v.x *= kw; }
        if (v.y < -0.055 && v.z > 0.02) v.z += 0.010 * Math.min(1, (-v.y - 0.055) / 0.05);
        const gauH = (cx, cy, cz, r) => { const dx = v.x - cx, dy = v.y - cy, dz = v.z - cz; return Math.exp(-(dx * dx + dy * dy + dz * dz) / (r * r)); };
        const cheekH = gauH(0.062, -0.012, 0.055, 0.045) + gauH(-0.062, -0.012, 0.055, 0.045);
        v.x += Math.sign(v.x) * 0.006 * cheekH; v.z += 0.004 * cheekH;
        v.z += 0.004 * gauH(0, 0.038, 0.085, 0.05);
        v.z -= 0.005 * (gauH(0.037, 0.016, 0.082, 0.030) + gauH(-0.037, 0.016, 0.082, 0.030));
        { const jaw69 = gauH(0.072, -0.048, -0.005, 0.040) + gauH(-0.072, -0.048, -0.005, 0.040); v.x += Math.sign(v.x) * 0.005 * jaw69;
          v.z += 0.005 * gauH(0, 0.047, 0.088, 0.046);
          v.z += 0.005 * gauH(0, -0.096, 0.055, 0.040); v.y -= 0.002 * gauH(0, -0.096, 0.055, 0.040);
          const temple69 = gauH(0.086, 0.048, 0.020, 0.042) + gauH(-0.086, 0.048, 0.020, 0.042); v.x -= Math.sign(v.x) * 0.003 * temple69; }
        v.z += 0.0075 * gauH(0, -0.040, 0.088, 0.030); // патч117: кончик носа по фото
        v.z += 0.004 * gauH(0, -0.005, 0.095, 0.035); // патч117: спинка носа
        v.z += 0.0035 * gauH(0, -0.100, 0.052, 0.032); v.y -= 0.0015 * gauH(0, -0.100, 0.052, 0.032); // патч117: подбородок остроконечнее (эспаньолка)
        if (v.z > 0.05 && Math.abs(v.x) < 0.020 && v.y > -0.045 && v.y < 0.045) v.x *= 0.82;
      });
      const head = new THREE.Mesh(headGeoH, skinMatHero);
      head.scale.set(0.92, 1.14, 0.98); head.castShadow = true;
      performerHead.add(head); head.userData.face67 = 'head'; // патч67: голова — носитель текстуры лица
      const hairTexH = (() => {
        try {
          const cv = makeCanvas(256, 256); const g2 = cv.getContext('2d');
          g2.fillStyle = '#241a12'; g2.fillRect(0, 0, 256, 256);
          for (let i = 0; i < 2600; i++) {
            g2.strokeStyle = Math.random() < 0.5 ? 'rgba(70,52,34,0.5)' : 'rgba(12,8,5,0.6)';
            const x = Math.random() * 256, y = Math.random() * 256;
            g2.beginPath(); g2.moveTo(x, y); g2.lineTo(x + (Math.random() - 0.5) * 3, y + 4 + Math.random() * 5); g2.stroke();
          }
          return canvasTex(cv, true, 4);
        } catch (e) { return null; }
      })();
      const hair = new THREE.Mesh(new THREE.SphereGeometry(0.110, 24, 16, 0, Math.PI * 2, 0, 1.85), new THREE.MeshStandardMaterial({ color: 0xffffff, map: hairTexH, roughness: 0.88 }));
      hair.position.set(0, 0.012, -0.008); hair.scale.set(0.90, 1.02, 0.94);
      performerHead.add(hair);
      const knitNormal69 = (() => { try { // патч69+71: процедурная normalMap вязки 512 (ребра + ряды + шум)
        const cv = makeCanvas(512, 256); const g2 = cv.getContext('2d'); const img = g2.createImageData(512, 256); const hh = new Float32Array(512 * 256);
        for (let y69 = 0; y69 < 256; y69++) for (let x69 = 0; x69 < 512; x69++) hh[y69 * 512 + x69] = (Math.sin(x69 / 512 * Math.PI * 2 * 32) * 0.5 + 0.5) * 0.7 + (y69 % 16 < 8 ? 0.35 : 0.65) * 0.3 + Math.random() * 0.12;
        for (let y69 = 0; y69 < 256; y69++) for (let x69 = 0; x69 < 512; x69++) {
          const nx69 = (hh[y69 * 512 + ((x69 + 511) % 512)] - hh[y69 * 512 + ((x69 + 1) % 512)]) * 2.2;
          const ny69 = (hh[((y69 + 255) % 256) * 512 + x69] - hh[((y69 + 1) % 256) * 512 + x69]) * 2.2;
          const il69 = 1 / Math.hypot(nx69, ny69, 1), i69 = (y69 * 512 + x69) * 4;
          img.data[i69] = (nx69 * il69 * 0.5 + 0.5) * 255; img.data[i69 + 1] = (ny69 * il69 * 0.5 + 0.5) * 255; img.data[i69 + 2] = (il69 * 0.5 + 0.5) * 255; img.data[i69 + 3] = 255;
        }
        g2.putImageData(img, 0, 0); const t69 = canvasTex(cv, false, 4); t69.repeat.set(4, 2); return t69;
      } catch (e69) { return null; } })();
      const cap72 = new THREE.Group(); performerHead.add(cap72); // патч73: КЕПКА (не шапка) — красный купол и козырёк вперёд над лбом
      const capMat72 = new THREE.MeshStandardMaterial({ color: 0xb81d24, roughness: 0.85, metalness: 0.0, emissive: 0x2b0408, emissiveIntensity: 1.0, envMapIntensity: 0.8, normalMap: knitNormal69, normalScale: new THREE.Vector2(0.3, 0.3) }); // патч85: кепка краснее/ярче — алый + лёгкий emissive, чтобы не бледнела на фоне красного экрана
      const capDome72 = new THREE.Mesh(new THREE.SphereGeometry(0.112, 24, 16, 0, Math.PI * 2, 0, 1.17), capMat72);
      capDome72.position.set(0, 0.010, -0.002); capDome72.scale.set(0.90, 1.20, 0.97); capDome72.castShadow = true; cap72.add(capDome72); capDome72.userData.face67 = 'cap';
      const capBtn72 = new THREE.Mesh(new THREE.SphereGeometry(0.013, 10, 8), capMat72);
      capBtn72.position.set(0, 0.142, -0.002); cap72.add(capBtn72); capBtn72.userData.face67 = 'cap';
      const brimShape72 = new THREE.Shape();
      brimShape72.moveTo(-0.052, 0); brimShape72.quadraticCurveTo(-0.078, 0.062, -0.060, 0.114); brimShape72.quadraticCurveTo(0, 0.150, 0.060, 0.114); brimShape72.quadraticCurveTo(0.078, 0.062, 0.052, 0); // патч73+74: козырёк длиннее
      const brimGeo72 = new THREE.ExtrudeGeometry(brimShape72, { depth: 0.007, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.003, bevelSegments: 1, curveSegments: 12 });
      const brim72 = new THREE.Mesh(brimGeo72, capMat72);
      brim72.rotation.x = Math.PI / 2 - 0.10; brim72.position.set(0, 0.062, 0.048); brim72.castShadow = true; cap72.add(brim72); brim72.userData.face67 = 'cap'; brim72.visible = false; // патч117: красная вязаная шапка вместо кепки — козырёк скрыт
      const capBand72 = new THREE.Mesh(new THREE.TorusGeometry(0.092, 0.012, 8, 28), capMat72);
      capBand72.rotation.x = Math.PI / 2; capBand72.position.set(0, 0.058, -0.002); capBand72.scale.set(0.95, 1.0, 1); capBand72.castShadow = true; cap72.add(capBand72); capBand72.userData.face67 = 'cap'; // патч81: кромка кепки по голове — плотная посадка без зазора
      const visorEnv69 = (() => { try { // патч69: env-карта сцены для визора (красные/оранжевые огни зала и пиротехники)
        const cv = makeCanvas(256, 128); const g2 = cv.getContext('2d');
        g2.fillStyle = '#04050a'; g2.fillRect(0, 0, 256, 128);
        const blob69 = (x69, y69, r69, c69) => { const gr69 = g2.createRadialGradient(x69, y69, 0, x69, y69, r69); gr69.addColorStop(0, c69); gr69.addColorStop(1, 'rgba(0,0,0,0)'); g2.fillStyle = gr69; g2.beginPath(); g2.arc(x69, y69, r69, 0, 6.3); g2.fill(); };
        blob69(48, 74, 42, 'rgba(255,60,30,0.95)'); blob69(190, 58, 36, 'rgba(255,120,40,0.9)'); blob69(128, 18, 55, 'rgba(190,210,255,0.55)'); blob69(230, 96, 26, 'rgba(255,40,60,0.8)'); blob69(90, 100, 22, 'rgba(255,180,90,0.7)');
        g2.fillStyle = 'rgba(255,255,255,0.85)'; g2.fillRect(30, 8, 60, 5); g2.fillRect(170, 6, 44, 4);
        const t69 = canvasTex(cv, true, 2); t69.mapping = THREE.EquirectangularReflectionMapping; return t69;
      } catch (e69) { return null; } })();
      const visor69 = new THREE.Group(); visor69.position.set(0, 0.012, 0); visor69.rotation.x = -0.05; performerHead.add(visor69); // патч69+70: LED-визор ниже — верх не достаёт до отворота бини
      const visorMat69 = new THREE.MeshPhysicalMaterial({ color: 0x111318, metalness: 0.9, roughness: 0.08, envMap: visorEnv69, envMapIntensity: 1.7, side: THREE.DoubleSide }); // патч119: очки затемнены как были — требование владельца по скрину image-330
      const visorLens69 = new THREE.Mesh(new THREE.CylinderGeometry(0.118, 0.118, 0.036, 24, 1, true, -0.98, 1.96), visorMat69); // патч70: высота линзы 0.036
      visor69.add(visorLens69); visorLens69.userData.face67 = 'cap';
      const visorRimMat69 = new THREE.MeshStandardMaterial({ color: 0x0c0d10, roughness: 0.35, metalness: 0.6 });
      [0.0185, -0.0185].forEach(yo69 => { const rim69 = new THREE.Mesh(new THREE.CylinderGeometry(0.119, 0.119, 0.007, 24, 1, true, -1.0, 2.0), visorRimMat69); rim69.position.y = yo69; visor69.add(rim69); rim69.userData.face67 = 'cap'; }); // патч70: оправы вплотную к линзе
      const visorBridge69 = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.008, 0.024), visorRimMat69);
      visorBridge69.position.set(0, 0.012, 0.114); visor69.add(visorBridge69); visorBridge69.userData.face67 = 'cap';
      [-1, 1].forEach(ts69 => { const temple69 = new THREE.Mesh(new THREE.BoxGeometry(0.011, 0.006, 0.095), visorRimMat69); temple69.position.set(ts69 * 0.108, 0.014, 0.048); temple69.rotation.y = -ts69 * 0.38; visor69.add(temple69); temple69.userData.face67 = 'cap'; });
      const mouthG69 = new THREE.Group(); mouthG69.position.set(0, -0.0645, 0.0875); performerHead.add(mouthG69); mouthG69.userData.face67 = 'cap'; mouthG69.userData.isMouth69 = true; // патч69+73: рот глубже в лице // патч69: аудиореактивный рот (lip-sync по uMid)
      const mouthCav69 = new THREE.Mesh(new THREE.SphereGeometry(0.02, 16, 12), new THREE.MeshStandardMaterial({ color: 0x240b08, roughness: 0.55 })); // патч73: полость рта темнее
      mouthCav69.scale.set(1.15, 0.30, 0.32); mouthCav69.position.set(0, 0, -0.005); mouthG69.add(mouthCav69); mouthCav69.userData.face67 = 'cap'; // патч73: уплощена и втоплена — не читается «языком»
      const mouthLip69 = new THREE.Mesh(new THREE.TorusGeometry(0.0195, 0.0045, 8, 20), new THREE.MeshPhysicalMaterial({ color: 0x8a4a3e, roughness: 0.5, sheen: 0.4, sheenColor: new THREE.Color(0xff8a70) }));
      mouthLip69.scale.set(1.15, 0.42, 1); mouthG69.add(mouthLip69); mouthLip69.userData.face67 = 'cap';
      mouthG69.scale.y = 0.32;
      const noseBridgeH = new THREE.Mesh(sculptGeo(new THREE.SphereGeometry(0.02, 14, 12), v => { v.x *= 0.62; v.y *= 1.25; v.z *= 0.85; }), skinMatHero);
      noseBridgeH.position.set(0, -0.016, 0.096); performerHead.add(noseBridgeH);
      const eyeWhiteMatH = new THREE.MeshPhysicalMaterial({ color: 0xf2ece2, roughness: 0.18, clearcoat: 0.7, clearcoatRoughness: 0.25 });
      const irisMatH = new THREE.MeshBasicMaterial({ map: irisTexHero });
      const browMatH = new THREE.MeshStandardMaterial({ color: 0x281a10, roughness: 0.95 });
      [-1, 1].forEach(es => {
        const wingH = new THREE.Mesh(new THREE.SphereGeometry(0.0085, 10, 8), skinMatHero);
        wingH.position.set(es * 0.0105, -0.033, 0.090); wingH.scale.set(1, 0.8, 0.9); performerHead.add(wingH);
        const eyeH = new THREE.Mesh(new THREE.SphereGeometry(0.0115, 14, 10), eyeWhiteMatH);
        eyeH.position.set(es * 0.037, 0.017, 0.089); performerHead.add(eyeH);
        const irisH = new THREE.Mesh(new THREE.CircleGeometry(0.0062, 16), irisMatH);
        irisH.position.set(es * 0.037, 0.017, 0.0995); performerHead.add(irisH);
        const browH = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0042, 0.042, 8), browMatH);
        browH.position.set(es * 0.038, 0.047, 0.092); browH.rotation.set(0.25, 0, Math.PI / 2 - es * 0.16); browH.scale.set(1, 1, 0.55);
        performerHead.add(browH);
        const earP = new THREE.Mesh(new THREE.SphereGeometry(0.022, 10, 8), skinMatHero);
        earP.position.set(es * 0.098, -0.005, 0); earP.scale.set(0.45, 0.85, 0.62); performerHead.add(earP); earP.userData.face67 = 'head'; // патч67: 3D-уши оставляем
      });
      const lipMatH = new THREE.MeshPhysicalMaterial({ color: 0xa55c50, roughness: 0.42, sheen: 0.5, sheenColor: new THREE.Color(0xff8a70) });
      const lipUpH = new THREE.Mesh(new THREE.SphereGeometry(0.016, 14, 10), lipMatH);
      lipUpH.position.set(0, -0.059, 0.089); lipUpH.scale.set(1.18, 0.40, 0.55); performerHead.add(lipUpH);
      const lipLoH = new THREE.Mesh(new THREE.SphereGeometry(0.015, 14, 10), lipMatH);
      lipLoH.position.set(0, -0.069, 0.087); lipLoH.scale.set(1.02, 0.36, 0.5); performerHead.add(lipLoH);
      const mouthLineH = new THREE.Mesh(new THREE.BoxGeometry(0.027, 0.0032, 0.004), new THREE.MeshStandardMaterial({ color: 0x4a2420, roughness: 0.6 }));
      mouthLineH.position.set(0, -0.0645, 0.092); performerHead.add(mouthLineH);
      const beardBump117 = (() => { try { const cv = makeCanvas(128, 128); const g2 = cv.getContext('2d'); g2.fillStyle = '#808080'; g2.fillRect(0, 0, 128, 128); for (let i = 0; i < 1100; i++) { const x0 = Math.random() * 128, y0 = Math.random() * 128; g2.strokeStyle = Math.random() < 0.5 ? 'rgba(205,205,205,0.55)' : 'rgba(55,55,55,0.55)'; g2.beginPath(); g2.moveTo(x0, y0); g2.lineTo(x0 + (Math.random() - 0.5) * 3, y0 + 4 + Math.random() * 6); g2.stroke(); } const t = canvasTex(cv, false, 2); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 2); return t; } catch (e) { return null; } })(); // патч117: fibrous bump бороды
      const beardMat117 = new THREE.MeshStandardMaterial({ color: 0x4e3222, roughness: 0.88, metalness: 0.0, bumpMap: beardBump117, bumpScale: 0.25 }); // патч117: #4e3222 по ТЗ
      const goateeGroup117 = new THREE.Group(); goateeGroup117.userData.isGoatee117 = true; performerHead.add(goateeGroup117); // патч117: усы+бородка едут с липсинком
      const mustache117 = new THREE.Mesh(new THREE.TorusGeometry(0.028, 0.005, 8, 24, Math.PI * 1.25), beardMat117);
      mustache117.rotation.set(0.32, 0, -Math.PI / 8); mustache117.position.set(0, -0.066, 0.088); mustache117.scale.set(1.15, 0.8, 0.8); mustache117.castShadow = true; mustache117.userData.face67 = 'cap'; goateeGroup117.add(mustache117); // патч117: усы-подкова над ртом по фото
      const strap117 = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.0042, 8, 24, Math.PI * 0.9), beardMat117);
      strap117.rotation.set(0.30, 0, Math.PI + Math.PI * 0.05); strap117.position.set(0, -0.070, 0.080); strap117.scale.set(1.05, 0.95, 0.75); strap117.castShadow = true; strap117.visible = false; strap117.userData.face67 = 'cap'; goateeGroup117.add(strap117); // патч121: полоску-окантовку убрать по скрину image-334 // патч117: челюстная окантовка к бородке
      const goatee117m = new THREE.Mesh(new THREE.ConeGeometry(0.034, 0.06, 18, 1), beardMat117);
      goatee117m.rotation.set(-0.18, 0, Math.PI); goatee117m.position.set(0, -0.090, 0.072); goatee117m.scale.set(1, 1, 0.5); goatee117m.castShadow = true; goatee117m.userData.face67 = 'cap'; goateeGroup117.add(goatee117m); // патч117: эспаньолка-конус остриём вниз
      upperG.add(performerHead); // патч68: голова в верхнем пивоте — кивки везут рот и микрофон вместе
      try { // патч117: лицо владельца — цилиндрическая UV-проекция портрета 1024x1024 (public/textures/artist_face.png)
        const faceMat117 = new THREE.MeshStandardMaterial({ color: 0xd8a484, roughness: 0.82, metalness: 0.0, bumpScale: 0.003, envMapIntensity: 0.35 });
        head.material = faceMat117;
        const applyCylUV117 = () => { // патч117: UV по направлению вершины (финальные координаты со скейлом 0.92/1.14/0.98), калибровка по landmarks фото
          const posA = headGeoH.attributes.position, uvA = headGeoH.attributes.uv;
          for (let vi = 0; vi < posA.count; vi++) {
            const px = posA.getX(vi) * 0.92, py = posA.getY(vi) * 1.14, pz = posA.getZ(vi) * 0.98;
            const len117 = Math.sqrt(px * px + py * py + pz * pz) || 1;
            const az117 = Math.atan2(px, pz);
            const dy117 = Math.max(-1, Math.min(1, py / len117));
            const col117 = 512 + 172.6 * az117;
            const row117 = 513.7 - 286.3 * Math.asin(dy117);
            uvA.setXY(vi, col117 / 1024, 1 - row117 / 1024);
          }
          uvA.needsUpdate = true;
        };
        const texLoader117 = new THREE.TextureLoader();
        const faceURLs117 = [window.__perfFace117URL || 'public/textures/artist_face.png', 'posolosop/public/textures/artist_face.png'];
        const loadFace117 = (idx) => {
          if (idx >= faceURLs117.length) return; // патч117: нет текстуры — остаётся процедурное лицо
          texLoader117.load(faceURLs117[idx], t117 => {
            t117.colorSpace = THREE.SRGBColorSpace; t117.anisotropy = 4;
            applyCylUV117();
            faceMat117.map = t117; faceMat117.color.setHex(0xffffff); faceMat117.needsUpdate = true;
            performerHead.traverse(ch117 => { if (ch117.isMesh && ch117.userData.face67 !== 'head' && ch117.userData.face67 !== 'cap') ch117.visible = false; }); // патч117: процедурные глаза/брови/губы/волосы скрыты — лицо в текстуре; уши/бородка/рот/шапка остаются
            if (faceURLs117[idx].indexOf('data:') !== 0) texLoader117.load(faceURLs117[idx].replace('artist_face.png', 'artist_face_bump.png'), b117 => { faceMat117.bumpMap = b117; faceMat117.needsUpdate = true; }, undefined, () => {}); // патч118: data-URI показ — bump-файл не нужен
          }, undefined, () => loadFace117(idx + 1));
        };
        loadFace117(0);
      } catch (e117) { /* патч117: без текстуры — прежний вид */ }
      // микрофон теперь в руке исполнителя, стойка убрана
    })();
    loadPerformerGLB57(); // патч57: GLB-исполнитель Tripo; процедурный скрывается только при успешной загрузке
    /* --- толпа: три позы тела × головы × волосы, инстансинг, покачивание --- */
    (function crowd() {
      const limbG = (r1, r2, len) => { const g = new THREE.CylinderGeometry(r1, r2, len, 8); g.translate(0, -len / 2, 0); return g; };
      const segG = (r1, r2, len, ax, az) => {
        const gg = limbG(r1, r2, len);
        if (gg.rotateX && gg.rotateZ) { gg.rotateX(-ax); gg.rotateZ(az); }
        return gg;
      };
      const dirOf = (ax, az) => [Math.cos(ax) * Math.sin(az), -Math.cos(ax) * Math.cos(az), Math.sin(ax)];
      const arm2 = (side, axU, azU, axF, azF, foreLen) => {
        const sh = [side * 0.245, 1.47, 0];
        const du = dirOf(axU, azU);
        const el = [sh[0] + du[0] * 0.30, sh[1] + du[1] * 0.30, sh[2] + du[2] * 0.30];
        return [
          { geo: new THREE.SphereGeometry(0.082, 10, 8), x: sh[0], y: sh[1], z: sh[2] },
          { geo: segG(0.063, 0.053, 0.30, axU, azU), x: sh[0], y: sh[1], z: sh[2] },
          { geo: new THREE.SphereGeometry(0.051, 10, 8), x: el[0], y: el[1], z: el[2] },
          { geo: segG(0.052, 0.042, foreLen, axF, azF), x: el[0], y: el[1], z: el[2] },
        ];
      };
      const handPartsFor = (side, axU, azU, axF, azF, foreLen) => {
        const sh = [side * 0.245, 1.47, 0];
        const du = dirOf(axU, azU), df = dirOf(axF, azF);
        const el = [sh[0] + du[0] * 0.30, sh[1] + du[1] * 0.30, sh[2] + du[2] * 0.30];
        const wr = [el[0] + df[0] * foreLen, el[1] + df[1] * foreLen, el[2] + df[2] * foreLen];
        const wl = Math.hypot(df[0], df[1]) || 1; const w = [df[1] / wl, -df[0] / wl, 0];
        const axO = d => Math.asin(Math.max(-1, Math.min(1, d[2]))), azO = d => Math.atan2(d[0], -d[1]);
        const parts = [];
        const palmG = new THREE.BoxGeometry(0.080, 0.105, 0.030); palmG.translate(0, -0.0525, 0);
        if (palmG.rotateX && palmG.rotateZ) { palmG.rotateX(-axO(df)); palmG.rotateZ(azO(df)); }
        parts.push({ geo: palmG, x: wr[0], y: wr[1], z: wr[2] });
        for (let i = 0; i < 4; i++) {
          const off = (i - 1.5) * 0.0195;
          const fg = new THREE.CylinderGeometry(0.0095, 0.0075, 0.072, 6); fg.translate(0, -0.036, 0);
          if (fg.rotateX && fg.rotateZ) { fg.rotateX(-axO(df)); fg.rotateZ(azO(df)); }
          parts.push({ geo: fg, x: wr[0] + df[0] * 0.100 + w[0] * off, y: wr[1] + df[1] * 0.100 + w[1] * off, z: wr[2] + df[2] * 0.100 });
        }
        let dt = [df[0] * 0.5 - w[0] * side * 0.3, df[1] * 0.5, df[2] * 0.5 + 0.8];
        const dl = Math.hypot(dt[0], dt[1], dt[2]) || 1; dt = [dt[0] / dl, dt[1] / dl, dt[2] / dl];
        const tg = new THREE.CylinderGeometry(0.0105, 0.0088, 0.062, 6); tg.translate(0, -0.031, 0);
        if (tg.rotateX && tg.rotateZ) { tg.rotateX(-axO(dt)); tg.rotateZ(azO(dt)); }
        parts.push({ geo: tg, x: wr[0] + df[0] * 0.042 - w[0] * side * 0.018, y: wr[1] + df[1] * 0.042 - w[1] * side * 0.018, z: wr[2] + df[2] * 0.042 });
        return parts;
      };
      const torsoProfile = [[0.02, 0.80], [0.165, 0.84], [0.198, 0.94], [0.188, 1.04], [0.182, 1.14], [0.190, 1.26], [0.198, 1.38], [0.188, 1.46], [0.140, 1.53], [0.060, 1.57]]
        .map(p => new THREE.Vector2(p[0], p[1]));
      const torsoGeoC = new THREE.LatheGeometry(torsoProfile, 20);
      const collarGeoC = new THREE.TorusGeometry(0.098, 0.042, 8, 16);
      if (collarGeoC.rotateX) collarGeoC.rotateX(Math.PI / 2);
      const baseParts = (armParts) => ([
        { geo: new THREE.SphereGeometry(0.175, 12, 10), x: 0, y: 0.90, sy: 0.78, sz: 0.82, col: [0.32, 0.31, 0.34] },
        { geo: new THREE.CylinderGeometry(0.072, 0.054, 0.84, 8), x: -0.095, y: 0.43, rz: -0.05, col: [0.34, 0.33, 0.36] },
        { geo: new THREE.CylinderGeometry(0.072, 0.054, 0.84, 8), x: 0.095, y: 0.43, rz: 0.05, col: [0.34, 0.33, 0.36] },
        { geo: new THREE.CylinderGeometry(0.060, 0.050, 0.28, 8), x: -0.099, y: 0.14, rz: -0.04, col: [0.15, 0.15, 0.16] },
        { geo: new THREE.CylinderGeometry(0.060, 0.050, 0.28, 8), x: 0.099, y: 0.14, rz: 0.04, col: [0.15, 0.15, 0.16] },
        { geo: new THREE.BoxGeometry(0.11, 0.07, 0.27), x: -0.105, y: 0.035, z: 0.045, col: [0.16, 0.16, 0.17] },
        { geo: new THREE.BoxGeometry(0.11, 0.07, 0.27), x: 0.105, y: 0.035, z: 0.045, col: [0.16, 0.16, 0.17] },
        { geo: torsoGeoC, sz: 0.78, col: [1, 1, 1] },
        { geo: new THREE.CylinderGeometry(0.188, 0.232, 0.40, 16, 1, true), y: 0.94, sz: 0.80, col: [0.96, 0.96, 0.98] },
        { geo: collarGeoC, y: 1.535, sz: 0.82, col: [0.82, 0.82, 0.85] },
      ].concat(armParts.map(p => ({ geo: p.geo, x: p.x, y: p.y, z: p.z, rx: p.rx, ry: p.ry, rz: p.rz, sx: p.sx, sy: p.sy, sz: p.sz, col: [0.88, 0.88, 0.90] }))));
      const armSets = [
        [[1, 0.10, 0.16, 0.32, 0.10, 0.28], [-1, 0.10, -0.16, 0.32, -0.10, 0.28]],
        [[1, 0.55, 0.5, 2.15, 0.18, 0.28], [-1, 0.12, -0.18, 0.25, -0.08, 0.28]],
        [[1, 0.22, 2.5, 0.30, 2.72, 0.28], [-1, 0.10, -0.16, 0.30, -0.10, 0.28]],
        [[-1, 0.22, -2.5, 0.30, -2.72, 0.28], [1, 0.10, 0.16, 0.30, 0.10, 0.28]],
      ];
      const bodyGeos = armSets.map((set, v) => {
        let parts = [];
        set.forEach(a => { parts = parts.concat(arm2(a[0], a[1], a[2], a[3], a[4], a[5])); });
        if (v === 1) parts.push({ geo: new THREE.BoxGeometry(0.07, 0.13, 0.018), x: 0.34, y: 1.46, z: 0.40, rx: -0.45 });
        return mergePartsC(baseParts(parts));
      });
      const handGeos = armSets.map(set => {
        let parts = [];
        set.forEach(a => { parts = parts.concat(handPartsFor(a[0], a[1], a[2], a[3], a[4], a[5])); });
        return mergeParts(parts);
      });
      const headGeo = (() => {
        const hg = new THREE.SphereGeometry(0.105, 26, 20);
        try {
          const pa = hg.attributes.position; const vv = new THREE.Vector3();
          for (let i = 0; i < pa.count; i++) {
            vv.fromBufferAttribute(pa, i);
            const ny2 = vv.y / 0.105;
            vv.y *= 1.10;
            const jawH = Math.min(1, Math.max(0, (-ny2 - 0.05) / 0.85));
            if (vv.z > -0.02) vv.x *= (1 - 0.24 * jawH * jawH);
            if (vv.y < -0.055 && vv.z > 0.02) vv.z += 0.008 * Math.min(1, (-vv.y - 0.055) / 0.05);
            const gH = (cx, cy, cz, r) => { const dx = vv.x - cx, dy = vv.y - cy, dz = vv.z - cz; return Math.exp(-(dx * dx + dy * dy + dz * dz) / (r * r)); };
            const chH = gH(0.062, -0.012, 0.055, 0.045) + gH(-0.062, -0.012, 0.055, 0.045);
            vv.x += Math.sign(vv.x) * 0.005 * chH; vv.z += 0.003 * chH;
            vv.z -= 0.004 * (gH(0.037, 0.016, 0.082, 0.030) + gH(-0.037, 0.016, 0.082, 0.030));
            if (vv.z > 0.05 && Math.abs(vv.x) < 0.020 && vv.y > -0.045 && vv.y < 0.045) vv.x *= 0.85;
            vv.x *= 0.92; vv.y *= 1.02; vv.z *= 0.98;
            pa.setXYZ(i, vv.x, vv.y, vv.z);
          }
          if (hg.computeVertexNormals) hg.computeVertexNormals();
        } catch (e) { /* без деформации лучше, чем сломанные головы */ }
        return mergeParts([
          { geo: hg },
          { geo: new THREE.SphereGeometry(0.016, 10, 8), x: 0, y: -0.020, z: 0.094, sx: 0.62, sy: 1.25, sz: 0.8 },
          { geo: new THREE.CylinderGeometry(0.042, 0.052, 0.14, 10), y: -0.115 },
        ]);
      })();
      const hairGeo = (() => {
        const hg2 = new THREE.SphereGeometry(0.112, 18, 14);
        try {
          const pa2 = hg2.attributes.position; const vv2 = new THREE.Vector3();
          for (let i = 0; i < pa2.count; i++) {
            vv2.fromBufferAttribute(pa2, i);
            if (vv2.z > 0.015) { const f2 = Math.min(1, vv2.z / 0.112); vv2.y += 0.018 * f2 * f2; vv2.z -= 0.008 * f2; }
            pa2.setXYZ(i, vv2.x, vv2.y, vv2.z);
          }
          if (hg2.computeVertexNormals) hg2.computeVertexNormals();
        } catch (e) { /* ignore */ }
        return mergeParts([{ geo: hg2, y: 0.040, z: -0.034, sx: 0.98, sy: 0.82, sz: 1.04 }]);
      })();
      const isMob = window.innerWidth < 760 || (navigator.userAgent && /Mobi|Android/i.test(navigator.userAgent));
      const persons = [];
      { // v7.11: толпа только перед сценой — ровно 120 слотов равномерной сеткой, центр без прохода; ряды вдоль дорожки (фаны у ковра) и городские ходоки убраны по заказу владельца
        const frontSlots111 = [];
        for (let z = 84.8; z < 89.9; z += 0.5) { // v7.12: перед новой позицией сцены
          for (let xo = -9; xo <= 9; xo += 0.5) {
            frontSlots111.push({ xo: xo, z: z });
          }
        }
        const frontStep111 = frontSlots111.length / 120; // v7.19: всего 120 скелетов
        for (let k = 0; k < 120; k++) {
          const sl111 = frontSlots111[Math.min(frontSlots111.length - 1, Math.floor(k * frontStep111))];
          const s111 = sectionAt(sl111.z);
          persons.push({
            v: (() => { const rv = srand(); return rv < 0.45 ? 0 : (rv < 0.70 ? 1 : (rv < 0.85 ? 2 : 3)); })(),
            x: s111.cx + sl111.xo + (srand() - 0.5) * 0.4,
            z: sl111.z + (srand() - 0.5) * 0.45,
            ry: srand() < 0.12 ? (srand() < 0.5 ? -1 : 1) * (0.9 + srand() * 0.7) : (srand() - 0.5) * 0.7,
            sY: 0.87 + srand() * 0.19, sXZ: 0.86 + srand() * 0.26,
            ph: srand() * 6.28, sp: 0.8 + srand() * 0.7,
          });
        }
        // v7.21: +150 скелетов ПОЗАДИ передней толпы (z 78-84, со стороны зала) — вторая масса для глубины
        const backSlots122 = [];
        for (let z = 78.2; z < 84.4; z += 0.5) {
          for (let xo = -10; xo <= 10; xo += 0.5) {
            backSlots122.push({ xo: xo, z: z });
          }
        }
        const backStep122 = backSlots122.length / 150;
        for (let k = 0; k < 150; k++) {
          const slB122 = backSlots122[Math.min(backSlots122.length - 1, Math.floor(k * backStep122))];
          const sB122 = sectionAt(slB122.z);
          persons.push({
            v: (() => { const rv = srand(); return rv < 0.45 ? 0 : (rv < 0.70 ? 1 : (rv < 0.85 ? 2 : 3)); })(),
            x: sB122.cx + slB122.xo + (srand() - 0.5) * 0.4,
            z: slB122.z + (srand() - 0.5) * 0.45,
            ry: srand() < 0.12 ? (srand() < 0.5 ? -1 : 1) * (0.9 + srand() * 0.7) : (srand() - 0.5) * 0.7,
            sY: 0.87 + srand() * 0.19, sXZ: 0.86 + srand() * 0.26,
            ph: srand() * 6.28, sp: 0.8 + srand() * 0.7,
          });
        }
      }
      // патч90: stageExclusionBox по ТЗ — вся сцена (подиум+боковые крылья/динамики+фермы+экранный блок), expand 1.2 м; толпа внутри — за барьер
      const stageBox90 = { minX: axisX - 13.1, maxX: axisX + 13.1, minZ: 87.6, maxZ: 99.9 }; // union деки(±8.5, 162.75..171.25) + экранного блока + боковых ящиков (z от 161.8) + динамиков (±11.9) + ферм, expandByScalar(1.2) вручную — без union(): в jsdom-стабе THREE его нет
      let stageExclusionBox = null;
      try { stageExclusionBox = new THREE.Box3(new THREE.Vector3(stageBox90.minX, -1.2, stageBox90.minZ), new THREE.Vector3(stageBox90.maxX, 10.15, stageBox90.maxZ)); } catch (e90) { stageExclusionBox = null; } // Box3 по ТЗ для справки; тесты ниже — по числам stageBox90
      const barrierZ90 = stageBox90.minZ - 0.35; // линия барьера перед сценой со стороны зала (наши оси: зал при z меньше фронта)
      persons.forEach(p90 => {
        const inBox90 = p90.x > stageBox90.minX && p90.x < stageBox90.maxX && p90.z > stageBox90.minZ && p90.z < stageBox90.maxZ;
        if (inBox90) p90.z = stageBox90.minZ - 0.05 - srand() * 0.4; // отсев за фронт-барьер: stageFrontZ-1.2 в наших координатах
        if (p90.walk && p90.zMax !== undefined && p90.zMin !== undefined && p90.x > stageBox90.minX && p90.x < stageBox90.maxX) { // ходоки: колебание pz не должно заводить в бокс
          if (p90.z + (p90.zMax - p90.zMin) / 2 > barrierZ90) p90.zMax = p90.zMin + Math.max(0, 2 * (barrierZ90 - p90.z));
        }
      });
      // плакаты AMWAPOSOL: поднятая рука (v=2 правая / v=3 левая), у фанатов — почти у всех ликующих
      let posterCount = 0;
      persons.forEach(p => {
        if (!p.photo && (p.v === 2 || p.v === 3) && (p.fan || srand() < 0.4)) {
          if (p.fan && (p.row || 0) >= 3 && srand() < 0.78) return;
          if(Math.abs(p.x-axisX)<1.9) return;
          p.posterSide = p.v === 2 ? 1 : -1; p.posterIdx = posterCount++;
        }
      });
      // Place up to 26 flag carriers in staggered rows.
      flagHosts93 = [];
      try {
        // Stagger standards on both sides, leaving the view down the aisle open.
        for(let j=0;j<26;j++){
          const side=j%2?1:-1,z=87.25-Math.floor(j/2)*0.84,x=axisX+side*(3.25+(j%5)*0.82);
          let best=null, dist=16;
          for(const p of persons){
            if(p.photo || p.walk || p.flagIdx93!==undefined || (p.x-axisX)*side<2.35 || p.z>87.45) continue;
            const score=(p.x-x)**2+(p.z-z)**2;
            if(score>=dist || flagHosts93.some(q=>(q.x-p.x)**2+(q.z-p.z)**2<1.6))continue;
            best=p;dist=score;
          }
          if(best){delete best.posterIdx;best.flagIdx93=flagHosts93.length;best.flagSide93=side;flagHosts93.push(best);}
        }
        posterCount=0;
        for(const p of persons) if(p.posterIdx!==undefined)p.posterIdx=posterCount++;
        if (flagHosts93.length) {
          const poleGeo93 = new THREE.CylinderGeometry(0.018, 0.018, 2.5, 8); poleGeo93.translate(0, 1.25, 0); // патч100: тонкий тёмный карбон r=0.018, высота 2.5 м по ТЗ
          flagPoleMesh = new THREE.InstancedMesh(poleGeo93, new THREE.MeshStandardMaterial({ color: 0x16181d, roughness: 0.35, metalness: 0.8 }), flagHosts93.length); // патч94: древко ловит свет
          flagPoleMesh.frustumCulled = false;
          cityGroup.add(flagPoleMesh);
          const clothGeo93 = new THREE.PlaneGeometry(1.45, 0.85, 36, 20); clothGeo93.translate(0.725, 0, 0); // патч93: uv.x=0 у древка, 1.0 у свободного края
          const seedArr93 = new Float32Array(flagHosts93.length), waveArr93 = new Float32Array(flagHosts93.length);
          for (let fi93 = 0; fi93 < flagHosts93.length; fi93++) seedArr93[fi93] = (fi93 * 0.6180339) % 1;
          clothGeo93.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seedArr93, 1));
          const waveAttr93 = new THREE.InstancedBufferAttribute(waveArr93, 1); if (waveAttr93.setUsage) waveAttr93.setUsage(THREE.DynamicDrawUsage); clothGeo93.setAttribute('aWave', waveAttr93); // патч94: гард setUsage
          const flagTex93 = new THREE.TextureLoader().load('media/posolosop/posoloson_backdrop.png'); flagTex93.colorSpace = THREE.SRGBColorSpace; flagTex93.anisotropy = 8; flagTex93.minFilter = THREE.LinearMipmapLinearFilter; // патч94+100: своя загрузка (screenTex — const внутри stage-IIFE, здесь недоступен)
          flagMat93 = new THREE.ShaderMaterial({ // патч93: GPU ткань — ветер + инерционный хлыст руки + сатин-шиммер арта
            uniforms: { uArtworkMap: { value: flagTex93 }, uTime: { value: 0 }, uKick: { value: 0 }, uMid: { value: 0 }, uSnare: { value: 0 }, uFlame: { value: 0 } },
            vertexShader: `
              uniform float uTime, uKick;
              attribute float aSeed; attribute float aWave;
              varying vec2 vUv; varying vec3 vN; varying vec3 vWp;
              vec3 dispAt93(vec2 q){
                float pin = q.x;
                float w1 = sin(q.x * 7.5 - uTime * 6.0 + aSeed * 6.2831) * 0.14;
                float wDiag = cos(q.y * 9.0 + q.x * 11.0 - uTime * 8.0) * 0.05;
                float lagPh = uTime * 3.2 + aSeed * 6.2831 - q.x * 3.2;
                float w2 = sin(lagPh)*0.085 - 0.095*aWave*cos(q.x*2.7);
                float zz = (w1 + wDiag + w2) * pin * pin;
                float droop = -pow(pin, 1.7) * 0.18 * (1.0 - uKick * 0.4);
                return vec3(q.x * 1.45 * (1.0 - 0.06 * pin), (q.y - 0.5) * 0.85 + droop, zz);
              }
              void main(){
                vUv = uv;
                vec3 p0 = dispAt93(uv);
                vec3 px = dispAt93(uv + vec2(1.0 / 36.0, 0.0));
                vec3 py = dispAt93(uv + vec2(0.0, 1.0 / 20.0));
                vec3 nrm = normalize(cross(px - p0, py - p0));
                vec4 ipos = instanceMatrix * vec4(p0, 1.0);
                vec4 world = modelMatrix * ipos;
                vWp = world.xyz;
                vN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * nrm);
                gl_Position = projectionMatrix * viewMatrix * world;
              }`,
            fragmentShader: `
              uniform sampler2D uArtworkMap; uniform float uTime, uKick, uMid, uSnare, uFlame;
              varying vec2 vUv; varying vec3 vN; varying vec3 vWp;
              void main(){
                vec2 fuv = vUv;
                if (!gl_FrontFacing) fuv.x = 1.0 - fuv.x;
                vec3 tex = texture2D(uArtworkMap, fuv).rgb;
                vec3 N = normalize(vN); if (!gl_FrontFacing) N = -N;
                vec3 V = normalize(cameraPosition - vWp);
                vec3 L = normalize(vec3(0.35, 0.75, 0.55));
                float dif = max(dot(N, L), 0.0);
                vec3 col = tex * 0.95 * (0.55 + 0.45 * dif); // патч100: натуральная экспозиция арта x0.95 — глубокий багровый без оранжа
                float spec = pow(max(dot(reflect(-L, N), V), 0.0), 18.0);
                float sheen = pow(1.0 - abs(dot(N, V)), 2.4);
                col += vec3(1.0, 0.62, 0.38) * spec * 0.35 * (0.7 + uFlame * 0.6); // патч100: сатин-блик x0.35 по ТЗ
                col += vec3(0.85, 0.30, 0.18) * sheen * (0.10 + uFlame * 0.35 + uMid * 0.15);
                col = min(col, vec3(1.05)); // патч100: пик ниже порога клиппинга — без оранжево-жёлтого пережара
                gl_FragColor = vec4(col, 1.0);
                #include <tonemapping_fragment>
                #include <colorspace_fragment>
              }`,
            side: THREE.DoubleSide
          });
          flagClothMesh = new THREE.InstancedMesh(clothGeo93, flagMat93, flagHosts93.length);
          flagClothMesh.frustumCulled = false;
          cityGroup.add(flagClothMesh);
        }
      } catch(e93){ console.warn('Flag setup',e93); flagHosts93=[]; }
      crowdTotal = persons.length;
      const clothPal = [0x23262b, 0x2c2f36, 0x4a3a30, 0x33455e, 0x5a4a38, 0x6e2a32, 0x2e4a3a, 0x8a7a5c, 0x9c8a70, 0x55617a, 0xb8ac96, 0x74586e, 0x8c4a2f, 0x3d4a55];
      const skinPal = [0xd9b08c, 0xc79b7f, 0xb9886a, 0xe3c09c, 0xa87a5c];
      const hairPal = [0x1d150f, 0x2e2015, 0x3a2a1a, 0x4a3520, 0x59524a, 0x2a2320];
      const clothMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: cityFabricTexture(), bumpMap: cityFabricTexture(), bumpScale: 0.12, roughness: 0.94, metalness: 0.0, vertexColors: true });
      const faceTexSet = cityFaceTextureSet();
      const skinTexCrowd = (() => {
        try {
          const cv = makeCanvas(256, 256); const g2 = cv.getContext('2d');
          g2.fillStyle = '#d9b08c'; g2.fillRect(0, 0, 256, 256);
          let sd2 = 987654; const rr2 = () => { sd2 = (sd2 * 16807) % 2147483647; return sd2 / 2147483647; };
          for (let i = 0; i < 160; i++) {
            const x = rr2() * 256, y = rr2() * 256, r = 8 + rr2() * 30;
            const gr = g2.createRadialGradient(x, y, 0, x, y, r);
            gr.addColorStop(0, rr2() < 0.5 ? 'rgba(178,104,72,0.12)' : 'rgba(238,205,170,0.12)');
            gr.addColorStop(1, 'rgba(0,0,0,0)');
            g2.fillStyle = gr; g2.beginPath(); g2.arc(x, y, r, 0, 6.3); g2.fill();
          }
          for (let i = 0; i < 2600; i++) { g2.fillStyle = rr2() < 0.5 ? 'rgba(120,70,44,0.15)' : 'rgba(240,210,175,0.13)'; g2.fillRect(rr2() * 256, rr2() * 256, 1.3, 1.3); }
          const t = canvasTex(cv, true, 4); t.repeat.set(2, 2); return t;
        } catch (e) { return null; }
      })();
      const skinMatsC = [0, 1, 2].map(() => new THREE.MeshPhysicalMaterial({ color: 0xffffff, bumpMap: skinTexCrowd, bumpScale: 0.08, roughness: 0.6, metalness: 0.0, sheen: 0.3, sheenRoughness: 0.6, sheenColor: new THREE.Color(0xff9a6a), envMapIntensity: 0.5 }));
      const eyesGeo = mergeParts([
        { geo: new THREE.SphereGeometry(0.0115, 8, 6), x: -0.034, y: 0.018, z: 0.096, sy: 0.78, sz: 0.45 },
        { geo: new THREE.SphereGeometry(0.0115, 8, 6), x: 0.034, y: 0.018, z: 0.096, sy: 0.78, sz: 0.45 },
        { geo: new THREE.CylinderGeometry(0.0048, 0.0038, 0.040, 6), x: -0.035, y: 0.041, z: 0.093, rz: 1.72, sz: 0.55 },
        { geo: new THREE.CylinderGeometry(0.0048, 0.0038, 0.040, 6), x: 0.035, y: 0.041, z: 0.093, rz: 1.42, sz: 0.55 },
      ]);
      const eyesMat = new THREE.MeshStandardMaterial({ color: 0x14100d, roughness: 0.25, metalness: 0.0 });
      const hairMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0.0 });
      const handMatC = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.52, metalness: 0.0, sheen: 0.3, sheenRoughness: 0.6, sheenColor: new THREE.Color(0xff9a6a) });
      // патч31: толпа = эфирные «души» из частиц (единый Points, анимация в шейдере)
      const dummy = new THREE.Object3D();
      persons.forEach(p => {
        if (p.leanX === undefined) { p.leanX = (srand() - 0.5) * 0.10; p.leanZ = (srand() - 0.5) * 0.10; }
      });
      {
        const SN = 1; // патч34: одна искра над головой у ~75% фигур — всего ≈1,9 тыс. точек (< 2000), силуэты не перекрывают
        const sPos = [], sOrg = [], sFig = [], sPart = [], sEdge = [], sSize = [], sSeed = [], sWalk = [];
        persons.forEach(p => {
          const ox = p.x, oy = p.baseY || 0, oz = p.z;
          const fx = Math.sin(p.ry), fz = Math.cos(p.ry), rx = Math.cos(p.ry), rz = -Math.sin(p.ry);
          const sideR = p.v === 2 ? 1 : (p.v === 3 ? -1 : 0);
          const wRange = p.walk ? ((p.zMax || p.z) - (p.zMin || p.z)) / 2 : 0;
          const pushSpark = (lx, ly, lz) => {
            sPos.push(ox + rx * lx + fx * lz, oy + ly, oz + rz * lx + fz * lz);
            sOrg.push(ox, oy, oz);
            sFig.push(p.sY || 1, p.sp || 1, p.ph || 0);
            sPart.push(4); sEdge.push(0.45 + srand() * 0.2);
            sSize.push(0.027 * (0.8 + srand() * 0.6)); sSeed.push(srand() * 100); // патч48: мелкая точечная искра
            sWalk.push(p.walk ? 1 : 0, p.walk ? wRange * Math.sign(p.walk) : 0, p.walk ? Math.abs(p.walk) : 0, 0);
          };
          if (srand() < 0.8) pushSpark((srand() - 0.5) * 0.05 * p.sXZ, 1.82 * p.sY, (srand() - 0.5) * 0.05 * p.sXZ); // патч48: редкие восходящие искры точками
        });
        const mkA = (arr, item) => new THREE.Float32BufferAttribute(new Float32Array(arr), item);
        const sGeo = new THREE.BufferGeometry();
        sGeo.setAttribute('position', mkA(sPos, 3));
        sGeo.setAttribute('aOrigin', mkA(sOrg, 3));
        sGeo.setAttribute('aFig', mkA(sFig, 3));
        sGeo.setAttribute('aWalk', mkA(sWalk, 4));
        sGeo.setAttribute('aPart', mkA(sPart, 1));
        sGeo.setAttribute('aEdge', mkA(sEdge, 1));
        sGeo.setAttribute('aSize', mkA(sSize, 1));
        sGeo.setAttribute('aSeed', mkA(sSeed, 1));
        soulMat = new THREE.ShaderMaterial({
          uniforms: {
            uTime: { value: 0 }, uScale: { value: 800 }, uAudio: { value: 0 }, uKick: { value: 0 }, uSnare: { value: 0 }, uBeatPhase: { value: 0 }, // патч40
            uCamPos: { value: new THREE.Vector3() },
          },
          vertexShader: `
            attribute vec3 aOrigin; attribute vec3 aFig; attribute vec4 aWalk;
            attribute float aPart; attribute float aEdge; attribute float aSize; attribute float aSeed;
            uniform float uTime, uScale, uAudio, uKick, uSnare, uBeatPhase; uniform vec3 uCamPos; // патч40
            varying float vEdge; varying float vAlpha; varying float vSeed;
            void main(){
              vec3 p = position;
              float ph = aFig.z; float sp = aFig.y;
              float hgt = clamp((p.y - aOrigin.y) / max(0.001, 1.78 * aFig.x), 0.0, 1.3);
              float br = 1.0 + sin(uTime * 1.5 * sp + ph * 3.1) * 0.028 * smoothstep(0.45, 0.75, hgt) * (1.0 - smoothstep(0.9, 1.05, hgt));
              vec3 rel = p - aOrigin; rel.x *= br; rel.z *= br; p = aOrigin + rel;
              float sway = sin(uTime * sp + ph) * 0.035 + sin(uTime * sp * 2.3 + ph * 1.7) * 0.015;
              p.x += sway * hgt; p.z += cos(uTime * sp * 0.83 + ph) * 0.030 * hgt;
              p.z += aWalk.x * sin(uTime * 0.5 * aWalk.z + ph * 2.7) * aWalk.y;
              p.y += aWalk.x * abs(sin(uTime * 2.4 * sp + ph)) * 0.035;
              p.y += uKick * 0.10; // патч40: искры резко вверх на кик
              float isSpark = step(3.5, aPart);
              float isUp = step(1.5, aPart) * (1.0 - isSpark);
              float drift = fract(uTime * mix(0.010, 0.030, isUp) * (0.6 + fract(aSeed * 0.37) * 0.8) + aSeed);
              p.y += drift * mix(0.25, 0.85, isUp) * (0.4 + 0.6 * fract(aSeed * 0.61));
              float sparkRise = fract(uTime * (0.045 + fract(aSeed * 0.53) * 0.05) + aSeed * 1.37);
              p.y += isSpark * sparkRise * 1.15;
              p.x += isSpark * sin(aSeed * 9.0 + sparkRise * 5.0) * 0.05 * sparkRise;
              p.x += isSpark * sin(uTime * 7.0 + aSeed * 13.0 + sparkRise * 9.0) * 0.03 * sparkRise; // патч42: языки пламени лижут воздух
              float driftFade = sin(drift * 3.14159);
              float sparkFade = (1.0 - sparkRise) * smoothstep(0.0, 0.12, sparkRise);
              vec4 mv = modelViewMatrix * vec4(p, 1.0);
              float dist = max(0.4, -mv.z);
              float camd = length((modelMatrix * vec4(p, 1.0)).xyz - uCamPos); // патч87: дистанция в мировых координатах (локальная p ломалась при сдвинутом родителе)
              float cut30 = smoothstep(24.0, 30.0, camd);
              float boost = smoothstep(16.0, 2.5, camd);
              float tw = 0.8 + 0.35 * sin(uTime * (1.2 + fract(aSeed * 0.19) * 1.6) + aSeed * 3.7);
              gl_PointSize = clamp(aSize * uScale / dist * (1.0 + boost * 0.65) * (1.0 + uAudio * 0.15) * (1.0 + uKick * 0.6) * (1.0 - cut30), 0.0, 15.0);
              vEdge = aEdge; vSeed = aSeed;
              vAlpha = (0.36 + 0.32 * aEdge) * tw * (1.0 + boost * 0.85) * mix(0.35 + 0.65 * driftFade, sparkFade * 1.4, isSpark) * (1.0 - cut30);
              gl_Position = projectionMatrix * mv;
            }`,
          fragmentShader: `
            uniform float uTime;
            varying float vEdge; varying float vAlpha; varying float vSeed;
            void main(){
              vec2 c = gl_PointCoord * 2.0 - 1.0;
              float d = length(c);
              if (d >= 1.0) discard;
              float a = (1.0 - smoothstep(0.05, 1.0, d)) * vAlpha; // патч48: мягкий радиальный спрайт
              vec3 rubyDeep = vec3(1.0, 0.22, 0.05); // патч48: рубиново-янтарный спектр частиц
              vec3 amberPk = vec3(1.0, 0.55, 0.10);
              vec3 col = mix(amberPk, rubyDeep, clamp(vEdge, 0.0, 1.0));
              col = clamp(col * (0.85 + 0.30 * sin(uTime * 1.3 + vSeed * 2.9)), 0.0, 1.6); // патч48: без выбеленного пересвета
              gl_FragColor = vec4(col * a, a);
              #include <tonemapping_fragment>
              #include <colorspace_fragment>
            }`,
          transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        });
        soulPoints = new THREE.Points(sGeo, soulMat);
        soulPoints.frustumCulled = false;
        soulPoints.renderOrder = 6;
        cityGroup.add(soulPoints);
        // патч48: вертикальные билборд-плашки пламени удалены — над головами только редкие точечные искры soulPoints
        try { // патч86: пиротехника по ТЗ — ровно 4 сопла по фронту подиума (z=stageFrontZ+0.35), 15с цикл + резкие дымовые струи
          const jAxisX = sectionAt(160).cx || 0; // ось сцены
          const jW86 = 17; // ширина подиума W
          const jetPos = [ // ТЗ: x=-0.45W/+0.45W и -0.25W/+0.25W от оси; центральные 50% (между ±0.25W) свободны под артиста и логотип экрана
            [jAxisX - 0.45 * jW86, 1.48, 90.10], [jAxisX + 0.45 * jW86, 1.48, 90.10],
            [jAxisX - 0.25 * jW86, 1.48, 90.10], [jAxisX + 0.25 * jW86, 1.48, 90.10],
          ]; // z=162.75+0.35=163.10 — кромка подиума перед LED-экраном
          const nozParts = [];
          jetPos.forEach(jp => {
            nozParts.push({ geo: new THREE.BoxGeometry(0.36, 0.20, 0.36), x: jp[0], y: 1.20, z: jp[2] }); // сопла на полу подиума (y=1.1)
            nozParts.push({ geo: new THREE.CylinderGeometry(0.075, 0.095, 0.20, 7), x: jp[0], y: 1.37, z: jp[2] });
            nozParts.push({ geo: new THREE.CylinderGeometry(0.045, 0.045, 0.06, 7), x: jp[0], y: 1.48, z: jp[2] });
          });
          flameNozzleMat = new THREE.MeshStandardMaterial({ color: 0x1a1c1e, roughness: 0.45, metalness: 0.8, emissive: 0xff5a1a, emissiveIntensity: 0.35 });
          const nozMesh = new THREE.Mesh(mergeParts(nozParts), flameNozzleMat);
          nozMesh.castShadow = true; nozMesh.frustumCulled = false;
          cityGroup.add(nozMesh);
          const PER = 600, fP = [], fJet = [], fLife = [], fRnd = [], fIdx = []; // патч86: 4 струи по 600 = 2400 точек
          jetPos.forEach((jp, ji) => {
            for (let i = 0; i < PER; i++) {
              fP.push(jp[0], jp[1], jp[2]); fJet.push(jp[0], jp[1], jp[2]);
              fLife.push(srand()); fRnd.push(srand(), srand(), srand()); fIdx.push(ji);
            }
          });
          const fGeo = new THREE.BufferGeometry();
          const mkFA = (arr, n) => new THREE.Float32BufferAttribute(new Float32Array(arr), n);
          fGeo.setAttribute('position', mkFA(fP, 3));
          fGeo.setAttribute('aJetPos', mkFA(fJet, 3));
          fGeo.setAttribute('aLifeOffset', mkFA(fLife, 1));
          fGeo.setAttribute('aRandom', mkFA(fRnd, 3));
          fGeo.setAttribute('aJetIndex', mkFA(fIdx, 1));
          flamePtsMat = new THREE.ShaderMaterial({
            uniforms: { uTime: { value: 0 }, uKick: { value: 0 }, uSnare: { value: 0 }, uRealBeat: { value: 0 }, uScale: { value: 800 }, uCamPos: { value: new THREE.Vector3() } },
            vertexShader: `
              attribute vec3 aJetPos; attribute vec3 aRandom; attribute float aLifeOffset; attribute float aJetIndex;
              uniform float uTime, uKick, uSnare, uRealBeat, uScale; uniform vec3 uCamPos;
              varying float vProgress; varying float vIntensity; varying vec3 vRand; varying float vFade;
              void main(){
                float ct = mod(uTime - aJetIndex * 0.14, 2.5); // v7.21: цикл 2.5 с — залпы каждые 2-3 секунды под бит, сопла по очереди
                float mainI = smoothstep(0.0, 0.10, ct) * (1.0 - smoothstep(0.55, 1.05, ct)); // главный огненный залп ~1 с в каждом цикле
                float burstI = smoothstep(1.15, 1.20, ct) * (1.0 - smoothstep(1.45, 1.70, ct)); // короткий добивочный залп
                float beatP = uRealBeat * clamp(uKick * 1.35 + uSnare * 0.55, 0.0, 1.0); // патч86: пламя в бит — кик+снейр/хуки от реального звука
                float hookI = smoothstep(0.55, 1.0, beatP) * (0.35 + 0.65 * fract(aJetIndex * 0.6180339));
                float inten = clamp(max(max(mainI, burstI), hookI * 0.55), 0.0, 1.0);
                float jetH = clamp((mainI * 7.5 + burstI * 5.8 + hookI * 4.2) * (0.85 + 0.30 * beatP), 0.0, 8.5); // патч88: огонь выше — главный 7.5 м / триплеты 5.8 м / хуки 4.2 м + бит-усиление
                float progress = fract(uTime * 2.2 + aLifeOffset);
                float y = pow(progress, 0.65) * jetH;
                float swirlDir = aRandom.z > 0.5 ? 1.0 : -1.0;
                float ang = aRandom.x * 6.28318 + uTime * (1.5 + aRandom.y * 3.0) * swirlDir;
                float rad = 0.20 + pow(progress, 1.35) * 1.05 * (0.55 + 0.45 * sin(uTime * 15.0 + aRandom.x * 6.28 + progress * 9.0)); // патч88: пламя шире
                rad = max(rad, 0.01) * aRandom.y;
                vec3 p = aJetPos + vec3(cos(ang) * rad, y, sin(ang) * rad);
                p.x += progress * progress * 0.08 * sin(uTime * 0.7 + aJetIndex * 1.3);
                vec4 mv = modelViewMatrix * vec4(p, 1.0);
                float dist = max(0.4, -mv.z);
                float camd = length((modelMatrix * vec4(p, 1.0)).xyz - uCamPos); // патч87: дистанция в мировых координатах (локальная p ломалась при сдвинутом родителе)
                vFade = 1.0 - smoothstep(60.0, 95.0, camd);
                float sz = mix(0.30, 0.07, progress) * (0.7 + 0.6 * aRandom.z); // патч88: спрайты крупнее — струя шире и плотнее
                float intenFade = smoothstep(0.0, 0.10, inten);
                gl_PointSize = clamp(sz * uScale / dist * intenFade, 0.0, 150.0); // патч88: потолок размера спрайта поднят
                vProgress = progress; vIntensity = inten * intenFade; vRand = aRandom;
                gl_Position = projectionMatrix * mv;
              }`,
            fragmentShader: `
              uniform float uTime;
              varying float vProgress; varying float vIntensity; varying vec3 vRand; varying float vFade;
              vec3 permute(vec3 x){ return mod(((x * 34.0) + 1.0) * x, 289.0); }
              float snoise(vec2 v){
                const vec4 C = vec4(0.211324865405187, 0.366025403784439, -0.577350269189626, 0.024390243902439);
                vec2 i2 = floor(v + dot(v, C.yy));
                vec2 x0 = v - i2 + dot(i2, C.xx);
                vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
                vec4 x12 = x0.xyxy + C.xxzz;
                x12.xy -= i1;
                i2 = mod(i2, 289.0);
                vec3 p3 = permute(permute(i2.y + vec3(0.0, i1.y, 1.0)) + i2.x + vec3(0.0, i1.x, 1.0));
                vec3 m = max(0.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), 0.0);
                m = m * m; m = m * m;
                vec3 x3 = 2.0 * fract(p3 * C.www) - 1.0;
                vec3 h3 = abs(x3) - 0.5;
                vec3 ox = floor(x3 + 0.5);
                vec3 a0 = x3 - ox;
                m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h3 * h3);
                vec3 g3;
                g3.x = a0.x * x0.x + h3.x * x0.y;
                g3.yz = a0.yz * x12.xz + h3.yz * x12.yw;
                return 130.0 * dot(m, g3);
              }
              void main(){
                if (vIntensity <= 0.001 || vFade <= 0.001) discard;
                vec2 pc = gl_PointCoord - 0.5;
                float d = length(pc) * 2.0;
                vec2 np = gl_PointCoord * 3.0 + vec2(vRand.x * 17.0, vRand.y * 17.0 - uTime * 2.6);
                float nn = 0.5 + 0.5 * snoise(np * 1.7); // патч86: 2D simplex-турбулентность
                float body = 1.0 - smoothstep(0.30, 1.0, d + (nn - 0.5) * 0.55);
                if (body <= 0.001) discard;
                vec3 colCore = vec3(1.9, 1.45, 0.72); // бело-золотое ядро — выше порога блума
                vec3 colMid = vec3(1.5, 0.48, 0.06); // vivid orange
                vec3 colTip = vec3(0.36, 0.04, 0.02); // багровая дымная вершина
                vec3 col = mix(colMid, colTip, smoothstep(0.25, 0.95, vProgress));
                col = mix(colCore, col, smoothstep(0.02, 0.22, vProgress));
                float alpha = body * (1.0 - smoothstep(0.62, 1.0, vProgress)) * vIntensity * vFade;
                gl_FragColor = vec4(col * 1.4, alpha);
                #include <tonemapping_fragment>
                #include <colorspace_fragment>
              }`,
            transparent: true, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending, // толпа и плакаты перекрывают основание пламени по глубине
          });
          const flamePts = new THREE.Points(fGeo, flamePtsMat);
          flamePts.frustumCulled = false; flamePts.renderOrder = 8;
          cityGroup.add(flamePts);
          flamePoints = flamePts; // debug flames = число точек факелов
          const fgCv = makeCanvas(128, 128); const fg2 = fgCv.getContext('2d');
          const fgG = fg2.createRadialGradient(64, 64, 2, 64, 64, 62);
          fgG.addColorStop(0, 'rgba(255,150,60,0.85)'); fgG.addColorStop(0.5, 'rgba(255,90,25,0.35)'); fgG.addColorStop(1, 'rgba(200,50,10,0)');
          fg2.fillStyle = fgG; fg2.fillRect(0, 0, 128, 128);
          flameGlowMat = new THREE.MeshBasicMaterial({ map: canvasTex(fgCv, true, 4), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.12 });
          const glowPartsF = jetPos.map(jp => ({ geo: new THREE.CircleGeometry(1.45, 18), x: jp[0], y: 1.115, z: jp[2], rx: -Math.PI / 2 })); // пятна на полу подиума шире
          const glowMeshF = new THREE.Mesh(mergeParts(glowPartsF), flameGlowMat);
          glowMeshF.renderOrder = 3; glowMeshF.frustumCulled = false;
          cityGroup.add(glowMeshF);
          try { // патч86: резкие дымовые струи CO2 с тех же сопел — отдельный Points, бело-серый биллоу
            const PER_S = 240, sP = [], sJet = [], sLife = [], sRnd = [], sIdx = [];
            jetPos.forEach((jp, ji) => {
              for (let i = 0; i < PER_S; i++) {
                sP.push(jp[0], jp[1], jp[2]); sJet.push(jp[0], jp[1], jp[2]);
                sLife.push(srand()); sRnd.push(srand(), srand(), srand()); sIdx.push(ji);
              }
            });
            const sGeo = new THREE.BufferGeometry();
            sGeo.setAttribute('position', mkFA(sP, 3));
            sGeo.setAttribute('aJetPos', mkFA(sJet, 3));
            sGeo.setAttribute('aLifeOffset', mkFA(sLife, 1));
            sGeo.setAttribute('aRandom', mkFA(sRnd, 3));
            sGeo.setAttribute('aJetIndex', mkFA(sIdx, 1));
            smokePtsMat = new THREE.ShaderMaterial({
              uniforms: { uTime: { value: 0 }, uKick: { value: 0 }, uSnare: { value: 0 }, uRealBeat: { value: 0 }, uScale: { value: 800 }, uCamPos: { value: new THREE.Vector3() } },
              vertexShader: `
                attribute vec3 aJetPos; attribute vec3 aRandom; attribute float aLifeOffset; attribute float aJetIndex;
                uniform float uTime, uKick, uSnare, uRealBeat, uScale; uniform vec3 uCamPos;
                varying float vProgress; varying float vIntensity; varying vec3 vRand; varying float vFade;
                void main(){
                  float ct = mod(uTime - aJetIndex * 0.14, 2.5); // v7.21: тот же цикл 2.5 с, что у пламени
                  float sI = smoothstep(0.75, 0.85, ct) * (1.0 - smoothstep(1.30, 1.80, ct)); // дымовой залп следом за огненным
                  sI = max(sI, smoothstep(1.90, 1.95, ct) * (1.0 - smoothstep(2.20, 2.45, ct)));
                  float beatP = uRealBeat * clamp(uKick * 1.3 + uSnare * 0.6, 0.0, 1.0); // дым тоже в бит/хуки
                  float inten = clamp(sI * (0.5 + 0.7 * beatP), 0.0, 1.0);
                  float jetH = 3.6 * (0.8 + 0.35 * beatP);
                  float progress = fract(uTime * 0.9 + aLifeOffset);
                  float y = pow(progress, 0.55) * jetH;
                  float ang = aRandom.x * 6.28318 + uTime * (0.6 + aRandom.y * 1.2) * (aRandom.z > 0.5 ? 1.0 : -1.0);
                  float rad = (0.05 + pow(progress, 1.25) * 0.85) * (0.3 + 0.7 * aRandom.y); // старт узко и резко, дальше биллоу шире
                  vec3 p = aJetPos + vec3(cos(ang) * rad, y, sin(ang) * rad);
                  p.x += progress * progress * 0.25 * sin(uTime * 0.5 + aJetIndex * 1.3);
                  vec4 mv = modelViewMatrix * vec4(p, 1.0);
                  float dist = max(0.4, -mv.z);
                  float camd = length((modelMatrix * vec4(p, 1.0)).xyz - uCamPos); // патч87: дистанция в мировых координатах (локальная p ломалась при сдвинутом родителе)
                  vFade = 1.0 - smoothstep(55.0, 90.0, camd);
                  float sz = mix(0.10, 0.60, pow(progress, 0.8)) * (0.7 + 0.6 * aRandom.z); // спрайты растут с высотой — облако
                  float intenFade = smoothstep(0.0, 0.08, inten);
                  gl_PointSize = clamp(sz * uScale / dist * intenFade, 0.0, 180.0);
                  vProgress = progress; vIntensity = inten * intenFade; vRand = aRandom;
                  gl_Position = projectionMatrix * mv;
                }`,
              fragmentShader: `
                uniform float uTime;
                varying float vProgress; varying float vIntensity; varying vec3 vRand; varying float vFade;
                vec3 permute(vec3 x){ return mod(((x * 34.0) + 1.0) * x, 289.0); }
                float snoise(vec2 v){
                  const vec4 C = vec4(0.211324865405187, 0.366025403784439, -0.577350269189626, 0.024390243902439);
                  vec2 i2 = floor(v + dot(v, C.yy));
                  vec2 x0 = v - i2 + dot(i2, C.xx);
                  vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
                  vec4 x12 = x0.xyxy + C.xxzz;
                  x12.xy -= i1;
                  i2 = mod(i2, 289.0);
                  vec3 p3 = permute(permute(i2.y + vec3(0.0, i1.y, 1.0)) + i2.x + vec3(0.0, i1.x, 1.0));
                  vec3 m = max(0.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), 0.0);
                  m = m * m; m = m * m;
                  vec3 x3 = 2.0 * fract(p3 * C.www) - 1.0;
                  vec3 h3 = abs(x3) - 0.5;
                  vec3 ox = floor(x3 + 0.5);
                  vec3 a0 = x3 - ox;
                  m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h3 * h3);
                  vec3 g3;
                  g3.x = a0.x * x0.x + h3.x * x0.y;
                  g3.yz = a0.yz * x12.xz + h3.yz * x12.yw;
                  return 130.0 * dot(m, g3);
                }
                void main(){
                  if (vIntensity <= 0.001 || vFade <= 0.001) discard;
                  vec2 pc = gl_PointCoord - 0.5;
                  float d = length(pc) * 2.0;
                  vec2 np = gl_PointCoord * 2.2 + vec2(vRand.x * 23.0, vRand.y * 23.0 - uTime * 0.7);
                  float nn = 0.5 + 0.5 * snoise(np * 1.5);
                  float body = 1.0 - smoothstep(0.25, 1.0, d + (nn - 0.5) * 0.45);
                  if (body <= 0.001) discard;
                  vec3 col = mix(vec3(0.62, 0.68, 0.76), vec3(0.30, 0.33, 0.38), smoothstep(0.15, 0.95, vProgress)); // бело-сизое ядро -> серый хвост
                  float alpha = body * (1.0 - smoothstep(0.55, 1.0, vProgress)) * vIntensity * vFade * 0.20;
                  gl_FragColor = vec4(col, alpha);
                  #include <tonemapping_fragment>
                  #include <colorspace_fragment>
                }`,
              transparent: true, depthWrite: false, depthTest: true, blending: THREE.NormalBlending,
            });
            const smokePts = new THREE.Points(sGeo, smokePtsMat);
            smokePts.frustumCulled = false; smokePts.renderOrder = 9; // поверх пламени
            cityGroup.add(smokePts);
          } catch (e) { smokePtsMat = null; } // дым не должен ронять сцену
        } catch (e) { flamePtsMat = null; } // патч86: факелы не должны ронять сцену
      }
// патч35: стелющийся красный туман на уровне колен вдоль левой и правой толпы (скрывает контакт ног с асфальтом)
      try {
        const mkMistTexH = () => {
          const cv = makeCanvas(256, 256), g = cv.getContext('2d');
          let gr = g.createLinearGradient(0, 0, 0, 256);
          gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
          g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
          g.globalCompositeOperation = 'destination-in';
          gr = g.createLinearGradient(0, 0, 256, 0);
          gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
          g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
          const t = canvasTex(cv, false, 4);
          t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.RepeatWrapping;
          if (t.repeat && t.repeat.set) t.repeat.set(2, 12);
          return t;
        };
        const mkMistTexV = () => {
          const cv = makeCanvas(256, 64), g = cv.getContext('2d');
          let gr = g.createLinearGradient(0, 0, 0, 64);
          gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.55, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,1)');
          g.fillStyle = gr; g.fillRect(0, 0, 256, 64);
          g.globalCompositeOperation = 'destination-in';
          gr = g.createLinearGradient(0, 0, 256, 0);
          gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
          g.fillStyle = gr; g.fillRect(0, 0, 256, 64);
          const t = canvasTex(cv, false, 4);
          t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping;
          if (t.repeat && t.repeat.set) t.repeat.set(10, 1);
          return t;
        };
        const mistTexH35 = mkMistTexH(), mistTexV35 = mkMistTexV();
        const mistMatH35 = new THREE.MeshBasicMaterial({ color: 0x7a1622, map: mistTexH35, transparent: true, opacity: 0.07, depthWrite: false, side: THREE.DoubleSide });
        const mistMatV35 = new THREE.MeshBasicMaterial({ color: 0x8a1a26, map: mistTexV35, transparent: true, opacity: 0.09, depthWrite: false, side: THREE.DoubleSide });
        [-1, 1].forEach(sd => {
          const cxM = axisX + sd * 3.6;
          const hp = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 96), mistMatH35);
          hp.rotation.x = -Math.PI / 2;
          hp.position.set(cxM, 0.30, 114); hp.renderOrder = 3;
          cityGroup.add(hp);
          const vp = new THREE.Mesh(new THREE.PlaneGeometry(96, 0.85), mistMatV35);
          vp.rotation.y = Math.PI / 2;
          vp.position.set(cxM, 0.42, 114); vp.renderOrder = 3;
          cityGroup.add(vp);
        });
        crowdMistTexs = [mistTexH35, mistTexV35];
      } catch (e) { /* туман не критичен */ }
      // патч32: призрачная оболочка силуэта (Fresnel) + мягкий свет под ногами каждой души
      try {
        const fixGeo32 = (g) => { try { const at = g.attributes; if (at && !at.normal && at.position) at.normal = at.position; } catch (e) {} return g; }; // патч33c: у стаба в jsdom у икосаэдра нет normal
        const shellBodyParts = () => { // патч46: скелет вместо монолитного тела; череп тот же — маска патча44 на нём
          const parts = [];
          const add = (geo, o) => { parts.push(Object.assign({ geo: geo, kind: 1 }, o || {})); };
          const boneBetween = (A, B, r1, r2) => {
            const dx = B[0] - A[0], dy = B[1] - A[1], dz = B[2] - A[2];
            const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
            add(new THREE.CylinderGeometry(r1, r2, len, 5), { x: (A[0] + B[0]) / 2, y: (A[1] + B[1]) / 2, z: (A[2] + B[2]) / 2, rx: Math.atan2(dz, dy), rz: -Math.atan2(dx, dy) });
          };
          parts.push({ geo: fixGeo32(new THREE.IcosahedronGeometry(0.115, 1)), y: 1.66, sy: 1.18, sz: 1.05, kind: 2 }); // череп (kind=2)
          add(new THREE.CylinderGeometry(0.030, 0.034, 0.10, 5), { y: 1.505 }); // шейные позвонки
          add(new THREE.CylinderGeometry(0.028, 0.028, 0.46, 5), { y: 1.465, rz: Math.PI / 2, sz: 0.8 }); // ключицы/плечевой пояс
          [1.435, 1.375, 1.315, 1.255, 1.195, 1.135, 1.075, 1.015].forEach((yy, i) => { // позвоночник
            add(new THREE.BoxGeometry(0.088, 0.046, 0.072), { y: yy, z: -0.018 });
            if (i % 2 === 0) add(new THREE.BoxGeometry(0.032, 0.030, 0.055), { y: yy, z: -0.075 }); // остистые отростки назад
          });
          [[1.400, 0.150], [1.335, 0.172], [1.270, 0.185], [1.205, 0.182], [1.140, 0.165]].forEach(rEl => { // рёбра
            add(new THREE.TorusGeometry(rEl[1], 0.0155, 5, 10), { y: rEl[0], rx: Math.PI / 2, sx: 1.18, sy: 0.80 });
          });
          add(new THREE.BoxGeometry(0.045, 0.30, 0.026), { y: 1.27, z: 0.138 }); // грудина
          add(new THREE.BoxGeometry(0.050, 0.16, 0.020), { y: 1.44, z: 0.118 }); // рукоятка грудины
          add(new THREE.BoxGeometry(0.11, 0.17, 0.022), { x: -0.095, y: 1.34, z: -0.125, rz: 0.18 }); // лопатка левая
          add(new THREE.BoxGeometry(0.11, 0.17, 0.022), { x: 0.095, y: 1.34, z: -0.125, rz: -0.18 }); // лопатка правая
          add(new THREE.TorusGeometry(0.145, 0.027, 5, 10), { y: 0.975, rx: Math.PI / 2, sx: 1.18, sy: 0.80 }); // таз
          add(new THREE.BoxGeometry(0.09, 0.13, 0.05), { y: 0.985, z: -0.095 }); // крестец
          [-1, 1].forEach(sd => { // ноги: бедро, колено, голень, лодыжка, стопа
            const hip = [0.095 * sd, 0.95, 0], knee = [0.100 * sd, 0.50, 0.012], ank = [0.095 * sd, 0.10, 0.004];
            boneBetween(hip, knee, 0.030, 0.025);
            boneBetween(knee, ank, 0.024, 0.020);
            add(fixGeo32(new THREE.IcosahedronGeometry(0.042, 0)), { x: hip[0], y: hip[1], z: hip[2] });
            add(fixGeo32(new THREE.IcosahedronGeometry(0.038, 0)), { x: knee[0], y: knee[1], z: knee[2] });
            add(new THREE.BoxGeometry(0.068, 0.034, 0.19), { x: ank[0], y: 0.028, z: 0.045 });
          });
          return parts;
        };
        const shellArmParts = (pose) => { // руки по позам: 0 вниз, 1 вперёд, 2 правая вверх, 3 левая вверх
          const parts = [];
          const addArm = (sh, el, ha) => {
            [[sh, el, 0.031, 0.036], [el, ha, 0.026, 0.031]].forEach(segA => { // патч46: тонкие кости
              const A = segA[0], B = segA[1];
              const dx = B[0] - A[0], dy = B[1] - A[1], dz = B[2] - A[2];
              const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
              parts.push({ geo: new THREE.CylinderGeometry(segA[2], segA[3], len, 5), kind: 1, x: (A[0] + B[0]) / 2, y: (A[1] + B[1]) / 2, z: (A[2] + B[2]) / 2, rx: Math.atan2(dz, dy), rz: -Math.atan2(dx, dy) }); // патч46: кость
            });
            parts.push({ geo: fixGeo32(new THREE.IcosahedronGeometry(0.052, 0)), x: sh[0], y: sh[1], z: sh[2], kind: 1 }); // патч46: плечевой сустав
            parts.push({ geo: fixGeo32(new THREE.IcosahedronGeometry(0.040, 0)), x: el[0], y: el[1], z: el[2], kind: 1 }); // локтевой сустав
            const hUp = ha[1] > el[1] ? 1 : -1; // патч46: скелетная кисть с пальцами вместо шара
            parts.push({ geo: new THREE.BoxGeometry(0.072, 0.15, 0.032), x: ha[0], y: ha[1] + hUp * 0.045, z: ha[2], rx: hUp > 0 ? 0.15 : -0.1, kind: 1 });
            [-0.024, 0, 0.024].forEach(fxO => { parts.push({ geo: new THREE.BoxGeometry(0.017, 0.085, 0.020), x: ha[0] + fxO, y: ha[1] + hUp * 0.155, z: ha[2], kind: 1 }); });
          };
          const shR = [0.245, 1.47, 0], shL = [-0.245, 1.47, 0];
          const downR = () => addArm(shR, [0.31, 1.14, 0.03], [0.27, 0.90, 0.08]);
          const downL = () => addArm(shL, [-0.31, 1.14, 0.03], [-0.27, 0.90, 0.08]);
          if (pose === 2) { addArm(shR, [0.36, 1.82, 0.10], [0.44, 2.12, 0.16]); downL(); }
          else if (pose === 3) { addArm(shL, [-0.36, 1.82, 0.10], [-0.44, 2.12, 0.16]); downR(); }
          else if (pose === 1) { addArm(shR, [0.42, 1.32, 0.30], [0.33, 1.66, 0.44]); downL(); }
          else { downR(); downL(); }
          return parts;
        };
        const mergeTagged32 = (list) => { // [{geo, pose}] -> одна геометрия; pose=-1 виден всегда, иначе равен aPoseI инстанса
          const pos = [], nor = [], uv = [], poseArr = [], idx = [], kindArr = []; // патч46
          let off = 0;
          list.forEach(it => {
            const g = it.geo;
            const pa = g.attributes.position.array, na = g.attributes.normal.array;
            const ua = g.attributes.uv ? g.attributes.uv.array : null;
            const ka = g.attributes.aKind ? g.attributes.aKind.array : null; // патч46
            for (let i = 0; i < pa.length; i++) pos.push(pa[i]);
            for (let i = 0; i < na.length; i++) nor.push(na[i]);
            const cnt = pa.length / 3;
            for (let i = 0; i < cnt; i++) { uv.push(ua ? ua[i * 2] : 0, ua ? ua[i * 2 + 1] : 0); poseArr.push(it.pose); kindArr.push(ka ? ka[i] : (it.kind || 0)); } // патч46
            const ia = g.index ? (g.index.array || g.index) : null;
            if (ia) for (let i = 0; i < ia.length; i++) idx.push(ia[i] + off);
            else for (let i = 0; i < cnt; i++) idx.push(i + off);
            off += cnt;
          });
          const geo = new THREE.BufferGeometry();
          geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(pos), 3));
          geo.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(nor), 3));
          geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(uv), 2));
          geo.setAttribute('aPose', new THREE.Float32BufferAttribute(new Float32Array(poseArr), 1));
          geo.setAttribute('aKind', new THREE.Float32BufferAttribute(kindArr, 1)); // патч46
          geo.setIndex(idx);
          return geo;
        };
        shellMat = new THREE.ShaderMaterial({
          uniforms: { uTime: { value: 0 }, uCamPos: { value: new THREE.Vector3() }, uAudio: { value: 0 }, uKick: { value: 0 }, uSnare: { value: 0 }, uBeatCounter: { value: 0 }, uBeatPhase: { value: 0 }, uFlame: { value: 0 }, uAxisX: { value: (sectionAt(160).cx || 0) } }, // патч38+49: аудиоuniforms + свет факелов
          vertexShader: `
            attribute float aPose; attribute float aPoseI; attribute float aKind; // патч46: кости/череп
            uniform float uTime, uKick, uSnare, uBeatCounter, uBeatPhase; // патч40: Transient Kinematics
            uniform vec3 uCamPos; // патч45: взгляд за камерой
            varying vec3 vN; varying vec3 vWp; varying float vLy; varying float vPh; varying vec3 vLocal; varying vec3 vLook; varying float vLookF; varying float vKind; // патч45+46: взгляд и кости
            void main(){
              float sel = max(step(aPose, -0.5), 1.0 - step(0.5, abs(aPose - aPoseI)));
              vec3 pos = position * sel;
              float hN = clamp(position.y / 1.85, 0.0, 1.0); // патч40: нормализованная высота по ТЗ
              float iPh = instanceMatrix[3][0] * 1.71 + instanceMatrix[3][2] * 2.33;
              float iz = instanceMatrix[3][2];
              float kickWave = uKick * (0.7 + 0.3 * sin(uBeatPhase * 2.0 - (167.0 - iz) * 0.45)); // патч40: волна от сцены вглубь толпы (waveDelay по Z)
              float bendMask = smoothstep(0.15, 0.45, hN);
              pos.y -= kickWave * 0.28 * bendMask * sel; // патч40: жёсткий присед на удар кика
              pos.z += kickWave * 0.24 * pow(hN, 1.6) * sel; // патч40: корпус и плакат резко вперёд
              float snDir = mod(uBeatCounter + floor(iPh * 7.0), 2.0) * 2.0 - 1.0;
              pos.x += uSnare * 0.22 * pow(hN, 1.8) * snDir * sel; // патч40: вскидывание рук/плакатов на снейр
              pos.y += uSnare * 0.16 * smoothstep(0.55, 1.0, hN) * sel;
              pos.x += sin(uTime * 0.9 + iPh) * 0.015 * hN * sel; // патч41: живое дыхание между ударами заметнее
              { // патч45: голова поворачивается за идущим игроком; тело и руки продолжают Transient Kinematics
                vec3 iPosW = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
                vec3 toCamW = uCamPos - iPosW;
                float camDist = length(toCamW);
                float lookFade = (1.0 - smoothstep(17.0, 28.0, camDist)) * sel;
                vec3 fwdW = normalize(vec3(instanceMatrix[2][0], 0.0, instanceMatrix[2][2]));
                float dYaw = mod(atan(toCamW.x, toCamW.z) - atan(fwdW.x, fwdW.z) + 3.14159, 6.28318) - 3.14159;
                float yawAng = clamp(dYaw, -0.55, 0.55) * lookFade;
                float dhCam = max(length(toCamW.xz), 0.001);
                float pitchAng = clamp(atan((uCamPos.y - (iPosW.y + 1.66)) / dhCam), -0.35, 0.35) * 0.6 * lookFade;
                float headW = smoothstep(1.40, 1.60, position.y) * (1.0 - smoothstep(0.20, 0.40, length(position.xz))) * lookFade;
                vec3 relH = pos - vec3(0.0, 1.42, 0.0);
                float caY = cos(yawAng * headW); float saY = sin(yawAng * headW);
                relH = vec3(caY * relH.x + saY * relH.z, relH.y, -saY * relH.x + caY * relH.z);
                float piA = -pitchAng * headW;
                float caP = cos(piA); float saP = sin(piA);
                relH = vec3(relH.x, caP * relH.y - saP * relH.z, saP * relH.y + caP * relH.z);
                pos = vec3(0.0, 1.42, 0.0) + relH;
                mat3 iR3 = mat3(instanceMatrix);
                vec3 lookW = camDist > 0.001 ? toCamW / camDist : vec3(0.0, 0.0, 1.0);
                vLook = normalize(vec3(dot(iR3[0], lookW), dot(iR3[1], lookW), dot(iR3[2], lookW)) + vec3(0.0001));
                vLookF = lookFade;
              }
              vec4 wp4 = modelMatrix * instanceMatrix * vec4(pos, 1.0);
              vWp = wp4.xyz;
              vN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
              vLy = position.y;
              vLocal = position; // патч36: локальная позиция для процедурного лица
              vKind = aKind; // патч46
              vPh = wp4.x * 1.71 + wp4.z * 2.33;
              gl_Position = projectionMatrix * viewMatrix * wp4;
            }`,
          fragmentShader: `
            varying vec3 vN; varying vec3 vWp; varying float vLy; varying float vPh; varying vec3 vLocal; varying vec3 vLook; varying float vLookF; varying float vKind; // патч45+46
            uniform float uTime; uniform vec3 uCamPos; uniform float uAudio; uniform float uKick; uniform float uSnare; uniform float uBeatPhase; uniform float uFlame; uniform float uAxisX; // патч49: факелы
            void main(){
              vec3 V = normalize(uCamPos - vWp);
              float rim = pow(1.0 - max(dot(normalize(vN), V), 0.0), 3.8); // патч48: узкий острый контур (anti-overbloom)
              float outline = smoothstep(0.04, 0.45, rim); // патч48: контур зажат под кривую 3.8
              float pulse = 0.9 + 0.1 * sin(uTime * 1.7 + vPh);
              vec3 innerCol = vec3(0.008, 0.0012, 0.0028); // патч34: глубокий чёрно-рубиновый #120608, почти поглощает свет
              vec3 edgeCol = mix(vec3(1.0, 0.22, 0.05), vec3(1.0, 0.55, 0.10), clamp(uKick, 0.0, 1.0)) * pulse * (1.0 + uKick * 1.6 + uSnare * 0.9); // патч48: рубиново-янтарный спектр, янтарь только на пиках uKick
              float camd = length(uCamPos - vWp);
              float distFade = 1.0 - smoothstep(12.0, 55.0, camd); // патч48: aerial perspective — нет светящейся стены вдали
              edgeCol = clamp(edgeCol * distFade, 0.0, 1.6); // патч48: кламп пиков emissive (anti-clipping)
              vec3 partCol = vec3(0.06, 0.04, 0.05) * (0.55 + 0.75 * max(dot(normalize(vN), V), 0.0)) * (1.0 + uKick * 0.4); // патч48: глубокий графитово-бронзовый обсидиан — база втрое темнее
              partCol = vKind > 1.5 ? vec3(0.075, 0.047, 0.055) * (0.55 + 0.65 * max(dot(normalize(vN), V), 0.0)) * (1.0 + uKick * 0.4) : partCol; // патч48: тёмный матовый череп #140c0e
              vec3 col = mix(partCol, edgeCol, outline);
              vec3 flameDir = normalize(vec3(sign(uAxisX - vWp.x) * 0.8, 0.25, 0.0)); // патч49: к оси дорожки (факелы за стойками)
              float flameFace = clamp(dot(normalize(vN), flameDir), 0.0, 1.0);
              col += vec3(1.0, 0.42, 0.10) * flameFace * uFlame * 0.30 * (0.75 + 0.25 * sin(uTime * 23.0 + vPh * 7.0)); // патч49: тёплый контровой отблеск без PointLight
              vec3 fp = vLocal;
              // патч48: белой маски больше нет — тёмный череп, ниже только светящиеся дуги глаз
              float headM = smoothstep(1.82, 1.76, fp.y) * smoothstep(1.48, 1.58, fp.y) * smoothstep(0.0, 0.06, fp.z);
              float mGx = clamp(vLook.x, -1.0, 1.0) * 0.013 * vLookF; // патч48: дуги следят за камерой
              float mGy = clamp(vLook.y, -1.0, 1.0) * 0.009 * vLookF;
              float eyeD2 = abs(length(vec2(abs(fp.x - mGx) - 0.045, (fp.y - 1.702 - mGy) * 1.35)) - 0.020);
              float eyeBand2 = (1.0 - smoothstep(0.0, fwidth(eyeD2) * 1.2 + 0.005, eyeD2)) * step(1.702 + mGy, fp.y); // патч48: минималистичные дуги прищуренных глаз ^ ^
              float faceGlow = eyeBand2 * headM * distFade; // патч48: без чёрного контура, носа и круглого рта
              vec3 faceCol = clamp(mix(vec3(1.0, 0.22, 0.05), vec3(1.0, 0.55, 0.10), clamp(uKick, 0.0, 1.0)) * (0.75 + 0.35 * uAudio) * (1.0 + uKick * 1.8 + uSnare * 1.0), 0.0, 1.6); // патч48: неоновые дуги в рубиново-янтарной гамме
              col += faceCol * faceGlow * 1.2; // патч48: дуги ^ ^ поверх тёмного черепа
              col *= mix(0.25, 1.0, smoothstep(0.0, 1.4, vWp.y)); // патч48: height AO (fake AO) — низ ног/рёбер темнее, передние фигуры отделены от задних
              gl_FragColor = vec4(col * (0.55 + 0.45 * outline), 1.0); // патч34: alpha=1, ноги цельные — вертикальных полос больше нет
              #include <tonemapping_fragment>
              #include <colorspace_fragment>
            }`,
          transparent: false, depthWrite: true, side: THREE.FrontSide, // патч34: непрозрачный монолит — передний ряд скрывает задний, без overdraw
        });
        const shellGeoMerged = mergeTagged32([
          { geo: mergeParts(shellBodyParts()), pose: -1 },
          { geo: mergeParts(shellArmParts(0)), pose: 0 },
          { geo: mergeParts(shellArmParts(1)), pose: 1 },
          { geo: mergeParts(shellArmParts(2)), pose: 2 },
          { geo: mergeParts(shellArmParts(3)), pose: 3 },
        ]);
        const poseOfP = p => p.v === 2 ? 2 : p.v === 3 ? 3 : p.v === 1 ? 1 : 0;
        shellGeoMerged.setAttribute('aPoseI', new THREE.InstancedBufferAttribute(new Float32Array(persons.map(poseOfP)), 1));
        ghostMesh = new THREE.InstancedMesh(shellGeoMerged, shellMat, persons.length);
        ghostMesh.frustumCulled = false; ghostMesh.renderOrder = 5;
        cityGroup.add(ghostMesh);
        const glowCv = makeCanvas(128, 128); const gg32 = glowCv.getContext('2d');
        const grd32 = gg32.createRadialGradient(64, 64, 2, 64, 64, 62);
        grd32.addColorStop(0, 'rgba(255,150,120,0.85)');
        grd32.addColorStop(0.5, 'rgba(200,60,80,0.35)');
        grd32.addColorStop(1, 'rgba(120,20,40,0)');
        gg32.fillStyle = grd32; gg32.fillRect(0, 0, 128, 128);
        const glowGeo = mergeParts([{ geo: new THREE.CircleGeometry(0.62, 20), rx: -Math.PI / 2 }]);
        glowMesh = new THREE.InstancedMesh(glowGeo, new THREE.MeshBasicMaterial({ map: canvasTex(glowCv, true, 4), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.13 }), persons.length) // v7.17: свечение ног тише — пол не розовеет; // патч48: пятна под ногами приглушены
        glowMesh.renderOrder = 2; glowMesh.frustumCulled = false;
        cityGroup.add(glowMesh);
        persons.forEach((p, i) => { p.glowIdx = i; });
      } catch (e) { ghostMesh = null; glowMesh = null; try { window.__shellErr32 = String((e && e.stack) || e).slice(0, 400); } catch (e2) {} }
      // мягкие контактные тени под людьми: каждый статичный человек стоит на земле
      try {
        const blobCv = makeCanvas(128, 128); const bg2 = blobCv.getContext('2d');
        const bgr = bg2.createRadialGradient(64, 64, 4, 64, 64, 62);
        bgr.addColorStop(0, 'rgba(0,0,0,0.68)'); bgr.addColorStop(0.65, 'rgba(0,0,0,0.38)'); bgr.addColorStop(1, 'rgba(0,0,0,0)');
        bg2.fillStyle = bgr; bg2.fillRect(0, 0, 128, 128);
        const blobGeo = new THREE.CircleGeometry(0.46, 20); blobGeo.rotateX(-Math.PI / 2);
        const blobList = persons.filter(p => !p.walk);
        const blobs = new THREE.InstancedMesh(blobGeo, new THREE.MeshBasicMaterial({ map: canvasTex(blobCv, true, 4), transparent: true, depthWrite: false }), blobList.length);
        blobs.renderOrder = 1;
        blobList.forEach((p, i) => {
          dummy.position.set(p.x, (p.baseY || 0) + 0.03, p.z);
          dummy.rotation.set(0, p.ry, 0);
          dummy.scale.set(p.sXZ * 1.5, 1, p.sXZ * 1.15);
          dummy.updateMatrix();
          blobs.setMatrixAt(i, dummy.matrix);
        });
        if (blobs.instanceMatrix) blobs.instanceMatrix.needsUpdate = true;
        cityGroup.add(blobs); blobs.visible = false; // патч32: тёмные пятна скрыты, на земле только мягкий свет
      } catch (e) { /* контактные тени не критичны */ }
      // плакат AMWAPOSOL на палке (инстансинг, едет за поднятой рукой в updateCrowd)
      if (posterCount > 0) {
        try {
          const posterCv = makeCanvas(512, 384);
          const pg2 = posterCv.getContext('2d');
          pg2.fillStyle = '#0c0c0e'; pg2.fillRect(0, 0, 512, 384);
          pg2.strokeStyle = '#ff5a26'; pg2.lineWidth = 3; pg2.shadowColor = '#ff3c14'; pg2.shadowBlur = 10; // патч48: тонкая рубиновая bevel-рамка вместо широкой выбеленной
          pg2.strokeRect(7, 7, 498, 370); pg2.shadowBlur = 0;
          pg2.strokeStyle = 'rgba(255,140,80,0.55)'; pg2.lineWidth = 1; pg2.strokeRect(12, 12, 488, 360); // патч48: внутренняя фаска 1px
          pg2.fillStyle = '#f5f5f2'; pg2.textAlign = 'center'; pg2.textBaseline = 'middle';
          let pfs = 84;
          pg2.font = '900 ' + pfs + 'px sans-serif';
          while (pg2.measureText && pg2.measureText('AMWAPOSOL').width > 460 && pfs > 28) { pfs -= 4; pg2.font = '900 ' + pfs + 'px sans-serif'; }
          pg2.fillText('AMWAPOSOL', 256, 192);
          const posterTex = canvasTex(posterCv, true, 4);
          const posterGeo = mergeParts([
            { geo: new THREE.BoxGeometry(0.64, 0.42, 0.015), y: 0.21 },
            { geo: new THREE.CylinderGeometry(0.012, 0.012, 0.34, 6), y: -0.16 },
          ]);
          crowdPoster = new THREE.InstancedMesh(posterGeo, new THREE.MeshStandardMaterial({ map: posterTex, emissive: 0xffffff, emissiveMap: posterTex, emissiveIntensity: 0.22, roughness: 0.35, metalness: 0.25, envMapIntensity: 0.7, side: THREE.DoubleSide }), posterCount); // патч48: глянцевый акрил/металл
          crowdPoster.castShadow = true;
          crowdPoster.frustumCulled = false;
          cityGroup.add(crowdPoster);
        } catch (e) { crowdPoster = null; }
      }
      crowdPersons = persons;
      {
        const aoCv2 = makeCanvas(64, 64);
        const ag2 = aoCv2.getContext('2d');
        const rg2 = ag2.createRadialGradient(32, 32, 2, 32, 32, 30);
        rg2.addColorStop(0, 'rgba(0,0,0,0.50)');
        rg2.addColorStop(0.7, 'rgba(0,0,0,0.26)');
        rg2.addColorStop(1, 'rgba(0,0,0,0)');
        ag2.fillStyle = rg2;
        ag2.fillRect(0, 0, 64, 64);
        const aoTexC = canvasTex(aoCv2, false, 4);
        const aoMeshC = new THREE.InstancedMesh(new THREE.CircleGeometry(0.44, 14),
          new THREE.MeshBasicMaterial({ map: aoTexC, transparent: true, depthWrite: false, opacity: 0.5 }), Math.max(1, persons.length));
        const dAO = new THREE.Object3D();
        crowdAO = aoMeshC;
        persons.forEach((p, i) => {
          p.aoIdx = i;
          dAO.position.set(p.x, (p.baseY !== undefined ? p.baseY + 0.006 : 0.062), p.z);
          dAO.rotation.set(-Math.PI / 2, 0, p.ry);
          dAO.scale.set(p.sXZ, p.sXZ, 1);
          dAO.updateMatrix(); aoMeshC.setMatrixAt(i, dAO.matrix);
        });
        aoMeshC.instanceMatrix.needsUpdate = true;
        aoMeshC.renderOrder = 1;
        cityGroup.add(aoMeshC); aoMeshC.visible = true; // v7.17: контактные AO-тени толпы включены // патч32: AO-пятна скрыты в пользу световых пятен
      }
    })();
    audienceRig=buildAudienceRig();
    updateCrowd(0);
  }
  /* исполнитель на сцене: ходит по подиуму, читает в микрофон, качает рукой в такт */
  function updatePerformer() { // патч50: аудиореактивная хореография артиста (uKick/uSnare/uMid + roaming по сцене)
    if (!performerGrp || !performerArms) return;
    const t = elapsed;
    const ud = performerGrp.userData || (performerGrp.userData = {});
    const dt = ud.lastT === undefined ? 0.016 : Math.min(0.05, Math.max(0.001, t - ud.lastT)); ud.lastT = t;
    const kick = beatBass || 0, snr = beatSnare || 0, mid = beatMid || 0;
    const damp50 = (a, b, l) => a + (b - a) * (1 - Math.exp(-l * dt));
    ud.dropF = damp50(ud.dropF || 0, kick > 0.65 ? 1 : 0, 5); // дроп: выход к авансцене
    const stepK = 0; // патч72: боковых перескоков на снейр больше нет — стоит на месте и качает, ходит только по вейпоинтам сцены
    // [2] Stage Position Controller (патч70): roaming ограничен границами подиума
    // [2] Stage Position (патч72): стоит и качает на месте; раз в несколько секунд проходит в другую часть сцены, встаёт, потом — на другую сторону
    if (ud.wpT72 === undefined) { ud.wpT72 = 5; ud.wpX72 = 0; ud.wpZ72 = 0; }
    if (ud.xSm === undefined) ud.xSm = performerBaseX;
    if (ud.zSm === undefined) ud.zSm = 93.2;
    ud.wpT72 -= dt;
    if (ud.wpT72 <= 0 && Math.abs(ud.xSm - performerBaseX - ud.wpX72) < 0.3 && Math.abs(ud.zSm - 93.2 - ud.wpZ72) < 0.3) {
      const side72 = ud.wpX72 <= 0 ? 1 : -1;
      ud.wpX72 = side72 * (1.3 + Math.random() * 1.8);
      ud.wpZ72 = (Math.random() * 2 - 1) * 0.9;
      ud.stepDir = ud.wpX72 >= ud.xSm - performerBaseX ? 1 : -1;
      ud.wpT72 = 6 + Math.random() * 4;
    }
    ud.xSm += Math.max(-0.85 * dt, Math.min(0.85 * dt, (performerBaseX + ud.wpX72 - ud.xSm) * dt * 4));
    ud.zSm += Math.max(-0.55 * dt, Math.min(0.55 * dt, (93.2 + ud.wpZ72 - ud.zSm) * dt * 4));
    ud.xSm = Math.max(performerBaseX - 3.5, Math.min(performerBaseX + 3.5, ud.xSm)); // патч72: предел X ±3.5 м сохранён
    ud.zSm = Math.max(90.25, Math.min(97.15, ud.zSm)); // патч72: мировые границы Z сохранены
    performerGrp.position.x = ud.xSm;
    performerGrp.position.z = ud.zSm;
    performerGrp.position.y = 1.1 + Math.abs(Math.sin(t * 6.3)) * 0.015 + Math.max(0, snr - 0.7) * 0.04; // патч72: вертикальный подскок вдвое тише // патч70: рут не проседает на кик (groove — в тазе/коленях); контакт сторожит Ground Solver
    const faceTurn = Math.sin(t * 0.17) * 0.20 + (ud.stepDir || 1) * stepK * 0.5; // патч72: разворот к залу спокоеннее
    const vel58x = (ud.xSm - (ud.pxSm === undefined ? ud.xSm : ud.pxSm)) / dt, vel58z = (ud.zSm - (ud.pzSm === undefined ? ud.zSm : ud.pzSm)) / dt; // патч58: скорость роуминга
    ud.pxSm = ud.xSm; ud.pzSm = ud.zSm;
    ud.spdSm = damp50(ud.spdSm || 0, Math.hypot(vel58x, vel58z), 6);
    { const dx92 = ud.xSm - (ud.pdx92 === undefined ? ud.xSm : ud.pdx92), dz92 = ud.zSm - (ud.pdz92 === undefined ? ud.zSm : ud.pdz92); // патч92: смещение рута за кадр
      ud.pdx92 = ud.xSm; ud.pdz92 = ud.zSm;
      const dist92v = Math.hypot(dx92, dz92);
      ud.dist92 = dist92v;
      if (dist92v > 0.00001) { ud.mdirX92 = dx92 / dist92v; ud.mdirZ92 = dz92 / dist92v; }
    }
    if (perfGlbOn57) { // патч58: на шаге — лицом по вектору движения, в покое — грудью строго в зал
      ud.moveW58 = damp50(ud.moveW58 || 0, (ud.spdSm > 0.22 ? 1 : 0), 3.5);
      const yawCrowd58 = Math.PI / 2 + Math.sin(t * 0.17) * 0.10 + (ud.dropF || 0) * Math.sin(t * 0.9) * 0.10;
      const yawMove58 = ud.spdSm > 0.03 ? Math.atan2(-vel58z, vel58x) : yawCrowd58;
      const yawOff60 = Math.max(-0.61, Math.min(0.61, Math.atan2(Math.sin(yawMove58 - yawCrowd58), Math.cos(yawMove58 - yawCrowd58)))); // патч60: жёсткий кламп ±35° от зала, кратчайшая дуга — без кручения через ±π
      performerGrp.rotation.y = yawCrowd58 + yawOff60 * (ud.moveW58 || 0);
    } else performerGrp.rotation.y = Math.PI + faceTurn * 0.7 + (ud.dropF || 0) * Math.sin(t * 0.9) * 0.12;
    performerGrp.rotation.z = Math.sin(t * 6.3) * 0.035 + kick * 0.02;
    performerGrp.rotation.x = 0.03 + kick * 0.05; // патч68: основной кивок — в upperG (пивот талии), рут лишь слегка
    if (performerTorsoM) { const brH = 1 + Math.sin(t * 1.15) * 0.013 + kick * 0.01; performerTorsoM.scale.set(brH, 1, brH); } // патч71: радиусы в геометрии, дыхание — чистый brH
    // [5] Music Groove (патч70): каналы kSm/k1/k2 + uBeatPhase с трекингом темпа
    const kickT69 = Math.max(0, Math.min(1, (kick - 0.06) / 0.94)); // патч71: threshold + peak-normalize сырого uKick (анти-дребезг)
    ud.kickSm68 = damp50(ud.kickSm68 || 0, kickT69, 16); // патч68: быстрый сглаженный uKick для таза/коленей/корпуса
    ud.k1_69 = damp50(ud.k1_69 || 0, kickT69, 20); ud.k2_69 = damp50(ud.k2_69 || 0, ud.k1_69, 12); // патч69+71: волна таз→грудь→голова (лаг-1 от нормализованного кика)
    if (kick > 0.55 && !ud.kickHi69) { ud.kickHi69 = true; if (ud.lastKickT69) ud.bpm69 = damp50(ud.bpm69 || 120, Math.max(70, Math.min(180, 60 / Math.max(0.2, t - ud.lastKickT69))), 2); ud.lastKickT69 = t; } // патч70: BPM по пикам uKick, фолбэк 120
    if (kick < 0.3) ud.kickHi69 = false;
    ud.beatPhase69 = (ud.beatPhase69 || 0) + dt * (ud.bpm69 || 120) / 60; // патч70: uBeatPhase — непрерывная фаза между ударами
    const wave68 = Math.max(0, snr - 0.55) / 0.45; // патч68: пик снейра — общий для корпуса и правой руки
    if (ud.pelvisP) { ud.pelvisP.position.y = 0.875 - ud.kickSm68 * 0.10; ud.pelvisP.position.z = -ud.kickSm68 * 0.04; } // патч68+77: таз вниз и чуть назад на uKick
    if (ud.upperG) { // патч68: Full-Body Groove — пивот талии: pitch на uKick, yaw корпуса по направлению шага и на фланг снейра
      ud.headSm68 = damp50(ud.headSm68 || 0, ud.spdSm > 0.12 ? Math.atan2(vel58x, -vel58z) : (ud.headSm68 || 0), 4);
      const walkYaw68 = (ud.spdSm > 0.12 ? Math.max(-0.38, Math.min(0.38, ud.headSm68)) * Math.min(1, ud.spdSm / 0.7) : 0);
      ud.torsoYaw68 = damp50(ud.torsoYaw68 || 0, walkYaw68 + wave68 * 0.44 * (ud.stepDir || 1), 5); // патч69: полупрофиль ±25° на пиках снейра
      ud.upperG.rotation.set(0.02 + (ud.k1_69 || 0) * 0.08 + Math.sin((ud.beatPhase69 || 0) * 6.2831) * 0.012 - (ud.moveBlend92 || 0) * 0.10, Math.max(-0.38, Math.min(0.38, ud.torsoYaw68)), Math.sin(t * 6.3) * 0.02 - performerGrp.rotation.z); // патч69+75: грудь — волна лаг-1 + фаза бита; yaw корпуса ±0.55 (с юбкой на тазу бёдра не выходят)
    }
    // [4] Locomotion (патч70)
    if (performerLegs && performerLegs.length === 2) { // патч68: Knee & Hip Bounce на uKick + степ-цикл от скорости движения (фаза/направление — heading)
      const L1_92 = 0.45, L2_92 = 0.49, LT_92 = 0.94, HS_92 = 0.037; // патч92: точные длины: бедро hip-knee, голень knee-shoeпивот, высота подошвы
      ud.moveBlend92 = damp50(ud.moveBlend92 || 0, (ud.dist92 || 0) > 0.0005 ? 1 : 0, 8); // патч92: вес ходьбы по ТЗ (dist>0.0005 -> 1)
      const mb92 = ud.moveBlend92 || 0;
      const A_92 = 0.09 * mb92; // патч92: полуамплитуда шага; ТЗ thetaMax=0.48 (A=0.434) давала q=1.83 аудита92 — колено пробивало полу куртки; кэп 0.09 держит q<=0.95 при нулевом слипе (фаза от пути при любой амплитуде)
      if ((ud.dist92 || 0) > 0 && A_92 > 0.005) ud.gaitPhase92 = (ud.gaitPhase92 || 0) + ((ud.dist92 || 0) / (2 * A_92)) * Math.PI; // патч92: stride-lock: шаг = 2*A м пути рута на пол-цикла
      const ph92 = ud.gaitPhase92 || 0;
      const yaw92 = performerGrp.rotation.y, cosY92 = Math.cos(yaw92), sinY92 = Math.sin(yaw92);
      const mwx92 = ud.mdirX92 || 0, mwz92 = ud.mdirZ92 || 0;
      const ldx92 = mwx92 * cosY92 - mwz92 * sinY92, ldz92 = mwx92 * sinY92 + mwz92 * cosY92; // патч92: направление движения в локальном пространстве артиста
      const phS92 = Math.sin(ph92) <= 0 ? ph92 : ph92 + Math.PI, sdS92 = Math.sin(ph92) <= 0 ? 1 : -1;
      const offSX92 = -Math.cos(phS92) * A_92 * ldx92, offSZ92 = -Math.cos(phS92) * A_92 * ldz92;
      const horizS92 = Math.hypot(sdS92 * 0.025 + offSX92, offSZ92);
      let hipY92 = HS_92 + Math.sqrt(Math.max(LT_92 * LT_92 - horizS92 * horizS92, 0.02)); // патч92: высота таза по вертикальному пролёту опорной ноги
      hipY92 = Math.max(hipY92, HS_92 + Math.sqrt(LT_92 * LT_92 - 0.000625) - 0.065); // патч92: кап просадки таза 0.065 м
      hipY92 -= (1 - mb92) * (ud.kickSm68 || 0) * 0.035; // патч92: в стойке колени подкачивают на кик просадкой таза, стопы при этом на полу
      ud.hipY92 = damp50(ud.hipY92 === undefined ? hipY92 : ud.hipY92, hipY92, 10);
      performerGrp.position.y = 1.1 + (ud.hipY92 - 0.95) + Math.abs(Math.sin(t * 6.3)) * 0.015 * (1 - mb92); // патч92: рут по высоте таза; баунс только в стойке
      const rootPitch92 = performerGrp.rotation.x, rootRoll92 = performerGrp.rotation.z; // патч92: компенсация питча/крена рута в бёдрах (ноль-слип в мире)
      for (let li92 = 0; li92 < 2; li92++) {
        const sd92 = li92 === 0 ? -1 : 1;
        const phL92 = ph92 + (sd92 > 0 ? 0 : Math.PI);
        const offX92 = -Math.cos(phL92) * A_92 * ldx92, offZ92 = -Math.cos(phL92) * A_92 * ldz92;
        const lift92 = Math.pow(Math.max(0, Math.sin(phL92)), 1.4) * 0.030 * mb92; // патч92: подъём стопы в swing (кэп containment вместо 0.16 ТЗ)
        let toe92 = 0;
        if (Math.sin(phL92) <= 0) { const tt92 = ((phL92 % (2 * Math.PI)) - Math.PI) / Math.PI; const toeSs92 = Math.max(0, Math.min(1, (tt92 - 0.62) / 0.38)); toe92 = toeSs92 * toeSs92 * (3 - 2 * toeSs92) * 0.45 * mb92 * (0.35 + 0.65 * Math.abs(ldz92)); } // патч92: toe-off в конце stance, вес по fore-составляющей
        const footX92 = sd92 * 0.10 + offX92, footZ92 = offZ92, footY92 = HS_92 + lift92 + 0.15 * Math.sin(toe92);
        const vx92 = footX92 - sd92 * 0.075, vy92 = footY92 - ud.hipY92, vz92 = footZ92;
        let d92 = Math.sqrt(vx92 * vx92 + vy92 * vy92 + vz92 * vz92);
        d92 = Math.max(0.1, Math.min(LT_92 - 0.005, d92));
        const kneeFlex92 = Math.PI - Math.acos(Math.max(-1, Math.min(1, (L1_92 * L1_92 + L2_92 * L2_92 - d92 * d92) / (2 * L1_92 * L2_92)))); // патч92: закон косинусов — сгиб колена строго вперёд
        const beta92 = Math.atan2(vz92, -vy92);
        const alpha92 = Math.acos(Math.max(-1, Math.min(1, (L1_92 * L1_92 + d92 * d92 - L2_92 * L2_92) / (2 * L1_92 * d92)))); // патч92: угол бедра над линией hip-ankle
        const hipG92 = performerLegs[li92];
        hipG92.rotation.x = -(beta92 + alpha92) + rootPitch92;
        hipG92.rotation.z = Math.atan2(vx92, Math.hypot(-vy92, vz92)) - rootRoll92;
        hipG92.rotation.y = 0;
        const kneeG92 = hipG92.userData.knee;
        if (kneeG92) {
          kneeG92.rotation.x = kneeFlex92;
          if (kneeG92.userData.shoe) kneeG92.userData.shoe.rotation.x = toe92 - hipG92.rotation.x - kneeFlex92; // патч92: подошва плоская в stance, перекат в toe-off
        }
      }
      if (ud.pelvisP) { ud.pelvisP.position.x = Math.sin(ph92) * 0.02 * mb92; ud.pelvisP.position.y += Math.abs(Math.cos(ph92)) * 0.015 * mb92; } // патч92: вес таза по фазе шага
    }
    if (performerArms) { // патч66: левая — капсюль микрофона в 10 см перед ртом (FK-подбор углов); правая — кач ладонью вниз
      performerArms.l.sh.rotation.set(-1.2418 + mid * 0.04 * Math.sin(t * 9.0), -0.1334, 0.2133); // патч110: IK113 — разворот кисти на pi вокруг вала, локоть на 45мм ниже и наружу; было патч102: плечо под фронтальный grip (IK-аудит103, в клампе патча71); было патч84 (-1.15,-0.02,-0.05) // патч84: поза по силуэту image-309 (FK-аудит84) // патч71: анатомич. левое плечо опущено вдоль корпуса (FK зеркально, капсюль у левого угла рта)
      performerArms.l.el.rotation.set(-2.6025 + mid * 0.06 * Math.sin(t * 7.3 + 1.0), -0.9005, -0.3909); // патч110: IK113 (локоть ниже); было патч102: локоть под фронтальный grip (IK-аудит103) // патч101: запястье на grip-точке вала (IK-аудит101, в клампе патча71) // патч84: предплечье вертикально, локоть внизу // патч82: доводка elY/elZ под утопленное плечо // патч71: локоть прижат, предплечье поднято — микрофон сбоку/снизу от рта (~35°)
      if (performerArms.l.hand) performerArms.l.hand.rotation.set(-1.5976, 2.3458, -0.9011); // патч102: база кисти (IK113: кисть развёрнута, сгиб запястья 31гр вместо 145гр; AIK-аудит103; grip-фрейм строится от вала — позиция ладони точна независимо от этой базы)
      const wave = wave68; // патч68: общий пик снейра (корпус уже развернуло выше)
      performerArms.r.sh.rotation.set(-0.70 - (ud.k1_69 || 0) * 0.32 - wave * 0.38, 0, -0.16 - wave * 0.80); // патч71: анатомич. правое плечо (сторона −x): отвод наружу — отрицательный z
      performerArms.r.el.rotation.set(-0.96 + (ud.k1_69 || 0) * 0.66 + wave * 0.30 + Math.sin((ud.beatPhase69 || 0) * 6.2831) * 0.05 * (1 - (ud.k1_69 || 0)), 0, -0.06); // патч69+70: локоть ~55° в базе, жим на k1, между ударами — движение по uBeatPhase
      if (performerArms.r.hand) performerArms.r.hand.rotation.set(-0.30 - (ud.k2_69 || 0) * 0.55, Math.PI, 0); // патч69: кисть с задержкой ~50 мс дорабатывает вниз (follow-through)
      { const cl71 = (v, a, b) => Math.max(a, Math.min(b, v)); // патч71: Joint Constraints — плечо/локоть/запястье в анатомических пределах
        performerArms.l.sh.rotation.set(cl71(performerArms.l.sh.rotation.x, -1.45, 0.3), cl71(performerArms.l.sh.rotation.y, -0.8, 0.8), cl71(performerArms.l.sh.rotation.z, -1.2, 1.2));
        performerArms.r.sh.rotation.set(cl71(performerArms.r.sh.rotation.x, -1.6, 0.3), cl71(performerArms.r.sh.rotation.y, -0.9, 0.9), cl71(performerArms.r.sh.rotation.z, -1.3, 1.3));
        performerArms.l.el.rotation.set(cl71(performerArms.l.el.rotation.x, -2.7, -0.1), cl71(performerArms.l.el.rotation.y, -1.1, 0.9), cl71(performerArms.l.el.rotation.z, -0.8, 0.8)); // патч110: клампы под IK113
        performerArms.r.el.rotation.set(cl71(performerArms.r.el.rotation.x, -1.6, 0.2), cl71(performerArms.r.el.rotation.y, -0.9, 0.9), cl71(performerArms.r.el.rotation.z, -0.8, 0.8));
        if (performerArms.l.hand) performerArms.l.hand.rotation.set(cl71(performerArms.l.hand.rotation.x, -1.75, 0.6), performerArms.l.hand.rotation.y, cl71(performerArms.l.hand.rotation.z, -1.05, 0.9)); // патч110: клампы запястья расширены под IK113, y сохранён (был занулён)
        if (performerArms.r.hand) performerArms.r.hand.rotation.set(cl71(performerArms.r.hand.rotation.x, -1.2, 0.6), Math.PI, cl71(performerArms.r.hand.rotation.z, -0.9, 0.9)); }
    }
    if (performerHead) { // патч69: lip-sync — рот открывается по огибающей uMid (быстрая атака, медленный релиз)
      if (!ud.mouth69) performerHead.traverse(ch69 => { if (ch69.userData && ch69.userData.isMouth69) ud.mouth69 = ch69; });
      if (ud.mouth69) {
        const mT69 = Math.min(1, Math.max(0, mid * 1.5 - 0.12));
        ud.mouthEnv69 = damp50(ud.mouthEnv69 || 0, mT69, mT69 > (ud.mouthEnv69 || 0) ? 22 : 7);
        ud.mouth69.scale.y = 0.32 + ud.mouthEnv69 * 1.55;
        ud.mouth69.position.y = -0.0645 - ud.mouthEnv69 * 0.006;
        if (!ud.goatee117) performerHead.traverse(ch117 => { if (ch117.userData && ch117.userData.isGoatee117) ud.goatee117 = ch117; }); // патч117: бородка находит свои меши
        if (ud.goatee117) ud.goatee117.position.y = -ud.mouthEnv69 * 0.004; // патч117: усы/бородка движутся вместе с нижней губой
      }
      performerHead.rotation.set(Math.max(-0.05, Math.min(0.72, 0.10 + (ud.k2_69 || 0) * 0.27 + Math.sin(t * 6.3 + 0.4) * 0.04)), Math.max(-0.55, Math.min(0.55, Math.sin(t * 0.9) * 0.3 - faceTurn * 0.5 - (ud.torsoYaw68 || 0) * 0.88)), Math.max(-0.18, Math.min(0.18, Math.sin(t * 0.9) * 0.05))); // патч69+70: финал волны (лаг-2); углы шеи ограничены pitch[-0.05..0.72] yaw±0.55 roll±0.18
    }
    if (performerLegs && performerLegs.length === 2) { // патч70: [8] Ground Contact Solver — после всех поз
      if (!ud.tmpV69) ud.tmpV69 = new THREE.Vector3();
      if (!ud.soleL69) { const knL69 = performerLegs[0].userData.knee, knR69 = performerLegs[1].userData.knee; ud.soleL69 = knL69 && knL69.userData.sole; ud.soleR69 = knR69 && knR69.userData.sole; }
      if (ud.soleL69 && ud.soleR69 && performerGrp.updateWorldMatrix && ud.soleL69.getWorldPosition) { // патч70: гард для стабов/окружений без updateWorldMatrix
        performerGrp.updateWorldMatrix(true, true);
        ud.soleL69.getWorldPosition(ud.tmpV69); let pen69 = 1.1 - ud.tmpV69.y; // патч70: пол подиума y=1.1 (аудит: S@z167, deck top 1.1)
        ud.soleR69.getWorldPosition(ud.tmpV69); pen69 = Math.max(pen69, 1.1 - ud.tmpV69.y);
        if (pen69 > 0) performerGrp.position.y += Math.min(pen69, 0.14);
          for(let foot=0;foot<2;foot++){
            const pad=ud.contactPads[foot];
            (foot ? ud.soleR69 : ud.soleL69).getWorldPosition(ud.tmpV69);
            const lift=clamp((ud.tmpV69.y-1.10)/0.28,0,1);
            pad.position.set(ud.tmpV69.x,1.103,ud.tmpV69.z);
            pad.rotation.z=performerGrp.rotation.y;
            pad.scale.setScalar(1+lift*0.6);
            pad.material.opacity=0.84*(1-lift);
            pad.visible=lift<0.99 && performerGrp.visible;
          } // патч70+83: коррекция на глубину провала, кап 0.14 — подошва не ниже пола подиума
      }
    }
    performerGrp.rotation.y = Math.PI + Math.max(-0.45, Math.min(0.45, performerGrp.rotation.y - Math.PI)); // патч71: [9] AudienceOrientationController — MAX_YAW_OFFSET ±0.45 рад после всех слоёв
    performerGrp.rotation.x = Math.max(-0.05, Math.min(0.35, performerGrp.rotation.x));
    performerGrp.rotation.z = Math.max(-0.12, Math.min(0.12, performerGrp.rotation.z));
    if (perfRimLight) { // патч50: контровой свет усиливается залпами факелов и киком
      perfRimLight.intensity = 150 + (flameEnvGlobal || 0) * 340 + kick * 140;
      if (perfRimLight.target && perfRimLight.target.position) perfRimLight.target.position.set(performerGrp.position.x, performerGrp.position.y + 1.25, performerGrp.position.z);
    }
    if (perfGlbHolder57 && perfGlbOn57) { // патч57: GLB без костей — корпус качается целиком в бит (позиция/роуминг группы прежние)
      perfGlbHolder57.rotation.z = Math.sin(t * 2.3) * 0.035 + kick * 0.05;
      perfGlbHolder57.rotation.x = kick * 0.07 + Math.sin(t * 1.7 + 1.0) * 0.02;
      perfGlbHolder57.position.y = Math.abs(Math.sin(t * 4.6)) * 0.012;
    }
    if (perfGlbOn57 && perfBones60 && perfBoneList61) { // патч61: World-Space Vector Aiming костей рук; ноги и таз — BindPose без деформации
      const wave61 = Math.max(0, snr - 0.55) / 0.45;
      if (!perfAim61) perfAim61 = { p0: new THREE.Vector3(), p1: new THREE.Vector3(), cur: new THREE.Vector3(), tgt: new THREE.Vector3(), tip: new THREE.Vector3(0, -0.07, 0), qW: new THREE.Quaternion(), qC: new THREE.Quaternion(), qP: new THREE.Quaternion(), qN: new THREE.Quaternion(), fwd: new THREE.Vector3(), up: new THREE.Vector3(), rgt: new THREE.Vector3() };
      if (!perfBoneQ60) { perfBoneQ60 = new THREE.Quaternion(); perfBoneE60 = new THREE.Euler(); }
      const A61 = perfAim61, B61 = perfBones60;
      for (let bi61 = 0; bi61 < perfBoneList61.length; bi61++) { const bb61 = perfBoneList61[bi61]; if (bb61.userData.restQ60) bb61.quaternion.copy(bb61.userData.restQ60); } // каждый кадр — сброс в BindPose
      const sway61 = (nm, ex, ey, ez) => { const b = B61[nm]; if (b && b.userData.restQ60) { perfBoneQ60.setFromEuler(perfBoneE60.set(ex, ey, ez)); b.quaternion.copy(b.userData.restQ60).multiply(perfBoneQ60); } };
      sway61('spine', Math.sin(t * 6.3) * 0.02, Math.sin(t * 0.8) * 0.06, 0.03 + kick * 0.04); // только лёгкое покачивание корпуса (Spine)
      const aim61 = (bone, childB, targetW, maxAng61) => { // патч62: продольная ось кости → мировая точка; maxAng61 — жёсткий лимит угла доворота (рад)
        if (!bone || !targetW) return;
        bone.updateWorldMatrix(true, true);
        bone.getWorldPosition(A61.p0);
        if (childB) childB.getWorldPosition(A61.p1); else { A61.p1.copy(A61.tip); bone.localToWorld(A61.p1); }
        A61.cur.copy(A61.p1).sub(A61.p0);
        if (A61.cur.lengthSq() < 1e-10) return;
        A61.cur.normalize();
        A61.tgt.copy(targetW).sub(A61.p0);
        if (A61.tgt.lengthSq() < 1e-10) return;
        A61.tgt.normalize();
        if (A61.cur.dot(A61.tgt) > 0.9995) return;
        A61.qW.setFromUnitVectors(A61.cur, A61.tgt);
        if (maxAng61) { const ang61 = Math.acos(Math.max(-1, Math.min(1, A61.cur.dot(A61.tgt)))); if (ang61 > maxAng61 && ang61 > 1e-4) { A61.qP.identity().slerp(A61.qW, maxAng61 / ang61); A61.qW.copy(A61.qP); } } // патч62: дуга длиннее лимита урезается slerp'ом к тождественному
        bone.getWorldQuaternion(A61.qC);
        if (bone.parent) bone.parent.getWorldQuaternion(A61.qP); else A61.qP.identity();
        A61.qN.copy(A61.qP).invert().multiply(A61.qW).multiply(A61.qC);
        bone.quaternion.copy(A61.qN).normalize();
        bone.updateWorldMatrix(true, true);
      };
      const headB61 = B61.head;
      if (headB61) {
        headB61.updateWorldMatrix(true, false);
        headB61.getWorldQuaternion(A61.qC);
        A61.fwd.set(1, 0, 0).applyQuaternion(A61.qC); // фронт модели локален +X
        A61.up.set(0, 1, 0).applyQuaternion(A61.qC);
        A61.rgt.set(0, 0, 1).applyQuaternion(A61.qC); // вправо персонажа = +Z модели
        const headPos61 = new THREE.Vector3(); headB61.getWorldPosition(headPos61);
        const mouth61 = new THREE.Vector3().copy(headPos61).addScaledVector(A61.fwd, 0.12).addScaledVector(A61.up, -0.03); // рот: чуть впереди и ниже центра головы
        const shL61 = B61.shoulderL;
        if (shL61) {
          const shPos61 = new THREE.Vector3(); shL61.getWorldPosition(shPos61);
          const elbowT61 = new THREE.Vector3().copy(shPos61).addScaledVector(A61.fwd, 0.10).addScaledVector(A61.up, -0.30).addScaledVector(A61.rgt, -0.02); // локоть: чуть вперёд и вниз от груди
          aim61(shL61, B61.forearmL, elbowT61, 1.5);
          aim61(B61.forearmL, B61.handL, mouth61, 2.2); // патч62: предплечье на рот, сгиб в локте не глубже ~135°
          aim61(B61.handL, null, mouth61, 1.2); // кисть с микрофоном — к рту
        }
        const shR61 = B61.shoulderR;
        if (shR61) {
          const shPosR61 = new THREE.Vector3(); shR61.getWorldPosition(shPosR61);
          const shTgtR61 = new THREE.Vector3().copy(shPosR61).addScaledVector(A61.fwd, 0.9).addScaledVector(A61.rgt, 0.36).addScaledVector(A61.up, -0.18); // правое плечо: вперёд + вправо в зал
          aim61(shR61, B61.forearmR, shTgtR61, 1.4);
          const elPosR61 = new THREE.Vector3(); if (B61.forearmR) B61.forearmR.getWorldPosition(elPosR61);
          const chop61 = 0.5 - kick * 0.85 + wave61 * 0.4; // патч62: кач мягче — амплитуда опускания в кик ~0.85 рад
          const dirR61 = new THREE.Vector3().addScaledVector(A61.fwd, 0.5).addScaledVector(A61.rgt, 0.20 + wave61 * 0.55).addScaledVector(A61.up, chop61).normalize();
          aim61(B61.forearmR, B61.handR, new THREE.Vector3().copy(elPosR61).addScaledVector(dirR61, 0.25), 1.9);
          aim61(B61.handR, null, new THREE.Vector3().copy(elPosR61).addScaledVector(dirR61, 0.45), 1.2); // кисть продолжает направление предплечья — «плоско» в зал
        }
      }
    }
  }
  function perfHandL58(a1, a2, a3) { // патч58: левая кисть в локальных коорд. модели — зеркало шейдерного позинга
    const pS = [-0.125, 0.27, -0.12], pE = [-0.103, 0.12, -0.167], pH = [-0.104, -0.095, -0.186];
    const rz = (v, p, a) => { const c = Math.cos(a), s = Math.sin(a), dx = v[0] - p[0], dy = v[1] - p[1]; return [p[0] + dx * c - dy * s, p[1] + dx * s + dy * c, v[2]]; };
    const ry = (v, p, a) => { const c = Math.cos(a), s = Math.sin(a), dx = v[0] - p[0], dz = v[2] - p[2]; return [p[0] + dx * c + dz * s, v[1], p[2] - dx * s + dz * c]; };
    const e1 = rz(pE, pS, a1);
    return ry(rz(rz(pH, pS, a1), e1, a2), pS, a3);
  }
  function applyPerfPoseShader58(mat58) { // патч58: позинг вершин по маскам (локально модели: X фронт, Y вверх, Z лев(-)/прав(+))
    mat58.onBeforeCompile = sh58 => {
      sh58.uniforms.uPoseArmL1 = perfPoseU58.uArmL1;
      sh58.uniforms.uPoseArmL2 = perfPoseU58.uArmL2;
      sh58.uniforms.uPoseArmL3 = perfPoseU58.uArmL3;
      sh58.uniforms.uPoseArmR1 = perfPoseU58.uArmR1;
      sh58.uniforms.uPoseArmR2 = perfPoseU58.uArmR2;
      sh58.uniforms.uPoseArmR3 = perfPoseU58.uArmR3;
      sh58.uniforms.uPoseLegPh = perfPoseU58.uLegPh;
      sh58.uniforms.uPoseLegAmp = perfPoseU58.uLegAmp;
      sh58.vertexShader = sh58.vertexShader
        .replace('#include <common>', `#include <common>
uniform float uPoseArmL1, uPoseArmL2, uPoseArmL3, uPoseArmR1, uPoseArmR2, uPoseArmR3, uPoseLegPh, uPoseLegAmp;
vec3 rotZ58(vec3 v, vec3 piv, float a){ float c = cos(a); float s = sin(a); vec3 r = v - piv; return piv + vec3(r.x*c - r.y*s, r.x*s + r.y*c, r.z); }
vec3 rotX58(vec3 v, vec3 piv, float a){ float c = cos(a); float s = sin(a); vec3 r = v - piv; return piv + vec3(r.x, r.y*c - r.z*s, r.y*s + r.z*c); }
vec3 rotY58(vec3 v, vec3 piv, float a){ float c = cos(a); float s = sin(a); vec3 r = v - piv; return piv + vec3(r.x*c + r.z*s, r.y, -r.x*s + r.z*c); }`)
        .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
float poseSide58 = position.z < 0.0 ? -1.0 : 1.0;
float poseArmW58 = smoothstep(0.055, 0.125, abs(position.z)) * (1.0 - smoothstep(0.255, 0.315, position.y)) * smoothstep(-0.185, -0.085, position.y);
float poseArm1_58 = (poseSide58 < 0.0 ? uPoseArmL1 : uPoseArmR1) * poseArmW58;
float poseArm2_58 = (poseSide58 < 0.0 ? uPoseArmL2 : uPoseArmR2) * poseArmW58 * (1.0 - smoothstep(0.11, 0.17, position.y));
float poseArm3_58 = (poseSide58 < 0.0 ? uPoseArmL3 : uPoseArmR3) * poseArmW58;
float poseLegW58 = (1.0 - smoothstep(-0.06, -0.005, position.y)) * (1.0 - smoothstep(0.10, 0.16, position.y));
float poseLegSide58 = smoothstep(-0.045, 0.045, position.z);
float poseLegA58 = mix(sin(uPoseLegPh), -sin(uPoseLegPh), poseLegSide58) * uPoseLegAmp * poseLegW58;
objectNormal = rotZ58(objectNormal, vec3(0.0), poseArm1_58 + poseArm2_58 + poseLegA58);
objectNormal = rotX58(objectNormal, vec3(0.0), poseSide58 > 0.0 ? poseArm3_58 : 0.0);
objectNormal = rotY58(objectNormal, vec3(0.0), poseSide58 < 0.0 ? poseArm3_58 : 0.0);
objectNormal = normalize(objectNormal);`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
{
  float pivSx58 = poseSide58 < 0.0 ? -0.125 : -0.085;
  vec3 pivS58 = vec3(pivSx58, 0.27, poseSide58 * 0.125);
  transformed = rotZ58(transformed, pivS58, poseArm1_58);
  vec3 pivE58 = rotZ58(vec3(poseSide58 < 0.0 ? -0.103 : 0.003, 0.118, poseSide58 * 0.175), pivS58, poseArm1_58);
  transformed = rotZ58(transformed, pivE58, poseArm2_58);
  transformed = rotX58(transformed, pivS58, poseSide58 > 0.0 ? poseArm3_58 : 0.0);
  transformed = rotY58(transformed, pivS58, poseSide58 < 0.0 ? poseArm3_58 : 0.0);
  transformed = rotZ58(transformed, vec3(0.005, -0.03, poseSide58 * 0.06), poseLegA58);
}`);
    };
    mat58.customProgramCacheKey = () => 'perfpose58';
  }
  function makeVolumetricMat58(color58, opacity58) { // патч58: Fresnel + осевой + near-camera fade (конусы больше не заливают экран)
    return new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(color58) }, uOpacity: { value: opacity58 } },
      vertexShader: 'varying vec3 vN58; varying vec3 vW58; varying vec2 vUv58; void main(){ vUv58 = uv; vec4 wp58 = modelMatrix * vec4(position, 1.0); vW58 = wp58.xyz; vN58 = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * wp58; }',
      fragmentShader: 'uniform vec3 uColor; uniform float uOpacity; varying vec3 vN58; varying vec3 vW58; varying vec2 vUv58; void main(){ vec3 V58 = normalize(cameraPosition - vW58); float fres58 = pow(abs(dot(normalize(vN58), V58)), 2.5); float axial58 = smoothstep(0.0, 0.25, vUv58.y) * (1.0 - smoothstep(0.75, 1.0, vUv58.y) * 0.7); float near58 = smoothstep(0.8, 4.0, length(cameraPosition - vW58)); gl_FragColor = vec4(uColor, uOpacity * fres58 * axial58 * near58); \n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}',
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    });
  }
  function loadPerformerGLB57() { // патч57: модель владельца (Tripo, статик-меш без костей) — поверх процедурной фигуры
    try {
      return; // патч65: GLB-исполнитель ОТКЛЮЧЁН по требованию владельца («верни того, который был без 3D») — работает процедурный артист патча50
      if (!performerGrp || !THREE) return;
      perfGlbHolder57 = new THREE.Group();
      performerGrp.add(perfGlbHolder57);
      const loaderUrl57 = new URL('vendor/GLTFLoader.js', scriptUrl).href;
      import(loaderUrl57).then(mod57 => {
        try {
          const loader57 = new mod57.GLTFLoader();
          loader57.load('/media/performer-3d/figure_tripo_skin_lite.glb', gltf57 => {
            try {
              const model57 = gltf57.scene;
              model57.scale.set(1.8, 1.8, 1.8); // Tripo нормализует модель в высоту ровно 1.0 (Y -0.5..0.5)
              model57.position.y = 0.9;
              model57.rotation.y = 0; // патч59: ИСПРАВЛЕНИЕ двойного -90° патча58 (группа уже даёт π/2 в зал; суммарно π/2 — фронт +X → зал)
              perfModel57 = model57;
              perfBones60 = {}; perfBoneList61 = []; // патч61: кости + restQuat + список; чистка весов и материал от «сыпи»
              model57.traverse(o57 => {
                if (o57.isBone && o57.name) { o57.userData.restQ60 = o57.quaternion.clone(); perfBones60[o57.name] = o57; perfBoneList61.push(o57); }
                if (o57.isSkinnedMesh) { try { // патч61 шаг 1: prune мелких весов <0.05 → renormalize → normalizeSkinWeights → хвосты весов файлом не трогаем (патч64: IBM из GLB)
                  const sw61 = o57.geometry && o57.geometry.attributes && o57.geometry.attributes.skinWeight;
                  if (sw61) { const arr61 = sw61.array; for (let wi61 = 0; wi61 < arr61.length; wi61++) { if (arr61[wi61] < 0.05) arr61[wi61] = 0; } for (let wi61 = 0; wi61 < arr61.length; wi61 += 4) { let sm61 = arr61[wi61] + arr61[wi61 + 1] + arr61[wi61 + 2] + arr61[wi61 + 3]; if (sm61 <= 0) { arr61[wi61] = 1; sm61 = 1; } arr61[wi61] /= sm61; arr61[wi61 + 1] /= sm61; arr61[wi61 + 2] /= sm61; arr61[wi61 + 3] /= sm61; } sw61.needsUpdate = true; }
                  o57.normalizeSkinWeights();
                  // патч64: calculateInverses() НЕ вызываем никогда — замораживает мировой трансформ рута в момент загрузки и рвёт скиннинг при повороте группы; файловые IBM из GLB верны
                } catch (e) {} }
                if (o57.isMesh) { o57.castShadow = true; const m57 = o57.material; if (m57) { m57.envMapIntensity = 0.7; m57.flatShading = false; m57.transparent = false; m57.alphaTest = 0; m57.side = THREE.FrontSide; m57.depthWrite = true; if (m57.normalScale) m57.normalScale.set(0.75, 0.75); [m57.map, m57.metalnessMap, m57.roughnessMap, m57.normalMap].forEach(t57 => { if (t57) { t57.wrapS = THREE.ClampToEdgeWrapping; t57.wrapT = THREE.ClampToEdgeWrapping; t57.needsUpdate = true; } }); m57.needsUpdate = true; } }
              });
              try { if (typeof scene !== 'undefined' && scene) scene.traverse(o61 => { if (o61.isLight && o61.castShadow && o61.shadow) { o61.shadow.normalBias = 0.03; o61.shadow.bias = -0.0005; } }); } catch (e) {} // патч61: normalBias против shadow-acne «сыпи»
              perfGlbHolder57.add(model57);
              const mic57 = new THREE.Group(); // патч58: микрофон — дочерний модели, следует за позингованной левой кистью
              const mb57 = new THREE.Mesh(new THREE.CylinderGeometry(0.0072, 0.0095, 0.095, 10), new THREE.MeshStandardMaterial({ color: 0x17181c, roughness: 0.35, metalness: 0.65 }));
              mb57.position.y = -0.04;
              const mh57 = new THREE.Mesh(new THREE.SphereGeometry(0.019, 12, 10), new THREE.MeshStandardMaterial({ color: 0x242428, roughness: 0.9 }));
              mh57.position.y = 0.025;
              mic57.add(mb57); mic57.add(mh57);
              const handB60 = perfBones60 && perfBones60.handL; // патч60: микрофон в кости левой кисти — едет за рукой сам
              if (handB60) { mic57.position.set(0.006, -0.02, 0.004); mic57.rotation.set(0, 0, Math.PI * 0.94); handB60.add(mic57); perfMic57 = mic57; } // патч61: рукоятка в пальцах, капсюль — к рту
              else model57.add(mic57);
              performerGrp.children.forEach(c57 => { if (c57 !== perfGlbHolder57) c57.visible = false; }); // процедурный — только фолбэк при ошибке загрузки
              perfGlbOn57 = true;
            } catch (e) { /* остаётся процедурный исполнитель */ }
          }, undefined, () => { /* GLB не загрузился (сеть/WebView) — процедурный без изменений */ });
        } catch (e) { /* ignore */ }
      }).catch(() => { /* GLTFLoader недоступен — процедурный */ });
    } catch (e) { /* ignore */ }
  }
  /* стадийный трек «Прогон»: при приближении к сцене нарастает, остальная музыка затухает */
  let stageAudio = null, stageProx = 0, stageDuckBase = null, stageGestured = false;
  let stageGainNode = null; // патч52: громкость сцены через WebAudio (iOS игнорирует element.volume)
  let stageDirectOnly55 = false, stageUnlocked55 = false, stageErrRetried55 = false; // патч55: WebView (IG/Telegram) — прямой звук без захвата
  let stageGalDuck = 0; // патч56: 0..1 — насколько сцена придавлена играющей песней с картины
  try { const ua55 = navigator.userAgent || ''; if (/Instagram|FBAN|FBAV|FB_IAB|Telegram|MicroMessenger|; wv\)|WebView/i.test(ua55) || !(window.AudioContext || window.webkitAudioContext)) stageDirectOnly55 = true; } catch (e) {}
  const stagePlaylist = ["Посол-Прогон.mp3", "ПосоЛосоП - Авторитет.mp3", "AMWA - Гены.mp3", "AMWAPOSOL - FULL.mp3", "AMWAPOSOL - Можно.mp3", "AMWAREMIX Плавно.mp3", "AMWAREMIX ПЛАВНО2.mp3", "ПосоЛосоП - Amwa.mp3", "ПосоЛосоП - Intro.mp3", "ПосоЛосоП - Альянс.mp3", "ПосоЛосоП - Аминь.mp3", "ПосоЛосоП - Ауф.mp3", "ПосоЛосоП - Блаж.mp3", "Посолосоп - Валюм.m4a", "ПосоЛосоП - Вещай.mp3", "ПосоЛосоП - Вчерашний.mp3", "ПосоЛосоП - Доброе утро.mp3", "ПосоЛосоП - Итак.mp3", "ПосоЛосоП - Картина мира.mp3", "ПосоЛосоП - Колесо.mp3", "ПосоЛосоП - Магдалена.mp3", "Посолосоп - Момент.m4a", "ПосоЛосоП - На встречу.mp3", "Посолосоп - На Плаву.m4a", "ПосоЛосоП - Не будет.mp3", "Посолосоп - Не Знаю.mp3", "Посолосоп - Один.mp3", "ПосоЛосоП - Оущет.mp3", "ПосоЛосоП - Помни.mp3", "ПосоЛосоП - Понятие.mp3", "ПосоЛосоП - Посол.mp3", "Посолосоп - Правда.m4a", "ПосоЛосоП - Приветствие.mp3", "ПосоЛосоП - Проектор.mp3", "Посолосоп - Свой Мир.mp3", "ПосоЛосоП - Связь.mp3", "Посолосоп - Сильнейший.mp3", "Посолосоп - Солнц.mp3", "ПосоЛосоП - Я не злой.mp3", "ПосоЛосоП - Я.mp3", "Посолосоп - Ясность.m4a", "ПосоЛосоП-Сигма 2.mp3", "ПосоЛосоП-Сигма.mp3"];
  let stageIdx = 0;
  function stageSetTrack(i) {
    stageIdx = ((i % stagePlaylist.length) + stagePlaylist.length) % stagePlaylist.length;
    try { stageAudio.src = '/media/music/' + encodeURIComponent(stagePlaylist[stageIdx]); stageAudio.load(); } catch (e) { /* ignore */ }
  }
  function ensureStageAudio() {
    if (stageAudio) return;
    try {
      stageAudio = new Audio();
      if (!stageDirectOnly55) { try { stageAudio.crossOrigin = 'anonymous'; } catch (e) { /* ignore */ } } // патч38/55: CORS нужен только WebAudio-захвату; WebView — прямой путь без crossorigin
      try { stageAudio.playsInline = true; } catch (e) { /* ignore */ } // патч55: WKWebView (Instagram/Telegram на iOS)
      try { stageAudio.setAttribute('playsinline', ''); } catch (e) { /* ignore */ }
      try { if (document.body && !stageAudio.parentNode) { stageAudio.style.display = 'none'; document.body.appendChild(stageAudio); } } catch (e) { /* ignore */ } // патч55: часть WebView играет только присоединённый к DOM элемент
      stageAudio.preload = 'auto'; stageAudio.volume = 0;
      stageSetTrack(0);
      stageAudio.addEventListener('ended', () => {
        stageSetTrack(stageIdx + 1);
        if (stageProx > 0.03 && (stageGestured || cityAudioInit)) stageTryPlay55(false); // патч55
      });
      stageAudio.addEventListener('error', () => { // патч55: файл не загрузился (CORS/сеть/WebView) — один раз пересоздаём элемент напрямую
        if (stageDirectOnly55 || stageErrRetried55) return;
        stageErrRetried55 = true; stageDirectOnly55 = true;
        try { if (stageAudio.parentNode) stageAudio.parentNode.removeChild(stageAudio); } catch (e) {}
        stageAudio = null; ensureStageAudio();
      });
    } catch (e) { stageAudio = null; }
  }
  function stageTryPlay55(inGesture) { // патч55: единый запуск сцены; в жесте — с unlock-трюком для WebView
    if (!stageAudio || !stageAudio.paused) return;
    const should55 = stageProx > 0.03 || (camera && camera.position && camera.position.z > 55);
    if (!should55 && (!inGesture || stageUnlocked55)) return;
    try {
      const pr = stageAudio.play();
      if (pr && typeof pr.then === 'function') pr.then(() => { stageUnlocked55 = true; if (!(stageProx > 0.03 || (camera && camera.position && camera.position.z > 55))) { try { stageAudio.pause(); } catch (e) {} } }, () => {});
      else stageUnlocked55 = true;
    } catch (e) { /* ignore */ }
  }
  try {
    const stageGestureUnlock54 = () => { // патч54: play() и resume() — строго внутри жеста, иначе iOS/Android режут звук
      stageGestured = true; ensureStageAudio();
      try {
        stageTryPlay55(true); // патч55: unlock-трюк в жесте
        if (beatCtx && beatCtx.state === 'suspended' && beatCtx.resume) { const pr = beatCtx.resume(); if (pr && pr.catch) pr.catch(() => {}); if (pr && pr.then) { try { pr.then(() => ensureStageCapture()); } catch (e) {} } }
      } catch (e) { /* ignore */ }
    };
    document.addEventListener('pointerdown', stageGestureUnlock54, { capture: true, passive: true }); // патч55: capture — срабатывает раньше всех, stopPropagation кнопок не страшен
    document.addEventListener('keydown', stageGestureUnlock54, { capture: true });
    document.addEventListener('wheel', stageGestureUnlock54, { capture: true, passive: true }); // патч42: скролл — тоже жест для сцены
    document.addEventListener('touchstart', stageGestureUnlock54, { capture: true, passive: true });
    document.addEventListener('touchend', stageGestureUnlock54, { capture: true, passive: true }); // патч54: iOS местами будит AudioContext только на touchend
    document.addEventListener('click', stageGestureUnlock54, { capture: true }); // патч55: WebView местами не шлёт pointer-событий
    ['pointerdown', 'keydown', 'touchstart', 'touchend', 'wheel', 'click'].forEach(ev => { try { document.addEventListener(ev, () => initBeatAnalysis(), { capture: true, passive: true }); } catch (e) {} }); // патч42+54+55: beat-контекст рождается внутри жеста (capture)
  } catch (e) { /* ignore */ }
  function updateStageAudio() {
    try {
      if (!stageAudio) { if (stageGestured || cityAudioInit) ensureStageAudio(); if (!stageAudio) return; } // патч42: сцена сама стартует при подходе к выходу
      const t = elapsed;
      let d = 999;
      if (camera && camera.position && performerGrp) d = camera.position.distanceTo(performerGrp.position);
      const target = d < 3 ? 1 : (d > 170 ? 0 : 1 - (d - 3) / 167); // патч34: от входа в толпу (z~70, d~97м) громкость ~0,36 — трек слышно, полная у подиума
      const dtS = Math.min(0.05, Math.max(0, t - (updateStageAudio._l === undefined ? t : updateStageAudio._l)));
      updateStageAudio._l = t;
      stageProx += (target - stageProx) * Math.min(1, dtS * 2.2 + 0.001);
      if (stageProx < 0.002) stageProx = 0;
      let galPlaying56 = false; // патч56: играет ли песня с картины (пещера — GalPlayer, город — RR.Player)
      try { galPlaying56 = !!(((window.GalPlayer && GalPlayer.status === 'playing' && GalPlayer.audio && !GalPlayer.audio.paused)) || (window.RR && RR.Player && RR.Player.audio && !RR.Player.audio.paused)); } catch (e) {}
      stageGalDuck += ((galPlaying56 ? 1 : 0) - stageGalDuck) * Math.min(1, dtS * 3.0 + 0.001); // патч56: плавное затухание/возврат ~0.3 с
      const stageVol54 = Math.pow(stageProx, 0.9) * 0.95 * (1 - stageGalDuck * 0.88); // патч54+56: дистанция × дак картиной
      const graphLive54 = beatStageHooked && stageGainNode && beatCtx && beatCtx.state === 'running' && !stageDirectOnly55; // патч54+55: фейд через gain — только живой граф и не WebView
      if (graphLive54) { try { stageGainNode.gain.setTargetAtTime(stageVol54, beatCtx.currentTime, 0.09); stageAudio.volume = 1; } catch (e) {} }
      else stageAudio.volume = stageVol54; // патч54: граф не захвачен/контекст спит — элемент играет напрямую и слышен
      if ((stageGestured || cityAudioInit) && stageAudio.paused) stageTryPlay55(false); // патч42+55: автоплей у выхода после gesture-разблокировки
      if (stageProx <= 0.001 && !stageAudio.paused) stageAudio.pause();
      const duckTargets = [];
      if (window.GalPlayer && GalPlayer.audio) duckTargets.push(GalPlayer.audio);
      if (window.RR && RR.Player && RR.Player.audio && RR.Player.audio !== (window.GalPlayer && GalPlayer.audio)) duckTargets.push(RR.Player.audio);
      if (stageProx > 0.01) {
        if (!stageDuckBase) { stageDuckBase = new Map(); duckTargets.forEach(a => stageDuckBase.set(a, a.volume)); }
        duckTargets.forEach(a => { const b = stageDuckBase.has(a) ? stageDuckBase.get(a) : 1; a.volume = b * (1 - stageProx * 0.88 * (1 - stageGalDuck)); }); // патч56: играет картина — сцена уступает, её не даким
      } else if (stageDuckBase) {
        stageDuckBase.forEach((v, a) => { try { a.volume = v; } catch (e) {} });
        stageDuckBase = null;
      }
    } catch (e) { /* стадийный звук не должен ломать сцену */ }
  }
function updateCrowd() {
    updateStageAudio();
    updatePerformer();
    const t = elapsed;
    const amp = 0.55 + audioLevelSm * 1.9;
    // патч32: частицы — в шейдере; оболочки, свет под ногами и плакаты — CPU-матрицы из тех же формул ходьбы
    if (soulMat && soulMat.uniforms) {
      soulMat.uniforms.uTime.value = t;
      soulMat.uniforms.uAudio.value = audioLevelSm;
      if (soulMat.uniforms.uKick) { soulMat.uniforms.uKick.value = beatBass; soulMat.uniforms.uSnare.value = beatSnare; soulMat.uniforms.uBeatPhase.value = beatPhase; } // патч40
      if (camera && camera.position && soulMat.uniforms.uCamPos.value && soulMat.uniforms.uCamPos.value.copy) soulMat.uniforms.uCamPos.value.copy(camera.position);
      if (renderer && camera && THREE.MathUtils) {
        const dbhS = renderer.domElement.height || window.innerHeight;
        soulMat.uniforms.uScale.value = dbhS / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5)));
      }
    }
    { // патч49: факелы — единый конверт 15-секундного цикла для толпы, сопел, земли и ковра (без PointLight)
      try {
        const fct = ((t % 15) + 15) % 15;
        const sstep49 = (a, b, x) => { const u = Math.min(1, Math.max(0, (x - a) / (b - a))); return u * u * (3 - 2 * u); };
        const fEnv = Math.max(sstep49(0, 0.15, fct) * (1 - sstep49(1.3, 1.8, fct)), sstep49(7.0, 7.05, fct) * (1 - sstep49(7.2, 7.25, fct)), sstep49(7.6, 7.65, fct) * (1 - sstep49(7.8, 7.85, fct)), sstep49(8.2, 8.25, fct) * (1 - sstep49(8.4, 8.45, fct)));
        const fBeat86 = ((beatSrcName === 'stage' || beatSrcName === 'gal') ? Math.min(1, beatBass * 1.25 + beatSnare * 0.4) : 0); // патч86: пламя и подсвет тоже под бит/хуки
        const fEnvB = Math.min(1, fEnv * (0.85 + 0.35 * fBeat86));
        if (shellMat && shellMat.uniforms && shellMat.uniforms.uFlame) shellMat.uniforms.uFlame.value = fEnvB; // патч86: uFlameIntensity толпы в бит
        flameEnvGlobal = fEnvB; // патч50+86: конверт факелов для контровоя артиста, в бит
        if (flamePtsMat) {
          flamePtsMat.uniforms.uTime.value = t;
          flamePtsMat.uniforms.uKick.value = beatBass;
          flamePtsMat.uniforms.uSnare.value = beatSnare; // патч86: снейр/хуки для пламени
          flamePtsMat.uniforms.uRealBeat.value = (beatSrcName === 'stage' || beatSrcName === 'gal') ? 1 : 0; // кик-вспышки только от реального звука, не от fallback-бита
          if (camera && camera.position && flamePtsMat.uniforms.uCamPos.value && flamePtsMat.uniforms.uCamPos.value.copy) flamePtsMat.uniforms.uCamPos.value.copy(camera.position);
          if (camera && renderer && THREE.MathUtils && THREE.MathUtils.degToRad) { const dbhF = renderer.domElement.height || window.innerHeight; flamePtsMat.uniforms.uScale.value = dbhF / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5))); }
        }
        if (smokePtsMat) { // патч86: юниформы дымовых струй CO2
          smokePtsMat.uniforms.uTime.value = t;
          smokePtsMat.uniforms.uKick.value = beatBass;
          smokePtsMat.uniforms.uSnare.value = beatSnare;
          smokePtsMat.uniforms.uRealBeat.value = (beatSrcName === 'stage' || beatSrcName === 'gal') ? 1 : 0;
          if (camera && camera.position && smokePtsMat.uniforms.uCamPos.value && smokePtsMat.uniforms.uCamPos.value.copy) smokePtsMat.uniforms.uCamPos.value.copy(camera.position);
          if (camera && renderer && THREE.MathUtils && THREE.MathUtils.degToRad) { const dbhS86 = renderer.domElement.height || window.innerHeight; smokePtsMat.uniforms.uScale.value = dbhS86 / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5))); }
        }
        if (flameNozzleMat) flameNozzleMat.emissiveIntensity = 0.30 + fEnvB * 2.2 + Math.sin(t * 13.0) * 0.06; // тлеющий пилот в простое + вспышка сопла
        if (flameGlowMat) flameGlowMat.opacity = 0.10 + fEnvB * 0.42; // огненные блики на мокром асфальте у сопел
        if (runnerMatRef) runnerMatRef.emissiveIntensity = fEnvB * 0.09; // патч50+86: факелы на сцене — ковёр подсвечен у её кромки, в бит
        if (movingHeads91) movingHeads91.forEach((h91, i91) => { h91.rotation.y = Math.sin(t * 0.35 + i91 * 1.7) * 0.85; h91.rotation.x = -2.0 + Math.sin(t * 0.5 + i91 * 2.3) * 0.28; }); // патч91: moving-heads пан/тилт к собору; пульс конусов — clubLights по uKick/uSnare
        if (ledScreenMat91) { ledScreenMat91.uniforms.uTime.value = t; ledScreenMat91.uniforms.uKick.value = beatBass; ledScreenMat91.uniforms.uMid.value = beatMid; ledScreenMat91.uniforms.uSnare.value = beatSnare; } // патч91: LED-экран в бит
        if (flagMat93) { flagMat93.uniforms.uTime.value = t; flagMat93.uniforms.uKick.value = groove.kick; flagMat93.uniforms.uMid.value = beatMid; flagMat93.uniforms.uSnare.value = groove.clap; flagMat93.uniforms.uFlame.value = flameEnvGlobal; } // патч93: флаги в бит
      } catch (e) { /* факелы не критичны */ }
    }
    if (crowdMistTexs && crowdMistTexs.length) { for (let i = 0; i < crowdMistTexs.length; i++) { const mt = crowdMistTexs[i]; if (mt && mt.offset) mt.offset.x = ((t * 0.008 * (i % 2 ? 1 : -1)) % 1 + 1) % 1; } } // патч35: медленный дрейф тумана
    if (shellMat && shellMat.uniforms) {
      shellMat.uniforms.uTime.value = t;
      if (shellMat.uniforms.uAudio) shellMat.uniforms.uAudio.value = audioLevelSm; // патч36: лица светятся в такт
      if (shellMat.uniforms.uKick) { shellMat.uniforms.uKick.value = beatBass; shellMat.uniforms.uSnare.value = beatSnare; shellMat.uniforms.uBeatCounter.value = beatCounter; shellMat.uniforms.uBeatPhase.value = beatPhase; } // патч40
      if (camera && camera.position && shellMat.uniforms.uCamPos.value && shellMat.uniforms.uCamPos.value.copy) shellMat.uniforms.uCamPos.value.copy(camera.position);
    }
    poseAudience(t);
    if (performerGrp) {
      performerGrp.position.y = 1.1 + Math.abs(Math.sin(t * 1.35)) * 0.012 * (0.5 + audioLevelSm);
      performerGrp.rotation.z = Math.sin(t * 1.35) * 0.025 * (0.4 + audioLevelSm * 1.4);
      if (performerHead && camera && camera.position && performerGrp) {
        performerHead.rotation.x = Math.sin(t * 2.1) * 0.06 * (0.3 + audioLevelSm * 1.6);
        const wantYawP = Math.atan2(camera.position.x - performerGrp.position.x, camera.position.z - performerGrp.position.z);
        let dYawP = wantYawP - Math.PI;
        while (dYawP > Math.PI) dYawP -= Math.PI * 2;
        while (dYawP < -Math.PI) dYawP += Math.PI * 2;
        const targetYawP = clamp(dYawP, -0.55, 0.55);
        performerHead.rotation.y = (performerHead.userData.hy || 0) + (targetYawP - (performerHead.userData.hy || 0)) * 0.08;
        performerHead.userData.hy = performerHead.rotation.y;
      }
    }
  }
    /* плановое отражение воды набережной: зеркальная камера + oblique clipping + проективная текстура */
  function setupPlanarReflection() {
    try {
      reflRT = new THREE.WebGLRenderTarget(1024, 1024); // v7.20 MAX++: плановое отражение 1024 (было 512)
      reflCam = new THREE.PerspectiveCamera(55, 1, 0.1, 280);
      reflTexMat = new THREE.Matrix4();
      if (waterMat && reflRT && reflRT.texture) waterMat.uniforms.uTex.value = reflRT.texture;
    } catch (e) { reflRT = null; reflCam = null; }
  }
  function updatePlanarReflection() {
    if (!reflRT || !reflCam || !waterMat || !waterMesh || !camera || !renderer) return;
    if (qualityState.dynRefl === false) { if (waterMat.uniforms.uUseRefl) waterMat.uniforms.uUseRefl.value = 0; return; } // v7.8
    try {
      const nearWater = camera.position.z > 116 && camera.position.z < 174 && Math.abs(camera.position.y) < 9;
      if (effectiveQuality === 'mobile' || !nearWater || cityFactor(camera.position.z) < 0.15) {
        waterMat.uniforms.uUseRefl.value = 0;
        return;
      }
      const S = updatePlanarReflection._s || (updatePlanarReflection._s = {
        eye: new THREE.Vector3(), tgt: new THREE.Vector3(), up: new THREE.Vector3(),
        fwd: new THREE.Vector3(), clip: new THREE.Vector4(), bias: null, biasOk: null,
      });
      if (!S.bias) {
        S.bias = new THREE.Matrix4();
        S.biasOk = !!(S.bias.set && S.bias.elements);
        if (S.biasOk) S.bias.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
      }
      if (!S.biasOk) { waterMat.uniforms.uUseRefl.value = 0; return; }
      const reflY = -0.85;
      S.eye.copy(camera.position);
      S.eye.y = 2 * reflY - S.eye.y;
      camera.getWorldDirection(S.fwd);
      S.tgt.copy(camera.position).addScaledVector(S.fwd, 10);
      S.tgt.y = 2 * reflY - S.tgt.y;
      S.up.set(0, 1, 0).applyQuaternion(camera.quaternion);
      S.up.y = -S.up.y;
      reflCam.position.copy(S.eye);
      reflCam.up.copy(S.up);
      reflCam.lookAt(S.tgt);
      reflCam.updateMatrixWorld();
      reflCam.updateProjectionMatrix();
      const pm = reflCam.projectionMatrix;
      if (pm && pm.elements && reflCam.matrixWorldInverse) {
        const clip = S.clip;
        clip.set(0, 1, 0, -reflY);
        clip.applyMatrix4(reflCam.matrixWorldInverse);
        const e = pm.elements;
        const qx = (Math.sign(clip.x) + e[8]) / e[0];
        const qy = (Math.sign(clip.y) + e[9]) / e[5];
        const qz = -1.0;
        const qw = (1.0 + e[10]) / e[14];
        const denom = clip.x * qx + clip.y * qy + clip.z * qz + clip.w * qw;
        if (Math.abs(denom) > 1e-6) {
          clip.multiplyScalar(2.0 / denom);
          e[2] = clip.x;
          e[6] = clip.y;
          e[10] = clip.z + 1.0 - 0.003;
          e[14] = clip.w;
        }
      }
      if (reflTexMat && reflCam.matrixWorldInverse) {
        reflTexMat.copy(S.bias).multiply(reflCam.projectionMatrix).multiply(reflCam.matrixWorldInverse);
        waterMat.uniforms.uTexMatrix.value.copy(reflTexMat);
      }
      waterMesh.visible = false;
      renderer.shadowMap.autoUpdate = false;
      renderer.setRenderTarget(reflRT);
      renderer.render(scene, reflCam);
      renderer.shadowMap.autoUpdate = true;
      renderer.setRenderTarget(null);
      waterMesh.visible = true;
      waterMat.uniforms.uUseRefl.value = 1;
    } catch (e) {
      try { if (waterMesh) waterMesh.visible = true; renderer.shadowMap.autoUpdate = true; renderer.setRenderTarget(null); } catch (e2) { /* ignore */ }
      if (waterMat && waterMat.uniforms && waterMat.uniforms.uUseRefl) waterMat.uniforms.uUseRefl.value = 0;
    }
  }
  /* экранная скорость камеры для motion blur в посте (камера/управление не меняются) */
  function updateMotionBlurUniform() {
    if (!postPass || !postMat || !postMat.uniforms.uVel || !camera || !camera.position) return;
    try {
      const S = updateMotionBlurUniform._s || (updateMotionBlurUniform._s = {
        pos: null, fwd: null, tmp: new THREE.Vector3(), vel: new THREE.Vector2(0, 0),
      });
      if (!S.pos || !S.fwd) {
        S.pos = camera.position.clone();
        S.fwd = new THREE.Vector3();
        camera.getWorldDirection(S.fwd);
        return;
      }
      const right = _v3.set(1, 0, 0).applyQuaternion(camera.quaternion);
      const up = _v2.set(0, 1, 0).applyQuaternion(camera.quaternion);
      _v1.copy(camera.position).sub(S.pos);
      const lx = _v1.dot(right), ly = _v1.dot(up);
      camera.getWorldDirection(_v1);
      let yawD = 0, pitchD = 0;
      if (S.tmp && S.tmp.cross) {
        S.tmp.copy(S.fwd).cross(_v1);
        yawD = Math.asin(clamp(S.tmp.dot(up), -1, 1));
        pitchD = Math.asin(clamp(_v1.dot(up) - S.fwd.dot(up), -1, 1));
      }
      const txv = clamp(-lx * 0.055 - yawD * 0.05, -0.014, 0.014);
      const tyv = clamp(-ly * 0.055 - pitchD * 0.05, -0.014, 0.014);
      S.vel.x += (txv - S.vel.x) * 0.4;
      S.vel.y += (tyv - S.vel.y) * 0.4;
      const uvv = postMat.uniforms.uVel.value;
      if (uvv && uvv.set) { if (mobileLite) uvv.set(0, 0); else uvv.set(S.vel.x, S.vel.y); } // патч52: без motion-blur сэмплов на мобильных
      S.pos.copy(camera.position);
      S.fwd.copy(_v1);
    } catch (e) { /* ignore */ }
  }
  function buildCity(maxAniso) {
    cityGroup = new THREE.Group();
    scene.add(cityGroup);
    buildSkyDome();
    const isMob = window.innerWidth < 760 || (navigator.userAgent && /Mobi|Android/i.test(navigator.userAgent));
    const FRONT = 9.2;
    const winList = [], trimList = [];
    /* настоящие CC0 PBR-наборы Poly Haven (media/city): albedo sRGB, normal/roughness linear */
    const pbrSet = (base) => ({
      map: cityTex(base + '_color.jpg', true, maxAniso),
      normalMap: cityTex(base + '_normal.jpg', false, maxAniso),
      roughnessMap: cityTex(base + '_roughness.jpg', false, maxAniso),
    });
    const plasterMapsC = pbrSet('plaster');
    const brickMapsC = pbrSet('brick');
    const stoneMapsC = pbrSet('stone');
    const asphaltMapsC = pbrSet('asphalt');
    const facadeMat = (brick, tint) => new THREE.MeshStandardMaterial(Object.assign({}, brick ? brickMapsC : plasterMapsC, {
      color: tint, roughness: 0.92, metalness: 0.0, envMapIntensity: 0.65,
      aoMap: cityNoiseTexture(), aoMapIntensity: 0.45, bumpMap: cityNoiseTexture(), bumpScale: 0.25,
    }));
    const stoneDarkMat = new THREE.MeshStandardMaterial(Object.assign({}, stoneMapsC, {
      color: 0x181b24, roughness: 1.0, metalness: 0.0, envMapIntensity: 0.10,
      aoMap: cityNoiseTexture(), aoMapIntensity: 0.5, bumpMap: cityNoiseTexture(), bumpScale: 0.3,
    }));
    /* мокрый асфальт улицы настоящей PBR-текстурой поверх оболочки (z 80→166, тайл 3 м) */
    {
      const rpos2 = [], ruv2 = [], ridx2 = [];
      let row2 = 0;
      for (let rz2 = 80; rz2 <= 166; rz2 += 2) {
        const s2 = sectionAt(rz2);
        const emb2 = sstep(132, 138, rz2) * (1 - sstep(148, 154, rz2));
        const rExt = lerp(s2.hw - 0.25, 9.05, emb2);
        const lExt = s2.hw - 0.25;
        rpos2.push(s2.cx - lExt, 0.045, rz2, s2.cx + rExt, 0.045, rz2);
        ruv2.push(0, rz2 / 3.0, (lExt + rExt) / 3.0, rz2 / 3.0);
        if (row2 > 0) { const a2 = (row2 - 1) * 2; ridx2.push(a2, a2 + 2, a2 + 1, a2 + 1, a2 + 2, a2 + 3); }
        row2++;
      }
      const rgeo2 = new THREE.BufferGeometry();
      rgeo2.setAttribute('position', new THREE.Float32BufferAttribute(rpos2, 3));
      rgeo2.setAttribute('uv', new THREE.Float32BufferAttribute(ruv2, 2));
      rgeo2.setIndex(ridx2);
      rgeo2.computeVertexNormals();
      const roadMesh = new THREE.Mesh(rgeo2, new THREE.MeshStandardMaterial(Object.assign({}, asphaltMapsC, {
        map: cityTex('asphalt_color_clean.jpg', true, maxAniso),
        color: 0x3c3d42, roughness: 0.62, metalness: 0.0, envMapIntensity: 0.8, side: THREE.DoubleSide,
        normalScale: new THREE.Vector2(1.5, 1.5),
        polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
      })));
      roadMesh.receiveShadow = true;
      roadMesh.visible = false; cityGroup.add(roadMesh); // v7.13: полоса тёмного асфальта читалась как дырка в полу
    }
    function addBuilding(side, z0, z1, hgt, brick, tint, front) {
      return; // v7.12: дома убраны по заказу владельца
      const FR = front || FRONT;
      const len = z1 - z0, zm = (z0 + z1) / 2;
      const secM = sectionAt(zm);
      const depth = 6 + srand() * 3;
      const bgeo = new THREE.BoxGeometry(depth, hgt, len);
      scaleBoxUV(bgeo, depth, hgt, len, brick ? 2.3 : 3.0);
      const mesh = new THREE.Mesh(bgeo, facadeMat(brick, tint));
      mesh.position.set(secM.cx + side * (FR + depth / 2), hgt / 2, zm);
      mesh.castShadow = true; mesh.receiveShadow = true;
      cityGroup.add(mesh);
      const fx = secM.cx + side * FR;
      const ry = side < 0 ? Math.PI / 2 : -Math.PI / 2;
      for (let fy = 2.3; fy < hgt - 1.5; fy += 3.05) {
        for (let wz = z0 + 1.5; wz < z1 - 1.2; wz += 1.95) {
          if (srand() < 0.10) continue;
          const lit = srand() < 0.24 ? 1 : (srand() < 0.12 ? 2 : 0);
          winList.push({ x: fx - side * 0.05, y: fy, z: wz + (srand() - 0.5) * 0.06, ry: ry, lit: lit, sy: srand() < 0.2 ? 1.3 : 1 });
          trimList.push({ x: fx - side * 0.10, y: fy - 0.82, z: wz, sx: 0.22, sy: 0.09, sz: 1.2, c: 0x6e675c });
          trimList.push({ x: fx - side * 0.08, y: fy, z: wz - 0.56, sx: 0.14, sy: 1.62, sz: 0.14, c: 0x9a927f });
          trimList.push({ x: fx - side * 0.08, y: fy, z: wz + 0.56, sx: 0.14, sy: 1.62, sz: 0.14, c: 0x9a927f });
          trimList.push({ x: fx - side * 0.09, y: fy + 0.86, z: wz, sx: 0.18, sy: 0.14, sz: 1.3, c: 0xa39a86 });
          if (fy > 2.6 && srand() < 0.15) {
            trimList.push({ x: fx - side * 0.62, y: fy - 0.86, z: wz, sx: 1.25, sy: 0.1, sz: 1.5, c: 0x55504a });
            trimList.push({ x: fx - side * 1.18, y: fy + 0.08, z: wz, sx: 0.05, sy: 0.05, sz: 1.5, c: 0x22252a });
            [-0.62, 0, 0.62].forEach(dzB => {
              trimList.push({ x: fx - side * 1.18, y: fy - 0.42, z: wz + dzB, sx: 0.045, sy: 0.95, sz: 0.045, c: 0x22252a });
            });
          }
        }
        trimList.push({ x: fx - side * 0.09, y: fy - 1.45, z: zm, sx: 0.18, sy: 0.13, sz: len, c: 0x75705f });
      }
      for (let wz2 = z0 + 2.48; wz2 < z1 - 1; wz2 += 3.9) {
        trimList.push({ x: fx - side * 0.07, y: hgt / 2, z: wz2, sx: 0.16, sy: hgt, sz: 0.5, c: 0x8a8272 });
      }
      const doorZ = z0 + 2.48 + Math.floor(Math.max(0, (len - 5) / 3.9)) * 1.95;
      trimList.push({ x: fx - side * 0.06, y: 1.15, z: doorZ, sx: 0.12, sy: 2.3, sz: 1.3, c: 0x1d1f24 });
      trimList.push({ x: fx - side * 0.55, y: 2.45, z: doorZ, sx: 1.15, sy: 0.12, sz: 1.8, c: 0x4c463c });
      trimList.push({ x: fx - side * 0.35, y: 0.09, z: doorZ, sx: 0.75, sy: 0.18, sz: 1.6, c: 0x55504a });
      trimList.push({ x: fx - side * 0.13, y: hgt - 0.18, z: zm, sx: 0.5, sy: 0.36, sz: len + 0.25, c: 0x7e7768 });
      trimList.push({ x: fx - side * 0.11, y: 0.55, z: zm, sx: 0.24, sy: 1.1, sz: len, c: 0x35322e });
      trimList.push({ x: secM.cx + side * (FR + depth / 2), y: hgt + 0.12, z: zm, sx: depth + 0.2, sy: 0.24, sz: len + 0.2, c: 0x1e2126 });
      const chim = 1 + Math.floor(srand() * 3);
      for (let i = 0; i < chim; i++) {
        trimList.push({ x: secM.cx + side * (FR + depth * (0.35 + srand() * 0.4)), y: hgt + 0.75, z: z0 + 1.5 + srand() * (len - 3), sx: 0.7, sy: 1.1, sz: 0.7, c: 0x4a3f38 });
      }
      // водосточная труба на углу
      trimList.push({ x: fx - side * 0.18, y: hgt / 2, z: z1 - 0.4, sx: 0.14, sy: hgt, sz: 0.14, c: 0x2c2f33 });
      return mesh;
    }
    // левая сторона: выход из пещеры → доходные дома → арка во двор → промкорпус → площадь
    addBuilding(-1, 80, 90, 13, false, 0xb9a98c);
    addBuilding(-1, 90, 102, 16, false, 0xb3a58c);
    addBuilding(-1, 102, 106.5, 15, false, 0xa99c86);
    addBuilding(-1, 110.5, 118, 17, false, 0xb8ab90);
    addBuilding(-1, 118, 124, 18, false, 0xa3947c);
    addBuilding(-1, 124, 130, 16, false, 0xada084);
    addBuilding(-1, 130, 140, 11, false, 0xb5a488);
    addBuilding(-1, 140, 150, 15, false, 0xaeb09a, 11.2);
    addBuilding(-1, 150, 158, 18, false, 0xc0b096);
    // правая сторона
    addBuilding(1, 80, 92, 14, false, 0xbaa98d);
    addBuilding(1, 92, 104, 16, false, 0xb5a78d);
    addBuilding(1, 104, 116, 15, false, 0xac9c84);
    addBuilding(1, 116, 124, 12, true, 0x8d7a68);
    addBuilding(1, 124, 134, 17, false, 0xb1a186);
    addBuilding(1, 152, 158, 16, false, 0xa99a80);
    /* двор-колодец с аркой (левая сторона, z≈108.5) */
    (function courtyard() {
      const zc = 108.5, sec = sectionAt(zc), fx = sec.cx - FRONT;
      const stone = new THREE.MeshStandardMaterial({ color: 0x8a8071, roughness: 0.92, metalness: 0.0, envMapIntensity: 0.3 });
      const arch = new THREE.Mesh(new THREE.TorusGeometry(1.8, 0.32, 8, 18, Math.PI), stone);
      arch.position.set(fx, 3.55, zc);
      arch.rotation.y = Math.PI / 2;
      arch.scale.set(1, 1.25, 1);
      arch.castShadow = true; arch.receiveShadow = true;
      cityGroup.add(arch);
      trimList.push({ x: fx, y: 1.8, z: zc - 1.9, sx: 0.7, sy: 3.6, sz: 0.7, c: 0x847a69 });
      trimList.push({ x: fx, y: 1.8, z: zc + 1.9, sx: 0.7, sy: 3.6, sz: 0.7, c: 0x847a69 });
      trimList.push({ x: fx, y: 7.3, z: zc, sx: 0.5, sy: 3.0, sz: 4.6, c: 0x7d7465 });
      const recessMat = facadeMat(false, 0x6f675c);
      const back = new THREE.Mesh(new THREE.BoxGeometry(0.4, 11, 4.8), recessMat);
      back.position.set(fx - 4.8, 5.5, zc); back.receiveShadow = true;
      cityGroup.add(back);
      [-1, 1].forEach(s2 => {
        const wall = new THREE.Mesh(new THREE.BoxGeometry(4.8, 11, 0.35), recessMat);
        wall.position.set(fx - 2.4, 5.5, zc + s2 * 2.2);
        wall.receiveShadow = true;
        cityGroup.add(wall);
      });
      trimList.push({ x: fx - 2.4, y: 0.03, z: zc, sx: 4.8, sy: 0.06, sz: 4.4, c: 0x2e2c28 });
      [107.7, 109.3].forEach(wz => {
        [2.6, 5.6, 8.6].forEach((fy, fi) => {
          winList.push({ x: fx - 4.55, y: fy, z: wz, ry: Math.PI / 2, lit: fi === 1 && wz < 108.5 ? 1 : 0, sy: 1 });
        });
      });
      for (let i = 0; i < 6; i++) {
        trimList.push({ x: fx - 0.15, y: 1.7, z: zc - 1.6 + i * 0.22, sx: 0.05, sy: 3.4, sz: 0.05, c: 0x1e2124 });
      }
      trimList.push({ x: fx - 0.15, y: 3.1, z: zc - 1.1, sx: 0.06, sy: 0.08, sz: 1.2, c: 0x1e2124 });
    })();
    /* пожарная лестница (правая сторона, промышленный корпус z 116–124) */
    (function fireEscape() {
      const sec = sectionAt(120), fx = sec.cx + FRONT;
      const yLev = [3.0, 5.9, 8.8, 11.7];
      yLev.forEach((yy, i) => {
        const zz = 117.6 + i * 1.65;
        trimList.push({ x: fx - 0.55, y: yy, z: zz, sx: 0.9, sy: 0.07, sz: 2.3, c: 0x24272b });
        trimList.push({ x: fx - 0.95, y: yy + 0.95, z: zz, sx: 0.06, sy: 0.06, sz: 2.3, c: 0x24272b });
        if (i < yLev.length - 1) {
          trimList.push({ x: fx - 0.55, y: yy + 1.45, z: zz + 0.85, sx: 0.07, sy: 3.3, sz: 0.07, rx: 0.62, c: 0x2a2d31 });
        }
      });
      trimList.push({ x: fx - 0.3, y: 6.4, z: 123.4, sx: 0.06, sy: 12.4, sz: 0.06, c: 0x22252a });
      trimList.push({ x: fx - 0.3, y: 6.4, z: 122.9, sx: 0.06, sy: 12.4, sz: 0.06, c: 0x22252a });
    })();
    /* набережная (правая сторона, z 134–152): парапет, вода, дальний берег */
    (function embankment() {
      for (let z = 134; z <= 152; z += 2) {
        const s = sectionAt(z);
        trimList.push({ x: s.cx + 9.35, y: 0.52, z: z + 1, sx: 0.5, sy: 1.04, sz: 2.06, c: 0x4b4e52 });
        trimList.push({ x: s.cx + 9.35, y: 1.09, z: z + 1, sx: 0.62, sy: 0.1, sz: 2.06, c: 0x5a5e63 });
      }
      for (let z = 134.5; z <= 152; z += 1.5) {
        const s = sectionAt(z);
        trimList.push({ x: s.cx + 9.35, y: 1.52, z: z, sx: 0.07, sy: 0.85, sz: 0.07, c: 0x1c1e22 });
      }
      const railPts = [];
      for (let z = 134; z <= 152; z += 3) { const s = sectionAt(z); railPts.push(new THREE.Vector3(s.cx + 9.35, 1.95, z)); }
      const rail = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(railPts), 40, 0.04, 6),
        new THREE.MeshStandardMaterial({ color: 0x1c1e22, roughness: 0.45, metalness: 0.8 }));
      cityGroup.add(rail);
      const wpos = [], widx = [];
      for (let z = 133; z <= 153; z += 2) {
        const s = sectionAt(z);
        wpos.push(s.cx + 9.7, -0.85, z, s.cx + 21.8, -0.85, z);
      }
      for (let k = 0; k < wpos.length / 3 - 2; k++) { const a = k * 2; widx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      const wgeo = new THREE.BufferGeometry();
      wgeo.setAttribute('position', new THREE.Float32BufferAttribute(wpos, 3));
      wgeo.setIndex(widx);
      wgeo.computeVertexNormals();
      waterMat = new THREE.ShaderMaterial({
        uniforms: {
          uTex: { value: null }, uTexMatrix: { value: new THREE.Matrix4() },
          uTime: { value: 0 }, uUseRefl: { value: 0 },
          uNoise: { value: cityNoiseTexture() },
          uCamPos: { value: new THREE.Vector3() },
          uFogColor: { value: new THREE.Color(0x46505d) }, uFogNear: { value: 30 }, uFogFar: { value: 235 },
        },
        vertexShader: `
          uniform mat4 uTexMatrix;
          varying vec4 vProj; varying vec3 vWorld; varying float vDist;
          void main(){
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorld = wp.xyz;
            vProj = uTexMatrix * wp;
            vec4 mv = viewMatrix * wp;
            vDist = -mv.z;
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: `
          uniform sampler2D uTex, uNoise;
          uniform float uTime, uUseRefl, uFogNear, uFogFar;
          uniform vec3 uCamPos, uFogColor;
          varying vec4 vProj; varying vec3 vWorld; varying float vDist;
          void main(){
            vec2 rippleUv = vWorld.xz * 0.35;
            float n1 = texture2D(uNoise, rippleUv + vec2(uTime*0.015, uTime*0.008)).r;
            float n2 = texture2D(uNoise, rippleUv*2.7 - vec2(uTime*0.011, 0.0)).r;
            vec3 V = normalize(uCamPos - vWorld);
            float fres = pow(1.0 - max(V.y, 0.0), 3.0);
            vec3 deep = vec3(0.016, 0.026, 0.038);
            vec3 skyRef = vec3(0.30, 0.35, 0.40) * (0.75 + 0.5*n1);
            vec3 refl = skyRef;
            if (uUseRefl > 0.5) {
              vec4 pr = vProj;
              pr.xy += (vec2(n1, n2) - 0.5) * 0.06 * pr.w;
              vec2 puv = pr.xy / max(pr.w, 0.0001);
              refl = texture2D(uTex, puv).rgb;
            }
            float rmix = clamp(0.25 + fres*0.75, 0.0, 1.0) * (uUseRefl > 0.5 ? 0.85 : 1.0);
            vec3 col = mix(deep, refl, rmix);
            col += vec3(0.9, 0.75, 0.5) * pow(max(n1*n2 - 0.18, 0.0), 2.0) * 0.6 * fres;
            float fogF = smoothstep(uFogNear, uFogFar, vDist);
            col = mix(col, uFogColor, fogF);
            gl_FragColor = vec4(col, 1.0);
          }`,
      });
      waterMesh = new THREE.Mesh(wgeo, waterMat);
      cityGroup.add(waterMesh);
      setupPlanarReflection();
      [[134, 142, 13], [142, 150, 16], [150, 153, 12]].forEach(cfg => {
        const zm = (cfg[0] + cfg[1]) / 2, s = sectionAt(zm);
        const bgeoFar = new THREE.BoxGeometry(5, cfg[2], cfg[1] - cfg[0]);
        scaleBoxUV(bgeoFar, 5, cfg[2], cfg[1] - cfg[0], 3.0);
        const b = new THREE.Mesh(bgeoFar, facadeMat(false, 0x3d4249));
        b.position.set(s.cx + 24.3, cfg[2] / 2, zm);
        cityGroup.add(b);
        for (let fy = 2.4; fy < cfg[2] - 1.4; fy += 3.05) {
          for (let wz = cfg[0] + 1.4; wz < cfg[1] - 1; wz += 2.1) {
            if (srand() < 0.4) continue;
            winList.push({ x: s.cx + 21.75, y: fy, z: wz, ry: -Math.PI / 2, lit: srand() < 0.18 ? 2 : 0, sy: 1 });
          }
        }
      });
    })();
    /* мостовая зона (z≈152): пролёт над улицей */
    (function bridge() {
      const bz = 152, bsec = sectionAt(bz);
      const deck = new THREE.Mesh(new THREE.BoxGeometry(19.6, 0.8, 4.6), stoneDarkMat);
      deck.position.set(bsec.cx, 7.6, bz);
      deck.castShadow = true; deck.receiveShadow = true;
      cityGroup.add(deck);
      [bz - 2.1, bz + 2.1].forEach(gz => {
        const girder = new THREE.Mesh(new THREE.BoxGeometry(19.6, 0.5, 0.35), stoneDarkMat);
        girder.position.set(bsec.cx, 7.05, gz);
        cityGroup.add(girder);
        const rib = new THREE.Mesh(new THREE.TorusGeometry(7.6, 0.16, 8, 26, Math.PI), stoneDarkMat);
        rib.position.set(bsec.cx, 4.6, gz);
        rib.scale.set(1.28, 0.72, 1);
        rib.castShadow = true;
        cityGroup.add(rib);
        trimList.push({ x: bsec.cx, y: 8.95, z: gz, sx: 19.4, sy: 0.08, sz: 0.08, c: 0x24262a });
      });
    })();
    /* тротуары и бордюры */
    for (let z = 80; z <= 158; z += 2) {
      const s = sectionAt(z);
      trimList.push({ x: s.cx - 8.35, y: 0.07, z: z + 1, sx: 1.7, sy: 0.14, sz: 2.06, c: 0x2c2a28 });
      if (!(z >= 134 && z < 152)) trimList.push({ x: s.cx + 8.35, y: 0.07, z: z + 1, sx: 1.7, sy: 0.14, sz: 2.06, c: 0x2c2a28 });
    }
    /* окна: тёмное стекло — PBR с отражениями окружения, тёплые окна — читаемое свечение */
    const dummy = new THREE.Object3D();
    {
      const winGeo = new THREE.PlaneGeometry(0.95, 1.5);
      const darkWinList = winList.filter(w => !w.lit);
      const litWinList = winList.filter(w => w.lit);
      const colW = new THREE.Color();
      const winDarkMesh = new THREE.InstancedMesh(winGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.1, metalness: 0.1, envMapIntensity: 1.6 }), Math.max(1, darkWinList.length)); // патч91: стекло — зеркальный блик rough0.1
      darkWinList.forEach((w, i) => {
        dummy.position.set(w.x, w.y, w.z);
        dummy.rotation.set(0, w.ry, 0);
        dummy.scale.set(1, w.sy || 1, 1);
        dummy.updateMatrix(); winDarkMesh.setMatrixAt(i, dummy.matrix);
        colW.setHex(0x2a3644); winDarkMesh.setColorAt(i, colW);
      });
      winDarkMesh.instanceMatrix.needsUpdate = true;
      if (winDarkMesh.instanceColor) winDarkMesh.instanceColor.needsUpdate = true;
      cityGroup.add(winDarkMesh);
      const winGlowTex91 = (() => { try { const wcv = makeCanvas(128, 192), wg = wcv.getContext('2d'); wg.fillStyle = '#3a2c1c'; wg.fillRect(0, 0, 128, 192); for (let gy91 = 0; gy91 < 5; gy91++) for (let gx91 = 0; gx91 < 3; gx91++) { const br91 = 0.45 + Math.random() * 0.55; wg.fillStyle = `rgb(${Math.round(255 * br91)},${Math.round(190 * br91)},${Math.round(110 * br91)})`; wg.fillRect(4 + gx91 * 40, 4 + gy91 * 36.8, 32, 28.8); } wg.strokeStyle = 'rgba(20,14,8,0.9)'; wg.lineWidth = 6; wg.strokeRect(3, 3, 122, 186); return canvasTex(wcv, true, 2); } catch (e) { return null; } })(); // патч91: вариация свечения по субпанелям окна
      const winLitMesh = new THREE.InstancedMesh(winGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, map: winGlowTex91 }), Math.max(1, litWinList.length)); // патч91: emissive-вид через карту субпанелей x instanceColor
      litWinList.forEach((w, i) => {
        dummy.position.set(w.x, w.y, w.z);
        dummy.rotation.set(0, w.ry, 0);
        dummy.scale.set(1, w.sy || 1, 1);
        dummy.updateMatrix(); winLitMesh.setMatrixAt(i, dummy.matrix);
        if (w.lit === 1) { colW.r = 0.62; colW.g = 0.30 + srand() * 0.10; colW.b = 0.14 + srand() * 0.07; }
        else { const k2 = 0.24 + srand() * 0.12; colW.r = k2; colW.g = k2 * 0.64; colW.b = k2 * 0.36; }
        winLitMesh.setColorAt(i, colW);
      });
      winLitMesh.instanceMatrix.needsUpdate = true;
      if (winLitMesh.instanceColor) winLitMesh.instanceColor.needsUpdate = true;
      cityGroup.add(winLitMesh);
    }

    /* каменные детали инстансингом */
    const trimGeo = new THREE.BoxGeometry(1, 1, 1);
    const trimMesh = new THREE.InstancedMesh(trimGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0.0, envMapIntensity: 0.35, aoMap: cityNoiseTexture(), aoMapIntensity: 0.35, bumpMap: cityNoiseTexture(), bumpScale: 0.12 }), Math.max(1, trimList.length));
    {
      const col = new THREE.Color();
      trimList.forEach((t, i) => {
        dummy.position.set(t.x, t.y, t.z);
        dummy.rotation.set(t.rx || 0, t.ry || 0, t.rz || 0);
        dummy.scale.set(t.sx, t.sy, t.sz);
        dummy.updateMatrix();
        trimMesh.setMatrixAt(i, dummy.matrix);
        col.setHex(t.c);
        trimMesh.setColorAt(i, col);
      });
    }
    trimMesh.instanceMatrix.needsUpdate = true;
    if (trimMesh.instanceColor) trimMesh.instanceColor.needsUpdate = true;
    trimMesh.castShadow = true; trimMesh.receiveShadow = true;
    cityGroup.add(trimMesh);
    /* уличные фонари */
    (function lamps() {
      const glowCv = makeCanvas(128, 128);
      const g = glowCv.getContext('2d');
      const rg = g.createRadialGradient(64, 64, 2, 64, 64, 62);
      rg.addColorStop(0, 'rgba(255,225,180,0.9)');
      rg.addColorStop(0.4, 'rgba(255,200,130,0.28)');
      rg.addColorStop(1, 'rgba(255,190,120,0)');
      g.fillStyle = rg; g.fillRect(0, 0, 128, 128);
      const glowTex = canvasTex(glowCv, true, 4);
      const poleGeo = new THREE.CylinderGeometry(0.05, 0.09, 4.8, 8);
      poleGeo.translate(0, 2.4, 0);
      const poleMat = new THREE.MeshStandardMaterial({ color: 0x23262b, roughness: 0.5, metalness: 0.7 });
      const lampDefs = [];
      for (let z = 94, k = 0; z <= 0; z += 11.5, k++) lampDefs.push({ z: z, side: k % 2 === 0 ? -1 : 1 }); // v7.12: фонари убраны вместе с домами
      const poles = new THREE.InstancedMesh(poleGeo, poleMat, lampDefs.length);
      const heads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.16, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffd9a0 }), lampDefs.length);
      const arms = new THREE.InstancedMesh(new THREE.BoxGeometry(1.3, 0.07, 0.07), poleMat, lampDefs.length);
      const glowMat = new THREE.SpriteMaterial({ map: glowTex, color: 0xffc98a, transparent: true, opacity: 0.16, depthWrite: false, blending: THREE.AdditiveBlending });
      lampDefs.forEach((L, i) => {
        const s = sectionAt(L.z);
        const px = s.cx + L.side * 7.7;
        dummy.position.set(px, 0, L.z); dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1);
        dummy.updateMatrix(); poles.setMatrixAt(i, dummy.matrix);
        dummy.position.set(px - L.side * 0.6, 4.65, L.z);
        dummy.updateMatrix(); arms.setMatrixAt(i, dummy.matrix);
        dummy.position.set(px - L.side * 1.2, 4.55, L.z);
        dummy.updateMatrix(); heads.setMatrixAt(i, dummy.matrix);
        const spr = new THREE.Sprite(glowMat);
        spr.position.set(px - L.side * 1.2, 4.55, L.z);
        spr.scale.set(1.5, 1.5, 1);
        cityGroup.add(spr);
        if (i % 2 === 0) {
          const pl = new THREE.PointLight(0xffbe78, 16, 26, 1.9);
          pl.position.set(px - L.side * 1.2, 4.5, L.z);
          cityGroup.add(pl);
        }
      });
      poles.castShadow = true;
      cityGroup.add(poles); cityGroup.add(heads); cityGroup.add(arms);
      const coneGeoLamp = new THREE.ConeGeometry(0.8, 4.4, 14, 1, true);
      coneGeoLamp.translate(0, -2.2, 0);
      const coneMatLamp = new THREE.MeshBasicMaterial({ color: 0xffc98a, transparent: true, opacity: 0.018, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: true });
      const conesLamp = new THREE.InstancedMesh(coneGeoLamp, coneMatLamp, lampDefs.length);
      lampDefs.forEach((L, i) => {
        const s = sectionAt(L.z);
        const px = s.cx + L.side * 7.7;
        dummy.position.set(px - L.side * 1.2, 4.55, L.z);
        dummy.rotation.set(0, 0, L.side * 0.16);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix(); conesLamp.setMatrixAt(i, dummy.matrix);
      });
      conesLamp.renderOrder = 6;
      cityGroup.add(conesLamp);
    })();
    /* мокрый асфальт: лужи, люки, мусор у бордюров */
    (function streetWear() {
      // лужи-пятна убраны по визуальной приёмке (выглядели как красные пятна)
      const manh = new THREE.InstancedMesh(new THREE.CircleGeometry(0.34, 14),
        new THREE.MeshStandardMaterial({ color: 0x0c0d10, roughness: 0.55, metalness: 0.5 }), 12);
      for (let i = 0; i < 12; i++) {
        const z = 88 + srand() * 66, s = sectionAt(z);
        dummy.position.set(s.cx + (srand() - 0.5) * 10, 0.052, z);
        dummy.rotation.set(-Math.PI / 2, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix(); manh.setMatrixAt(i, dummy.matrix);
      }
      cityGroup.add(manh);
      // листья убраны по визуальной приёмке: читались пунктирными дугами-артефактами у бордюров
    })();
    /* трамвайные рельсы на одном отрезке */
    (function rails() {
      return; // v7.12: рельсы убраны
      const segs = [];
      for (let z = 94; z <= 146; z += 2) segs.push(z);
      const railMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.08, 0.05, 2.05),
        new THREE.MeshStandardMaterial({ color: 0x8a8f96, roughness: 0.32, metalness: 0.9, envMapIntensity: 1.1 }), segs.length * 2);
      let i = 0;
      segs.forEach(z => {
        const s = sectionAt(z);
        [-0.75, 0.75].forEach(off => {
          dummy.position.set(s.cx - 2.3 + off, 0.025, z + 1);
          dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1);
          dummy.updateMatrix(); railMesh.setMatrixAt(i++, dummy.matrix);
        });
      });
      cityGroup.add(railMesh);
    })();
    /* провода через улицу */
    [].forEach(z => { // v7.12: провода через улицу убраны
      const s = sectionAt(z);
      const pts = [
        new THREE.Vector3(s.cx - 9.1, 9.6, z), new THREE.Vector3(s.cx - 4, 8.2, z + 0.4),
        new THREE.Vector3(s.cx, 7.8, z), new THREE.Vector3(s.cx + 4, 8.2, z - 0.4),
        new THREE.Vector3(s.cx + 9.1, 9.3, z),
      ];
      const wire = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.011, 5),
        new THREE.MeshBasicMaterial({ color: 0x0a0a0c }));
      cityGroup.add(wire);
    });
    /* стойки с канатами вдоль красной дорожки — по разметке пользователя (image-270) */
    (() => {
      try {
        return; // v7.12: стойки с канатами убраны по заказу владельца
        const postParts = [];
        const tops = { '-1': [], '1': [] };
        for (let z = 73; z <= 157; z += 3.0) { // ограждение от выхода из пещеры до сцены, с обеих сторон
          const s = sectionAt(z);
          [-1, 1].forEach(side => {
            const px = s.cx + side * Math.min(1.95, Math.max(1.9, s.hw - 0.7));
            const gy = z < 84 ? 0.02 : 0.045;
            postParts.push(
              { geo: new THREE.CylinderGeometry(0.13, 0.15, 0.035, 12), x: px, y: gy + 0.017, z: z },
              { geo: new THREE.CylinderGeometry(0.026, 0.030, 1.0, 10), x: px, y: gy + 0.535, z: z },
              { geo: new THREE.SphereGeometry(0.052, 12, 10), x: px, y: gy + 1.055, z: z },
            );
            tops[String(side)].push(new THREE.Vector3(px, gy + 1.005, z));
          });
        }
        const postMesh = new THREE.Mesh(mergeParts(postParts), new THREE.MeshStandardMaterial({ color: 0xa8863a, roughness: 0.32, metalness: 0.9, envMapIntensity: 1.5, emissive: 0x241806, emissiveIntensity: 0.7 }));
        postMesh.castShadow = true; postMesh.receiveShadow = true;
        cityGroup.add(postMesh);
        const ropeMat = new THREE.MeshStandardMaterial({ color: 0xa8121c, roughness: 0.92, metalness: 0.0, emissive: 0x33040a, emissiveIntensity: 0.8 });
        [-1, 1].forEach(side => {
          const arr = tops[String(side)];
          for (let i = 0; i + 1 < arr.length; i++) {
            const a = arr[i], b = arr[i + 1];
            const mid = a.clone().add(b).multiplyScalar(0.5); mid.y -= 0.24;
            const curve = new THREE.CatmullRomCurve3([a, mid, b]);
            const rope = new THREE.Mesh(new THREE.TubeGeometry(curve, 14, 0.034, 6), ropeMat);
            rope.castShadow = true;
            cityGroup.add(rope);
          }
        });
      } catch (e) { /* стойки не должны ломать сцену */ }
    })();
    const _finKidN122 = cityGroup ? cityGroup.children.length : 0; // v7.12: сцена ближе к пещере (-67 м)
    buildFinale(maxAniso);
    try { if (cityGroup) for (let _fi122 = _finKidN122; _fi122 < cityGroup.children.length; _fi122++) { const _fo122 = cityGroup.children[_fi122]; if (_fo122 && _fo122.position && _fo122.position.z > 140) _fo122.position.z -= 73; } } catch (e) {}
    buildRain(isMob);
    buildMist(isMob);
    buildCarpetPile();
    setupCityAudio();
  }
  function buildRain(isMob) {
    const N = isMob ? 900 : 2600;
    const posArr = new Float32Array(N * 3);
    const seedArr = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      posArr[i * 3] = (srand() - 0.5) * 36;
      posArr[i * 3 + 1] = srand() * 20;
      posArr[i * 3 + 2] = (srand() - 0.5) * 36;
      seedArr[i] = srand();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(posArr, 3));
    geo.setAttribute('aSeed', new THREE.Float32BufferAttribute(seedArr, 1));
    rainMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 }, uCity: { value: 0 }, uPixelRatio: { value: 1 },
        uCamPos: { value: new THREE.Vector3() },
      },
      vertexShader: `
        uniform float uTime, uCity, uPixelRatio;
        uniform vec3 uCamPos;
        attribute float aSeed;
        varying float vA;
        void main(){
          vec3 p = position;
          p.y = mod(p.y - uTime*(8.0 + aSeed*3.5), 20.0);
          p.xz = uCamPos.xz + (mod(p.xz - uCamPos.xz + 18.0, 36.0) - 18.0);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          float dist = max(0.4, -mv.z);
          gl_PointSize = clamp((1.0 + aSeed*1.0) * uPixelRatio * (5.5/dist), 1.0, 2.0*uPixelRatio);
          vA = uCity * smoothstep(1.2, 3.0, dist) * (0.10 + aSeed*0.14);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        varying float vA;
        void main(){
          vec2 pc = gl_PointCoord - 0.5;
          float a = smoothstep(0.5, 0.15, length(pc)) * vA;
          if (a < 0.01) discard;
          gl_FragColor = vec4(vec3(0.55, 0.62, 0.72), a);
        }`,
      transparent: true, depthWrite: false,
    });
    const rain = new THREE.Points(geo, rainMat);
    rain.frustumCulled = false;
    rain.renderOrder = 7;
    scene.add(rain);
  }
  /* дымка/туман: GPU-частицы мягких пятен вокруг камеры, дрейф и wrap за камерой */
  function buildMist(isMob) {
    const N = isMob ? 180 : 380;
    const posArr = new Float32Array(N * 3);
    const seedArr = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      posArr[i * 3] = (srand() - 0.5) * 60;
      posArr[i * 3 + 1] = srand() * 13;
      posArr[i * 3 + 2] = (srand() - 0.5) * 60;
      seedArr[i] = srand();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(posArr, 3));
    geo.setAttribute('aSeed', new THREE.Float32BufferAttribute(seedArr, 1));
    mistMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 }, uCity: { value: 0 }, uPixelRatio: { value: 1 },
        uCamPos: { value: new THREE.Vector3() },
      },
      vertexShader: `
        uniform float uTime, uCity, uPixelRatio;
        uniform vec3 uCamPos;
        attribute float aSeed;
        varying float vA;
        void main(){
          vec3 p = position;
          p.y += sin(uTime*0.13 + aSeed*17.0) * 0.7;
          p.x += sin(uTime*0.05 + aSeed*29.0) * 1.5;
          p.xz = uCamPos.xz + (mod(p.xz - uCamPos.xz + 30.0, 60.0) - 30.0);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          float dist = max(0.4, -mv.z);
          gl_PointSize = clamp((16.0 + aSeed*22.0) * uPixelRatio * (9.0/dist), 4.0, 58.0*uPixelRatio);
          vA = uCity * smoothstep(5.0, 15.0, dist) * (1.0 - smoothstep(22.0, 46.0, dist)) * (0.02 + aSeed*0.035);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        varying float vA;
        void main(){
          vec2 pc = gl_PointCoord - 0.5;
          float a = smoothstep(0.5, 0.08, length(pc)) * vA;
          if (a < 0.004) discard;
          gl_FragColor = vec4(vec3(0.52, 0.58, 0.66), a);
        }`,
      transparent: true, depthWrite: false,
    });
    const mist = new THREE.Points(geo, mistMat);
    mist.frustumCulled = false;
    mist.renderOrder = 7;
    scene.add(mist);
  }
  /* ворс ковра + единственная подпись волокном у входа в пещеру */
  function buildCarpetPile() {
    return; // v7.11: ковёр убран — ворс (120k инстансов) не строим; вернуть = убрать этот return
    const verts = new Float32Array([
      -0.5, 0, 0, 0.5, 0, 0, -0.28, 0.55, 0.12,
      0.5, 0, 0, 0.28, 0.55, 0.12, -0.28, 0.55, 0.12,
      -0.28, 0.55, 0.12, 0.28, 0.55, 0.12, 0, 1, 0.3,
    ]);
    const norms = new Float32Array(27);
    for (let i = 0; i < 9; i++) norms[i * 3 + 1] = 1;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(norms, 3));
    const isMob = window.innerWidth < 760 || (navigator.userAgent && /Mobi|Android/i.test(navigator.userAgent));
    const COUNT = isMob ? 55000 : 120000;
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1.0, metalness: 0.0, side: THREE.DoubleSide, envMapIntensity: 0.25 });
    pileMesh = new THREE.InstancedMesh(g, mat, COUNT);
    pileTotal = COUNT;
    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    const store = [];
    const baseCols = [];
    const jit = (c, dl, ds) => { try { c.offsetHSL((srand() - 0.5) * 0.02, (srand() - 0.5) * ds, (srand() - 0.5) * dl); } catch (e) { /* ignore */ } };
    for (let i = 0; i < COUNT; i++) {
      const z = 1.8 + srand() * 161;
      const sec = sectionAt(z);
      const x = sec.cx + (srand() - 0.5) * 3.3;
      const tiltA = srand() * Math.PI * 2, tilt = srand() * 0.26;
      dummy.position.set(x, z < 80 ? 0.02 : 0.088, z);
      dummy.rotation.set(Math.sin(tiltA) * tilt, srand() * Math.PI * 2, Math.cos(tiltA) * tilt);
      dummy.scale.set(0.010 + srand() * 0.007, 0.012 + srand() * 0.012, 0.012 + srand() * 0.012); // глубина тоже в сантиметрах, иначе ворс — 30см ленты
      dummy.updateMatrix();
      pileMesh.setMatrixAt(i, dummy.matrix);
      col.setHex(0x9c2b38);
      const cfPile = cityFactor(z);
      if (cfPile > 0) col.lerp(_c1 ? _c1.setHex(0x571019) : col, cfPile * 0.45);
      jit(col, 0.10, 0.15);
      pileMesh.setColorAt(i, col);
      store.push([x, z]);
      baseCols.push(col.clone());
    }
    pileMesh.instanceMatrix.needsUpdate = true;
    if (pileMesh.instanceColor) pileMesh.instanceColor.needsUpdate = true;
    pileMesh.receiveShadow = true;
    pileMesh.frustumCulled = false;
    scene.add(pileMesh);
    /* читаемая декаль той же единственной подписи поверх короткого ворса (без боковых конструкций) */
    try {
      const sigTex = new THREE.TextureLoader().load('media/posolosop/signature-print.png');
      sigTex.colorSpace = THREE.SRGBColorSpace;
      sigTex.anisotropy = Math.min(16, 8);
      const sigGeo = new THREE.PlaneGeometry(3.4, 3.3);
      sigGeo.rotateX(-Math.PI / 2);
      sigGeo.rotateY(Math.PI);
      const sigMesh = new THREE.Mesh(sigGeo, new THREE.MeshBasicMaterial({
        color: 0x120406, alphaMap: sigTex, transparent: true, opacity: 0.82, depthWrite: false,
      }));
      const sigSec = sectionAt(7.6);
      sigMesh.position.set(sigSec.cx, 0.042, 7.6);
      sigMesh.renderOrder = 2;
      scene.add(sigMesh);
    } catch (e) { /* ignore */ }
    const img = new Image();
    img.onload = () => {
      try {
        const cv = document.createElement('canvas');
        cv.width = 256; cv.height = 256;
        const gg = cv.getContext('2d');
        gg.drawImage(img, 0, 0, 256, 256);
        const data = gg.getImageData(0, 0, 256, 256).data;
        const zc = 7.6, L = 3.3;
        const inkCol = new THREE.Color(0x140507);
        for (let i = 0; i < COUNT; i++) {
          const x = store[i][0], z = store[i][1];
          if (z < zc - L / 2 || z > zc + L / 2) continue;
          const sec = sectionAt(z);
          const u = (x - (sec.cx - 1.7)) / 3.4;
          const v = (zc + L / 2 - z) / L;
          const px = Math.max(0, Math.min(255, Math.round(u * 255)));
          const py = Math.max(0, Math.min(255, Math.round(v * 255)));
          const ink = data[(py * 256 + px) * 4] / 255;
          if (ink > 0.03) {
            const k = Math.max(0, Math.min(1, (ink - 0.3) / 0.4));
            col.copy(baseCols[i]).lerp(inkCol, k);
            jit(col, 0.02, 0.0);
            pileMesh.setColorAt(i, col);
          }
        }
        if (pileMesh.instanceColor) pileMesh.instanceColor.needsUpdate = true;
      } catch (e) { /* ignore */ }
    };
    img.src = 'media/posolosop/signature-mask.png';
  }
  /* городской звук: генерируемый Web Audio эмбиент, без файлов и без автоплея музыки */
  let cityAudioNodes = null, cityAudioTimer = 0, cityAudioInit = false;
  function setupCityAudio() {
    ['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach(ev => {
      try { window.addEventListener(ev, initCityAudio, { once: true, passive: true }); } catch (e) { /* ignore */ }
    });
  }
  function initCityAudio() {
    if (cityAudioInit) return;
    cityAudioInit = true;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();
      const master = ctx.createGain();
      master.gain.value = 0;
      master.connect(ctx.destination);
      const len = ctx.sampleRate * 2;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        last = last * 0.72 + w * 0.28;
        d[i] = last * 2.4;
      }
      const mkChain = (filterSetup) => {
        const src = ctx.createBufferSource();
        src.buffer = buf; src.loop = true;
        const f = filterSetup();
        const g = ctx.createGain(); g.gain.value = 0;
        src.connect(f); f.connect(g); g.connect(master);
        src.start();
        return g;
      };
      const wind = mkChain(() => { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 340; return f; });
      const rain = mkChain(() => { const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1500; f.Q.value = 0.45; return f; });
      const cave = mkChain(() => { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 115; return f; });
      if (ctx.state === 'suspended') ctx.resume();
      cityAudioNodes = { ctx: ctx, master: master, wind: wind, rain: rain, cave: cave };
    } catch (e) { /* ignore */ }
  }
  function updateCityAudio(dt) {
    if (!cityAudioNodes) return;
    cityAudioTimer += dt;
    if (cityAudioTimer < 0.18) return;
    cityAudioTimer = 0;
    try {
      const n = cityAudioNodes, t = n.ctx.currentTime;
      const cf = cityFactor(cam.z);
      const playing = window.GalPlayer && window.GalPlayer.status === 'playing';
      const duck = playing ? 0.32 : 1.0;
      n.wind.gain.setTargetAtTime((0.003 + cf * 0.012) * duck, t, 0.4); // патч32: ветер приглушён в ~4 раза
      n.rain.gain.setTargetAtTime(0, t, 0.3); // патч32: слой «дождя» (шип 1,5 кГц) убран — перекрывал рэп со сцены
      n.cave.gain.setTargetAtTime((0.055 * (1 - cf) + 0.01) * duck, t, 0.4);
      n.master.gain.setTargetAtTime(0.9, t, 0.6);
    } catch (e) { /* ignore */ }
  }

/* патч38: аудиореактивность — AnalyserNode (fftSize 256, smoothing 0.82) -> uBass/uMid/uBeatPhase.
     Сцена: собственный контекст на stageAudio. Галерея: переиспользуется GalPlayer._analyser (второй
     MediaElementSource на тот же элемент браузер запрещает). Пауза: фоновый пульс по ТЗ. */
  let beatCtx = null, beatAnalyser = null, beatFreqData = null, beatGalTuned = false, beatStageHooked = false, beatSrcName = 'fallback'; // патч39
  let beatSnare = 0, beatCounter = 0, beatPrevGate = 0, beatLastCountT = -9; // патч40: каналы транзиентов
  let beatBass = 0, beatMid = 0, beatPhase = 0;
function ensureStageCapture() { // патч54: элемент сцены уходит в WebAudio только когда контекст реально running
    if (!beatCtx || !beatAnalyser || beatStageHooked || !stageAudio) return;
    if (stageDirectOnly55) return; // патч55: WebView — только прямой звук
    if (beatCtx.state !== 'running') return; // suspended-контекст глушит захваченный элемент в ноль — прямой звук лучше тишины
    try {
      const src = beatCtx.createMediaElementAudioSource(stageAudio);
      src.connect(beatAnalyser);
      beatStageHooked = true;
      if (!stageGainNode) {
        stageGainNode = beatCtx.createGain();
        stageGainNode.gain.value = Math.pow(stageProx, 0.9) * 0.95;
        beatAnalyser.connect(stageGainNode);
        stageGainNode.connect(beatCtx.destination);
      }
      stageAudio.volume = 1;
    } catch (e) { beatStageHooked = true; /* уже захвачен ранее */ }
  }
function initBeatAnalysis() {
    if (beatAnalyser) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC || !stageAudio) return;
      beatCtx = new AC();
      beatAnalyser = beatCtx.createAnalyser();
      beatAnalyser.fftSize = 1024;
      beatAnalyser.smoothingTimeConstant = 0.25; // патч40: минимум размазывания транзиентов
      beatFreqData = new Uint8Array(beatAnalyser.frequencyBinCount);
      if (beatCtx.state === 'suspended' && beatCtx.resume) { const pr = beatCtx.resume(); if (pr && pr.catch) pr.catch(() => {}); if (pr && pr.then) { try { pr.then(() => ensureStageCapture()); } catch (e) {} } } // патч54: ctx создан в жесте; захват — после перехода в running
      ensureStageCapture(); // патч54: running сразу — захват тут же, suspended — отложенно из жестов/updateBeatAudio
    } catch (e) { /* фолбэк-пульс */ }
  }
  function beatAvg(data, sampleRate, f0, f1) {
    const binHz = sampleRate / (data.length * 2);
    let sm = 0, n = 0;
    const i0 = Math.max(0, Math.floor(f0 / binHz)), i1 = Math.min(data.length - 1, Math.ceil(f1 / binHz));
    for (let i = i0; i <= i1; i++) { sm += data[i]; n++; }
    return n ? (sm / n) / 255 : 0;
  }
function updateBeatAudio(dt) {
    try {
      if (!beatAnalyser && (cityAudioInit || stageGestured)) initBeatAnalysis();
      if (beatAnalyser && !beatStageHooked && stageAudio) ensureStageCapture(); // патч54: захват только на running-контексте
      if (beatCtx && beatCtx.state === 'suspended' && (updateBeatAudio._nR = (updateBeatAudio._nR || 0) + 1) % 30 === 0 && beatCtx.resume) { const pr = beatCtx.resume(); if (pr && pr.catch) pr.catch(() => {}); } // патч41: суспенднутый контекст не должен глушить анализатор навсегда
      if (window.GalPlayer && GalPlayer._analyser && !beatGalTuned) { beatGalTuned = true; try { GalPlayer._analyser.smoothingTimeConstant = 0.25; } catch (e) {} }
      if (window.GalPlayer && GalPlayer._actx && GalPlayer._actx.state === 'suspended' && GalPlayer.resumeAudio) GalPlayer.resumeAudio();
      const stageOn = stageAudio && !stageAudio.paused && beatStageHooked && beatCtx && beatCtx.state === 'running' && stageGainNode && stageGainNode.gain.value > 0.01; // патч54: аудит бита — только живой граф
      const galOn = window.GalPlayer && GalPlayer.status === 'playing' && GalPlayer._analyser && GalPlayer._freq;
      let data = null, sr = 44100;
      if (galOn) { GalPlayer._analyser.getByteFrequencyData(GalPlayer._freq); data = GalPlayer._freq; sr = (GalPlayer._actx && GalPlayer._actx.sampleRate) || 44100; beatSrcName = 'gal'; } // патч56: играет картина — бит от неё в приоритете
      else if (stageOn && beatAnalyser && beatFreqData) { beatAnalyser.getByteFrequencyData(beatFreqData); data = beatFreqData; sr = beatCtx.sampleRate; beatSrcName = 'stage'; }
      let haveSignal = false;
      if (data) {
        const binHz=sr/(2*data.length);
        let rawKick=0;
        for(let bi=binHz>100?0:1;bi<=Math.ceil(140/binHz) && bi<data.length;bi++) rawKick=Math.max(rawKick,data[bi]/255);
        const gateKick = Math.pow(Math.min(1, Math.max(0, (rawKick - 0.30) / 0.70)), 2.0);
        beatBass = gateKick > beatBass ? gateKick : beatBass * 0.84;
        const rawSnare = beatAvg(data,sr,1600,5400);
        const gateSnare = Math.pow(Math.min(1, Math.max(0, (rawSnare - 0.22) / 0.78)), 1.8);
        beatSnare = Math.max(gateSnare, beatSnare * 0.82);
        if (gateKick > 0.55 && beatPrevGate <= 0.55 && elapsed - beatLastCountT > 0.18) { beatCounter += 1; beatLastCountT = elapsed; }
        beatPrevGate = gateKick;
        beatMid += (Math.min(1, beatAvg(data, sr, 300, 2500) * 1.15) - beatMid) * 0.3;
        haveSignal = rawKick > 0.18 || rawSnare > 0.12;
      }
      followDrums(dt, data ? beatAvg(data,sr,35,135) : 0, beatSnare, haveSignal);
      if (!haveSignal) {
        // патч41: анализатор молчит (нет музыки / SoundCloud / тихий фрагмент) — гарантированный бит 120 BPM, толпа двигается всегда
        beatSrcName = data ? beatSrcName + '-weak' : 'fallback';
        const ph = elapsed * 12.566;
        const kickPulse = Math.pow(0.5 + 0.5 * Math.sin(ph), 3.0);
        const snarePulse = Math.pow(0.5 + 0.5 * Math.sin(ph + Math.PI), 3.0) * 0.8;
        beatBass += (kickPulse - beatBass) * 0.35;
        beatSnare += (snarePulse - beatSnare) * 0.35;
        if (kickPulse > 0.85 && beatPrevGate <= 0.85 && elapsed - beatLastCountT > 0.25) { beatCounter += 1; beatLastCountT = elapsed; }
        beatPrevGate = kickPulse;
        beatMid += (0.25 * (0.5 + 0.5 * Math.sin(ph * 0.5)) - beatMid) * 0.05;
      }
      beatPhase += dt * (1.8 + beatBass * 3.5);
      if (window.__beatDebug && (updateBeatAudio._n2 = (updateBeatAudio._n2 || 0) + 1) % 30 === 0) { try { console.log('[beat]', beatSrcName, 'kick=', beatBass.toFixed(3), 'snare=', beatSnare.toFixed(3), 'count=', beatCounter); } catch (e) {} }
    } catch (e) { /* аудиореактивность не критична */ }
  }
  function buildEnvironment() {
    const es = new THREE.Scene();
    const room = new THREE.Mesh(new THREE.BoxGeometry(20, 12, 20),
      new THREE.MeshBasicMaterial({ side: THREE.BackSide, color: new THREE.Color(0.04, 0.025, 0.03) }));
    es.add(room);
    const panel = (w, h, col, x, y, z, ry, rx) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: col }));
      m.position.set(x, y, z); m.rotation.set(rx || 0, ry || 0, 0); es.add(m);
    };
    panel(8, 5, new THREE.Color(3.2, 0.35, 0.22), -9.8, 2, 0, Math.PI / 2);
    panel(8, 5, new THREE.Color(2.4, 2.0, 1.5), 9.8, 2, 0, -Math.PI / 2);
    panel(10, 4, new THREE.Color(1.7, 1.3, 0.75), 0, 5.9, 0, 0, Math.PI / 2);
    const pmrem = new THREE.PMREMGenerator(renderer);
    const tex = pmrem.fromScene(es, 0.06).texture;
    pmrem.dispose();
    return tex;
  }

  /* --- пост: HDR -> ACES -> зерно/виньетка/halation/хроматика (без дешёвого VHS) --- */
  const POST_VERT = `
    varying vec2 vUv;
    void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
  const POST_FRAG = `
    uniform sampler2D tDiffuse;
    uniform vec2 uRes;
    uniform float uTime, uExposure, uGrain, uVig, uCA, uHalation, uReveal, uCityGrade, uBloom;
    uniform vec2 uVel;
    varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    vec3 aces(vec3 x){ return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
    vec3 toSRGB(vec3 c){ return mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
    void main(){
      vec2 uv = vUv;
      vec2 d = uv - 0.5;
      float r2 = dot(d, d);
      float ca = uCA * (0.35 + r2 * 2.4);
      vec3 col;
      col.r = texture2D(tDiffuse, uv + d * ca).r;
      col.g = texture2D(tDiffuse, uv).g;
      col.b = texture2D(tDiffuse, uv - d * ca).b;
      // motion blur: направленные сэмплы вдоль экранной скорости камеры (0 в покое)
      float blurAmt = min(length(uVel), 0.014);
      if (blurAmt > 0.0004) {
        vec3 mcol = col;
        vec2 stepUv = uVel * 0.18;
        mcol += texture2D(tDiffuse, uv + stepUv).rgb;
        mcol += texture2D(tDiffuse, uv - stepUv).rgb;
        mcol += texture2D(tDiffuse, uv + stepUv*2.0).rgb;
        mcol += texture2D(tDiffuse, uv - stepUv*2.0).rgb;
        mcol += texture2D(tDiffuse, uv + stepUv*3.2).rgb;
        mcol += texture2D(tDiffuse, uv - stepUv*3.2).rgb;
        col = mix(col, mcol / 7.0, clamp(blurAmt / 0.014, 0.0, 1.0) * 0.32);
      }
      // Spiral HDR highlight filter. Soft threshold per tap avoids cross-shaped ghosts.
      vec2 px = 1.0 / max(uRes,vec2(1.0));
      vec3 bloom = vec3(0.0);
      vec2 axis = vec2(1.0,0.0);
      float weightSum = 0.0;
      for(int i=0;i<12;i++){
        float t = (float(i)+0.5)/12.0;
        float w = 1.0-0.65*t;
        vec3 tap = texture2D(tDiffuse,uv+axis*px*(1.25+13.0*t*t)).rgb;
        float peak = max(tap.r,max(tap.g,tap.b));
        bloom += tap*(w*smoothstep(0.95,2.4,peak)/(1.0+0.16*peak));
        weightSum += w;
        axis = mat2(-0.73737,0.67549,-0.67549,-0.73737)*axis;
      }
      // Preserve silhouettes and thin lines while keeping texture contrast.
      vec3 avg = 0.25*(texture2D(tDiffuse,uv+px*vec2(1.,0.)).rgb+
                       texture2D(tDiffuse,uv-px*vec2(1.,0.)).rgb+
                       texture2D(tDiffuse,uv+px*vec2(0.,1.)).rgb+
                       texture2D(tDiffuse,uv-px*vec2(0.,1.)).rgb);
      vec3 detail = col-avg;
      float edge = length(detail)/(0.08+length(avg)+length(col));
      col = max(vec3(0.), col + detail*mix(0.18,-0.14,smoothstep(0.08,0.38,edge)));
      col += (bloom/weightSum)*(uBloom*0.52+vec3(0.28,0.13,0.06)*uHalation);
      col = aces(col * uExposure);
      // колоргрейд: город холоднее и приглушённее, тени — сине-серые, света — тёплые, мягкая S-кривая
      float lum2 = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float satG = mix(1.06, 0.82, uCityGrade);
      col = mix(vec3(lum2), col, satG);
      col = mix(col, col * vec3(0.92, 0.99, 1.09), (1.0 - smoothstep(0.0, 0.45, lum2)) * uCityGrade * 0.55);
      col = mix(col, col * vec3(1.06, 1.0, 0.9), smoothstep(0.55, 1.0, lum2) * 0.35);
      col = mix(col, col*col*(3.0 - 2.0*col), 0.19);
      col *= 1.0 - uVig * smoothstep(0.18, 0.92, r2 * 1.7);
      col *= uReveal;
      float n = hash(uv * uRes * 0.5 + fract(uTime) * 171.31);
      col += (n - 0.5) * uGrain;
      gl_FragColor = vec4(toSRGB(col), 1.0);
    }`;
  function buildPost() {
    postScene = new THREE.Scene();
    postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    postMat = new THREE.ShaderMaterial({
      vertexShader: POST_VERT, fragmentShader: POST_FRAG,
      uniforms: {
        tDiffuse: { value: null }, uRes: { value: new THREE.Vector2(1, 1) },
        uTime: { value: 0 }, uExposure: { value: 1.05 }, uGrain: { value: 0 }, uReveal: { value: 0 },
        uVig: { value: 0.48 }, uCA: { value: 0.00024 }, uHalation: { value: 0.12 }, uBloom: { value: 0.55 },
        uCityGrade: { value: 0 }, uVel: { value: new THREE.Vector2(0, 0) },
        depthTest: false, depthWrite: false,
      },
      depthTest: false, depthWrite: false,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), postMat);
    quad.frustumCulled = false;
    postScene.add(quad);
  }
  function ensureRt() {
    const w = Math.max(2, Math.floor(window.innerWidth * renderer.getPixelRatio()));
    const h = Math.max(2, Math.floor(window.innerHeight * renderer.getPixelRatio()));
    const samples = PRESETS[effectiveQuality].samples || 0;
    if (rt && !needsRt && rt.width === w && rt.height === h) return;
    if (rt) rt.dispose();
    rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: samples });
    needsRt = false;
    if (postMat) { postMat.uniforms.tDiffuse.value = rt.texture; postMat.uniforms.uRes.value.set(w, h); }
  }

  function resize() {
    if (!renderer || !camera) return;
    const w = window.innerWidth, h = window.innerHeight;
    const preset = PRESETS[effectiveQuality];
    let dpr = Math.min(window.devicePixelRatio || 1, preset.dpr);
    if (effectiveQuality === 'ultra' && !mobileLite) dpr = Math.max(dpr, Math.min(1.35, Math.sqrt(3200000 / Math.max(1,w*h))));
    if (capDprMoving) dpr = Math.min(dpr, 1.5); // патч33: при движении режем разрешение
    if (effectiveQuality === 'mobile' && w < 760) dpr = Math.min(dpr, 1.35);
    if (mobileLite) dpr = Math.min(dpr, 1.25); // патч52: главный рычаг FPS на мобильных
    dpr *= qualityState.dynScale;
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    camera.aspect = w / Math.max(1, h);
    camera.updateProjectionMatrix();
    if (postPass) ensureRt();
    if (pointsMat) {
      const dbh = renderer.domElement.height || h;
      pointsMat.uniforms.uScale.value = dbh / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5)));
    }
  }
  function applyRenderMode() {
    const P = PRESETS[effectiveQuality];
    postPass = !!P.post && qualityState.dynPost;
    if (postPass) {
      renderer.toneMapping = THREE.NoToneMapping;
    } else {
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.12;
    }
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    needsRt = true;
  }
  function applyQuality(q) {
    effectiveQuality = q;
    if (!renderer) return;
    const P = PRESETS[q];
    qualityState.dynScale = 1;
    qualityState.dynPost = true;
    qualityState.dynShadows = true;
    qualityState.dynRefl = perfTier122 !== 'low'; // v7.8 (mid/low стартуют без отражения — см. initThree override)
    const wantShadow = !mobileLite && P.shadows && qualityState.dynShadows; // патч52: на мобильных shadowmap выключен (контактные пятна и AO остаются)
    if (renderer.shadowMap.enabled !== wantShadow) {
      renderer.shadowMap.enabled = wantShadow;
      scene.traverse(o => { if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { m.needsUpdate = true; }); });
    }
    if (keyLight) {
      keyLight.castShadow = wantShadow;
      if (wantShadow) {
        const sz = P.shadowSize || 1024;
        if (keyLight.shadow.mapSize.x !== sz) {
          keyLight.shadow.mapSize.set(sz, sz);
          if (keyLight.shadow.map) { keyLight.shadow.map.dispose(); keyLight.shadow.map = null; }
        }
      }
    }
    if (pointsObj) {
      pointsObj.geometry.setDrawRange(0, P.particles);
      pointsObj.visible = P.particles > 0;
    }
    applyRenderMode();
    resize();
    if (q === 'ultra' && scene) { try { const ma122 = renderer.capabilities.getMaxAnisotropy(); scene.traverse(o => { const m = o.material; if (!m) return; (Array.isArray(m) ? m : [m]).forEach(mm => { ['map', 'bumpMap', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap'].forEach(k => { const t = mm[k]; if (t && t.anisotropy < ma122) { t.anisotropy = ma122; t.needsUpdate = true; } }); }); }); } catch (e) {} } // v7.20 MAX++: анизотропия всех карт на максимум GPU
  }
  function adaptiveStep() {
    qualityState.adaptTimer = 0;
    return; // v7.18 MAX MODE: адаптивная деградация отключена — качество не режем никогда
    const degradeCrowd = () => { // v7.9: одноразовая урезка геометрии толпы, если FPS не поднялся ничем
      return;
    };
    const fps = qualityState.fpsEma;
    if (fps < 42) {
      if (effectiveQuality === 'mobile') { // v7.9: раньше mobile полностью пропускал адаптив — на слабых ноутах толпа не урезалась никогда
        if (qualityState.dynScale > 0.52) { qualityState.dynScale = Math.max(0.5, qualityState.dynScale * 0.85); resize(); }
        else degradeCrowd();
      } else if (qualityState.dynScale > 0.62) { qualityState.dynScale = Math.max(0.6, qualityState.dynScale * 0.85); resize(); }
      else if (qualityState.dynShadows) {
        qualityState.dynShadows = false;
        renderer.shadowMap.enabled = false;
        if (keyLight) keyLight.castShadow = false;
        scene.traverse(o => { if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { m.needsUpdate = true; }); });
      } else if (qualityState.dynRefl !== false) { qualityState.dynRefl = false; } // v7.8: отражение — целый второй рендер сцены
      else if (qualityState.dynPost) { qualityState.dynPost = false; applyRenderMode(); resize(); }
      else degradeCrowd();
    } else if (fps > 57 && qualityState.dynScale < 1 && effectiveQuality !== 'mobile') {
      qualityState.dynScale = Math.min(1, qualityState.dynScale * 1.08);
      resize();
    }
  }

  function initThree() {
    renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, powerPreference: 'high-performance', stencil: false });
    if (!renderer) throw new Error('renderer failed');
    canvas.addEventListener('webglcontextlost', e => {
      e.preventDefault(); threeReady = false;
      const n = document.getElementById('gal-nogl'); if (n) n.hidden = false;
    });
    canvas.addEventListener('webglcontextrestored', () => {
      threeReady = true;
      const n = document.getElementById('gal-nogl'); if (n) n.hidden = true;
    });
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    scene = new THREE.Scene();
    fogDark = new THREE.Color(0x0b0206);
    fogLight = new THREE.Color(0x8e97a3); // холодный серый вместо бежевого: переход в город не «пылит»
    scene.fog = new THREE.Fog(fogDark.clone(), 16, 95);
    scene.background = scene.fog.color;
    camera = new THREE.PerspectiveCamera(55, window.innerWidth / Math.max(1, window.innerHeight), 0.1, 280);
    raycaster = new THREE.Raycaster();
    scene.add(camera);
    _v1 = new THREE.Vector3(); _v2 = new THREE.Vector3(); _v3 = new THREE.Vector3();
    _q1 = new THREE.Quaternion(); _e1 = new THREE.Euler(); _c1 = new THREE.Color(); _c2 = new THREE.Color();
    _desPos = new THREE.Vector3(); _desQuat = new THREE.Quaternion();
    // маршрут камеры
    const pts = [];
    for (let z = -2; z <= 93; z += 13) {
      const sec = sectionAt(z);
      pts.push(new THREE.Vector3(sec.cx, EYE_Y + Math.sin(z * 0.09) * 0.3, z));
    }
    pts.push(new THREE.Vector3(sectionAt(93).cx, EYE_Y + Math.sin(93 * 0.09) * 0.3, 93)); // v7.12: путь сокращён — сцена сразу у выхода из пещеры
    curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.5);
    curveLen = curve.getLength();
    curveSamples = curve.getSpacedPoints(300);
    scrollS = clamp(scrollS, 3, curveLen - 6);
    targetS = scrollS;
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    makeSurfaceTextures(maxAniso);
    // свет: по залам, плюс фонарь камеры
    hemiLight = new THREE.HemisphereLight(0x4a3038, 0x140509, 0.4);
    scene.add(hemiLight);
    keyLight = new THREE.DirectionalLight(0xffe0d0, 0.4);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.left = -16; keyLight.shadow.camera.right = 16;
    keyLight.shadow.camera.top = 16; keyLight.shadow.camera.bottom = -16;
    keyLight.shadow.camera.near = 1; keyLight.shadow.camera.far = 60;
    keyLight.shadow.bias = -0.00015; // v7.20: острее контакт теней
    keyLight.shadow.normalBias = 0.015; // v7.20
    keyLight.shadow.radius = 4;
    scene.add(keyLight); scene.add(keyLight.target);
    headLight = new THREE.SpotLight(0xffc4a3, 55, 46, 0.52, 0.55, 1.5);
    headLight.position.set(0, 0, 0.15);
    headLight.target.position.set(0, 0, -6);
    camera.add(headLight); camera.add(headLight.target);
    [14, 38, 62, 86, 110, 134].forEach(z => {
      const sec = sectionAt(z), f = zoneFactor(z);
      const pl = new THREE.PointLight(gradientColor(0xff5a3a, 0xffe6bb, f).getHex(), 26, 30, 1.8);
      pl.position.set(sec.cx, Math.min(sec.h * 0.68, z > 84 ? 7.5 : 99), z);
      pl.userData.base = 20 + f * 12;
      zoneLights.push(pl);
      scene.add(pl);
    });
    [112, 140].forEach(z => {
      const sec = sectionAt(z);
      const sp = new THREE.SpotLight(0xffe8c0, 0, 42, 0.55, 0.7, 1.6);
      sp.position.set(sec.cx, Math.min(sec.h * 0.85, 11), z - 6);
      sp.target.position.set(sec.cx, 2.2, z + 10);
      sp.userData.z = z; sp.userData.base = 130;
      accentSpots.push(sp);
      scene.add(sp); scene.add(sp.target);
    });
    scene.environment = buildEnvironment();
    caveEnvTex = scene.environment;
    buildShell();
    buildArchitecture();
    buildMembranes();
    buildShafts();
    buildParticles();
    buildExhibits3D(maxAniso);
    buildDistortion(maxAniso);
    buildCity(maxAniso);
    buildPost();
    freePos = curve.getPointAt(clamp(scrollS / curveLen, 0, 1));
    freeVel = new THREE.Vector3();
    if (mode === 'free') {
      const pp = pathPoseAt(scrollS);
      cam.yaw += pp.yaw; cam.pitch += pp.pitch;
    }
    applyQuality(effectiveQuality);
    if (perfTier122 === 'low') { qualityState.dynScale = 0.7; qualityState.dynPost = false; qualityState.dynRefl = false; applyRenderMode(); resize(); } // v7.8 слабый GPU/ЦП
    else if (perfTier122 === 'mid') { qualityState.dynRefl = false; } // v7.8 средний: без второй отрисовки сцены в отражение
    const pp0 = pathPoseAt(scrollS);
    camera.position.copy(pp0.pos);
    camera.quaternion.setFromEuler(_e1.set(cam.pitch + (mode === 'scroll' ? pp0.pitch : 0), Math.PI + (mode === 'scroll' ? pp0.yaw + cam.yaw : cam.yaw), 0, 'YXZ'));
    updateCameraPose(0.016, true);
  }

  /* ================= движение и камера ================= */
  let speedS = 0;
  function hideHintSoon() {
    const h = document.getElementById('gal-hint');
    if (!h || h.classList.contains('gone')) return;
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => h.classList.add('gone'), 2600);
  }
  function stepMovement(dt) {
    if (mode === 'scroll') {
      if (keys['w'] || keys['arrowup']) targetS += (keys['shift'] ? 11 : 6.5) * dt;
      if (keys['s'] || keys['arrowdown']) targetS -= 6.5 * dt;
      if (keys['a'] || keys['arrowleft']) cam.yaw = clamp(cam.yaw + 1.7 * dt, -2.8, 2.8); // патч51: крест влево/вправо — осмотр в прокрутке
      if (keys['d'] || keys['arrowright']) cam.yaw = clamp(cam.yaw - 1.7 * dt, -2.8, 2.8);
      targetS = clamp(targetS, 3, curveLen - 6);
      const prev = scrollS;
      scrollS += (targetS - scrollS) * Math.min(1, dt * 3.0);
      speedS = dt > 0 ? (scrollS - prev) / dt : 0;
      if (!dragging && !keys['a'] && !keys['d'] && !keys['arrowleft'] && !keys['arrowright']) { // патч51: не возвращать взгляд, пока держат влево/вправо
        cam.yaw += (0 - cam.yaw) * Math.min(1, dt * 1.4);
        cam.pitch += (0 - cam.pitch) * Math.min(1, dt * 1.4);
      }
      if (Math.abs(targetS - scrollS) > 0.5) hideHintSoon();
      if (!threeReady) cam.z = clamp(scrollS, Z_MIN, Z_MAX);
    } else if (freePos && freeVel) {
      const fx = Math.sin(cam.yaw), fz = Math.cos(cam.yaw);
      // right = forward × up (экранная правая рука при движении к +Z)
      let rx = -fz, rz = fx;
      const rl = Math.hypot(rx, rz) || 1; rx /= rl; rz /= rl;
      let f = 0, s = 0;
      if (keys['w'] || keys['arrowup']) f += 1;
      if (keys['s'] || keys['arrowdown']) f -= 1;
      if (keys['d'] || keys['arrowright']) s += 1;
      if (keys['a'] || keys['arrowleft']) s -= 1;
      const sp = keys['shift'] ? 9.5 : 5.2;
      const wishX = (fx * f + rx * s) * sp, wishZ = (fz * f + rz * s) * sp;
      const k = 1 - Math.exp(-dt * 6);
      freeVel.x += (wishX - freeVel.x) * k;
      freeVel.z += (wishZ - freeVel.z) * k;
      freePos.x += freeVel.x * dt;
      freePos.z += freeVel.z * dt;
      const sec = sectionAt(freePos.z);
      const latLim = lerp(lerp(sec.hw - 1.0, 8.4, cityFactor(freePos.z)), 12.5, sstep(154, 160, freePos.z));
      freePos.x = clamp(freePos.x, sec.cx - latLim, sec.cx + latLim);
      freePos.z = clamp(freePos.z, Z_MIN, Z_MAX);
      freePos.y = EYE_Y;
      scrollS = targetS = arcForZ(freePos.z);
      speedS = freeVel.length();
      if (f || s) hideHintSoon();
    }
  }
  /* ================= появление галереи и кинематографичная камера у экспонатов ================= */
  function revealFactor() {
    if (introDone) return 1;
    const t = clamp(threeElapsed / 3.2, 0, 1);
    return t * t * (3 - 2 * t);
  }
  function cancelIntro() { introActive = false; introDone = true; }
  function startCamApproach(ex) {
    if (!threeReady || !camera || !ex || !ex.group || !ex.inward) return;
    const toPos = ex.group.position.clone().addScaledVector(ex.inward, ex.approachDist || 3.0);
    toPos.y = ex.group.position.y + 0.1;
    const m = new THREE.Matrix4().lookAt(toPos, ex.group.position, new THREE.Vector3(0, 1, 0));
    const toQuat = new THREE.Quaternion().setFromRotationMatrix(m);
    camAnim = { t: 0, dur: 1.0, mode: 'in', fromPos: camera.position.clone(), fromQuat: camera.quaternion.clone(), toPos: toPos, toQuat: toQuat };
  }
  function startCamReturn() {
    if (!camAnim || camAnim.mode !== 'in') return;
    camAnim = { t: 0, dur: 0.7, mode: 'out', fromPos: camera.position.clone(), fromQuat: camera.quaternion.clone(), toPos: null, toQuat: null };
  }
  function applyCamAnim(dt) {
    if (!camAnim) return;
    camAnim.t += dt;
    const k = clamp(camAnim.t / camAnim.dur, 0, 1);
    const e = k * k * (3 - 2 * k);
    if (camAnim.mode === 'in') {
      camera.position.lerpVectors(camAnim.fromPos, camAnim.toPos, e);
      camera.quaternion.slerpQuaternions(camAnim.fromQuat, camAnim.toQuat, e);
    } else if (_desPos && _desQuat) {
      camera.position.lerpVectors(camAnim.fromPos, _desPos, e);
      camera.quaternion.slerpQuaternions(camAnim.fromQuat, _desQuat, e);
    }
    cam.x = camera.position.x;
    cam.z = camera.position.z;
    if (k >= 1 && camAnim.mode === 'out') camAnim = null; // 'in' удерживает позу у экспоната до возврата
  }
  window.__camApproach = startCamApproach;
  window.__camReturn = startCamReturn;
  function updateCameraPose(dt, snap) {
    if (!camera || !curve) return;
    const u = clamp(scrollS / Math.max(1, curveLen), 0, 1);
    const pos = curve.getPointAt(u);
    const ahead = curve.getPointAt(clamp(u + 7 / Math.max(1, curveLen), 0, 1));
    let desYaw, desPitch, fovTarget;
    const desPos = _v3.copy(pos);
    if (mode === 'scroll') {
      const fx = ahead.x - pos.x, fy = ahead.y - pos.y, fz = ahead.z - pos.z;
      const fl = Math.max(0.001, Math.hypot(fx, fy, fz));
      const yawPath = Math.atan2(fx, fz);
      const pitchPath = Math.asin(clamp(fy / fl, -1, 1));
      desYaw = yawPath + cam.yaw;
      desPitch = pitchPath + cam.pitch;
      if (pointer.inside && !dragging) {
        // экранная правая рука: f × up
        let rx = (fy * 0 - fz * 1) / fl, rz = (fx * 1 - fy * 0) / fl;
        const rl = Math.hypot(rx, rz) || 1; rx /= rl; rz /= rl;
        desPos.x += rx * pointer.nx * 0.3;
        desPos.y += -pointer.ny * 0.12;
        desYaw += pointer.nx * 0.045;
        desPitch += -pointer.ny * 0.03;
      }
      if (focused && focused.group && !dragging) {
        _v1.copy(focused.group.position).sub(pos);
        const yawTo = Math.atan2(_v1.x, _v1.z);
        desYaw += wrapAngle(yawTo - desYaw) * 0.16;
        const pitchTo = Math.atan2(_v1.y, Math.hypot(_v1.x, _v1.z));
        desPitch += (pitchTo - desPitch) * 0.1;
      }
      fovTarget = 55 + clamp(Math.abs(speedS) * 0.5, 0, 7) - (focused ? 3 : 0);
      if (introActive && !introDone) {
        const bk = curve.getPointAt(clamp((scrollS - 7) / Math.max(1, curveLen), 0, 1));
        desPos.lerpVectors(bk, desPos, revealFactor());
      }
    } else {
      desPos.copy(freePos);
      desYaw = cam.yaw; desPitch = cam.pitch;
      fovTarget = 56 + clamp((freeVel ? freeVel.length() : 0) * 0.7, 0, 9);
    }
    _e1.set(desPitch, Math.PI + desYaw, 0, 'YXZ');
    _q1.setFromEuler(_e1);
    if (_desPos && _desQuat) { _desPos.copy(desPos); _desQuat.copy(_q1); }
    if (snap || transActive) {
      if (snap) {
        camera.position.copy(desPos);
        camera.quaternion.copy(_q1);
      } else {
        transT += dt;
        const k = clamp(transT / transDur, 0, 1);
        const e = k * k * (3 - 2 * k);
        camera.position.lerpVectors(transFromPos, desPos, e);
        camera.quaternion.slerpQuaternions(transFromQuat, _q1, e);
        if (k >= 1) transActive = false;
      }
    } else if (mode === 'scroll') {
      camera.position.lerp(desPos, Math.min(1, dt * 7));
      camera.quaternion.slerp(_q1, Math.min(1, dt * 6.5));
    } else {
      camera.position.copy(desPos);
      camera.quaternion.slerp(_q1, Math.min(1, dt * 16));
    }
    // лёгкий процедурный шатание от скорости (почти незаметно)
    const spd = mode === 'scroll' ? Math.abs(speedS) : (freeVel ? freeVel.length() : 0);
    const amp = clamp(spd / 9, 0, 1) * 0.02;
    if (amp > 0.001) {
      camera.position.y += Math.sin(elapsed * 11.3) * amp;
      camera.position.x += Math.sin(elapsed * 9.1 + 1.7) * amp * 0.7;
    }
    if (camera.aspect < 1) fovTarget = Math.min(80, fovTarget + (1 - camera.aspect) * 26);
    camera.fov += (fovTarget - camera.fov) * Math.min(1, dt * 2.2);
    camera.updateProjectionMatrix();
    cam.x = camera.position.x;
    cam.z = camera.position.z;
  }

  /* ================= рейкастинг, фокус, атмосфера ================= */
  let raycaster = null;
  function pickAt(clientX, clientY) {
    if (!threeReady || !raycaster) return null;
    const ndcX = (clientX / Math.max(1, window.innerWidth)) * 2 - 1;
    const ndcY = -(clientY / Math.max(1, window.innerHeight)) * 2 + 1;
    _v1.set(ndcX, ndcY, 0.5);
    raycaster.setFromCamera(_v1, camera);
    const hits = raycaster.intersectObjects(displayMeshes.concat(mediaHitMeshes), false);
    return hits.length ? hits[0] : null;
  }
  function projectWorld(v3) {
    _v2.copy(v3);
    const camDir = camera.getWorldDirection(_v1);
    _v2.sub(camera.position);
    if (_v2.dot(camDir) <= 0) return null;
    const dist = _v2.length();
    _v2.copy(v3).project(camera);
    return { x: (_v2.x * 0.5 + 0.5) * window.innerWidth, y: (-_v2.y * 0.5 + 0.5) * window.innerHeight, dist };
  }
  function updateHoverFocus(dt) {
    let hov = null;
    if (pointer.inside && threeReady) {
      const hit = pickAt(pointer.x, pointer.y);
      if (hit && hit.object.userData.exhibit) {
        hov = hit.object.userData.exhibit;
        if (hovered !== hov && hit.uv) {
          hov.ripOx = hit.uv.x; hov.ripOy = hit.uv.y; hov.ripStart = elapsed;
        }
      }
    }
    hovered = hov;
    const lvl = (window.GalPlayer && GalPlayer.current && GalPlayer.current.kind === 'audio') ? GalPlayer.getAudioLevel() : 0;
    audioLevelSm += (lvl - audioLevelSm) * Math.min(1, dt * 12);
    const VW = window.innerWidth, VH = window.innerHeight;
    let best = null, bestScore = 1e18;
    exhibits.forEach(ex => {
      ex.hover += ((hov === ex ? 1 : 0) - ex.hover) * Math.min(1, dt * 10);
      if (ex.hover < 0.001) ex.hover = 0;
      if (ex.group) {
        ex.group.scale.setScalar((ex.baseScale || 1) * (1 + ex.hover * 0.03));
        if (ex.basePos) ex.group.position.copy(ex.basePos).addScaledVector(ex.inward, ex.hover * 0.06);
      }
      if (!ex.texRequested && ex.requestTexture && ex.group && camera) {
        const dNow = ex.group.position.distanceTo(camera.position);
        if (dNow < (effectiveQuality === 'mobile' ? 30 : 48)) ex.requestTexture();
      }
      if (ex.material) {
        const un = ex.material.uniforms;
        un.uTime.value = elapsed;
        un.uHover.value = ex.hover;
        un.uRipAge.value = Math.max(0, elapsed - ex.ripStart);
        un.uAudio.value = audioLevelSm;
        un.uRipOrigin.value.set(ex.ripOx, ex.ripOy);
        if (scene) {
          un.uFogColor.value.copy(scene.fog.color);
          un.uFogNear.value = scene.fog.near;
          un.uFogFar.value = scene.fog.far;
        }
      }
      if (ex.group && threeReady) {
        const pr = projectWorld(ex.group.position);
        if (pr && pr.dist < 24) {
          const dx = pr.x - VW / 2, dy = pr.y - VH / 2;
          const score = Math.abs(dx) * 1.3 + Math.abs(dy) + pr.dist * 6;
          if (Math.abs(dx) < VW * 0.30 && Math.abs(dy) < VH * 0.36 && score < bestScore) { best = ex; bestScore = score; }
        }
      }
    });
    focused = best;
    const label = document.getElementById('gal-focus');
    if (label) label.style.opacity = '0'; // патч24: плавающий оверлей убран — управление стеклянными панелями у постеров
  }
function updateClubLights(t) { // патч47: клубный свет в бит — вспышки спотов/лучей и перелив цвета
    try {
      const k = beatBass || 0, sn = beatSnare || 0;
      const strobe = (beatCounter % 8 === 0 && k > 0.5) ? 1 : 0; // вспышка каждую 8-ю долю
      const hue = (t * 0.045 + beatCounter * 0.008) % 1;
      if (!_clubCol) { try { _clubCol = new THREE.Color(); } catch (e2) { _clubCol = null; } } // патч47: THREE уже загружен к кадрам
      const hasCol = !!(_clubCol && _clubCol.setHSL);
      if (hasCol) _clubCol.setHSL(hue, 0.85, 0.58);
      clubLights.spots.forEach(sp => {
        sp.intensity = (sp.userData.base || 150) * (1 + k * 1.4 + sn * 0.6 + strobe * 1.1);
        if (hasCol && sp.color) {
          if (!sp.userData.baseCol) sp.userData.baseCol = sp.color.clone();
          sp.color.copy(sp.userData.baseCol).lerp(_clubCol, (sp.userData.clubMix || 0.45) * (0.6 + 0.4 * k));
        }
      });
      clubLights.points.forEach(pl => { pl.intensity = (pl.userData.base || 55) * (1 + k * 0.9 + sn * 0.4 + strobe * 0.8); });
      clubLights.mats.forEach(en => {
        const op58 = Math.min(en.base * (1 + k * 2.0 + sn * 0.7 + strobe * 1.6), en.base * 4.2, 0.12); // патч58: жёсткий кап 0.12
        en.mat.opacity = op58;
        if (en.mat.uniforms && en.mat.uniforms.uOpacity) en.mat.uniforms.uOpacity.value = op58; // патч58: шейдерные конусы/лучи
        if (hasCol && en.mat.color) {
          if (!en.mat.userData) en.mat.userData = {};
          if (!en.mat.userData.baseCol) en.mat.userData.baseCol = en.mat.color.clone();
          en.mat.color.copy(en.mat.userData.baseCol).lerp(_clubCol, en.mix * (0.55 + 0.45 * k));
        }
      });
      clubLights.beams.forEach(bm => { bm.mesh.rotation.z = bm.base + Math.sin(t * 0.45 + bm.ph) * 0.055 + Math.sin(t * 1.7 + bm.ph * 2.0) * 0.02 * (0.4 + k); });
    } catch (e) { /* клубный свет не критичен */ }
  }
  function updateAtmosphere() {
    if (!threeReady) return;
    const f = zoneFactor(cam.z);
    const cf = cityFactor(cam.z);
    const rv = revealFactor();
    const wantEnv = cf > 0.03 ? (cityEnvTex || caveEnvTex) : caveEnvTex;
    if (wantEnv && scene.environment !== wantEnv) scene.environment = wantEnv;
    scene.fog.color.copy(fogDark).lerp(fogLight, f);
    if (fogCityCol) scene.fog.color.lerp(fogCityCol, cf);
    scene.fog.near = lerp(lerp(18, 22, f), 30, cf);
    scene.fog.far = lerp(lerp(112, 128, f), 195, cf); // патч29: дальняя толпа в атмосферу, собор fog:false резкий
    hemiLight.intensity = lerp(0.62, 1.05, f) * (0.35 + 0.65 * rv) * (1.0 + beatBass * 0.5 + beatSnare * 0.28); // патч47: клубный пульс
    hemiLight.color.copy(_c1.setHex(0x4a3038)).lerp(_c2.setHex(0xfff2dd), f);
    hemiLight.groundColor.copy(_c1.setHex(0x140509)).lerp(_c2.setHex(0x9a8a70), f);
    if (cf > 0) { hemiLight.color.lerp(_c1.setHex(0xa9bfd6), cf); hemiLight.groundColor.lerp(_c2.setHex(0x3c4148), cf); }
    if (cf > 0) hemiLight.intensity = lerp(hemiLight.intensity, 0.9, cf) * (1.0 + beatBass * 0.5 + beatSnare * 0.28); // патч47
    keyLight.intensity = lerp(0.75, 1.5, f) * (0.3 + 0.7 * rv) * (1.0 + beatBass * 0.35 + beatSnare * 0.2); // патч47
    if (!keyLight.userData.baseCol) keyLight.userData.baseCol = keyLight.color.clone();
    keyLight.color.copy(keyLight.userData.baseCol).lerp(_c1.setHex(0xbfcddd), cf);
    headLight.intensity = (lerp(55, 26, f) + audioLevelSm * 10) * (0.45 + 0.55 * rv) * (1 - cf * 0.78);
    headLight.color.copy(_c1.setHex(0xffc4a3)).lerp(_c2.setHex(0xfff1d8), f);
    if (cf > 0) headLight.color.lerp(_c1.setHex(0xdfe8f2), cf * 0.8);
    zoneLights.forEach(pl => { pl.intensity = (pl.userData.base * (0.6 + 0.45 * zoneFactor(pl.position.z)) + audioLevelSm * 2) * (0.35 + 0.65 * rv) * (1.0 + beatBass * 0.55 + beatSnare * 0.3); }); // патч47
    updateClubLights(elapsed); // патч47: клубные споты/лучи в бит
    shaftMats.forEach(m => { m.uniforms.uTime.value = elapsed; m.uniforms.uAudio.value = audioLevelSm; m.uniforms.uIntensity.value = m.userData.base * (0.3 + 0.7 * rv) * (1 + audioLevelSm * 0.3); });
    membraneMats.forEach(m => {
      m.uniforms.uTime.value = elapsed;
      m.uniforms.uAudio.value = audioLevelSm;
      m.uniforms.uIntensity.value = (m.userData.base || 0.9) * (0.35 + 0.65 * rv);
      m.uniforms.uFogColor.value.copy(scene.fog.color);
      m.uniforms.uFogNear.value = scene.fog.near;
      m.uniforms.uFogFar.value = scene.fog.far;
    });
    if (pointsMat) { pointsMat.uniforms.uTime.value = elapsed; pointsMat.uniforms.uAudio.value = audioLevelSm; pointsMat.uniforms.uOpacity.value = 0.55 * rv; if (pointsMat.uniforms.uKick) { pointsMat.uniforms.uKick.value = beatBass; pointsMat.uniforms.uSnare.value = beatSnare; pointsMat.uniforms.uBeatPhase.value = beatPhase; } } // патч40
    if (postPass && postMat) {
      postMat.uniforms.uExposure.value = lerp(1.05, 1.18, f) * (1 - cf * 0.13) * (1.0 + beatBass * 0.18 + beatSnare * 0.08); // патч47: экспозиция дышит с битом
      postMat.uniforms.uGrain.value = 0; // белого шума больше нет: зерно отключено полностью
      postMat.uniforms.uReveal.value = rv;
      postMat.uniforms.uVig.value = lerp(0.5, 0.34, f);
      postMat.uniforms.uBloom.value = 0.5 + cf * 0.18; // патч29: в городе купол и лучи светятся сильнее
      postMat.uniforms.uCityGrade.value = cf;
    } else if (renderer) {
      renderer.toneMappingExposure = lerp(1.05, 1.18, f);
    }
    if(cathedralGroup && cathedralGroup.userData.facadeLights){
      cathedralGroup.userData.facadeLights.forEach((lamp,i)=>{
        lamp.intensity=117+11*Math.sin(elapsed*.39+i*.8)+groove.kick*8;
      });
    }
    // ключевой свет следует впереди камеры — архитектура получает тени именно здесь
    const ahead = camera.getWorldDirection(_v1);
    keyLight.position.copy(camera.position).addScaledVector(ahead, 16);
    keyLight.position.y += 9;
    keyLight.target.position.copy(camera.position).addScaledVector(ahead, 10);
    keyLight.target.updateMatrixWorld();
    accentSpots.forEach(sp => {
      const prox = clamp(1 - Math.abs(cam.z - sp.userData.z) / 46, 0, 1);
      sp.intensity = sp.userData.base * prox * zoneFactor(cam.z) * rv * (1.0 + beatBass * 1.1 + beatSnare * 0.5); // патч47: акценты вспухают на кик
    });
    if (skyMat) { skyMat.uniforms.uCity.value = cf; skyMat.uniforms.uTime.value = elapsed; if (skyDome) skyDome.position.copy(camera.position); }
    if (waterMat) {
      waterMat.uniforms.uTime.value = elapsed;
      waterMat.uniforms.uCamPos.value.copy(camera.position);
      waterMat.uniforms.uFogColor.value.copy(scene.fog.color);
      waterMat.uniforms.uFogNear.value = scene.fog.near;
      waterMat.uniforms.uFogFar.value = scene.fog.far;
    }
    if (mistMat) {
      mistMat.uniforms.uTime.value = elapsed;
      mistMat.uniforms.uCity.value = cf;
      mistMat.uniforms.uCamPos.value.copy(camera.position);
      try { mistMat.uniforms.uPixelRatio.value = renderer.getPixelRatio(); } catch (e) { /* ignore */ }
    }
    if (rainMat) {
      rainMat.uniforms.uTime.value = elapsed;
      rainMat.uniforms.uCity.value = cf;
      rainMat.uniforms.uCamPos.value.copy(camera.position);
      try { rainMat.uniforms.uPixelRatio.value = renderer.getPixelRatio(); } catch (e) { /* ignore */ }
    }
    amwVeils.forEach(v => { v.rotation.z = Math.sin(elapsed * 0.4 + v.userData.phase) * 0.03; });
    const wantWorld = cam.z > 70 ? 'amwaposol' : 'posolosop';
    if (window.DualWorld && window.DualWorld.get() !== wantWorld) window.DualWorld.set(wantWorld, true);
    const zEl = document.getElementById('gal-zone');
    if (zEl) { const zn = zoneName(cam.z); if (zEl.textContent !== zn) zEl.textContent = zn; }
  }
  function renderFrame() {
    updatePlanarReflection();
    updateMotionBlurUniform();
    if (postPass) {
      ensureRt();
      if (postMat) postMat.uniforms.uTime.value = elapsed;
      renderer.setRenderTarget(rt);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      renderer.render(postScene, postCam);
    } else {
      renderer.render(scene, camera);
    }
  }
  function loop(t) {
    if (!running) return;
    raf = requestAnimationFrame(loop);
    const dt = clamp((t - lastT) / 1000 || 0.016, 0.001, 0.05);
    lastT = t;
    elapsed += dt;
    if (dt > 0) qualityState.fpsEma += (1 / dt - qualityState.fpsEma) * 0.04;
    qualityState.adaptTimer += dt;
    if (qualityState.adaptTimer > 2.5 && threeReady) adaptiveStep();
    if (threeReady && !introDone) { threeElapsed += dt; if (threeElapsed >= 3.2) { introDone = true; introActive = false; } }
    stepMovement(dt);
    if (threeReady) {
      updateCameraPose(dt, false);
      applyCamAnim(dt);
      // патч33: камера едет -> pixelRatio 1.5 (overdraw), остановились -> вернуть полный
      if (camera && camera.position) {
        if (!loop._pv) loop._pv = new THREE.Vector3();
        const mvD = loop._pv.distanceTo(camera.position);
        loop._pv.copy(camera.position);
        const isMoving = mvD > 0.015;
        if (isMoving !== loop._mov) { loop._mov = isMoving; capDprMoving = isMoving; resize(); }
      }
      updateHoverFocus(dt);
      updateAtmosphere();
      updateDistortion(dt);
      updateCityAudio(dt);
      updateBeatAudio(dt); // патч38: анализатор битов в каждый кадр
      updateCrowd();

      renderFrame();
      if (!loop._ldHidden) { loop._ldHidden = true; try { const ld = document.getElementById('gal-loader'); if (ld) ld.classList.add('done'); window.__galReady = true; } catch (e) {} } // патч122 v7.7: лоадер снят после первого кадра
    }
  }

  /* ================= ввод ================= */
  function setMode(m, silent) {
    const prev = mode;
    mode = m === 'free' ? 'free' : 'scroll';
    try { localStorage.setItem('gal_mode', mode); } catch (e) { /* ignore */ }
    if (threeReady && camera && prev !== mode) {
      transFromPos = camera.position.clone();
      transFromQuat = camera.quaternion.clone();
      transT = 0; transActive = true;
      if (mode === 'free' && freePos) {
        const pp = pathPoseAt(scrollS);
        freePos.copy(pp.pos);
        freeVel.set(0, 0, 0);
        cam.yaw = pp.yaw + cam.yaw;
        cam.pitch = pp.pitch + cam.pitch;
      } else if (mode === 'scroll' && freePos) {
        targetS = arcForZ(freePos.z);
        scrollS = targetS;
        const pp = pathPoseAt(scrollS);
        cam.yaw = wrapAngle(cam.yaw - pp.yaw);
        cam.pitch = clamp(cam.pitch - pp.pitch, -0.55, 0.55);
      }
    } else if (freePos && mode === 'scroll') {
      targetS = arcForZ(freePos.z); scrollS = targetS;
    }
    const b1 = document.getElementById('gal-mode-scroll');
    const b2 = document.getElementById('gal-mode-free');
    if (b1) b1.classList.toggle('on', mode === 'scroll');
    if (b2) b2.classList.toggle('on', mode === 'free');
    const h = document.getElementById('gal-hint');
    if (h) { const coarse51 = !!(window.matchMedia && window.matchMedia('(pointer:coarse)').matches); h.innerHTML = mode === 'scroll'
      ? '<b>Плывите вперёд</b> — колесо мыши или свайп вверх. Мышь — осмотр. Клик по работе открывает музыку.' + (coarse51 ? ' На телефоне движение — крест слева внизу (верх/низ/лево/право), осмотр — свайп.' : '')
      : '<b>Свободная прогулка</b> — W A S D или стрелки, мышь — осмотр, колесо — ближе/дальше. Клик по работе открывает музыку.' + (coarse51 ? ' На телефоне — крест слева внизу, осмотр — свайп.' : ''); } // патч51
    if (!silent) { h.classList.remove('gone'); hideHintSoon(); }
  }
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
      pointer.nx = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
      pointer.ny = (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
      if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) {
        const p = [...pointers.values()];
        const nd = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y);
        const delta = nd - pinchDist;
        pinchDist = nd;
        if (mode === 'free' && freePos) {
          freePos.z = clamp(freePos.z + delta * 0.05, Z_MIN, Z_MAX);
          scrollS = targetS = arcForZ(freePos.z);
        } else {
          targetS = clamp(targetS + delta * 0.05, 3, curveLen - 6);
        }
        hideHintSoon();
        return;
      }
      if (!dragging) return;
      const dx = e.clientX - dragging.x, dy = e.clientY - dragging.y;
      dragging.moved += Math.abs(dx) + Math.abs(dy);
      if (dragging.moved > 5) {
        cancelIntro(); startCamReturn();
        cam.yaw = clamp(cam.yaw - dx * 0.0032, -2.8, 2.8);
        cam.pitch = clamp(cam.pitch - dy * 0.0022, -0.55, 0.55);
        if (mode === 'scroll') targetS = clamp(targetS - dy * 0.035, 3, curveLen - 6);
        hideHintSoon();
      }
      dragging.x = e.clientX; dragging.y = e.clientY;
    });
    const endPointer = e => {
      const wasDrag = dragging;
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinchDist = 0;
      if (pointers.size === 0) {
        if (wasDrag && wasDrag.moved <= 6 && performance.now() - wasDrag.t < 500) {
          pointer.x = e.clientX; pointer.y = e.clientY; pointer.inside = true;
          const hit = pickAt(e.clientX, e.clientY);
          if (hit && hit.object.userData.media && hit.object.userData.exhibit) {
            const mex = hit.object.userData.exhibit;
            try {
              if (hit.object.userData.media === 'stop') { if (GalPlayer.current && GalPlayer.current.exhibit === mex) GalPlayer.stop(); }
              else if (GalPlayer.current && GalPlayer.current.exhibit === mex) GalPlayer.toggle();
              else GalPlayer.playExhibit(mex);
            } catch (err) { /* ignore */ }
          }
          else if (hit && hit.object.userData.exhibit) openExhibit(hit.object.userData.exhibit, true);
          else if (focused && Math.hypot(e.clientX - window.innerWidth / 2, e.clientY - window.innerHeight / 2) < 140) openExhibit(focused, true);
        }
        dragging = null;
      }
    };
    canvas.addEventListener('pointerup', endPointer);
    canvas.addEventListener('pointercancel', endPointer);
    canvas.addEventListener('pointerleave', () => { pointer.inside = false; });
    canvas.addEventListener('wheel', e => {
      e.preventDefault();
      cancelIntro(); startCamReturn();
      const d = clamp(e.deltaY, -220, 220);
      if (mode === 'scroll') targetS = clamp(targetS + d * 0.016, 3, curveLen - 6);
      else if (freePos) { freePos.z = clamp(freePos.z + d * 0.008, Z_MIN, Z_MAX); scrollS = targetS = arcForZ(freePos.z); }
      hideHintSoon();
    }, { passive: false });
    try { // патч51: сенсорный крест верх/низ/лево/право — те же keys, что WASD
      const dpadMap = { up: 'w', down: 's', left: 'a', right: 'd' };
      document.querySelectorAll('#gal-dpad .gal-dpad-btn').forEach(btn => {
        const kk = dpadMap[btn.dataset.dir]; if (!kk) return;
        const dn51 = e => { e.preventDefault(); keys[kk] = true; btn.classList.add('on'); cancelIntro(); startCamReturn(); hideHintSoon(); try { btn.setPointerCapture(e.pointerId); } catch (err) {} };
        const up51 = () => { keys[kk] = false; btn.classList.remove('on'); };
        btn.addEventListener('pointerdown', dn51);
        btn.addEventListener('pointerup', up51);
        btn.addEventListener('pointercancel', up51);
        btn.addEventListener('lostpointercapture', up51);
        btn.addEventListener('contextmenu', ev2 => ev2.preventDefault());
      });
    } catch (e) { /* мобильный крест не критичен */ }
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
      if (k === 'enter' && !modalOpen && !/INPUT|TEXTAREA|SELECT|BUTTON/.test(tag)) {
        const ev = document.getElementById('exhibit-view');
        if (focused && ev && ev.hidden) { openExhibit(focused, true); return; }
      }
      if (modalOpen) return;
      if (/INPUT|TEXTAREA|SELECT/.test(tag)) return;
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
      keys[k] = true; keys['shift'] = e.shiftKey;
      if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].indexOf(k) >= 0) { cancelIntro(); startCamReturn(); }
    });
    window.addEventListener('keyup', e => { keys[(e.key || '').toLowerCase()] = false; keys['shift'] = e.shiftKey; });
    window.addEventListener('resize', () => { if (threeReady) resize(); });
    document.addEventListener('visibilitychange', () => { if (!document.hidden && running && !raf) { lastT = performance.now(); raf = requestAnimationFrame(loop); } });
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
        '<button class="btn sm" data-q="auto" type="button">Авто</button>' +
        '<button class="btn sm" data-q="ultra" type="button">Ultra</button>' +
        '<button class="btn sm" data-q="high" type="button">High</button>' +
        '<button class="btn sm" data-q="mobile" type="button">Mobile</button></div>' +
        '<div class="f-hint">Ultra — тени 2048, HDR-постобработка и максимум частиц; High — сбалансировано; Mobile — облегчённая сцена для телефонов. При просадке FPS качество само снизится по шагам.</div></div>' +
        '</div>',
      footer: '<button class="btn ghost sm" id="gs-close" type="button">Готово</button>',
    });
    if (!win) return;
    const mark = () => {
      const ms = $('#gs-mode-scroll', win.bodyEl), mf = $('#gs-mode-free', win.bodyEl);
      if (ms) ms.className = 'btn sm' + (mode === 'scroll' ? ' primary' : ' ghost');
      if (mf) mf.className = 'btn sm' + (mode === 'free' ? ' primary' : ' ghost');
      $$('[data-q]', win.bodyEl).forEach(b => {
        b.className = 'btn sm' + (b.getAttribute('data-q') === quality ? ' primary' : ' ghost');
      });
    };
    mark();
    $('#gs-mode-scroll', win.bodyEl).addEventListener('click', () => { setMode('scroll'); mark(); });
    $('#gs-mode-free', win.bodyEl).addEventListener('click', () => { setMode('free'); mark(); });
    $$('[data-q]', win.bodyEl).forEach(b => b.addEventListener('click', () => {
      quality = b.getAttribute('data-q');
      try { localStorage.setItem('gal_quality3', quality); } catch (e) { /* ignore */ }
      effectiveQuality = quality === 'auto' ? 'ultra' : quality; // патч28
      if (threeReady) applyQuality(effectiveQuality);
      mark();
    }));
    $('#gs-close', win.footEl).addEventListener('click', () => window.RR.Modal.closeTopUI());
  }
  function bindHud() {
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
  }

  /* ================= старт ================= */
  async function loadThree() {
    if (window.THREE) return window.THREE;
    const url = new URL('vendor/three.module.js', scriptUrl).href;
    return await import(url);
  }
  function start() {
    buildExhibits();
    bindInput();
    bindHud();
    setMode(mode, true);
    running = true;
    lastT = performance.now();
    raf = requestAnimationFrame(loop);
    hideHintSoon();
    loadThree().then(ns => {
      THREE = ns;
      initThree();
      threeReady = true;
    }).catch(err => {
      threeReady = false;
      console.error('WebGL/Three.js недоступен, показан fallback:', err);
      const n = document.getElementById('gal-nogl');
      if (n) n.hidden = false;
      const ld2 = document.getElementById('gal-loader'); if (ld2) ld2.classList.add('done');
    });
  }
  let tries = 0;
  const boot = setInterval(() => {
    tries++;
    const ready = window.RR.state && window.RR.state.releases && window.RR.state.releases.length;
    const seedReady = window.LOV_SEED && window.LOV_SEED.releases && window.LOV_SEED.releases.length;
    if (ready || seedReady || tries > 60) {
      clearInterval(boot);
      if (!ready && seedReady) window.RR.state = window.LOV_SEED;
      start();
    }
  }, 150);

  window.DualGallery = {
    debug() {
      return {
        x: cam.x, z: cam.z, targetZ: targetS, yaw: cam.yaw, pitch: cam.pitch, mode, zone: zoneName(cam.z),
        exhibits: exhibits.length, focused: focused ? focused.title : null,
        hovered: hovered ? hovered.title : null, quads: displayMeshes.length, mediaBars: mediaHitMeshes.length, glOK: threeReady,
        quality: effectiveQuality, userQuality: quality, three: !!THREE,
        drawCalls: renderer ? renderer.info.render.calls : 0,
        triangles: renderer ? renderer.info.render.triangles : 0,
        grain: postMat ? postMat.uniforms.uGrain.value : -1, bloom: postMat && postMat.uniforms.uBloom ? postMat.uniforms.uBloom.value : -1,
        reveal: postMat ? postMat.uniforms.uReveal.value : -1,
        loadedTex: exhibits.filter(e => e.loaded).length,
        dither: distTotal, distMax: +distMaxInfl.toFixed(3), distOn: !!distObj, cityOn: !!cityGroup, pile: pileTotal, crowd: crowdTotal, souls: (soulPoints && soulPoints.geometry && soulPoints.geometry.attributes && soulPoints.geometry.attributes.position) ? soulPoints.geometry.attributes.position.count : 0, flames: (flamePoints && flamePoints.geometry && flamePoints.geometry.attributes && flamePoints.geometry.attributes.position) ? flamePoints.geometry.attributes.position.count : 0, beatBass: +beatBass.toFixed(3), beatSnare: +beatSnare.toFixed(3), beatCount: beatCounter, beatMid: +beatMid.toFixed(3), beatSrc: beatSrcName, stageState: (stageAudio ? (stageAudio.paused ? 'paused' : 'play') : 'none') + '/' + (stageDirectOnly55 ? 'direct' : 'graph') + '/' + (stageUnlocked55 ? 'unl' : 'lock') + '/' + Math.round(stageProx * 100) + '/duck' + Math.round(stageGalDuck * 100), shells: crowdTotal, glowOn: !!glowMesh, shellErr: (typeof window !== 'undefined' && window.__shellErr32) || null, cathedralOn: !!cathedralGroup, performerOn: !!performerGrp, perfGlb: perfGlbOn57, mistOn: !!mistMat, planarOn: !!(waterMat && waterMat.uniforms.uUseRefl && waterMat.uniforms.uUseRefl.value > 0.5), // патч39: debug + beat-поля выше
        camPos: camera ? [camera.position.x, camera.position.y, camera.position.z] : null,
        ex0: (exhibits[0] && exhibits[0].group) ? [exhibits[0].group.position.x, exhibits[0].group.position.y, exhibits[0].group.position.z] : null,
      };
    },
    teleport(z, x, yaw, pitch) {
      transActive = false;
      const zz = clamp(z, Z_MIN, Z_MAX);
      if (mode === 'free' && freePos) {
        const sec = sectionAt(zz);
        freePos.set(clamp(x === undefined ? sec.cx : x, sec.cx - lerp(lerp(sec.hw - 1.0, 8.4, cityFactor(zz)), 12.5, sstep(154, 160, zz)), sec.cx + lerp(lerp(sec.hw - 1.0, 8.4, cityFactor(zz)), 12.5, sstep(154, 160, zz))), EYE_Y, zz);
        if (freeVel) freeVel.set(0, 0, 0);
        cam.yaw = yaw || 0; cam.pitch = pitch || 0;
        scrollS = targetS = arcForZ(zz);
      } else {
        scrollS = targetS = arcForZ(zz);
        cam.yaw = yaw || 0; cam.pitch = pitch || 0;
        if (freePos && curve) freePos.copy(pathPoseAt(scrollS).pos);
      }
      cam.z = zz;
      if (threeReady) updateCameraPose(0.05, true);
    },
    setMode(m) { setMode(m); },
    projectAt(i) {
      const ex = exhibits[i];
      if (!ex || !ex.group || !threeReady) return null;
      const pr = projectWorld(ex.group.position);
      return pr ? { x: pr.x, y: pr.y } : null;
    },
    openAt(i) { const ex = exhibits[i]; if (ex) openExhibit(ex, true); },
    playerState() {
      const c = GalPlayer.current;
      return { status: GalPlayer.status, kind: c ? c.kind : null, title: c ? c.title : null, ready: GalPlayer.scReady, dur: c && c.kind === 'sc' ? GalPlayer.scDuration : (GalPlayer.audio ? GalPlayer.audio.duration : 0) };
    },
    setQuality(q) {
      quality = q;
      effectiveQuality = q === 'auto' ? detectQuality() : q;
      if (threeReady) applyQuality(effectiveQuality);
    },
    isOpen: () => running,
  };
})();
