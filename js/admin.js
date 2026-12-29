/* ПОСОЛОСОП × AMWAPOSOL — кабинет владельца: контент по мирам, настройки, заявки. */
(function () {
  'use strict';
  const $ = window.RR.$, $$ = window.RR.$$;
  const esc = window.RR.esc;
  const view = () => document.getElementById('view-cabinet');
  const token = () => { try { return localStorage.getItem('lv_token') || ''; } catch (e) { return ''; } };
  const setToken = t => { try { t ? localStorage.setItem('lv_token', t) : localStorage.removeItem('lv_token'); } catch (e) { /* ignore */ } };

  async function adm(path, method, body) {
    try {
      return await window.RR.api(path, { method: method || 'GET', body, token: token() || undefined });
    } catch (e) {
      if (e.status === 401) { setToken(''); showLogin('Сессия закончилась. Войдите снова.'); }
      throw e;
    }
  }

  /* ---------- загрузка медиа: напрямую в Blob (если подключён), иначе — через сервер ---------- */
  let blobEnabled = null;
  async function uploadMedia(file, folder) {
    if (blobEnabled === null) {
      try { const st = await adm('/api/admin/blob-status'); blobEnabled = !!st.enabled; }
      catch (e) { blobEnabled = false; }
    }
    if (blobEnabled) {
      const ext = (file.name.split('.').pop() || '').toLowerCase();
      const ctMap = { mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg', flac: 'audio/flac', mp4: 'video/mp4', webm: 'video/webm', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', avif: 'image/avif' };
      const contentType = ctMap[ext] || file.type || 'application/octet-stream';
      const safe = file.name.replace(/[^\w.\-]+/g, '-').slice(0, 80);
      const pathname = 'uploads/' + folder + '/' + Date.now() + '-' + safe;
      let clientToken;
      try {
        const tok = await adm('/api/admin/blob-token', 'POST', {
          type: 'blob.generate-client-token',
          payload: { pathname, callbackUrl: location.origin + '/api/admin/blob-token', clientPayload: '', multipart: false },
        });
        clientToken = tok.clientToken;
        if (!clientToken) throw new Error('сервер не вернул токен');
      } catch (e) { throw new Error('Токен загрузки Blob: ' + (e.message || 'ошибка')); }
      let mod;
      try { mod = await import('https://cdn.jsdelivr.net/npm/@vercel/blob@0.23.4/+esm'); }
      catch (e) { throw new Error('Библиотека Blob (CDN): ' + (e.message || 'не загрузилась')); }
      try {
        const res = await mod.put(pathname, file, { access: 'public', token: clientToken, contentType });
        return res.url;
      } catch (e) { throw new Error('Загрузка в Blob: ' + (e.message || 'ошибка')); }
    }
    if (file.size > 90000000) throw new Error('Файл больше 90 МБ — лимит локальной загрузки. Подключите Blob-хранилище.');
    const data = await new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = () => reject(new Error('Не удалось прочитать файл'));
      r.readAsDataURL(file);
    });
    const res = await adm('/api/admin/upload', 'POST', { data });
    return res.url;
  }
  function cleanFileTitle(name) {
    return String(name || '').replace(/\.[^.]+$/, '').replace(/^\d{10,}[-_ ]+/, '')
      .replace(/_+/g, ' ').replace(/\s+/g, ' ').trim();
  }
  function probeDuration(file) {
    return new Promise(resolve => {
      try {
        const a = new Audio(); const u = URL.createObjectURL(file); let done = false;
        const fin = v => { if (done) return; done = true; try { URL.revokeObjectURL(u); } catch (e) { /* ignore */ } resolve(v); };
        a.preload = 'metadata';
        a.onloadedmetadata = () => { const d = a.duration; fin(isFinite(d) && d > 0 ? Math.floor(d / 60) + ':' + String(Math.floor(d % 60)).padStart(2, '0') : ''); };
        a.onerror = () => fin('');
        a.src = u;
        setTimeout(() => fin(''), 8000);
      } catch (e) { resolve(''); }
    });
  }

  /* ---------- вход ---------- */
  function showLogin(note) {
    const v = view();
    v.hidden = false;
    v.innerHTML = '<div class="cab-wrap"><div class="login-box">' +
      '<h2>Кабинет владельца</h2><p class="muted">Управление двумя мирами: релизы, новости, галерея и настройки.</p>' +
      (note ? '<p class="f-err show">' + esc(note) + '</p>' : '') +
      '<div class="f-field"><label class="f-label" for="login-email">E-mail</label><input class="f-input" id="login-email" type="email" autocomplete="username"></div>' +
      '<div class="f-field"><label class="f-label" for="login-pass">Пароль</label><input class="f-input" id="login-pass" type="password" autocomplete="current-password"></div>' +
      '<p class="f-err" id="login-err"></p>' +
      '<button class="btn primary block" id="login-go" style="margin-top:18px">Войти</button>' +
      '<button class="btn ghost block" id="login-back" style="margin-top:9px">На сайт</button></div></div>';
    const go = async () => {
      const email = $('#login-email', v).value.trim();
      const password = $('#login-pass', v).value;
      const err = $('#login-err', v);
      try {
        const r = await window.RR.api('/api/auth/login', { method: 'POST', body: { email, password } });
        setToken(''); // сессия — только HttpOnly-cookie: токен в JS/localStorage не храним
        await showCabinet();
      } catch (e) { err.textContent = e.message || 'Неверный логин или пароль.'; err.classList.add('show'); }
    };
    $('#login-go', v).addEventListener('click', go);
    $('#login-pass', v).addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
    $('#login-back', v).addEventListener('click', closeCabinet);
  }

  function closeCabinet() {
    view().hidden = true;
    view().innerHTML = '';
    if (window.RR.refreshSite) window.RR.refreshSite().catch(() => {});
  }

  /* ---------- формы: общие помощники ---------- */
  function field(label, id, value, opts) {
    opts = opts || {};
    const inp = opts.ta
      ? '<textarea class="f-textarea" id="' + id + '" placeholder="' + esc(opts.ph || '') + '">' + esc(value || '') + '</textarea>'
      : '<input class="f-input" id="' + id + '" value="' + esc(value || '') + '" placeholder="' + esc(opts.ph || '') + '"' + (opts.type ? ' type="' + opts.type + '"' : '') + '>';
    return '<div class="f-field' + (opts.full ? ' full' : '') + '"><label class="f-label" for="' + id + '">' + esc(label) + '</label>' + inp +
      (opts.hint ? '<div class="f-hint">' + esc(opts.hint) + '</div>' : '') + '</div>';
  }
  function selectField(label, id, options, value) {
    return '<div class="f-field"><label class="f-label" for="' + id + '">' + esc(label) + '</label>' +
      '<select class="f-select" id="' + id + '">' + options.map(([v, l]) =>
        '<option value="' + esc(v) + '"' + (String(value || '') === String(v) ? ' selected' : '') + '>' + esc(l) + '</option>').join('') + '</select></div>';
  }
  function worldSelect(id, value) {
    return selectField('Мир', id, [['posolosop', 'ПОСОЛОСОП — тьма'], ['amwaposol', 'AMWAPOSOL — свет'], ['shared', 'Общий материал']], value || 'posolosop');
  }
  function uploadZone(id, url) {
    return '<div class="f-field full"><span class="f-label">Загрузить файл</span>' +
      '<label class="btn ghost sm" style="cursor:pointer;display:inline-flex">Выбрать файл<input type="file" id="' + id + '" accept="image/*,audio/*,video/*,.m4a,.mp3,.wav,.ogg,.mp4,.webm" hidden></label> ' +
      (url ? '<img class="up-preview" src="' + esc(url) + '" alt="" style="width:52px;height:52px;object-fit:cover;border-radius:10px;vertical-align:middle;border:1px solid var(--line)">' : '') +
      ' <span class="muted small">или вставьте прямую ссылку в поле ниже</span></div>';
  }
  function wireUpload(win, fileId, urlId, folder) {
    const inp = $('#' + fileId, win.bodyEl);
    if (!inp) return;
    inp.addEventListener('change', async e => {
      const file = e.target.files[0]; if (!file) return;
      try {
        const url = await uploadMedia(file, folder || 'images');
        const u = $('#' + urlId, win.bodyEl);
        if (u) u.value = url;
        window.RR.toast('Файл загружен: ' + file.name);
      } catch (err) { window.RR.toast(err.message || 'Ошибка загрузки', true); }
    });
  }
  function editorModal(opts) {
    const win = window.RR.Modal.open({
      id: 'editor-' + Math.random().toString(36).slice(2, 8), tier: opts.tier || 'large',
      title: opts.title, content: opts.html,
      footer: '<button class="btn danger sm" id="ed-del" type="button" style="display:none">Удалить</button><button class="btn ghost sm" id="ed-cancel" type="button">Отмена</button><button class="btn primary sm" id="ed-save" type="button">Сохранить</button>',
    });
    if (!win) return;
    if (opts.wire) opts.wire(win);
    $('#ed-cancel', win.footEl).addEventListener('click', () => window.RR.Modal.closeTopUI());
    const delBtn = $('#ed-del', win.footEl);
    if (opts.onDelete) {
      delBtn.style.display = '';
      delBtn.addEventListener('click', async () => {
        if (!confirm('Удалить запись безвозвратно?')) return;
        try { await opts.onDelete(); window.RR.toast('Удалено'); window.RR.Modal.closeTopUI(); reloadTab(); }
        catch (e) { window.RR.toast(e.message || 'Ошибка удаления', true); }
      });
    }
    $('#ed-save', win.footEl).addEventListener('click', async () => {
      try {
        const payload = await opts.collect(win);
        if (!payload.title && opts.needTitle) { window.RR.toast('Заполните название', true); return; }
        await opts.onSave(payload);
        window.RR.toast('Сохранено');
        window.RR.Modal.closeTopUI();
        reloadTab();
      } catch (e) { window.RR.toast(e.message || 'Ошибка сохранения', true); }
    });
    return win;
  }
  async function saveEntity(kind, id, payload) {
    if (id) await adm('/api/admin/' + kind + '/' + id, 'PATCH', payload);
    else await adm('/api/admin/' + kind, 'POST', payload);
    if (window.RR.refreshSite) await window.RR.refreshSite();
  }
  async function deleteEntity(kind, id) {
    await adm('/api/admin/' + kind + '/' + id, 'DELETE');
    if (window.RR.refreshSite) await window.RR.refreshSite();
  }

  /* ---------- редакторы ---------- */
  /* ---------- CMS экспонатов: слоты билбордов, библиотека, превью, кадрирование ---------- */
  const CMS_CAVE_SLOTS = Array.from({ length: 16 }, (_, i) => ({ slotId: 'cave-' + (i + 1), z: Math.round((8 + i * 4.4) * 10) / 10, side: i % 2 === 0 ? -1 : 1, label: 'Пещера ' + (i + 1) + ' · z≈' + Math.round(8 + i * 4.4) + 'м' }));
  const CMS_CITY_SLOTS = Array.from({ length: 14 }, (_, i) => ({ slotId: 'city-' + (i + 1), z: Math.round((90 + i * 4.8) * 10) / 10, side: i % 2 === 0 ? 1 : -1, label: 'Билборд ' + (i + 1) + ' · z≈' + Math.round(90 + i * 4.8) + 'м' }));
  const CMS_SLOTS = [...CMS_CAVE_SLOTS, ...CMS_CITY_SLOTS];
  let _cmsLibrary = null;
  async function cmsLibrary() {
    if (_cmsLibrary) return _cmsLibrary;
    try { const r = await fetch('/media/music/library.json'); _cmsLibrary = r.ok ? await r.json() : []; }
    catch (e) { _cmsLibrary = []; }
    return _cmsLibrary;
  }
  let _cmsPreview = null;
  function cmsStopPreview() { if (_cmsPreview) { try { _cmsPreview.pause(); } catch (e) { /* ignore */ } _cmsPreview = null; } }
  function cmsPreview(url) {
    cmsStopPreview();
    try { if (window.GalPlayer) window.GalPlayer.stop(); } catch (e) { /* ignore */ }
    try { if (window.RR.Player && window.RR.Player.audio) window.RR.Player.audio.pause(); } catch (e) { /* ignore */ }
    const a = new Audio(); a.src = url; a.preload = 'auto'; _cmsPreview = a;
    a.play().catch(() => { window.RR.toast('Не удалось воспроизвести превью', true); });
  }
  const fmtMB = n => n > 1048576 ? (n / 1048576).toFixed(1) + ' МБ' : Math.max(1, Math.round(n / 1024)) + ' КБ';
  function fileBaseName(url) {
    try { return decodeURIComponent(String(url || '').split('?')[0].split('/').pop() || ''); }
    catch (e) { return String(url || '').split('/').pop() || ''; }
  }
  async function cropImageTo(file, mode) {
    if (!mode || mode === 'none') return file;
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((res2, rej2) => { const im = new Image(); im.onload = () => res2(im); im.onerror = rej2; im.src = url; });
      const target = mode === '4:3' ? 4 / 3 : 1;
      const iw = img.naturalWidth, ih = img.naturalHeight;
      let cw = iw, ch = iw / target;
      if (ch > ih) { ch = ih; cw = ih * target; }
      const cv = document.createElement('canvas'); cv.width = Math.max(1, Math.round(cw)); cv.height = Math.max(1, Math.round(ch));
      cv.getContext('2d').drawImage(img, (iw - cw) / 2, (ih - ch) / 2, cw, ch, 0, 0, cv.width, cv.height);
      const blob = await new Promise(res2 => cv.toBlob(res2, 'image/jpeg', 0.9));
      return blob ? new File([blob], 'cover.jpg', { type: 'image/jpeg' }) : file;
    } catch (e) { return file; }
    finally { URL.revokeObjectURL(url); }
  }

  function openReleaseEditor(r) {
    r = r || {};
    const t0 = (r.tracks && r.tracks[0]) || {};
    let pendingImageFile = null, pendingAudioFile = null;
    const curSlot = (r.placement && r.placement.slotId) || '';
    const slotOpts = [['', 'Не размещён (только список «Музыка»)']].concat(CMS_SLOTS.map(s2 => [s2.slotId, s2.label + (s2.slotId.indexOf('cave') === 0 ? ' · стена пещеры' : ' · улица')]));
    editorModal({
      title: r.id ? ('Экспонат: ' + (r.title || '')) : 'Новый экспонат', needTitle: true,
      html: '<div class="f-grid">'
        + field('Название *', 'er-title', r.title, { full: true })
        + field('Исполнитель / автор', 'er-artist', r.artist || r.feat)
        + selectField('Мир', 'er-world', [['posolosop', 'ПОСОЛОСОП · тьма'], ['amwaposol', 'AMWAPOSOL · свет'], ['shared', 'Общий']], r.world || 'posolosop')
        + field('Порядок (sortOrder)', 'er-sort', String(r.sortOrder || 0), { ph: 'Число: раньше — выше в галерее' })
        + field('Feat / совместная работа', 'er-feat', r.feat)
        + '<div class="f-field"><label class="f-check" style="margin-top:24px"><input type="checkbox" id="er-pub"' + (r.isPublished !== false ? ' checked' : '') + '><span>Опубликован в галерее</span></label></div>'
        + field('Описание', 'er-desc', r.desc, { ta: true, full: true })
        + '<div class="f-field full"><label class="f-check"><input type="checkbox" id="er-new"' + (r.isNew ? ' checked' : '') + '><span>Метка «Новинка»</span></label></div>'
        + '</div>'
        + '<div class="h-sec">A · Изображение</div>'
        + '<div style="display:flex;gap:14px;flex-wrap:wrap;align-items:flex-start">'
        + '<img id="er-cover-prev" alt="" style="width:190px;height:143px;object-fit:cover;border-radius:10px;background:#181818" src="' + esc(r.coverUrl || '') + '">'
        + '<div style="flex:1;min-width:230px">'
        + '<label class="btn primary sm" style="cursor:pointer;display:inline-flex">Заменить изображение<input type="file" id="er-cover-file" accept="image/png,image/jpeg,image/webp,image/avif" hidden></label> '
        + '<button class="btn ghost sm" id="er-cover-cancel" type="button">Отменить замену</button>'
        + '<p class="muted small" id="er-cover-info" style="margin-top:8px">Пропорции сохраняются: галерея вписывает картинку в раму без растяжения.</p>'
        + '<div class="f-field" style="margin-top:8px"><label class="f-label">Кадрирование при замене</label><select class="f-input" id="er-cover-crop"><option value="none">Без изменений</option><option value="4:3">Центр → 4:3</option><option value="1:1">Центр → 1:1</option></select></div>'
        + '</div></div>'
        + field('URL изображения', 'er-cover-url', r.coverUrl, { full: true })
        + '<div class="h-sec">B · Музыкальный трек</div>'
        + '<p class="muted small">Текущий трек: <b>' + esc(fileBaseName(t0.audioUrl) || '—') + '</b>' + (t0.duration ? ' · ' + esc(t0.duration) : '') + '</p>'
        + '<div class="f-grid" style="margin-top:8px">'
        + '<div class="f-field full"><label class="f-label">Выбрать из импортированной библиотеки</label><select class="f-input" id="er-audio-lib"><option value="">— не выбрано —</option></select></div>'
        + field('URL аудио', 'er-audio-url', t0.audioUrl || '', { full: true })
        + '</div>'
        + '<div style="margin-top:6px;display:flex;gap:8px;flex-wrap:wrap;align-items:center">'
        + '<label class="btn ghost sm" style="cursor:pointer;display:inline-flex">Загрузить новый аудиофайл<input type="file" id="er-audio-file" accept="audio/*,.mp3,.m4a,.wav,.ogg,.flac" hidden></label>'
        + '<button class="btn ghost sm" id="er-audio-preview" type="button">Слушать</button>'
        + '<button class="btn danger sm" id="er-audio-clear" type="button">Убрать трек</button>'
        + '<span class="muted small" id="er-audio-info"></span></div>'
        + '<div class="h-sec">Размещение</div>'
        + selectField('Билборд / стена', 'er-slot', slotOpts, curSlot)
        + '<p class="muted small">Замена картинки или трека не меняет геометрию билборда. «Не размещён» — экспонат виден в списке «Музыка» и кабинете, но не на 3D-маршруте.</p>'
        + '<details class="adv-details"><summary>Дополнительно: источник и дата</summary><div class="f-grid">'
        + field('Источник', 'er-source', r.source, { full: true })
        + field('Дата', 'er-date', (r.date || '').slice(0, 10), { ph: 'ГГГГ-ММ-ДД — необязательно' })
        + '</div></details>',
      wire(win) {
        const B = win.bodyEl;
        cmsLibrary().then(lib => {
          const sel = $('#er-audio-lib', B); if (!sel) return;
          lib.forEach(x => {
            const o = document.createElement('option');
            o.value = x.url; o.setAttribute('data-dur', x.duration || '');
            o.textContent = (x.artist ? x.artist + ' — ' : '') + x.title + ' · ' + (x.duration || '') + ' · ' + String(x.format || '').toUpperCase();
            sel.appendChild(o);
          });
          const cur = $('#er-audio-url', B).value.trim();
          if (cur) sel.value = cur;
        });
        $('#er-audio-lib', B).addEventListener('change', e => {
          const url = e.target.value;
          if (url) {
            $('#er-audio-url', B).value = url; pendingAudioFile = null;
            const o = e.target.selectedOptions[0];
            $('#er-audio-info', B).textContent = fileBaseName(url) + (o && o.getAttribute('data-dur') ? ' · ' + o.getAttribute('data-dur') : '');
          }
        });
        $('#er-cover-file', B).addEventListener('change', async e => {
          const f = e.target.files[0]; if (!f) return;
          if (!/^image\//.test(f.type) && !/\.(png|jpe?g|webp|avif)$/i.test(f.name)) { window.RR.toast('Нужен файл изображения (PNG/JPG/WebP/AVIF)', true); return; }
          pendingImageFile = f;
          const u = URL.createObjectURL(f);
          $('#er-cover-prev', B).src = u;
          try {
            const im = await new Promise((res2, rej2) => { const i2 = new Image(); i2.onload = () => res2(i2); i2.onerror = rej2; i2.src = u; });
            $('#er-cover-info', B).textContent = f.name + ' · ' + fmtMB(f.size) + ' · ' + im.naturalWidth + '×' + im.naturalHeight + ' — загрузится при сохранении';
          } catch (e2) { $('#er-cover-info', B).textContent = f.name + ' · ' + fmtMB(f.size); }
        });
        $('#er-cover-cancel', B).addEventListener('click', () => {
          pendingImageFile = null; $('#er-cover-file', B).value = '';
          $('#er-cover-prev', B).src = r.coverUrl || '';
          $('#er-cover-info', B).textContent = 'Замена отменена: осталась текущая картинка.';
        });
        $('#er-audio-file', B).addEventListener('change', async e => {
          const f = e.target.files[0]; if (!f) return;
          pendingAudioFile = f; $('#er-audio-lib', B).value = '';
          const dur = await probeDuration(f);
          $('#er-audio-info', B).textContent = f.name + ' · ' + fmtMB(f.size) + (dur ? ' · ' + dur : '');
          window.RR.toast('Аудиофайл выбран — загрузится при сохранении');
        });
        $('#er-audio-clear', B).addEventListener('click', () => {
          pendingAudioFile = null; cmsStopPreview();
          $('#er-audio-url', B).value = ''; $('#er-audio-lib', B).value = '';
          $('#er-audio-info', B).textContent = 'Трек будет убран при сохранении.';
        });
        $('#er-audio-preview', B).addEventListener('click', e => {
          const btn = e.currentTarget;
          if (_cmsPreview && !_cmsPreview.paused) { cmsStopPreview(); btn.textContent = 'Слушать'; return; }
          const url = pendingAudioFile ? URL.createObjectURL(pendingAudioFile) : $('#er-audio-url', B).value.trim();
          if (!url) { window.RR.toast('Нет аудио для прослушивания'); return; }
          cmsPreview(url); btn.textContent = 'Остановить';
        });
        const cancelBtn = $('#ed-cancel', win.footEl);
        if (cancelBtn) cancelBtn.addEventListener('click', () => cmsStopPreview());
      },
      async collect(win) {
        const B = win.bodyEl;
        const v = id => $(id, B).value.trim();
        cmsStopPreview();
        let coverUrl = v('#er-cover-url');
        if (pendingImageFile) {
          const toUp = await cropImageTo(pendingImageFile, $('#er-cover-crop', B).value);
          coverUrl = await uploadMedia(toUp, 'covers');
        }
        let audioUrl = v('#er-audio-url'), duration = '';
        const libSel = $('#er-audio-lib', B);
        const lo = libSel && libSel.selectedOptions && libSel.selectedOptions[0];
        if (lo && lo.getAttribute('data-dur')) duration = lo.getAttribute('data-dur');
        if (pendingAudioFile) {
          audioUrl = await uploadMedia(pendingAudioFile, 'tracks');
          duration = await probeDuration(pendingAudioFile);
        }
        const slotDef = CMS_SLOTS.find(s2 => s2.slotId === $('#er-slot', B).value) || null;
        const title = v('#er-title');
        return {
          title, type: 'single', artist: v('#er-artist'), feat: v('#er-feat'),
          world: $('#er-world', B).value, date: v('#er-date'), isNew: $('#er-new', B).checked,
          isPublished: $('#er-pub', B).checked, sortOrder: parseInt(v('#er-sort'), 10) || 0,
          coverUrl, desc: v('#er-desc'), source: v('#er-source'),
          placement: slotDef ? { slotId: slotDef.slotId, z: slotDef.z, side: slotDef.side, scale: 1 } : null,
          platforms: {},
          tracks: audioUrl ? [{ title, audioUrl, duration, extUrl: '', previewUrl: '' }] : [],
        };
      },
      onSave: p => saveEntity('releases', r.id, p),
      onDelete: r.id ? () => deleteEntity('releases', r.id) : null,
    });
  }

  function openNewsEditor(n) {
    n = n || {};
    editorModal({
      title: n.id ? 'Новость' : 'Новая новость', needTitle: true,
      html: '<div class="f-grid">' +
        field('Заголовок *', 'en-title', n.title, { full: true }) +
        worldSelect('en-world', n.world || 'shared') +
        field('Тег', 'en-tag', n.tag, { ph: 'Релиз / Проект / Объявление' }) +
        field('Дата (ГГГГ-ММ-ДД)', 'en-date', (n.date || '').slice(0, 10)) +
        field('Лид (коротко)', 'en-lead', n.lead, { full: true }) +
        uploadZone('en-img', n.imageUrl) +
        field('URL изображения', 'en-img-url', n.imageUrl, { full: true }) +
        field('Текст (абзацы через пустую строку)', 'en-body', n.body, { ta: true, full: true }) +
        '</div>',
      wire: win => wireUpload(win, 'en-img', 'en-img-url', 'images'),
      collect: win => {
        const v = id => $(id, win.bodyEl).value.trim();
        return { title: v('#en-title'), world: $('#en-world', win.bodyEl).value, tag: v('#en-tag'), date: v('#en-date'), lead: v('#en-lead'), imageUrl: v('#en-img-url'), body: v('#en-body') };
      },
      onSave: p => saveEntity('news', n.id, p),
      onDelete: n.id ? () => deleteEntity('news', n.id) : null,
    });
  }

  function openGalleryEditor(g) {
    g = g || {};
    editorModal({
      title: g.id ? 'Материал' : 'Новый материал', needTitle: false,
      html: '<div class="f-grid">' +
        uploadZone('eg-file', g.url) +
        field('URL изображения *', 'eg-url', g.url, { full: true }) +
        field('Подпись', 'eg-caption', g.caption, { full: true }) +
        worldSelect('eg-world', g.world || 'posolosop') +
        field('Категория', 'eg-cat', g.category, { ph: 'Вселенная / Профили / Жизнь' }) +
        field('Дата (ГГГГ-ММ-ДД)', 'eg-date', (g.date || '').slice(0, 10)) +
        '</div>',
      wire: win => wireUpload(win, 'eg-file', 'eg-url', 'images'),
      collect: win => {
        const v = id => $(id, win.bodyEl).value.trim();
        return { url: v('#eg-url'), caption: v('#eg-caption'), world: $('#eg-world', win.bodyEl).value, category: v('#eg-cat'), date: v('#eg-date') };
      },
      onSave: p => { if (!p.url) throw new Error('Нужна ссылка на изображение'); return saveEntity('gallery', g.id, p); },
      onDelete: g.id ? () => deleteEntity('gallery', g.id) : null,
    });
  }

  function openVideoEditor(v) {
    v = v || {};
    editorModal({
      title: v.id ? 'Видео' : 'Новое видео', needTitle: true,
      html: '<div class="f-grid">' +
        field('Название *', 'ev-title', v.title, { full: true }) +
        worldSelect('ev-world', v.world || 'posolosop') +
        selectField('Тип', 'ev-kind', [['clip', 'Клип'], ['live', 'Live'], ['backstage', 'Backstage'], ['other', 'Видео']], v.kind || 'clip') +
        field('Дата', 'ev-date', (v.date || '').slice(0, 10)) +
        field('YouTube ID', 'ev-yt', v.youtubeId, { ph: 'dQw4w9WgXcQ', hint: 'ID из адреса youtube.com/watch?v=…' }) +
        field('Или URL видеофайла', 'ev-file', v.fileUrl, { full: true }) +
        '<div class="f-field full"><label class="btn ghost sm" style="cursor:pointer;display:inline-flex">Загрузить видеофайл<input type="file" id="ev-file-upload" accept="video/*,.mp4,.webm" hidden></label> <span class="muted small">MP4/WebM — или вставьте ссылку выше.</span></div>' +
        uploadZone('ev-poster', v.posterUrl) +
        field('URL постера', 'ev-poster-url', v.posterUrl, { full: true }) +
        field('Описание', 'ev-desc', v.desc, { ta: true, full: true }) +
        '</div>',
      wire(win) {
        wireUpload(win, 'ev-poster', 'ev-poster-url', 'images');
        const inp = $('#ev-file-upload', win.bodyEl);
        if (inp) inp.addEventListener('change', async e => {
          const file = e.target.files[0]; if (!file) return;
          try {
            const url = await uploadMedia(file, 'videos');
            const f = $('#ev-file', win.bodyEl); if (f) f.value = url;
            const t = $('#ev-title', win.bodyEl);
            if (t && !t.value.trim()) t.value = cleanFileTitle(file.name);
            window.RR.toast('Видео загружено: ' + file.name);
          } catch (err) { window.RR.toast(err.message || 'Ошибка загрузки', true); }
        });
      },
      collect: win => {
        const v = id => $(id, win.bodyEl).value.trim();
        return { title: v('#ev-title'), world: $('#ev-world', win.bodyEl).value, kind: $('#ev-kind', win.bodyEl).value, date: v('#ev-date'), youtubeId: v('#ev-yt'), fileUrl: v('#ev-file'), posterUrl: v('#ev-poster-url'), desc: v('#ev-desc') };
      },
      onSave: p => saveEntity('videos', v.id, p),
      onDelete: v.id ? () => deleteEntity('videos', v.id) : null,
    });
  }

  /* ---------- вкладки кабинета ---------- */
  let currentTab = 'dash';
  async function reloadTab() { await showCabinet(currentTab); }

  async function showCabinet(tab) {
    currentTab = tab || currentTab || 'dash';
    const v = view();
    v.hidden = false;
    let user = null;
    try { const me = await adm('/api/auth/me'); user = me.user; } catch (e) { return; }
    if (!user) return;
    const st = window.RR.state || {};
    const dash = await adm('/api/admin/dashboard').catch(() => null);
    const counts = (dash && dash.counts) || {};
    const tabs = [['dash', 'Обзор'], ['releases', 'Экспонаты'], ['news', 'Новости'], ['gallery', 'Галерея'], ['videos', 'Видео'], ['settings', 'Настройки'], ['inbox', 'Заявки']];
    v.innerHTML = '<div class="cab-wrap">' +
      '<div class="cab-head"><div class="cab-title">Кабинет — две реальности</div>' +
      '<span class="badge grey">' + esc(user.email) + '</span>' +
      '<button class="btn ghost sm" id="cab-close" type="button">На сайт</button>' +
      '<button class="btn ghost sm" id="cab-logout" type="button">Выйти</button></div>' +
      '<div class="cab-tabs">' + tabs.map(([k, l]) => '<button class="tab' + (currentTab === k ? ' on' : '') + '" data-cab-tab="' + k + '">' + l + '</button>').join('') + '</div>' +
      '<div id="cab-body"></div></div>';
    $('#cab-close', v).addEventListener('click', closeCabinet);
    $('#cab-logout', v).addEventListener('click', async () => {
      try { await adm('/api/auth/logout', 'POST', {}); } catch (e) { /* ignore */ }
      setToken(''); showLogin('Вы вышли из кабинета.');
    });
    $$('[data-cab-tab]', v).forEach(b => b.addEventListener('click', () => showCabinet(b.getAttribute('data-cab-tab'))));
    const host = $('#cab-body', v);
    if (currentTab === 'dash') renderDash(host, st, counts);
    else if (currentTab === 'releases') renderReleases(host, st);
    else if (currentTab === 'news') renderNews(host, st);
    else if (currentTab === 'gallery') renderGallery(host, st);
    else if (currentTab === 'videos') renderVideos(host, st);
    else if (currentTab === 'settings') renderSettings(host, st);
    else if (currentTab === 'inbox') await renderInbox(host);
  }

  function worldBadge(w) {
    if (w === 'amwaposol') return '<span class="badge gold">AMWAPOSOL</span>';
    if (w === 'posolosop') return '<span class="badge red">ПОСОЛОСОП</span>';
    return '<span class="badge grey">Общий</span>';
  }
  function tbl(items, head, rowFn, emptyText) {
    return items.length
      ? '<div style="overflow-x:auto"><table class="tbl"><thead><tr>' + head.map(h => '<th>' + h + '</th>').join('') + '</tr></thead><tbody>' + items.map(rowFn).join('') + '</tbody></table></div>'
      : '<p class="muted" style="margin-top:12px">' + emptyText + '</p>';
  }

  function renderDash(host, st, counts) {
    const rel = st.releases || [];
    const pos = rel.filter(r => r.world === 'posolosop').length;
    const amw = rel.filter(r => r.world === 'amwaposol').length;
    host.innerHTML =
      '<div class="cab-card lead"><p style="margin:0">Управление: релизы по мирам (тьма/свет), новости, галерея, видео, заявки с форм и тексты миров. Всё сохраняется на сервере и сразу видно на сайте.</p></div>' +
      '<div class="cab-grid">' +
      [['ПОСОЛОСОП', pos], ['AMWAPOSOL', amw], ['Новостей', (st.news || []).length], ['Галерея', (st.gallery || []).length], ['Видео', (st.videos || []).length], ['Новых заявок', counts.messagesNew ?? '—']].map(([l, n]) =>
        '<div class="cab-stat"><div class="n">' + esc(String(n)) + '</div><div class="l">' + esc(l) + '</div></div>').join('') +
      '</div>';
  }

  async function renderReleases(host, st) {
    host.innerHTML = '<div class="cab-card"><b>Экспонаты — загрузка…</b></div>';
    let items = [];
    try { const d = await adm('/api/admin/releases'); items = d.items || []; }
    catch (e) { items = (st.releases || []); }
    const trackOf = r => ((r.tracks || [])[0] || {});
    const wName = w => w === 'posolosop' ? 'ПОСОЛОСОП' : (w === 'amwaposol' ? 'AMWAPOSOL' : 'Общий');
    host.innerHTML = '<div class="cab-card"><b>Экспонаты (' + items.length + ')</b> <button class="btn primary sm" id="rel-new" type="button" style="margin-left:10px">+ Создать экспонат</button>'
      + '<div class="f-grid" style="margin-top:12px">'
      + '<div class="f-field"><label class="f-label">Поиск</label><input class="f-input" id="rel-q" type="search" placeholder="Название, исполнитель, файл…"></div>'
      + '<div class="f-field"><label class="f-label">Мир</label><select class="f-input" id="rel-world"><option value="">Все миры</option><option value="posolosop">ПОСОЛОСОП</option><option value="amwaposol">AMWAPOSOL</option></select></div>'
      + '<div class="f-field"><label class="f-label">Публикация</label><select class="f-input" id="rel-pub"><option value="">Все</option><option value="1">Опубликованные</option><option value="0">Скрытые</option></select></div>'
      + '<div class="f-field"><label class="f-label">Сортировка</label><select class="f-input" id="rel-sort"><option value="order">По порядку</option><option value="title">По названию</option><option value="date">Свежие сверху</option></select></div>'
      + '</div><div id="rel-grid" style="margin-top:14px"></div></div>';
    const grid = $('#rel-grid', host);
    const draw = () => {
      const q = ($('#rel-q', host).value || '').trim().toLowerCase();
      const wv = $('#rel-world', host).value, pv = $('#rel-pub', host).value, sv = $('#rel-sort', host).value;
      let list = items.filter(r => {
        if (wv && r.world !== wv) return false;
        if (pv === '1' && r.isPublished === false) return false;
        if (pv === '0' && r.isPublished !== false) return false;
        if (q) {
          const t = trackOf(r);
          const hay = (r.title + ' ' + (r.artist || '') + ' ' + (r.feat || '') + ' ' + fileBaseName(t.audioUrl)).toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
      if (sv === 'title') list.sort((a, b) => String(a.title || '').localeCompare(String(b.title || '')));
      else if (sv === 'date') list.sort((a, b) => String(b.updatedAt || b.date || '').localeCompare(String(a.updatedAt || a.date || '')));
      else list.sort((a, b) => ((a.sortOrder || 999) - (b.sortOrder || 999)) || String(a.title || '').localeCompare(String(b.title || '')));
      if (!list.length) { grid.innerHTML = '<p class="muted">Ничего не найдено.</p>'; return; }
      grid.innerHTML = '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:14px">'
        + list.map(r => {
          const t = trackOf(r); const pub = r.isPublished !== false;
          return '<div style="border:1px solid rgba(255,255,255,.12);border-radius:12px;overflow:hidden">'
            + (r.coverUrl ? '<img src="' + esc(r.coverUrl) + '" alt="" style="width:100%;height:130px;object-fit:cover;display:block">' : '<div style="height:130px;background:#181818"></div>')
            + '<div style="padding:10px 12px"><b>' + esc(r.title || 'Без названия') + '</b>'
            + '<div class="muted small">' + esc(r.artist || r.feat || '') + ' · ' + esc(wName(r.world)) + '</div>'
            + '<div class="muted small" style="margin-top:4px">' + (t.audioUrl ? esc(fileBaseName(t.audioUrl)) + (t.duration ? ' · ' + esc(t.duration) : '') : '<span style="color:#e88">трек не привязан</span>') + '</div>'
            + '<div class="muted small">' + (pub ? '<span class="badge gold">Опубликован</span>' : '<span class="badge grey">Скрыт</span>') + ' · ' + (r.placement && r.placement.slotId ? esc(r.placement.slotId) : 'без билборда') + '</div>'
            + '<div class="muted small">Изм.: ' + esc((r.updatedAt || '').slice(0, 10) || '—') + '</div>'
            + '<div style="display:flex;gap:6px;margin-top:8px;flex-wrap:wrap"><button class="btn primary sm" data-edit-rel="' + esc(r.id) + '">Открыть</button>'
            + '<button class="btn ghost sm" data-toggle-rel="' + esc(r.id) + '">' + (pub ? 'Скрыть' : 'Показать') + '</button></div>'
            + '</div></div>';
        }).join('') + '</div>';
      $$('[data-edit-rel]', grid).forEach(b => b.addEventListener('click', () => {
        const r = items.find(x => x.id === b.getAttribute('data-edit-rel'));
        if (r) openReleaseEditor(JSON.parse(JSON.stringify(r)));
      }));
      $$('[data-toggle-rel]', grid).forEach(b => b.addEventListener('click', async () => {
        const r = items.find(x => x.id === b.getAttribute('data-toggle-rel')); if (!r) return;
        const wasHidden = r.isPublished === false;
        try {
          await saveEntity('releases', r.id, Object.assign({}, r, { isPublished: wasHidden }));
          window.RR.toast(wasHidden ? 'Опубликовано' : 'Скрыто из галереи');
          renderReleases(host, st);
        } catch (e) { window.RR.toast(e.message || 'Ошибка', true); }
      }));
    };
    $('#rel-q', host).addEventListener('input', draw);
    ['rel-world', 'rel-pub', 'rel-sort'].forEach(id => $('#' + id, host).addEventListener('change', draw));
    $('#rel-new', host).addEventListener('click', () => openReleaseEditor({}));
    draw();
  }

  function renderNews(host, st) {
    const items = st.news || [];
    host.innerHTML = '<div class="cab-card"><b>Новости (' + items.length + ')</b> <button class="btn primary sm" id="news-new" type="button" style="margin-left:10px">+ Новость</button>' +
      '<div style="margin-top:8px">' + tbl(items, ['Заголовок', 'Мир', 'Тег', 'Дата', 'Действия'], n =>
        '<tr><td><b>' + esc(n.title) + '</b></td><td>' + worldBadge(n.world) + '</td><td>' + esc(n.tag || '') + '</td><td>' + esc(n.date || '—') + '</td>' +
        '<td><button class="btn ghost sm" data-edit-news="' + esc(n.id) + '">Изменить</button></td></tr>', 'Новостей пока нет.') + '</div></div>';
    $('#news-new', host).addEventListener('click', () => openNewsEditor({}));
    $$('[data-edit-news]', host).forEach(b => b.addEventListener('click', () => {
      const n = (window.RR.state.news || []).find(x => x.id === b.getAttribute('data-edit-news'));
      if (n) openNewsEditor(JSON.parse(JSON.stringify(n)));
    }));
  }

  function renderGallery(host, st) {
    const items = st.gallery || [];
    host.innerHTML = '<div class="cab-card"><b>Галерея (' + items.length + ')</b> <button class="btn primary sm" id="gal-new" type="button" style="margin-left:10px">+ Материал</button>' +
      '<div style="margin-top:8px">' + tbl(items, ['Фото', 'Подпись', 'Мир', 'Категория', 'Действия'], g =>
        '<tr><td><img src="' + esc(g.url) + '" style="width:52px;height:52px;object-fit:cover;border-radius:8px" alt=""></td>' +
        '<td>' + esc(g.caption || '') + '</td><td>' + worldBadge(g.world) + '</td><td>' + esc(g.category || '') + '</td>' +
        '<td><button class="btn ghost sm" data-edit-gal="' + esc(g.id) + '">Изменить</button></td></tr>', 'Материалов пока нет.') + '</div></div>';
    $('#gal-new', host).addEventListener('click', () => openGalleryEditor({}));
    $$('[data-edit-gal]', host).forEach(b => b.addEventListener('click', () => {
      const g = (window.RR.state.gallery || []).find(x => x.id === b.getAttribute('data-edit-gal'));
      if (g) openGalleryEditor(JSON.parse(JSON.stringify(g)));
    }));
  }

  function renderVideos(host, st) {
    const items = st.videos || [];
    host.innerHTML = '<div class="cab-card"><b>Видео (' + items.length + ')</b> <button class="btn primary sm" id="vid-new" type="button" style="margin-left:10px">+ Видео</button>' +
      '<div style="margin-top:8px">' + tbl(items, ['Название', 'Мир', 'Тип', 'Действия'], v =>
        '<tr><td><b>' + esc(v.title) + '</b></td><td>' + worldBadge(v.world) + '</td><td>' + esc(v.kind || '') + '</td>' +
        '<td><button class="btn ghost sm" data-edit-vid="' + esc(v.id) + '">Изменить</button></td></tr>', 'Видео пока нет.') + '</div></div>';
    $('#vid-new', host).addEventListener('click', () => openVideoEditor({}));
    $$('[data-edit-vid]', host).forEach(b => b.addEventListener('click', () => {
      const v = (window.RR.state.videos || []).find(x => x.id === b.getAttribute('data-edit-vid'));
      if (v) openVideoEditor(JSON.parse(JSON.stringify(v)));
    }));
  }

  function renderSettings(host, st) {
    const s = st.settings || {};
    const soc = s.socials || {}, con = s.contacts || {}, tx = s.texts || {}, pf = s.platforms || {};
    host.innerHTML = '<div class="cab-card"><b>Настройки проекта</b>' +
      '<div class="f-grid" style="margin-top:14px">' +
      field('Название проекта', 'st-name', s.artistName) +
      field('Латинская подпись', 'st-latin', s.artistLatin) +
      field('Слоган', 'st-tagline', s.tagline, { full: true }) +
      field('Главное фото (URL)', 'st-hero', s.heroPhoto, { full: true }) +
      field('Общий текст о проекте', 'st-about', s.aboutText, { ta: true, full: true }) +
      field('Текст мира ПОСОЛОСОП', 'st-postext', tx.posText, { ta: true, full: true }) +
      field('Текст мира AMWAPOSOL', 'st-amwtext', tx.amwText, { ta: true, full: true }) +
      '</div><div class="h-sec">Соцсети и платформы</div><div class="f-grid">' +
      field('Instagram', 'st-soc-ig', soc.instagram) +
      field('ВКонтакте', 'st-soc-vk', soc.vk) +
      field('Telegram', 'st-soc-tg', soc.telegram) +
      field('YouTube', 'st-soc-yt', soc.youtube) +
      field('TikTok', 'st-soc-tt', soc.tiktok) +
      field('Яндекс Музыка (артист)', 'st-pf-ya', pf.yandex) +
      field('Apple Music (артист)', 'st-pf-apple', pf.apple) +
      '</div><div class="h-sec">Контакты</div><div class="f-grid">' +
      field('Почта проекта / букинг', 'st-c-book', con.bookingEmail) +
      field('Телефон букинга', 'st-c-bookp', con.bookingPhone) +
      field('Почта прессы', 'st-c-press', con.pressEmail) +
      field('Почта поддержки', 'st-c-sup', con.supportEmail) +
      field('Примечание к контактам (текст)', 'st-t-contact', tx.contactNote, { full: true }) +
      '</div><div style="margin-top:18px;display:flex;gap:10px;flex-wrap:wrap"><button class="btn primary" id="st-save" type="button">Сохранить настройки</button></div></div>';
    const v = id => $(id, host).value.trim();
    $('#st-save', host).addEventListener('click', async () => {
      try {
        await adm('/api/admin/settings', 'PUT', { settings: {
          artistName: v('#st-name'), artistLatin: v('#st-latin'), tagline: v('#st-tagline'),
          heroPhoto: v('#st-hero'), aboutText: $( '#st-about', host).value,
          socials: { instagram: v('#st-soc-ig'), vk: v('#st-soc-vk'), telegram: v('#st-soc-tg'), youtube: v('#st-soc-yt'), tiktok: v('#st-soc-tt') },
          platforms: { yandex: v('#st-pf-ya'), apple: v('#st-pf-apple'), vkMusic: (pf.vkMusic || ''), spotify: (pf.spotify || ''), youtubeMusic: (pf.youtubeMusic || '') },
          contacts: { bookingEmail: v('#st-c-book'), bookingPhone: v('#st-c-bookp'), pressEmail: v('#st-c-press'), supportEmail: v('#st-c-sup'), supportPhone: (con.supportPhone || '') },
          texts: { posText: $('#st-postext', host).value, amwText: $('#st-amwtext', host).value, contactNote: v('#st-t-contact') },
        }});
        if (window.RR.refreshSite) await window.RR.refreshSite();
        window.RR.toast('Настройки сохранены');
      } catch (e) { window.RR.toast(e.message || 'Ошибка сохранения', true); }
    });
  }

  async function renderInbox(host) {
    host.innerHTML = '<div class="cab-card"><b>Заявки</b><p class="muted small" style="margin-top:6px">Загружаем…</p></div>';
    let r;
    try { r = await adm('/api/admin/inbox'); } catch (e) { return; }
    const typeLabel = t => t === 'collab' ? 'Сотрудничество' : t === 'contact' ? 'Написать' : (t || '—');
    const msgRows = (r.messages || []).map(m =>
      '<tr><td>' + esc(String(m.createdAt || '').slice(0, 10)) + '</td>' +
      '<td><b>' + esc(m.name) + '</b>' + (m.company ? '<div class="muted small">' + esc(m.company) + '</div>' : '') + '</td>' +
      '<td>' + esc(typeLabel(m.type)) + (m.city ? '<div class="muted small">' + esc(m.city) + (m.date ? ' · ' + esc(m.date) : '') + '</div>' : '') + (m.format ? '<div class="muted small">' + esc(m.format) + '</div>' : '') + '</td>' +
      '<td>' + esc(m.contact) + '<div class="muted small">' + esc((m.text || '').slice(0, 140)) + '</div></td>' +
      '<td><select class="f-select" style="padding:7px 10px" data-status-msg="' + esc(m.id) + '">' +
      ['new', 'inwork', 'done', 'cancelled'].map(st => '<option value="' + st + '"' + (m.status === st ? ' selected' : '') + '>' + ({ new: 'Новая', inwork: 'В работе', done: 'Готово', cancelled: 'Отменена' })[st] + '</option>').join('') +
      '</select></td></tr>').join('');
    const subRows = (r.subscribers || []).map(s =>
      '<tr><td>' + esc(String(s.createdAt || '').slice(0, 10)) + '</td><td>' + esc(s.contact) + '</td><td>' + esc(s.city || '—') + '</td><td>' + esc(s.kind || '') + '</td></tr>').join('');
    host.innerHTML =
      '<div class="cab-card"><b>Сообщения с форм</b>' +
      (r.messages && r.messages.length ? '<div style="overflow-x:auto;margin-top:12px"><table class="tbl"><thead><tr><th>Дата</th><th>Отправитель</th><th>Запрос</th><th>Контакт и текст</th><th>Статус</th></tr></thead><tbody>' + msgRows + '</tbody></table></div>' : '<p class="muted" style="margin:12px 0 0">Пусто.</p>') + '</div>' +
      '<div class="cab-card"><b>Подписки (' + ((r.subscribers || []).length) + ')</b>' +
      (r.subscribers && r.subscribers.length ? '<div style="overflow-x:auto;margin-top:12px"><table class="tbl"><thead><tr><th>Дата</th><th>Контакт</th><th>Город</th><th>Тип</th></tr></thead><tbody>' + subRows + '</tbody></table></div>' : '<p class="muted" style="margin:12px 0 0">Пусто.</p>') + '</div>';
    $$('[data-status-msg]', host).forEach(sel => sel.addEventListener('change', async () => {
      try { await adm('/api/admin/inbox/messages/' + sel.getAttribute('data-status-msg'), 'PATCH', { status: sel.value }); window.RR.toast('Статус обновлён'); }
      catch (e) { window.RR.toast(e.message || 'Ошибка', true); }
    }));
  }

  /* ---------- вход в кабинет ---------- */
  async function openCabinet() {
    if (window.RR.Modal.isOpen()) window.RR.Modal.closeAllUI();
    const v = view();
    if (token()) {
      try { await adm('/api/auth/me'); await showCabinet('dash'); return; }
      catch (e) { /* покажем форму входа */ }
    }
    showLogin('');
    if (v) v.scrollTop = 0;
  }
  window.Admin = { open: openCabinet, ensureLogin: openCabinet };
  document.addEventListener('click', e => {
    if (e.target.closest('#cabinet-btn')) openCabinet();
  });
})();
