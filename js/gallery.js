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

  const Z_MIN = 3, Z_MAX = 146, EYE_Y = 2.65;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  function zoneFactor(z) { const t = clamp((z - 56) / 28, 0, 1); return t * t * (3 - 2 * t); }
  function zoneName(z) { return z < 56 ? 'Зал I · Мир тени' : (z < 84 ? 'Переход · память о тени' : 'Зал III · Мир без тени'); }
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
    if ((navigator.hardwareConcurrency || 4) >= 8) return 'ultra';
    return 'high';
  }
  let quality = 'auto';
  try { quality = localStorage.getItem('gal_quality3') || 'auto'; } catch (e) { /* ignore */ }
  if (['full', 'lite'].indexOf(quality) >= 0) quality = quality === 'lite' ? 'mobile' : 'auto';
  if (['ultra', 'high', 'mobile', 'auto'].indexOf(quality) < 0) quality = 'auto';
  let effectiveQuality = quality === 'auto' ? detectQuality() : quality;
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
  let qualityState = { dynScale: 1, dynPost: true, dynShadows: true, fpsEma: 60, adaptTimer: 0 };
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
        this._analyser.fftSize = 256;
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
        let sum = 0; const n = Math.min(10, this._freq.length);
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
  const accentSpots = [];
  const amwVeils = [];
  let threeElapsed = 0, introActive = true, introDone = false;
  let camAnim = null, _desPos = null, _desQuat = null;
  let distObj = null, distMat = null, distGeo = null, distCenters = [], distVecs = [], distTotal = 0, distMaxInfl = 0;
  let distColDark = null, distColLight = null;
  let shellMesh = null, pointsObj = null, pointsMat = null;
  const membraneMats = [], shaftMats = [], displayMeshes = [];
  let rt = null, postScene = null, postCam = null, postMat = null, postPass = true, needsRt = true;
  let freePos = null, freeVel = null;
  let transActive = false, transT = 0, transDur = 0.85, transFromPos = null, transFromQuat = null;
  let _v1 = null, _v2 = null, _v3 = null, _q1 = null, _e1 = null, _c1 = null, _c2 = null;
  const DARK_FOG = null; // инициализируются в initThree (нужен THREE.Color)
  let fogDark = null, fogLight = null;
  const PRESETS = {
    ultra: { dpr: 2, shadows: true, shadowSize: 2048, post: true, samples: 4, particles: 900 },
    high: { dpr: 1.75, shadows: true, shadowSize: 1024, post: true, samples: 2, particles: 450 },
    mobile: { dpr: 1.4, shadows: false, shadowSize: 0, post: false, samples: 0, particles: 0 },
  };

  /* --- параметрическое сечение зала: центр, ширина, высота и глубина ниш меняются по маршруту --- */
  function sectionAt(z) {
    const cx = Math.sin(z * 0.045) * 1.5 + Math.sin(z * 0.013 + 1.2) * 0.9;
    const hw = clamp(6.1 + Math.sin(z * 0.055 + 0.8) * 0.9 + Math.sin(z * 0.021) * 0.5, 5.1, 7.2);
    const h = clamp(7.2 + Math.sin(z * 0.04 + 2.1) * 0.7 + (z > 84 ? 0.5 : 0), 6.4, 8.1);
    const ridge = cx + Math.sin(z * 0.05 + 0.4) * 1.25;
    const depthL = 0.25 + 0.75 * Math.pow(0.5 + 0.5 * Math.sin(z * 0.11), 2);
    const depthR = 0.25 + 0.75 * Math.pow(0.5 + 0.5 * Math.sin(z * 0.1 + 2.0), 2);
    const pts = [
      [cx - hw, 0], [cx - hw - depthL, h * 0.3], [cx - hw * 0.86, h * 0.64], [cx - hw * 0.66, h * 0.84],
      [ridge, h],
      [cx + hw * 0.66, h * 0.84], [cx + hw * 0.86, h * 0.64], [cx + hw + depthR, h * 0.3], [cx + hw, 0],
      [cx - hw, 0],
    ];
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    return { cx, hw, h, ridge, depthL, depthR, pts, cum };
  }
  function arcForZ(z) {
    if (!curveSamples.length) return clamp(z, 3, 140);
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

  /* --- процедурные поверхности: albedo (тень/свет), высота -> normal, шероховатость --- */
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
    t.anisotropy = Math.min(8, maxAniso || 4);
    return t;
  }
  let surfDark = null, surfLight = null, surfHeight = null, surfNormal = null, surfRough = null, memoryTex = null;
  let surfLight2 = null, surfNormal2 = null;
  function makeSurfaceTextures(maxAniso) {
    const darkCv = paintSurface('#2b1d20', ['rgba(6,2,4,A)', 'rgba(84,18,22,A)', 'rgba(160,120,110,A)', 'rgba(30,10,12,A)'], 0.5, 11);
    const lightCv = paintSurface('#e6dbc3', ['rgba(255,252,240,A)', 'rgba(168,148,112,A)', 'rgba(120,90,64,A)', 'rgba(196,180,150,A)'], 0.28, 29);
    const heightCv = paintSurface('#808080', ['rgba(0,0,0,A)', 'rgba(255,255,255,A)', 'rgba(70,70,70,A)', 'rgba(200,200,200,A)'], 0.6, 47);
    const roughCv = paintSurface('#b0b0b0', ['rgba(60,60,60,A)', 'rgba(230,230,230,A)', 'rgba(120,120,120,A)'], 0.15, 71);
    surfDark = canvasTex(darkCv, true, maxAniso);
    surfLight = canvasTex(lightCv, true, maxAniso);
    surfHeight = canvasTex(heightCv, false, maxAniso);
    surfNormal = canvasTex(normalFromHeight(heightCv, 2.4), false, maxAniso);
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
      map: surfDark, normalMap: surfNormal, normalScale: new THREE.Vector2(0.85, 0.85),
      bumpMap: surfHeight, bumpScale: 0.6, roughnessMap: surfRough,
      roughness: roughness, metalness: metalness, envMapIntensity: envInt, side: THREE.DoubleSide,
    });
    m.onBeforeCompile = sh => {
      sh.uniforms.uMapLight = { value: surfLight };
      sh.vertexShader = 'attribute float aZone;\nvarying float vZone;\n' + sh.vertexShader.replace(
        '#include <begin_vertex>', '#include <begin_vertex>\n vZone = aZone;');
      sh.fragmentShader = 'uniform sampler2D uMapLight;\nvarying float vZone;\n' + sh.fragmentShader.replace(
        '#include <map_fragment>',
        '#ifdef USE_MAP\n vec4 darkS = texture2D( map, vMapUv );\n vec4 lightS = texture2D( uMapLight, vMapUv );\n diffuseColor *= mix( darkS, lightS, vZone );\n#endif');
      m.userData.shader = sh;
    };
    m.customProgramCacheKey = () => 'surface-zone-v1';
    return m;
  }
  function addZoneAttr(geo, val) {
    const n = geo.attributes.position.count;
    const arr = new Float32Array(n).fill(val);
    geo.setAttribute('aZone', new THREE.BufferAttribute(arr, 1));
    return geo;
  }

  /* --- геометрия оболочки: параметрические стены/пол/потолок одним непрерывным телом --- */
  function buildShell() {
    const secs = [];
    for (let z = -6; z <= 158; z += 2) secs.push({ z, s: sectionAt(z) });
    // Сглаженное сечение: Catmull-Rom сплайн через контрольные точки профиля —
    // стена плавно перетекает в потолок без фасеток и острых углов.
    const colsOf = sec => {
      const ctrl = sec.s.pts.slice(0, 9).map(p => new THREE.Vector2(p[0], p[1]));
      const spline = new THREE.SplineCurve(ctrl);
      const wall = spline.getPoints(26);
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
    const pos = [], uv = [], zone = [], idx = [];
    secs.forEach((e, r) => {
      const { cols, cum } = rows[r];
      for (let c = 0; c < NC; c++) {
        pos.push(cols[c].x, cols[c].y, e.z);
        uv.push(e.z * 0.16, cum[c] * 0.16);
        zone.push(zoneFactor(e.z));
      }
      if (r > 0) {
        for (let c = 0; c < NC - 1; c++) {
          const a = (r - 1) * NC + c, b = a + 1, d = r * NC + c, e2 = d + 1;
          idx.push(a, d, b, b, d, e2);
        }
      }
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setAttribute('aZone', new THREE.Float32BufferAttribute(zone, 1));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const mat = surfaceMaterial(0.92, 0.05, 0.35);
    shellMesh = new THREE.Mesh(geo, mat);
    shellMesh.receiveShadow = true;
    scene.add(shellMesh);
    // торцевые стены
    const capMat = surfaceMaterial(0.95, 0.02, 0.25);
    [[-6.2, 0, 0], [158.4, Math.PI, zoneFactor(150)]].forEach(cfg => {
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
    const cDark = new THREE.Color(0x6e141c), cLight = new THREE.Color(0xb99c5e);
    secs.forEach((e, k) => {
      const c = _c1 ? _c1.copy(cDark).lerp(cLight, zoneFactor(e.z)) : new THREE.Color().copy(cDark).lerp(cLight, zoneFactor(e.z));
      rpos.push(e.s.cx - 1.7, 0.03, e.z, e.s.cx + 1.7, 0.03, e.z);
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
    const runnerMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0.04, envMapIntensity: 0.45, side: THREE.DoubleSide });
    const runner = new THREE.Mesh(rgeo, runnerMat);
    runner.receiveShadow = true;
    scene.add(runner);
    // фирменная подпись-принт по всей дорожке: чёрный отпечаток на белом фоне текстуры
    // умножается на вершинные цвета — красная дорожка в тени, золотая в свете, подпись везде.
    // Зеркальный повтор по длине: пламя стыкуется без швов, амбиграмма-логотип читается в обе стороны.
    new THREE.TextureLoader().load('media/posolosop/signature-carpet.jpg', t => {
      t.colorSpace = THREE.SRGBColorSpace;
      t.wrapS = THREE.MirroredRepeatWrapping;
      t.wrapT = THREE.RepeatWrapping;
      // период 7.4 м: подпись 3.4 м + 4 м пустого ковра (1 ставишь — 4 пропускаешь);
      // u развёрнут для читаемости с камеры; подпись — в верхней части ячейки текстуры
      if (t.repeat && t.repeat.set) t.repeat.set(-1, 0.676);
      t.anisotropy = 8;
      runnerMat.map = t;
      runnerMat.needsUpdate = true;
    });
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
    for (let z = 4; z <= 152; z += 8) colZs.push(z);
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
    for (let z = 10; z <= 154; z += 12) archZs.push(z);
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
    // светлые рёбра-пилястры в третьей зоне
    const finZs = [];
    for (let z = 88; z <= 150; z += 6) finZs.push(z);
    const finGeo = new THREE.BoxGeometry(0.16, 1, 0.7);
    finGeo.translate(0, 0.5, 0);
    const finMat = new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0.35, envMapIntensity: 0.9 });
    const fins = new THREE.InstancedMesh(finGeo, finMat, finZs.length * 2);
    let fi = 0;
    finZs.forEach(z => {
      const sec = sectionAt(z);
      [-1, 1].forEach(side => {
        dummy.position.set(sec.cx + side * (sec.hw - 0.35), 0.9, z);
        dummy.rotation.set(0, -side * 0.18 + (srand() - 0.5) * 0.15, 0);
        dummy.scale.set(1, 2.1 + srand() * 1.3, 1);
        dummy.updateMatrix();
        fins.setMatrixAt(fi, dummy.matrix);
        fins.setColorAt(fi, gradientColor(0xd9c9a3, 0xf0e3c0, clamp((z - 88) / 62, 0, 1)));
        fi++;
      });
    });
    group.add(fins);
    // щупальца-жилы вдоль тёмных стен
    const tendrilMat = new THREE.MeshPhysicalMaterial({ color: 0x120406, roughness: 0.3, metalness: 0.05, clearcoat: 0.7, clearcoatRoughness: 0.4, envMapIntensity: 0.6 });
    for (let i = 0; i < 7; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const z0 = 4 + i * 6 + srand() * 3;
      const pts = [];
      for (let k = 0; k < 6; k++) {
        const zz = z0 + k * (2.2 + srand() * 1.4);
        const sec = sectionAt(zz);
        pts.push(new THREE.Vector3(sec.cx + side * (sec.hw - 0.5 - srand() * 0.9), 0.4 + (k % 2 ? 1.7 : 0.5) + srand() * 1.2, zz));
      }
      const tube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 0.05 + srand() * 0.05, 6), tendrilMat);
      group.add(tube);
    }
    // пятна памяти в светлой зоне (следы тёмного мира)
    const patchMat = new THREE.MeshStandardMaterial({ color: 0x331016, alphaMap: memoryTex, transparent: true, roughness: 1, metalness: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, envMapIntensity: 0.2 });
    for (let i = 0; i < 12; i++) {
      const z = 90 + srand() * 58, sec = sectionAt(z), side = i % 2 === 0 ? -1 : 1;
      const p = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), patchMat);
      p.position.set(sec.cx + side * (sec.hw - 0.28), 1.2 + srand() * 2.6, z);
      p.rotation.y = side < 0 ? Math.PI / 2 : -Math.PI / 2;
      p.scale.set(1.6 + srand() * 2.2, 1.1 + srand() * 1.8, 1);
      group.add(p);
    }
    for (let i = 0; i < 4; i++) {
      const z = 96 + srand() * 48, sec = sectionAt(z);
      const p = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), patchMat);
      p.position.set(sec.cx + (srand() - 0.5) * 4, 0.045, z);
      p.rotation.set(-Math.PI / 2, 0, srand() * 3);
      p.scale.set(2.2 + srand() * 2, 1.6 + srand() * 1.6, 1);
      group.add(p);
    }
    // финальный портал и входное кольцо
    const endSec = sectionAt(150);
    const ringMat = new THREE.MeshStandardMaterial({ color: 0xcaa64a, emissive: 0x8a6d2a, emissiveIntensity: 0.8, metalness: 0.9, roughness: 0.3, envMapIntensity: 1.2 });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(2.7, 0.09, 12, 64), ringMat);
    ring.position.set(endSec.cx, 3.4, 150);
    group.add(ring);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(2.55, 48), new THREE.MeshBasicMaterial({ color: 0xf3e8cf, transparent: true, opacity: 0.13, side: THREE.DoubleSide, depthWrite: false }));
    disc.position.copy(ring.position);
    group.add(disc);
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
      { z: 72, side: 1 }, { z: 96, side: -1 }, { z: 118, side: 1 },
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
    const spots = [60, 78, 96, 114, 132];
    spots.forEach((z, i) => {
      const sec = sectionAt(z);
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 }, uIntensity: { value: 0.16 + zoneFactor(z) * 0.22 }, uAudio: { value: 0 },
          uColor: { value: new THREE.Color(z < 84 ? 0xd98a5a : 0xf0dcb0) },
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
      mat.userData.base = 0.16 + zoneFactor(z) * 0.22;
      shaftMats.push(mat);
      const mesh = new THREE.Mesh(geo, mat);
      const side = i % 2 === 0 ? -1 : 1;
      mesh.position.set(sec.cx + side * 1.4, 4.4, z);
      mesh.rotation.set(0.18, 0, side * 0.38);
      mesh.renderOrder = 6;
      scene.add(mesh);
    });
  }

  /* --- частицы: GPU-шейдер с псевдо-curl движением, плотность по профилю качества --- */
  function buildParticles() {
    const N = 900;
    const pos = new Float32Array(N * 3), seed = new Float32Array(N), size = new Float32Array(N), zoneA = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const z = srand() * 152, sec = sectionAt(z);
      pos[i * 3] = sec.cx + (srand() * 2 - 1) * (sec.hw - 1);
      pos[i * 3 + 1] = 0.3 + srand() * 6.2;
      pos[i * 3 + 2] = z;
      seed[i] = srand() * 100;
      size[i] = 0.5 + srand() * 1.1;
      zoneA[i] = zoneFactor(z);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    geo.setAttribute('aZone', new THREE.BufferAttribute(zoneA, 1));
    pointsMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 }, uScale: { value: 800 }, uAudio: { value: 0 }, uOpacity: { value: 0 },
        uColA: { value: new THREE.Color(0xff7a4a) }, uColB: { value: new THREE.Color(0xd8b96a) },
      },
      vertexShader: `
        attribute float aSeed; attribute float aSize; attribute float aZone;
        uniform float uTime, uScale, uAudio;
        varying float vZone; varying float vFade;
        void main(){
          vZone = aZone;
          vec3 p = position;
          p.x += sin(uTime * 0.31 + aSeed * 1.7) * 0.35;
          p.y += sin(uTime * 0.23 + aSeed * 2.3) * 0.28;
          p.z += cos(uTime * 0.27 + aSeed * 1.3) * 0.35;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          float dist = max(0.5, -mv.z);
          gl_PointSize = clamp(aSize * (0.03 + uAudio * 0.02) * uScale / dist, 1.0, 5.0);
          vFade = smoothstep(70.0, 30.0, dist);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        uniform vec3 uColA, uColB;
        uniform float uOpacity;
        varying float vZone; varying float vFade;
        void main(){
          vec2 c = gl_PointCoord * 2.0 - 1.0;
          float a = smoothstep(1.0, 0.15, length(c)) * 0.34 * vFade * uOpacity;
          gl_FragColor = vec4(mix(uColA, uColB, vZone), a);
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
    };
    const matteMats = {
      dark: new THREE.MeshStandardMaterial({ color: 0x17100e, roughness: 0.92, metalness: 0.0, envMapIntensity: 0.25 }),
      gold: new THREE.MeshStandardMaterial({ color: 0xe9dfc6, roughness: 0.85, metalness: 0.0, envMapIntensity: 0.4 }),
      pale: new THREE.MeshStandardMaterial({ color: 0xddd0b2, roughness: 0.85, metalness: 0.0, envMapIntensity: 0.4 }),
    };
    const frameProfiles = { dark: { r: 0.05, d: 0.16 }, gold: { r: 0.035, d: 0.12 }, pale: { r: 0.12, d: 0.1 } };
    const stripColors = { posolosop: 0xd43a2e, amwaposol: 0xd8b25a, shared: 0xcfc4a8 };
    exhibits.forEach((ex, idx) => {
      const sec = sectionAt(ex.z);
      const narrow = window.innerWidth < 760;
      let inset = 0.55;
      if (ex.overlay > 0 || narrow) inset = 2.0;
      else if (ex.world === 'amwaposol') inset = ex.z >= 122 ? 1.9 : 1.15;
      const floating = inset > 1.0;
      const x = sec.cx + ex.side * (sec.hw - inset);
      const group = new THREE.Group();
      group.position.set(x, ex.yc, ex.z);
      const baseRotY = (ex.side < 0 ? Math.PI / 2 : -Math.PI / 2) + (floating ? -ex.side * 0.3 : -ex.side * 0.1);
      group.rotation.set(floating ? -0.03 : 0, baseRotY, 0);
      const prof = frameProfiles[ex.frame] || frameProfiles.dark;
      const frameMat = frameMats[ex.frame] || frameMats.dark;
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
      display.position.z = 0.045;
      display.userData.exhibit = ex;
      group.add(display);
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(ex.w, 0.07), new THREE.MeshBasicMaterial({ color: stripColors[ex.world] || 0xcccccc }));
      strip.position.set(0, -(ex.h / 2 + 0.09), 0.02);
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
          const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, rodLen, 6), frameMat);
          rod.position.set(s2 * ex.w * 0.3, ex.h / 2 + rodLen / 2 - 0.04, -0.12);
          group.add(rod); rods.push(rod);
        });
      }
      let overlayMesh = null;
      if (ex.overlay > 0) {
        overlayMesh = new THREE.Mesh(new THREE.PlaneGeometry(ex.w, ex.h),
          new THREE.MeshBasicMaterial({ color: 0x180a0c, alphaMap: memoryTex, transparent: true, opacity: ex.overlay * 0.9, depthWrite: false }));
        overlayMesh.position.z = 0.06;
        overlayMesh.renderOrder = 3;
        group.add(overlayMesh);
      }
      if (ex.frame === 'gold') {
        [-1, 1].forEach(s2 => {
          const fin = new THREE.Mesh(new THREE.BoxGeometry(0.12, ex.h + 0.5, 0.1), frameMats.gold);
          fin.position.set(s2 * (ex.w / 2 + 0.28), 0, 0.02);
          group.add(fin);
        });
      }
      scene.add(group);
      group.updateMatrixWorld(true);
      ex.group = group;
      ex.mesh = display;
      ex.basePos = group.position.clone();
      ex.inward = group.getWorldDirection(new THREE.Vector3());
      ex.topLocal = new THREE.Vector3(0, ex.h / 2 + 0.32, 0);
      ex.parts = { display: display, strip: strip, mounts: mounts, rods: rods, overlay: overlayMesh };
      displayMeshes.push(display);
      // Честные пропорции: изображение вписывается в проём рамы без растяжения и обрезки.
      const fitToImage = (imgW, imgH) => {
        const innerW = ex.w - 0.3, innerH = ex.h - 0.3;
        const ar = imgW / Math.max(1, imgH);
        let dw = innerW, dh = innerW / ar;
        if (dh > innerH) { dh = innerH; dw = innerH * ar; }
        display.scale.set(dw / ex.w, dh / ex.h, 1);
        if (overlayMesh) overlayMesh.scale.set(dw / ex.w, dh / ex.h, 1);
        strip.scale.x = dw / ex.w;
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
  function buildAmwaposol() {
    const group = new THREE.Group();
    scene.add(group);
    const mineral = new THREE.MeshPhysicalMaterial({
      map: surfLight2, normalMap: surfNormal2, roughnessMap: surfRough,
      roughness: 0.85, metalness: 0.0, sheen: 0.5, sheenColor: new THREE.Color(0xffe9c4),
      envMapIntensity: 0.55, side: THREE.DoubleSide,
    });
    const ceramic = new THREE.MeshPhysicalMaterial({
      map: surfLight2, normalMap: surfNormal2, roughnessMap: surfRough,
      roughness: 0.52, metalness: 0.0, clearcoat: 0.3, clearcoatRoughness: 0.5,
      envMapIntensity: 0.75, side: THREE.DoubleSide,
    });
    const alabaster = new THREE.MeshPhysicalMaterial({
      color: 0xf2e7d0, roughness: 0.34, metalness: 0.0, transparent: true, opacity: 0.62,
      clearcoat: 0.5, clearcoatRoughness: 0.35, ior: 1.45, envMapIntensity: 0.9,
      side: THREE.DoubleSide, depthWrite: false,
    });
    const satin = new THREE.MeshStandardMaterial({ color: 0x9a7a38, roughness: 0.34, metalness: 0.95, envMapIntensity: 1.2 });

    // потолочные рёбра-дуги переменной кривизны (sweep по сплайну через весь зал)
    [88, 98, 108, 118, 128, 138, 148].forEach((z, i) => {
      const sec = sectionAt(z);
      const prof = [[-0.98, 0.4], [-0.72, 0.78], [-0.25, 0.97], [0.3, 0.9], [0.72, 0.74], [0.98, 0.44]];
      const pts = prof.map((pr, k) => new THREE.Vector3(
        sec.cx + pr[0] * (sec.hw - 0.15),
        pr[1] * sec.h + Math.sin(k * 1.3 + i) * 0.12,
        z + Math.sin(k * 0.9 + i * 1.7) * 0.9));
      const tube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 42, 0.13 + (i % 3) * 0.035, 10), i % 2 ? ceramic : mineral);
      tube.castShadow = true; tube.receiveShadow = true;
      group.add(tube);
    });

    // живые рёбра-плавники у стен: лофт с волнообразным выступом и золотой кромкой
    [-1, 1].forEach(side => {
      [94, 110, 126, 142].forEach((zb, fi) => {
        const pos = [], uvA = [], idx = [];
        const LEN = 7, ZS = 12, TS = 8;
        for (let iz = 0; iz <= ZS; iz++) {
          const z = zb + (iz / ZS) * LEN - LEN / 2;
          const sec = sectionAt(z);
          for (let it = 0; it <= TS; it++) {
            const t = it / TS;
            const y = 0.55 + t * 4.7;
            const wallX = sec.cx + side * (sec.hw + sec.depthL * 0.3 - (t > 0.55 ? (t - 0.55) * sec.hw * 0.34 : 0));
            const inset = Math.pow(Math.sin(t * Math.PI), 0.85) * (0.85 + 0.25 * Math.sin(z * 0.35 + fi * 2.1 + side));
            const sway = Math.sin(t * Math.PI) * 0.28 * Math.sin(z * 0.5 + fi);
            pos.push(wallX - side * inset, y, z + sway * 0.4);
            uvA.push(z * 0.15, t * 1.6);
          }
        }
        for (let iz = 0; iz < ZS; iz++) for (let it = 0; it < TS; it++) {
          const a = iz * (TS + 1) + it, b = a + 1, d = a + TS + 1, e = d + 1;
          idx.push(a, d, b, b, d, e);
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(uvA, 2));
        g.setIndex(idx);
        g.computeVertexNormals();
        const fin = new THREE.Mesh(g, mineral);
        fin.castShadow = true; fin.receiveShadow = true;
        group.add(fin);
        const crestPts = [];
        for (let iz = 0; iz <= ZS; iz += 3) {
          const z = zb + (iz / ZS) * LEN - LEN / 2;
          const sec = sectionAt(z);
          crestPts.push(new THREE.Vector3(sec.cx + side * (sec.hw + sec.depthL * 0.3 - sec.hw * 0.153), 5.25, z + Math.sin(z * 0.5 + fi) * 0.11));
        }
        const crest = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(crestPts), 24, 0.045, 8), satin);
        group.add(crest);
      });
    });

    // монументальная S-образная перегородка главного зала (Zone B), проход — справа
    (function () {
      const z0 = 118, sec = sectionAt(z0);
      const NU = 18, NV = 10, W0 = -3.6, W1 = 1.9, H = 4.3;
      const pos = [], uvA = [], idx = [];
      for (let iv = 0; iv <= NV; iv++) {
        const v = iv / NV;
        for (let iu = 0; iu <= NU; iu++) {
          const u = iu / NU;
          const x = sec.cx + W0 + (W1 - W0) * u + v * 0.55;
          const z = z0 + Math.sin(u * Math.PI * 0.85) * 1.7 - v * 0.4;
          const y = 0.15 + v * H + Math.sin(u * Math.PI * 2) * 0.12 * (1 - v);
          pos.push(x, y, z);
          uvA.push(u * 2.2, v * 1.8);
        }
      }
      for (let iv = 0; iv < NV; iv++) for (let iu = 0; iu < NU; iu++) {
        const a = iv * (NU + 1) + iu, b = a + 1, d = a + NU + 1, e = d + 1;
        idx.push(a, d, b, b, d, e);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uvA, 2));
      g.setIndex(idx);
      g.computeVertexNormals();
      const screen = new THREE.Mesh(g, ceramic);
      screen.castShadow = true; screen.receiveShadow = true;
      group.add(screen);
      const topPts = [];
      for (let iu = 0; iu <= NU; iu += 2) {
        const u = iu / NU;
        topPts.push(new THREE.Vector3(sec.cx + W0 + (W1 - W0) * u + 0.55, 0.15 + H, z0 + Math.sin(u * Math.PI * 0.85) * 1.7 - 0.4));
      }
      const topTube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(topPts), 32, 0.05, 8), satin);
      group.add(topTube);
    })();

    // криволинейные террасы у стен (секторы цилиндров с убывающим радиусом)
    [96, 108, 120, 132, 144].forEach((z, i) => {
      const side = i % 2 ? 1 : -1;
      const sec = sectionAt(z);
      [2.1, 1.68, 1.28].forEach((r, k) => {
        const len = 1.5;
        const centre = side > 0 ? -Math.PI / 2 : Math.PI / 2;
        const geo = new THREE.CylinderGeometry(r, r, 0.18, 26, 1, false, centre - len / 2, len);
        const step = new THREE.Mesh(geo, k === 2 ? ceramic : mineral);
        step.position.set(sec.cx + side * (sec.hw - 0.55), 0.09 + k * 0.18, z);
        step.castShadow = true; step.receiveShadow = true;
        group.add(step);
      });
    });

    // парящие лепестки-диски на подвесах (lathe-геометрия)
    const petalProfile = [[0.02, -0.07], [0.45, -0.1], [0.85, -0.05], [1.15, 0.02], [0.85, 0.08], [0.45, 0.1], [0.02, 0.07]]
      .map(p => new THREE.Vector2(p[0], p[1]));
    const petalGeo = new THREE.LatheGeometry(petalProfile, 26);
    [{ z: 102, x: -2.2, y: 5.0, s: 1.25 }, { z: 112, x: 1.8, y: 5.4, s: 0.95 }, { z: 124, x: -1.4, y: 4.8, s: 1.5 },
      { z: 134, x: 2.4, y: 5.2, s: 1.1 }, { z: 144, x: -2.6, y: 5.0, s: 1.35 }].forEach((sp, i) => {
      const sec = sectionAt(sp.z);
      const petal = new THREE.Mesh(petalGeo, i % 2 ? alabaster : ceramic);
      petal.position.set(sec.cx + sp.x, sp.y, sp.z);
      petal.scale.set(sp.s, 1, sp.s * 0.82);
      petal.rotation.set((srand() - 0.5) * 0.5, srand() * 3, (srand() - 0.5) * 0.5);
      petal.castShadow = true;
      group.add(petal);
      const rodLen = Math.max(0.5, sec.h - sp.y);
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, rodLen, 6), satin);
      rod.position.set(sec.cx + sp.x, sp.y + rodLen / 2, sp.z);
      group.add(rod);
    });

    // золотые инкрустации пола вдоль зала
    [-1, 1].forEach(side => {
      const pts = [];
      for (let z = 88; z <= 150; z += 6) {
        const sec = sectionAt(z);
        pts.push(new THREE.Vector3(sec.cx + side * (sec.hw - 1.15), 0.06, z));
      }
      const line = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 48, 0.035, 6), satin);
      group.add(line);
    });

    // полупрозрачные завесы алебастра под потолком
    const veilGeo = new THREE.PlaneGeometry(3.2, 2.6, 16, 10);
    const vpa = veilGeo.attributes.position;
    for (let i = 0; i < vpa.count; i++) {
      const vx = vpa.getX(i), vy = vpa.getY(i);
      vpa.setZ(i, Math.sin((vx / 3.2 + 0.5) * Math.PI) * Math.sin((vy / 2.6 + 0.5) * Math.PI) * 0.35);
    }
    veilGeo.computeVertexNormals();
    [102, 122, 142].forEach((z, i) => {
      const sec = sectionAt(z);
      const side = i % 2 ? 1 : -1;
      const veil = new THREE.Mesh(veilGeo, alabaster);
      veil.position.set(sec.cx + side * 1.9, 4.7, z);
      veil.rotation.y = side > 0 ? -0.5 : 0.5;
      veil.renderOrder = 6;
      veil.userData.phase = i * 1.7;
      amwVeils.push(veil);
      group.add(veil);
      [-1.2, 1.2].forEach(dx => {
        const rodLen = Math.max(0.4, sec.h - 6.0);
        const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, rodLen, 6), satin);
        rod.position.set(sec.cx + side * 1.9 + dx * 0.9, 6.0 + rodLen / 2, z + dx * 0.3);
        group.add(rod);
      });
    });
    return group;
  }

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
      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      float dist = max(0.1, -mv.z);
      float sizeMul = (0.55 + aSeed.w*1.1) * (1.0 + d*0.85);
      gl_PointSize = clamp(uSize * uPixelRatio * sizeMul / dist, 1.0, 12.0*uPixelRatio);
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
      const c = { x: gp.x + iv.x * 2.0, y: gp.y + 0.1, z: gp.z + iv.z * 2.0, w: 0 };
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
      if (srand() < 0.62 && distCenters.length) {
        const c = distCenters[Math.floor(srand() * Math.min(24, exhibits.length))];
        x = c.x + gauss() * 1.8;
        y = Math.max(0.25, c.y + gauss() * 2.0);
        z = c.z + gauss() * 2.7;
      } else {
        z = -4 + srand() * 162;
        const sec = sectionAt(z);
        const side = srand() < 0.5 ? -1 : 1;
        x = sec.cx + side * (sec.hw - 1.0 - srand() * 2.2);
        y = Math.min(sec.h - 0.4, 0.4 + srand() * 4.6);
      }
      posArr[i * 3] = x; posArr[i * 3 + 1] = y; posArr[i * 3 + 2] = z;
      seedArr[i * 4] = srand(); seedArr[i * 4 + 1] = srand(); seedArr[i * 4 + 2] = srand(); seedArr[i * 4 + 3] = srand();
    }
    distGeo = new THREE.BufferGeometry();
    distGeo.setAttribute('position', new THREE.Float32BufferAttribute(posArr, 3));
    distGeo.setAttribute('aSeed', new THREE.Float32BufferAttribute(seedArr, 4));
    distColDark = new THREE.Color(0xff5030);
    distColLight = new THREE.Color(0xffe0b3);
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
    un.uAlpha.value = lerp(0.8, 0.42, f) * (0.35 + 0.65 * rv);
    un.uSize.value = lerp(30, 36, f);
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
    uniform float uTime, uExposure, uGrain, uVig, uCA, uHalation, uReveal;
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
      vec3 glow = vec3(0.0);
      glow += texture2D(tDiffuse, uv + vec2(0.006, 0.0) + d * 0.06).rgb;
      glow += texture2D(tDiffuse, uv - vec2(0.006, 0.0) + d * 0.06).rgb;
      glow += texture2D(tDiffuse, uv + vec2(0.0, 0.006) + d * 0.06).rgb;
      glow += texture2D(tDiffuse, uv - vec2(0.0, 0.006) + d * 0.06).rgb;
      glow *= 0.25;
      float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col += glow * smoothstep(0.85, 1.7, lum) * uHalation;
      col = aces(col * uExposure);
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
        uVig: { value: 0.48 }, uCA: { value: 0.0009 }, uHalation: { value: 0.12 },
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
    if (effectiveQuality === 'mobile' && w < 760) dpr = Math.min(dpr, 1.35);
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
    const wantShadow = P.shadows && qualityState.dynShadows;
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
  }
  function adaptiveStep() {
    qualityState.adaptTimer = 0;
    if (effectiveQuality === 'mobile') return;
    const fps = qualityState.fpsEma;
    if (fps < 42) {
      if (qualityState.dynScale > 0.62) { qualityState.dynScale = Math.max(0.6, qualityState.dynScale * 0.85); resize(); }
      else if (qualityState.dynShadows) {
        qualityState.dynShadows = false;
        renderer.shadowMap.enabled = false;
        if (keyLight) keyLight.castShadow = false;
        scene.traverse(o => { if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { m.needsUpdate = true; }); });
      } else if (qualityState.dynPost) { qualityState.dynPost = false; applyRenderMode(); resize(); }
    } else if (fps > 57 && qualityState.dynScale < 1) {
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
    fogLight = new THREE.Color(0xead9bd);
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
    for (let z = -2; z <= 158; z += 13) {
      const sec = sectionAt(z);
      pts.push(new THREE.Vector3(sec.cx, EYE_Y + Math.sin(z * 0.09) * 0.3, z));
    }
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
    keyLight.shadow.bias = -0.0004;
    keyLight.shadow.normalBias = 0.03;
    scene.add(keyLight); scene.add(keyLight.target);
    headLight = new THREE.SpotLight(0xffc4a3, 55, 46, 0.52, 0.55, 1.5);
    headLight.position.set(0, 0, 0.15);
    headLight.target.position.set(0, 0, -6);
    camera.add(headLight); camera.add(headLight.target);
    [14, 38, 62, 86, 110, 134].forEach(z => {
      const sec = sectionAt(z), f = zoneFactor(z);
      const pl = new THREE.PointLight(gradientColor(0xff5a3a, 0xffe6bb, f).getHex(), 26, 30, 1.8);
      pl.position.set(sec.cx, sec.h * 0.68, z);
      pl.userData.base = 20 + f * 12;
      zoneLights.push(pl);
      scene.add(pl);
    });
    [112, 140].forEach(z => {
      const sec = sectionAt(z);
      const sp = new THREE.SpotLight(0xffe8c0, 0, 42, 0.55, 0.7, 1.6);
      sp.position.set(sec.cx, sec.h * 0.85, z - 6);
      sp.target.position.set(sec.cx, 2.2, z + 10);
      sp.userData.z = z; sp.userData.base = 130;
      accentSpots.push(sp);
      scene.add(sp); scene.add(sp.target);
    });
    scene.environment = buildEnvironment();
    buildShell();
    buildArchitecture();
    buildAmwaposol();
    buildMembranes();
    buildShafts();
    buildParticles();
    buildExhibits3D(maxAniso);
    buildDistortion(maxAniso);
    buildPost();
    freePos = curve.getPointAt(clamp(scrollS / curveLen, 0, 1));
    freeVel = new THREE.Vector3();
    if (mode === 'free') {
      const pp = pathPoseAt(scrollS);
      cam.yaw += pp.yaw; cam.pitch += pp.pitch;
    }
    applyQuality(effectiveQuality);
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
      targetS = clamp(targetS, 3, curveLen - 6);
      const prev = scrollS;
      scrollS += (targetS - scrollS) * Math.min(1, dt * 3.0);
      speedS = dt > 0 ? (scrollS - prev) / dt : 0;
      if (!dragging) {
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
      freePos.x = clamp(freePos.x, sec.cx - (sec.hw - 1.0), sec.cx + (sec.hw - 1.0));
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
    const toPos = ex.group.position.clone().addScaledVector(ex.inward, 3.0);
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
    const hits = raycaster.intersectObjects(displayMeshes, false);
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
        ex.group.scale.setScalar(1 + ex.hover * 0.03);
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
    if (label) {
      const show = hov || best;
      if (show && show.group && threeReady) {
        _v2.copy(show.topLocal);
        show.group.localToWorld(_v2);
        const pr = projectWorld(_v2);
        if (pr) {
          label.style.opacity = '1';
          label.style.transform = 'translate(-50%,-100%) translate(' + pr.x.toFixed(1) + 'px,' + (pr.y - 10).toFixed(1) + 'px)';
          if (label.__key !== show.title) {
            label.__key = show.title;
            label.innerHTML = '<b>' + esc(show.title) + '</b><span>нажмите — открыть и слушать</span>';
          }
        } else label.style.opacity = '0';
      } else label.style.opacity = '0';
    }
  }
  function updateAtmosphere() {
    if (!threeReady) return;
    const f = zoneFactor(cam.z);
    const rv = revealFactor();
    scene.fog.color.copy(fogDark).lerp(fogLight, f);
    scene.fog.near = lerp(14, 20, f);
    scene.fog.far = lerp(88, 118, f);
    hemiLight.intensity = lerp(0.4, 1.05, f) * (0.35 + 0.65 * rv);
    hemiLight.color.copy(_c1.setHex(0x4a3038)).lerp(_c2.setHex(0xfff2dd), f);
    hemiLight.groundColor.copy(_c1.setHex(0x140509)).lerp(_c2.setHex(0x9a8a70), f);
    keyLight.intensity = lerp(0.35, 1.5, f) * (0.3 + 0.7 * rv);
    headLight.intensity = (lerp(55, 26, f) + audioLevelSm * 10) * (0.45 + 0.55 * rv);
    headLight.color.copy(_c1.setHex(0xffc4a3)).lerp(_c2.setHex(0xfff1d8), f);
    zoneLights.forEach(pl => { pl.intensity = (pl.userData.base * (0.6 + 0.45 * zoneFactor(pl.position.z)) + audioLevelSm * 2) * (0.35 + 0.65 * rv); });
    shaftMats.forEach(m => { m.uniforms.uTime.value = elapsed; m.uniforms.uAudio.value = audioLevelSm; m.uniforms.uIntensity.value = m.userData.base * (0.3 + 0.7 * rv) * (1 + audioLevelSm * 0.3); });
    membraneMats.forEach(m => {
      m.uniforms.uTime.value = elapsed;
      m.uniforms.uAudio.value = audioLevelSm;
      m.uniforms.uIntensity.value = (m.userData.base || 0.9) * (0.35 + 0.65 * rv);
      m.uniforms.uFogColor.value.copy(scene.fog.color);
      m.uniforms.uFogNear.value = scene.fog.near;
      m.uniforms.uFogFar.value = scene.fog.far;
    });
    if (pointsMat) { pointsMat.uniforms.uTime.value = elapsed; pointsMat.uniforms.uAudio.value = audioLevelSm; pointsMat.uniforms.uOpacity.value = 0.55 * rv; }
    if (postPass && postMat) {
      postMat.uniforms.uExposure.value = lerp(1.05, 1.18, f);
      postMat.uniforms.uGrain.value = 0; // белого шума больше нет: зерно отключено полностью
      postMat.uniforms.uReveal.value = rv;
      postMat.uniforms.uVig.value = lerp(0.5, 0.34, f);
    } else if (renderer) {
      renderer.toneMappingExposure = lerp(1.05, 1.18, f);
    }
    // ключевой свет следует впереди камеры — архитектура получает тени именно здесь
    const ahead = camera.getWorldDirection(_v1);
    keyLight.position.copy(camera.position).addScaledVector(ahead, 16);
    keyLight.position.y += 9;
    keyLight.target.position.copy(camera.position).addScaledVector(ahead, 10);
    keyLight.target.updateMatrixWorld();
    accentSpots.forEach(sp => {
      const prox = clamp(1 - Math.abs(cam.z - sp.userData.z) / 46, 0, 1);
      sp.intensity = sp.userData.base * prox * zoneFactor(cam.z) * rv;
    });
    amwVeils.forEach(v => { v.rotation.z = Math.sin(elapsed * 0.4 + v.userData.phase) * 0.03; });
    const wantWorld = cam.z > 70 ? 'amwaposol' : 'posolosop';
    if (window.DualWorld && window.DualWorld.get() !== wantWorld) window.DualWorld.set(wantWorld, true);
    const zEl = document.getElementById('gal-zone');
    if (zEl) { const zn = zoneName(cam.z); if (zEl.textContent !== zn) zEl.textContent = zn; }
  }
  function renderFrame() {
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
      updateHoverFocus(dt);
      updateAtmosphere();
      updateDistortion(dt);
      renderFrame();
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
    if (h) h.innerHTML = mode === 'scroll'
      ? '<b>Плывите вперёд</b> — колесо мыши или свайп вверх. Мышь — осмотр. Клик по работе открывает музыку.'
      : '<b>Свободная прогулка</b> — W A S D или стрелки, мышь — осмотр, колесо — ближе/дальше. Клик по работе открывает музыку.';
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
          if (hit && hit.object.userData.exhibit) openExhibit(hit.object.userData.exhibit, true);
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
      effectiveQuality = quality === 'auto' ? detectQuality() : quality;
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
        hovered: hovered ? hovered.title : null, quads: displayMeshes.length, glOK: threeReady,
        quality: effectiveQuality, userQuality: quality, three: !!THREE,
        drawCalls: renderer ? renderer.info.render.calls : 0,
        triangles: renderer ? renderer.info.render.triangles : 0,
        grain: postMat ? postMat.uniforms.uGrain.value : -1,
        reveal: postMat ? postMat.uniforms.uReveal.value : -1,
        loadedTex: exhibits.filter(e => e.loaded).length,
        dither: distTotal, distMax: +distMaxInfl.toFixed(3), distOn: !!distObj,
        camPos: camera ? [camera.position.x, camera.position.y, camera.position.z] : null,
        ex0: (exhibits[0] && exhibits[0].group) ? [exhibits[0].group.position.x, exhibits[0].group.position.y, exhibits[0].group.position.z] : null,
      };
    },
    teleport(z, x, yaw, pitch) {
      transActive = false;
      const zz = clamp(z, Z_MIN, Z_MAX);
      if (mode === 'free' && freePos) {
        const sec = sectionAt(zz);
        freePos.set(clamp(x === undefined ? sec.cx : x, sec.cx - (sec.hw - 1.0), sec.cx + (sec.hw - 1.0)), EYE_Y, zz);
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
