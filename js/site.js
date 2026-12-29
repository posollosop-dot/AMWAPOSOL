/* ПОСОЛОСОП × AMWAPOSOL — публичный интерфейс: две реальности, 3 секции, модалки. */
(function () {
  'use strict';
  const $ = window.RR.$, $$ = window.RR.$$;
  const esc = window.RR.esc;
  const S = () => window.RR.state || {};
  const settings = () => S().settings || {};

  const WORLDS = {
    posolosop: {
      id: 'posolosop', num: 'REALITY 01', name: 'ПОСОЛОСОП', enter: 'Войти во тьму',
      tag: 'Мрак · Хаос · Тяжесть · Разрушение · Underground',
      lead: 'Тёмная сторона вселенной: кроваво-красный свет, чёрная глянцевая органика, разорванная типографика и плотный дым.',
      art: '/media/posolosop/images/hero-red.jpg',
      color: '%23ff2a1e',
    },
    amwaposol: {
      id: 'amwaposol', num: 'REALITY 02', name: 'AMWAPOSOL', enter: 'Войти в свет',
      tag: 'Божество · Свет · Вечность · Возвышенность · Созидание',
      lead: 'Светлая сторона: монументальная архитектура, золотые и платиновые поверхности, лучи сквозь арки и бесконечное небо.',
      art: '/media/amwaposol/images/heaven.jpg',
      color: '%23a87b12',
    },
  };

  /* Подтверждённые ссылки с атрибуцией источников.
     Профили сверены: SoundCloud (снапшот), био SC (Instagram/Telegram/почта), ссылки из брифа проекта. */
  const LINKS = [
    { name: 'SoundCloud — AMWAPOSOL', mark: 'SC', url: 'https://soundcloud.com/wwtwg0liukwn', note: 'Профиль «Посол Данил» (SaintP). 25 треков; основная часть — с кредитом AMWAPOSOL.' },
    { name: 'SoundCloud — posolosop', mark: 'SC', url: 'https://soundcloud.com/posolosop', note: 'Профиль «Посол Данил»: архивный аккаунт, преимущественно репосты.' },
    { name: 'Apple Music — ПосоЛосоП', mark: 'A', url: 'https://music.apple.com/ru/artist/1650481433', note: '33 сингла 2022–2023, лейбл AMWA.' },
    { name: 'Яндекс Музыка', mark: 'Я', url: 'https://music.yandex.ru/artist/5969994', note: 'Страница артиста 5969994.' },
    { name: 'Instagram — amwaposol', mark: 'IG', url: 'https://www.instagram.com/amwaposol/', note: 'Ссылка из био официального профиля SoundCloud.' },
    { name: 'Telegram — amwaposol', mark: 'TG', url: 'https://t.me/amwaposol', note: 'Ссылка из био официального профиля SoundCloud.' },
    { name: 'VK — notselff', mark: 'VK', url: 'https://vk.ru/notselff', note: 'Дополнительный VK, указан в брифе проекта.' },
    { name: 'VK — zzkent', mark: 'VK', url: 'https://vk.ru/zzkent', note: 'VK, указан в брифе проекта.' },
    { name: 'Instagram — ilovchii', mark: 'IG', url: 'https://www.instagram.com/ilovchii/', note: 'Instagram, указан в брифе проекта.' },
  ];

  let currentWorld = 'posolosop';
  try { currentWorld = localStorage.getItem('dual_world') || 'posolosop'; } catch (e) { /* ignore */ }
  if (!WORLDS[currentWorld]) currentWorld = 'posolosop';
  let musicTab = null; // null = ещё не выбрана вручную; тогда вкладка follows текущему миру при открытии
  let musicQuery = '';

  function worldOf(item) { return (item && item.world) || ''; }
  function inWorld(item, w) { const iw = worldOf(item); return !iw || iw === 'shared' || iw === w; }
  function sortedReleases(list) {
    return [...(list || [])].sort((a, b) => {
      if (!!a.isNew !== !!b.isNew) return a.isNew ? -1 : 1;
      const da = Date.parse(a.date || ''), db = Date.parse(b.date || '');
      if (!isNaN(da) && !isNaN(db) && db !== da) return db - da;
      return 0;
    });
  }
  function releasesFor(w) { return sortedReleases((S().releases || []).filter(r => inWorld(r, w))); }
  function newsFor(w) {
    return [...(S().news || [])].filter(n => inWorld(n, w)).sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  }
  function galleryFor(w) { return (S().gallery || []).filter(g => inWorld(g, w)); }
  function typeLabel(t) { return t === 'album' ? 'Альбом' : t === 'ep' ? 'EP' : t === 'track' ? 'Трек' : 'Сингл'; }
  function appleAlbumId(url) { const m = /(\d+)\s*$/.exec(String(url || '')); return m ? m[1] : ''; }
  function scWidgetUrl(trackUrl) {
    return 'https://w.soundcloud.com/player/?url=' + encodeURIComponent(trackUrl) +
      '&auto_play=false&hide_related=true&show_comments=false&show_user=true&color=' + WORLDS[currentWorld].color;
  }
  function appleEmbedUrl(url) {
    const id = appleAlbumId(url); if (!id) return '';
    return 'https://embed.music.apple.com/ru/album/' + id + '?theme=' + (currentWorld === 'posolosop' ? 1 : 0) + '&autoplay=false';
  }
  function paras(text) {
    return String(text || '').split(/\n{2,}/).map(p => p.trim()).filter(Boolean)
      .map(p => '<p>' + esc(p).replace(/\n/g, '<br>') + '</p>').join('');
  }
  async function share(title, text) {
    try {
      if (navigator.share) { await navigator.share({ title, text: text || title, url: location.href }); return; }
      throw new Error('no-share');
    } catch (e) {
      try { await navigator.clipboard.writeText(location.href); RR.toast('Ссылка скопирована'); }
      catch (e2) { RR.toast('Не удалось поделиться', true); }
    }
  }

  /* ---------------- мир: переключение без потери контекста ---------------- */
  function setWorld(w, silent) {
    if (!WORLDS[w]) w = 'posolosop';
    currentWorld = w;
    document.body.dataset.world = w;
    try { localStorage.setItem('dual_world', w); } catch (e) { /* ignore */ }
    if (window.DualStage) window.DualStage.setWorld(w);
    const sp = $('#sw-pos'), sa = $('#sw-amw');
    if (sp) sp.classList.toggle('on', w === 'posolosop');
    if (sa) sa.classList.toggle('on', w === 'amwaposol');
    renderHero(); renderStrip();
    if (!silent) refreshOpenSections();
  }
  window.DualWorld = { set: setWorld, get: () => currentWorld, worlds: WORLDS };
  function refreshOpenSections() {
    (RR.Modal.stack || []).forEach(win => {
      if (win.data && typeof win.data.render === 'function') {
        const sc = win.bodyEl.scrollTop;
        win.bodyEl.innerHTML = win.data.render();
        win.bodyEl.scrollTop = sc;
        if (typeof win.data.wire === 'function') try { win.data.wire(win); } catch (e) { /* ignore */ }
      }
    });
  }

  function renderHero() {
    const W = WORLDS[currentWorld];
    const name = $('#world-name'), tag = $('#world-tag'), lead = $('#world-lead');
    if (name) name.textContent = W.name;
    if (tag) tag.textContent = W.tag;
    if (lead) lead.textContent = W.lead;
    const foot = $('#foot-note');
    if (foot) foot.textContent = currentWorld === 'posolosop' ? 'ПОСОЛОСОП — тьма' : 'AMWAPOSOL — свет';
    document.title = W.name + ' × ' + (currentWorld === 'posolosop' ? 'AMWAPOSOL' : 'ПОСОЛОСОП') + ' — две реальности';
  }
  function renderStrip() {
    const strip = $('#now-strip'); if (!strip) return;
    const chips = [];
    const fresh = releasesFor(currentWorld)[0];
    if (fresh) chips.push('<button class="ann-chip" data-goto="music"><span class="ann-tag">Музыка</span><span>' + esc(fresh.title) + ' — слушать</span></button>');
    const n = newsFor(currentWorld)[0];
    if (n) chips.push('<button class="ann-chip" data-open-news="' + esc(n.id) + '"><span class="ann-tag">' + esc(n.tag || 'Новость') + '</span><span>' + esc(n.title) + '</span></button>');
    strip.innerHTML = chips.join('');
  }

  /* ---------------- СЕКЦИЯ 1. ВСЕЛЕННАЯ ---------------- */
  function universeText() {
    const tx = (settings().texts || {});
    const t = currentWorld === 'posolosop' ? (tx.posText || '') : (tx.amwText || '');
    if (t.trim()) return paras(t);
    return currentWorld === 'posolosop'
      ? paras('МРАК · ХАОС · ТЯЖЕСТЬ · РАЗРУШЕНИЕ · UNDERGROUND\n\nТёмная сторона вселенной: кроваво-красный свет, чёрная глянцевая органика, разорванная типографика и плотный дым.')
      : paras('БОЖЕСТВО · СВЕТ · ВЕЧНОСТЬ · ВОЗВЫШЕННОСТЬ · СОЗИДАНИЕ\n\nСветлая сторона: монументальная архитектура, золотые и платиновые поверхности, лучи сквозь арки и бесконечное небо.');
  }
  function universeHTML() {
    const W = WORLDS[currentWorld];
    const other = WORLDS[currentWorld === 'posolosop' ? 'amwaposol' : 'posolosop'];
    const gal = galleryFor(currentWorld).slice(0, 6);
    const news = newsFor(currentWorld).slice(0, 4);
    return '<div class="world-hero-art"><img src="' + esc(W.art) + '" alt="' + esc(W.name) + '" loading="lazy"></div>' +
      '<div class="meaning-line"><span class="badge ' + (currentWorld === 'posolosop' ? 'red' : 'gold') + '">' + esc(W.num) + '</span>' +
      '<span class="badge grey">' + esc(W.tag) + '</span></div>' +
      '<div class="lead" style="margin-top:14px">' + universeText() + '</div>' +
      '<div class="world-switch-big">' +
      '<button class="btn primary" data-world-set="' + other.id + '">' + other.enter + ' → ' + esc(other.name) + '</button>' +
      '<button class="btn ghost" id="uni-to-music">Сразу к музыке</button></div>' +
      (gal.length ? '<div class="h-sec">Образы мира</div><div class="gallery-grid">' + gal.map(g =>
        '<button class="gal-item" style="background-image:url(\'' + esc(g.url) + '\')" data-photo="' + esc(g.id) + '" aria-label="' + esc(g.caption || 'Фото') + '"><span class="gal-cap">' + esc(g.caption || '') + '</span></button>').join('') + '</div>' : '') +
      (news.length ? '<div class="h-sec">Новости</div><div class="news-list">' + news.map(newsCardHTML).join('') + '</div>' : '');
  }
  function wireUniverse(win) {
    const b = $('#uni-to-music', win.bodyEl);
    if (b) b.addEventListener('click', () => { RR.Modal.closeAllUI(); setTimeout(() => openMusic(), 80); });
  }
  function openUniverse(param, seg, fromClick) {
    const win = RR.Modal.open({
      id: 'universe', seg: seg || 'universe', tier: 'large', title: 'Вселенная — ' + WORLDS[currentWorld].name,
      content: universeHTML(), data: { render: universeHTML, wire: wireUniverse },
    });
    if (win) wireUniverse(win);
  }

  /* ---------------- СЕКЦИЯ 2. МУЗЫКА ---------------- */
  function musicListHTML() {
    const q = musicQuery.trim().toLowerCase();
    let list = releasesFor(musicTab || currentWorld);
    if (q) list = list.filter(r => (r.title + ' ' + (r.feat || '')).toLowerCase().includes(q));
    if (!list.length) return '<div class="empty"><p class="empty-title">Пока пусто</p><p>В этом мире релизов ещё нет — или запрос ничего не нашёл. Проверьте официальные платформы в карточке релиза.</p></div>';
    return '<div class="release-rows">' + list.map(r => {
      const meta = [typeLabel(r.type), r.feat ? 'feat. ' + r.feat : '', r.date ? RR.fmtDate(r.date) : ''].filter(Boolean).join(' · ');
      return '<button class="rel-row" data-open-release="' + esc(r.id) + '">' +
        (r.isNew ? '<span class="badge red">Новинка</span>' : '') +
        '<span class="rel-thumb" style="background-image:url(\'' + esc(r.coverUrl || '') + '\')"></span>' +
        '<span class="rel-main"><span class="rel-title2" style="display:block">' + esc(r.title) + '</span>' +
        '<span class="rel-meta2" style="display:block">' + esc(meta) + '</span></span>' +
        '<span class="rel-chev">›</span></button>';
    }).join('') + '</div>';
  }
  function musicHTML() {
    const effTab = musicTab || currentWorld;
    const tabs = ['posolosop', 'amwaposol'].map(w =>
      '<button class="tab' + (effTab === w ? ' on' : '') + '" data-music-tab="' + w + '">' + esc(WORLDS[w].name) + '</button>').join('');
    return '<div class="lead"><p>Музыкальный центр разделён по мирам строго по атрибуции источников: что подписано ПосоЛосоП — в тьме, что подписано AMWAPOSOL — в свете.</p></div>' +
      '<div class="tabs" style="margin-top:14px">' + tabs + '</div>' +
      '<div class="search-row"><input class="f-input" id="music-q" type="search" placeholder="Поиск по названию…" value="' + esc(musicQuery) + '" aria-label="Поиск релизов"></div>' +
      '<div id="music-list">' + musicListHTML() + '</div>';
  }
  function wireMusic(win) {
    $$('[data-music-tab]', win.bodyEl).forEach(b => b.addEventListener('click', () => {
      musicTab = b.getAttribute('data-music-tab');
      win.bodyEl.innerHTML = musicHTML();
      wireMusic(win);
    }));
    const q = $('#music-q', win.bodyEl);
    if (q) q.addEventListener('input', () => {
      musicQuery = q.value;
      const list = $('#music-list', win.bodyEl);
      if (list) list.innerHTML = musicListHTML();
    });
  }
  function openMusic(param, seg, fromClick) {
    if (!musicTab || !WORLDS[musicTab]) musicTab = currentWorld;
    const win = RR.Modal.open({
      id: 'music', seg: seg || 'music', tier: 'large', title: 'Музыка',
      content: musicHTML(), data: { render: musicHTML, wire: wireMusic },
    });
    if (win) wireMusic(win);
  }

  function platformButtons(r) {
    const names = { apple: 'Apple Music', soundcloud: 'SoundCloud', yandex: 'Яндекс Музыка', vkMusic: 'VK Музыка', spotify: 'Spotify', youtubeMusic: 'YouTube Music', other: 'Официальная ссылка' };
    const items = Object.entries(r.platforms || {}).filter(([, v]) => v);
    if (!items.length) return '';
    return '<div class="platform-row">' + items.map(([k, v]) =>
      '<a class="plat-btn" href="' + esc(v) + '" target="_blank" rel="noopener">Слушать: ' + esc(names[k] || k) + '</a>').join('') + '</div>';
  }

  function openRelease(id, seg, fromClick) {
    const r = (S().releases || []).find(x => x.id === id);
    if (!r) return;
    const w = WORLDS[r.world] || WORLDS[currentWorld];
    const meta = [typeLabel(r.type), r.feat ? 'feat. ' + r.feat : '', r.date ? RR.fmtDate(r.date) : ''].filter(Boolean).join(' · ');
    const tracks = (r.tracks || []).map((t, i) => {
      const local = !!(t.audioUrl || t.previewUrl);
      const sub = t.audioUrl ? 'аудиофайл на сайте' : (t.previewUrl ? 'Apple Music · превью 30 сек' : (t.extUrl && t.extUrl.includes('soundcloud') ? 'SoundCloud' : (t.extUrl ? 'официальная платформа' : '')));
      return '<button class="track-row" data-open-track="1" data-rel="' + esc(r.id) + '" data-idx="' + i + '">' +
        '<span class="track-play">' + (local ? '▶' : '♪') + '</span>' +
        '<span class="track-name">' + esc(t.title || ('Трек ' + (i + 1))) + (sub ? '<div class="track-sub">' + esc(sub) + '</div>' : '') + '</span>' +
        (t.duration ? '<span class="track-dur">' + esc(t.duration) + '</span>' : '') + '</button>';
    }).join('');
    const appleId = r.platforms && r.platforms.apple ? appleAlbumId(r.platforms.apple) : '';
    const body =
      '<div class="rel-head">' +
      '<div class="rel-head-cover" style="background-image:url(\'' + esc(r.coverUrl || '') + '\')"></div>' +
      '<div class="rel-head-info">' +
      '<span class="badge ' + (r.world === 'amwaposol' ? 'gold' : 'red') + '">' + esc(w.name) + '</span> ' +
      (r.isNew ? '<span class="badge grey">Новинка</span>' : '') +
      '<h3 style="font-family:var(--font-black);font-size:26px;letter-spacing:.04em;margin-top:10px;text-transform:uppercase">' + esc(r.title) + '</h3>' +
      '<p class="muted" style="margin-top:5px">' + esc(meta) + '</p>' +
      (r.desc ? '<p class="rel-desc">' + esc(r.desc) + '</p>' : '') +
      (r.source ? '<p class="muted small" style="margin-top:8px">Источник: ' + esc(r.source) + '</p>' : '') +
      platformButtons(r) +
      '</div></div>' +
      (appleId ? '<div class="embed-wrap"><iframe title="Apple Music" src="' + appleEmbedUrl(r.platforms.apple) + '" height="150" allow="autoplay *; encrypted-media *;" sandbox="allow-forms allow-popups allow-same-origin allow-scripts allow-storage-access-by-user-activation allow-top-navigation-by-user-activation"></iframe></div>' : '') +
      ((r.tracks || []).length ? '<div class="h-sec">Треки</div>' + tracks : '') +
      '<div class="share-row"><button class="btn ghost sm" data-share-release>Поделиться релизом</button></div>';
    const win = RR.Modal.open({ id: 'release-' + id, seg: seg || ('release-' + id), tier: 'large', title: r.title, content: body });
    if (!win) return;
    const sh = $('[data-share-release]', win.bodyEl);
    if (sh) sh.addEventListener('click', () => share(r.title, 'Слушать: ' + r.title));
  }

  function openTrack(relId, idx, seg, fromClick) {
    const r = (S().releases || []).find(x => x.id === relId);
    if (!r) return;
    const t = (r.tracks || [])[idx];
    if (!t) return;
    let inner = '';
    const playableSrc = t.audioUrl || t.previewUrl || '';
    if (playableSrc) {
      inner = (t.previewUrl && !t.audioUrl ? '<p class="muted small" style="margin-bottom:8px">Официальное превью Apple Music (30 сек). Полная версия — по ссылке на Apple Music в карточке релиза.</p>' : '') +
        '<audio class="track-audio" controls preload="metadata" src="' + esc(playableSrc) + '"></audio>' +
        '<div class="share-row"><button class="btn primary sm" id="trk-playq">Слушать в плеере сайта</button></div>';
    } else if (t.extUrl && t.extUrl.includes('soundcloud')) {
      inner = '<div class="embed-wrap"><iframe title="SoundCloud" width="100%" height="166" scrolling="no" frameborder="no" allow="autoplay" src="' + esc(scWidgetUrl(t.extUrl)) + '"></iframe></div>';
    } else if (t.extUrl) {
      inner = '<p class="lead">Этот трек доступен на официальной платформе — открыть для прослушивания:</p><div class="share-row"><a class="btn primary sm" href="' + esc(t.extUrl) + '" target="_blank" rel="noopener">Открыть на платформе</a></div>';
    } else {
      inner = '<p class="lead">Аудиоисточник для этого трека пока не добавлен владельцем.</p>';
    }
    const win = RR.Modal.open({
      id: 'track-' + relId + '-' + idx, seg: seg || ('track-' + relId + '_' + idx), tier: 'medium',
      title: t.title || r.title,
      content: '<p class="muted" style="margin-bottom:10px">' + esc(r.title) + ' · ' + esc(WORLDS[r.world] ? WORLDS[r.world].name : '') + (t.duration ? ' · ' + esc(t.duration) : '') + '</p>' + inner,
    });
    if (win && playableSrc) {
      const ma = $('.track-audio', win.bodyEl);
      if (ma) ma.addEventListener('play', () => { // единый Audio Manager: превью в модале глушит глобальные плееры
        try { if (RR.Player && RR.Player.audio) RR.Player.audio.pause(); } catch (e) { /* ignore */ }
        try { if (window.GalPlayer) window.GalPlayer.stop(); } catch (e) { /* ignore */ }
      });
      const b = $('#trk-playq', win.bodyEl);
      if (b) b.addEventListener('click', () => { if (ma) ma.pause(); RR.Player.playRelease(r, idx); });
    }
  }

  /* ---------------- СЕКЦИЯ 3. МИР / КОНТАКТ ---------------- */
  function newsCardHTML(n) {
    return '<button class="news-card" data-open-news="' + esc(n.id) + '">' +
      '<span class="news-thumb" style="background-image:url(\'' + esc(n.imageUrl || WORLDS[currentWorld].art) + '\')"></span>' +
      '<span class="news-main"><span class="badge grey" style="margin-bottom:5px">' + esc(n.tag || 'Новость') + '</span>' +
      '<span class="news-title2" style="display:block">' + esc(n.title) + (n.date ? ' <span class="muted small">· ' + esc(RR.fmtDate(n.date)) + '</span>' : '') + '</span>' +
      (n.lead ? '<span class="news-lead">' + esc(n.lead) + '</span>' : '') + '</span><span class="rel-chev" style="color:var(--muted2);font-size:22px;font-weight:900">›</span></button>';
  }
  function worldContactsHTML() {
    const c = settings().contacts || {};
    const rows = [];
    if (c.bookingEmail) rows.push(['Почта проекта', '<a href="mailto:' + esc(c.bookingEmail) + '">' + esc(c.bookingEmail) + '</a>']);
    if (c.pressEmail) rows.push(['Пресса', '<a href="mailto:' + esc(c.pressEmail) + '">' + esc(c.pressEmail) + '</a>']);
    if (c.bookingPhone) rows.push(['Телефон', esc(c.bookingPhone)]);
    if (c.supportEmail) rows.push(['Поддержка', '<a href="mailto:' + esc(c.supportEmail) + '">' + esc(c.supportEmail) + '</a>']);
    if (c.supportPhone) rows.push(['Поддержка, телефон', esc(c.supportPhone)]);
    return rows.length ? '<dl class="kv">' + rows.map(r => '<dt>' + esc(r[0]) + '</dt><dd>' + r[1] + '</dd>').join('') + '</dl>' : '<p class="lead">Контакты появятся здесь после заполнения в кабинете владельца.</p>';
  }
  function worldHTML() {
    const gal = galleryFor(currentWorld);
    const vids = (S().videos || []).filter(v => inWorld(v, currentWorld));
    const news = newsFor(currentWorld).slice(0, 3);
    return '<div class="lead"><p>Фотографии, видео, соцсети и связь — внутри мира «' + esc(WORLDS[currentWorld].name) + '».</p></div>' +
      '<div class="share-row" style="margin-top:14px">' +
      '<button class="btn primary" data-goto="socials">Социальные сети и платформы</button>' +
      '<button class="btn ghost" data-goto="contact">Написать</button>' +
      '<button class="btn ghost" data-goto="collab">Сотрудничество</button></div>' +
      (gal.length ? '<div class="h-sec">Фотографии и графика</div><div class="gallery-grid">' + gal.map(g =>
        '<button class="gal-item" style="background-image:url(\'' + esc(g.url) + '\')" data-photo="' + esc(g.id) + '" aria-label="' + esc(g.caption || 'Фото') + '"><span class="gal-cap">' + esc(g.caption || '') + '</span></button>').join('') + '</div>' : '') +
      (vids.length ? '<div class="h-sec">Видео</div><div class="news-list">' + vids.map(v =>
        '<button class="news-card" data-open-video="' + esc(v.id) + '"><span class="news-main"><span class="news-title2">' + esc(v.title) + '</span></span><span class="rel-chev" style="color:var(--muted2);font-size:22px;font-weight:900">›</span></button>').join('') + '</div>' : '') +
      (news.length ? '<div class="h-sec">Новости и события</div><div class="news-list">' + news.map(newsCardHTML).join('') + '</div>' : '') +
      '<div class="h-sec">Контакты</div>' + worldContactsHTML() +
      (((settings().texts || {}).contactNote) ? '<p class="lead" style="margin-top:12px">' + esc(settings().texts.contactNote) + '</p>' : '');
  }
  function openWorld(param, seg, fromClick) {
    RR.Modal.open({ id: 'world', seg: seg || 'world', tier: 'large', title: 'Мир · Контакт', content: worldHTML(), data: { render: worldHTML } });
  }

  function openSocials(param, seg, fromClick) {
    const seen = new Set();
    const items = [];
    LINKS.forEach(l => { seen.add(l.url); items.push(l); });
    const soc = settings().socials || {};
    [['instagram', 'Instagram', 'IG'], ['vk', 'ВКонтакте', 'VK'], ['telegram', 'Telegram', 'TG'], ['youtube', 'YouTube', 'YT'], ['tiktok', 'TikTok', 'TT']].forEach(([k, name, mark]) => {
      const url = soc[k];
      if (url && !seen.has(url)) { items.push({ name, mark, url, note: 'Ссылка из настроек проекта (кабинет владельца).' }); seen.add(url); }
    });
    const body = '<div class="lead"><p>Только подтверждённые профили проекта — с указанием источника каждой ссылки. Чужих аккаунтов здесь нет.</p></div>' +
      '<div class="social-grid" style="margin-top:16px">' + items.map(l =>
        '<a class="soc-card" href="' + esc(l.url) + '" target="_blank" rel="noopener">' +
        '<span class="soc-mark">' + esc(l.mark) + '</span><span class="soc-name">' + esc(l.name) + '</span>' +
        '<span class="soc-note">' + esc(l.note || '') + '</span><span class="soc-go">Открыть профиль ↗</span></a>').join('') + '</div>';
    RR.Modal.open({ id: 'socials', seg: seg || 'socials', tier: 'large', title: 'Социальные сети', content: body });
  }

  function openNews(id, seg, fromClick) {
    const n = (S().news || []).find(x => x.id === id);
    if (!n) return;
    const body = (n.imageUrl ? '<div class="world-hero-art" style="margin-bottom:16px"><img src="' + esc(n.imageUrl) + '" alt=""></div>' : '') +
      '<div class="meaning-line" style="margin:0 0 10px"><span class="badge grey">' + esc(n.tag || 'Новость') + '</span>' +
      (n.date ? '<span class="badge grey">' + esc(RR.fmtDate(n.date)) + '</span>' : '') + '</div>' +
      '<div class="lead">' + paras(n.body || n.lead || '') + '</div>' +
      '<div class="share-row"><button class="btn ghost sm" data-share-news>Поделиться новостью</button></div>';
    const win = RR.Modal.open({ id: 'news-' + id, seg: seg || ('news-' + id), tier: 'medium', title: n.title, content: body });
    if (win) { const b = $('[data-share-news]', win.bodyEl); if (b) b.addEventListener('click', () => share(n.title, n.lead || n.title)); }
  }

  function openPhoto(id, seg, fromClick) {
    const g = (S().gallery || []).find(x => x.id === id);
    if (!g) return;
    const wlabel = g.world && WORLDS[g.world] ? WORLDS[g.world].name : (g.world === 'shared' ? 'Общий материал' : '');
    RR.Modal.open({
      id: 'photo-' + id, seg: seg || ('photo-' + id), tier: 'large', title: 'Фотография',
      content: '<div class="photo-view"><img src="' + esc(g.url) + '" alt="' + esc(g.caption || '') + '"></div>' +
        (g.caption ? '<p class="lead" style="margin-top:12px">' + esc(g.caption) + '</p>' : '') +
        '<p class="muted small" style="margin-top:6px">' + esc([wlabel, g.category, g.date ? RR.fmtDate(g.date) : ''].filter(Boolean).join(' · ')) + '</p>',
    });
  }

  function openVideo(id, seg, fromClick) {
    const v = (S().videos || []).find(x => x.id === id);
    if (!v) return;
    let inner = '';
    if (v.youtubeId) inner = '<div class="embed-wrap"><iframe height="400" src="https://www.youtube-nocookie.com/embed/' + esc(v.youtubeId) + '" title="Видео" allow="accelerometer; autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe></div>';
    else if (v.fileUrl) inner = '<video controls style="width:100%;border-radius:16px" src="' + esc(v.fileUrl) + '" poster="' + esc(v.posterUrl || '') + '"></video>';
    else inner = '<p class="lead">Видео пока недоступно.</p>';
    RR.Modal.open({ id: 'video-' + id, seg: seg || ('video-' + id), tier: 'large', title: v.title, content: inner + (v.desc ? '<p class="lead" style="margin-top:12px">' + esc(v.desc) + '</p>' : '') });
  }

  /* ---------------- формы: контакт / сотрудничество ---------------- */
  function openContactForm(preset, seg, fromClick) {
    const isCollab = preset === 'collab';
    const foot = '<button class="btn primary" id="cf-send" type="button">' + (isCollab ? 'Отправить заявку' : 'Отправить') + '</button>';
    const win = RR.Modal.open({
      id: isCollab ? 'collab-form' : 'contact-form', seg: seg || (isCollab ? 'collab' : 'contact'), tier: 'medium',
      title: isCollab ? 'Сотрудничество' : 'Написать проекту', footer: foot,
      content:
        '<div class="f-grid">' +
        '<div class="f-field"><label class="f-label" for="cf-name">Имя *</label><input class="f-input" id="cf-name" autocomplete="name"></div>' +
        '<div class="f-field"><label class="f-label" for="cf-contact">Телефон или e-mail *</label><input class="f-input" id="cf-contact" placeholder="+7… или you@mail.ru"></div>' +
        (isCollab ?
          '<div class="f-field"><label class="f-label" for="cf-company">Организация</label><input class="f-input" id="cf-company"></div>' +
          '<div class="f-field"><label class="f-label" for="cf-city">Город / площадка</label><input class="f-input" id="cf-city"></div>' +
          '<div class="f-field"><label class="f-label" for="cf-date">Желаемая дата</label><input class="f-input" id="cf-date" placeholder="Если известна"></div>' +
          '<div class="f-field"><label class="f-label" for="cf-format">Формат</label><select class="f-select" id="cf-format"><option value="">Выберите…</option><option>Концерт / выступление</option><option>Совместный трек</option><option>Интервью / медиа</option><option>Другое</option></select></div>' : '') +
        '<div class="f-field full"><label class="f-label" for="cf-text">Сообщение *</label><textarea class="f-textarea" id="cf-text"></textarea></div>' +
        '<div class="f-field full"><label class="f-check"><input type="checkbox" id="cf-consent"><span>Соглашаюсь с обработкой персональных данных для ответа на обращение *</span></label></div>' +
        '<input type="text" id="cf-website" style="display:none" tabindex="-1" autocomplete="off">' +
        '<div class="f-err full" id="cf-err" role="alert"></div>' +
        '</div>',
    });
    if (!win) return;
    const errEl = $('#cf-err', win.bodyEl);
    const fail = m => { errEl.textContent = m; errEl.classList.add('show'); };
    $('#cf-send', win.footEl).addEventListener('click', async () => {
      const v = id => { const el = $(id, win.bodyEl); return el ? el.value.trim() : ''; };
      const name = v('#cf-name'), contact = v('#cf-contact'), text = v('#cf-text');
      if (!name || !contact || !text) return fail('Заполните имя, контакт и сообщение.');
      if (!$('#cf-consent', win.bodyEl).checked) return fail('Нужно согласие на обработку данных.');
      const btn = $('#cf-send', win.footEl); btn.disabled = true; btn.textContent = 'Отправляем…';
      try {
        await RR.api('/api/messages', { method: 'POST', body: {
          type: isCollab ? 'collab' : 'contact', name, contact, text,
          company: v('#cf-company'), city: v('#cf-city'), date: v('#cf-date'), format: v('#cf-format'),
          consent: true, website: v('#cf-website'),
        }});
        RR.toast('Заявка отправлена. Ответим на указанный контакт.');
        RR.Modal.closeTopUI();
      } catch (e) {
        btn.disabled = false; btn.textContent = isCollab ? 'Отправить заявку' : 'Отправить';
        fail(e.message || 'Не удалось отправить.');
      }
    });
  }

  /* ---------------- настройки эффектов ---------------- */
  function openFxSettings(param, seg, fromClick) {
    const cur = window.DualStage ? window.DualStage.getFx() : 'full';
    const btn = (mode, label) => '<button class="btn ' + (cur === mode ? 'primary' : 'ghost') + '" data-fx-set="' + mode + '">' + label + '</button>';
    const win = RR.Modal.open({
      id: 'fx-settings', seg: seg || 'effects', tier: 'compact', title: 'Настройки сцены',
      content: '<p class="lead">Интенсивность анимации мира. На слабых устройствах выберите облегчённый режим или выключите эффекты.</p>' +
        '<div style="display:flex;flex-direction:column;gap:10px;margin-top:16px">' +
        btn('full', 'Полная сцена') + btn('light', 'Облегчённая') + btn('off', 'Выключена') + '</div>' +
        '<p class="muted small" style="margin-top:14px">Настройка сохраняется на этом устройстве. При включённом «уменьшении движения» системы анимации останавливаются автоматически.</p>',
    });
    if (!win) return;
    $$('[data-fx-set]', win.bodyEl).forEach(b => b.addEventListener('click', () => {
      if (window.DualStage) window.DualStage.setFx(b.getAttribute('data-fx-set'));
      RR.toast('Настройка сцены применена');
      RR.Modal.closeTopUI();
    }));
  }

  /* ---------------- мини-плеер для своих аудиофайлов ---------------- */
  RR.Player = {
    audio: null, queue: [], idx: 0, release: null, playing: false,
    ensure() {
      if (!this.audio) { this.audio = new Audio(); this.audio.preload = 'metadata';
        try { this.audio.volume = Math.min(1, Number(localStorage.getItem('dual_vol') || 0.9)); } catch (e) { this.audio.volume = 0.9; }
        this.audio.addEventListener('ended', () => this.next());
        this.audio.addEventListener('play', () => { this.playing = true; this.render(); });
        this.audio.addEventListener('pause', () => { this.playing = false; this.render(); });
        this.audio.addEventListener('timeupdate', () => this.syncProg());
        this.audio.addEventListener('loadedmetadata', () => this.syncProg());
      }
      return this.audio;
    },
    current() { return this.queue[this.idx] || null; },
    playRelease(release, trackIdx) {
      if (window.GalPlayer) { try { window.GalPlayer.stop(); } catch (e) { /* ignore */ } }
      const norm = t => ({ ...t, audioUrl: t.audioUrl || t.previewUrl || '' });
      const all = [];
      sortedReleases(S().releases || []).filter(r => inWorld(r, r.world || currentWorld)).forEach(r => (r.tracks || []).map(norm).filter(t => t.audioUrl).forEach(t => all.push({ ...t, release: r })));
      const mine = (release.tracks || []).map(norm).filter(t => t.audioUrl);
      this.queue = all.length ? all : mine.map(t => ({ ...t, release }));
      const start = mine[trackIdx || 0] || mine[0];
      let idx = start ? this.queue.findIndex(t => t.audioUrl === start.audioUrl && t.release && t.release.id === release.id) : 0;
      if (idx < 0) idx = 0;
      this.idx = idx; this.release = this.queue[idx] ? this.queue[idx].release : release;
      this.load(true);
    },
    load(autoplay) {
      const tr = this.current(); if (!tr) return;
      const a = this.ensure();
      a.src = tr.audioUrl;
      if (tr.release) this.release = tr.release;
      if (autoplay) a.play().catch(() => { /* ожидание жеста пользователя */ });
      this.render();
    },
    toggle() { const a = this.ensure(); if (!this.current()) return; if (a.paused) a.play().catch(() => {}); else a.pause(); },
    next() { if (this.queue.length) { this.idx = (this.idx + 1) % this.queue.length; this.load(true); } },
    prev() { const a = this.ensure(); if (a.currentTime > 3) { a.currentTime = 0; return; } if (this.queue.length) { this.idx = (this.idx - 1 + this.queue.length) % this.queue.length; this.load(true); } },
    syncProg() {
      const a = this.audio, bar = $('#player-prog'); if (!a || !bar) return;
      bar.max = isFinite(a.duration) ? a.duration : 0;
      if (document.activeElement !== bar) bar.value = a.currentTime || 0;
    },
    render() {
      const root = $('#player-root'); if (!root) return;
      const tr = this.current();
      if (!tr) { root.innerHTML = ''; return; }
      const rel = tr.release || this.release || {};
      const playing = this.playing && this.audio && !this.audio.paused;
      root.innerHTML =
        '<div class="player-bar">' +
        '<div class="player-cover" style="background-image:url(\'' + esc(rel.coverUrl || '') + '\')"></div>' +
        '<div class="player-meta"><div class="player-title">' + esc(tr.title || '') + '</div>' +
        '<div class="player-sub">' + esc(rel.title || '') + (this.queue.length > 1 ? ' · ' + (this.idx + 1) + '/' + this.queue.length : '') + '</div></div>' +
        '<button class="player-btn ghostbtn" id="pl-prev" type="button" aria-label="Предыдущий трек">⏮</button>' +
        '<button class="player-btn" id="pl-toggle" type="button" aria-label="Пауза или играть">' + (playing ? '❚❚' : '▶') + '</button>' +
        '<button class="player-btn ghostbtn" id="pl-next" type="button" aria-label="Следующий трек">⏭</button>' +
        '<input class="player-prog" id="player-prog" type="range" min="0" max="0" step="0.1" value="0" aria-label="Прогресс">' +
        '<label class="player-vol">🔊 <input id="pl-vol" type="range" min="0" max="1" step="0.05" value="' + (this.audio ? this.audio.volume : 0.9) + '" aria-label="Громкость"></label>' +
        '</div>';
      $('#pl-toggle', root).addEventListener('click', () => this.toggle());
      $('#pl-next', root).addEventListener('click', () => this.next());
      $('#pl-prev', root).addEventListener('click', () => this.prev());
      const prog = $('#player-prog', root);
      prog.addEventListener('input', () => { if (this.audio && isFinite(prog.max) && Number(prog.max) > 0) this.audio.currentTime = Number(prog.value); });
      $('#pl-vol', root).addEventListener('input', e => { const v = Number(e.target.value); if (this.audio) this.audio.volume = v; try { localStorage.setItem('dual_vol', String(v)); } catch (err) { /* ignore */ } });
      this.syncProg();
    },
  };

  /* ---------------- О ПРОЕКТЕ ---------------- */
  function openAbout(param, seg, fromClick) {
    const tx = (settings().texts || {});
    const c = settings().contacts || {};
    const body =
      '<div class="lead"><p><b>AMWAPOSOL — галерея между двумя мирами.</b> Это не сайт религиозной тематики и не история добра и зла: это пространство перехода из мира, где существует тень, — в пространство, где тени уже нет, но память о прежнем мире остаётся.</p></div>' +
      '<div class="f-grid" style="margin-top:16px">' +
      '<div class="cab-card" style="margin:0"><span class="badge red">REALITY 01</span><h3 style="font-family:var(--font-black);letter-spacing:.08em;margin:10px 0 8px">ПОСОЛОСОП</h3><div class="lead">' + paras(tx.posText || 'Мрак, хаос, тяжесть, разрушение, underground.', '') + '</div></div>' +
      '<div class="cab-card" style="margin:0"><span class="badge gold">REALITY 02</span><h3 style="font-family:var(--font-black);letter-spacing:.08em;margin:10px 0 8px">AMWAPOSOL</h3><div class="lead">' + paras(tx.amwText || 'Божество, свет, вечность, возвышенность, созидание — как состояние пространства, а не религиозный образ.', '') + '</div></div>' +
      '</div>' +
      '<div class="share-row">' +
      '<button class="btn primary" data-gallery>Войти в галерею</button>' +
      '<button class="btn ghost" data-sec="universe">Вселенная проекта</button>' +
      '<button class="btn ghost" data-goto="socials">Соцсети и платформы</button>' +
      '<button class="btn ghost" data-goto="contact">Написать</button>' +
      '<button class="btn ghost" data-goto="collab">Сотрудничество</button></div>' +
      '<div class="h-sec">Контакты</div>' + worldContactsHTML();
    RR.Modal.open({ id: 'about', seg: seg || 'about', tier: 'large', title: 'О проекте', content: body });
  }

  /* ---------------- маршруты и делегирование ---------------- */
  RR.Route['universe'] = (p, seg, opts) => openUniverse(p, seg, opts && opts.fromClick);
  RR.Route['music'] = (p, seg, opts) => openMusic(p, seg, opts && opts.fromClick);
  RR.Route['world'] = (p, seg, opts) => openWorld(p, seg, opts && opts.fromClick);
  RR.Route['socials'] = (p, seg, opts) => openSocials(p, seg, opts && opts.fromClick);
  RR.Route['release'] = (p, seg, opts) => openRelease(p, seg, opts && opts.fromClick);
  RR.Route['news'] = (p, seg, opts) => openNews(p, seg, opts && opts.fromClick);
  RR.Route['photo'] = (p, seg, opts) => openPhoto(p, seg, opts && opts.fromClick);
  RR.Route['video'] = (p, seg, opts) => openVideo(p, seg, opts && opts.fromClick);
  RR.Route['contact'] = (p, seg, opts) => openContactForm('contact', seg, opts && opts.fromClick);
  RR.Route['collab'] = (p, seg, opts) => openContactForm('collab', seg, opts && opts.fromClick);
  RR.Route['effects'] = (p, seg, opts) => openFxSettings(p, seg, opts && opts.fromClick);
  RR.Route['about'] = (p, seg, opts) => openAbout(p, seg, opts && opts.fromClick);
  RR.Route['track'] = (p, seg, opts) => {
    const i = String(p || '').lastIndexOf('_');
    if (i > 0) openTrack(p.slice(0, i), Number(p.slice(i + 1)) || 0, seg, opts && opts.fromClick);
  };

  document.addEventListener('click', e => {
    const wset = e.target.closest('[data-world-set]');
    if (wset) { setWorld(wset.getAttribute('data-world-set')); return; }
    const sec = e.target.closest('[data-sec]');
    if (sec) { const k = sec.getAttribute('data-sec'); if (RR.Route[k]) RR.Route[k](undefined, k, { fromClick: true }); return; }
    const rel = e.target.closest('[data-open-release]');
    if (rel) { openRelease(rel.getAttribute('data-open-release')); return; }
    const trk = e.target.closest('[data-open-track]');
    if (trk) { openTrack(trk.getAttribute('data-rel'), Number(trk.getAttribute('data-idx')) || 0); return; }
    const nw = e.target.closest('[data-open-news]');
    if (nw) { openNews(nw.getAttribute('data-open-news')); return; }
    const ph = e.target.closest('[data-photo]');
    if (ph) { openPhoto(ph.getAttribute('data-photo')); return; }
    const vd = e.target.closest('[data-open-video]');
    if (vd) { openVideo(vd.getAttribute('data-open-video')); return; }
  });

  /* ---------------- init: гейт, шапка, герой ---------------- */
  function init() {
    const hasHash = (location.hash || '').replace(/^#\/?/, '').length > 0;
    let stored = null;
    try { stored = localStorage.getItem('dual_world'); } catch (e) { /* ignore */ }
    const gate = $('#gate');
    setWorld(currentWorld, true);
    if (stored || hasHash) {
      if (gate) gate.classList.add('done');
    }
    const choose = w => {
      setWorld(w);
      if (gate) { gate.classList.add('leaving'); setTimeout(() => gate.classList.add('done'), 950); }
    };
    const gp = $('#gate-pos'), ga = $('#gate-amw');
    if (gp) gp.addEventListener('click', () => choose('posolosop'));
    if (ga) ga.addEventListener('click', () => choose('amwaposol'));
    const brand = $('#brand-home');
    if (brand) brand.addEventListener('click', () => { if (RR.Modal.isOpen()) RR.Modal.closeAllUI(); window.scrollTo({ top: 0, behavior: 'smooth' }); });
    const fxBtn = $('#fx-btn');
    if (fxBtn) fxBtn.addEventListener('click', () => openFxSettings());
  }
  window.DualInit = init;
})();
