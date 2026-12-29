#!/usr/bin/env node
/* ПОСОЛОСОП × AMWAPOSOL — официальный сайт проекта (две реальности).
   Node stdlib only: статика проекта + API + админка (роли), БЕЗ внешних зависимостей.
   Запуск: node server.js   (порт 8903, или PORT env)
   Данные: data/state.json (создаётся при первом запуске из сида ниже).
*/
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..', '..'); // handler лежит в api/_lib/, корень проекта — двумя уровнями выше
const IS_VERCEL = !!process.env.VERCEL;
const DATA_DIR = IS_VERCEL ? '/tmp/posolosop-data' : path.join(ROOT, 'data');
const STATE_PATH = path.join(DATA_DIR, 'state.json');
const UPLOAD_DIR = IS_VERCEL ? '/tmp/posolosop-uploads' : path.join(ROOT, 'assets', 'uploads');
const PORT = process.env.PORT ? Number(process.env.PORT) : 8903;

/* ---------------- seed ---------------- */
const MUSIC_CATALOG_VERSION = 'music45-2026-12-22-v1'; // SwissTransfer: новая музыкальная библиотека (миграция выполняется один раз)
function seedState() {
  const mkUser = (id, email, pass, role, name) => {
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = crypto.scryptSync(pass, salt, 64).toString('hex');
    return { id, email, name, role, salt, hash, createdAt: nowISO() };
  };
  const SEED = {"settings":{"artistName":"ПОСОЛОСОП × AMWAPOSOL","artistLatin":"POSOLOSOP × AMWAPOSOL","tagline":"Две стороны одной музыкальной вселенной","heroPhoto":"/media/posolosop/images/hero-red.jpg","aboutText":"ПОСОЛОСОП × AMWAPOSOL — один проект, две реальности. Тёмная сторона — мрак, хаос и underground. Светлая — божество, свет и вечность. Выберите мир у входа или переключайтесь в любой момент — контекст не потеряется.","socials":{"instagram":"https://www.instagram.com/amwaposol/","vk":"https://vk.ru/notselff","telegram":"https://t.me/amwaposol","youtube":"","tiktok":""},"platforms":{"yandex":"https://music.yandex.ru/artist/5969994","vkMusic":"","apple":"https://music.apple.com/ru/artist/1650481433","spotify":"","youtubeMusic":""},"contacts":{"bookingEmail":"posollosop@gmail.com","bookingPhone":"","pressEmail":"","supportEmail":"","supportPhone":""},"merchUrl":"","texts":{"socialsNote":"","pressLead":"","subscribeLead":"","helpLead":"","merchText":"","faq":"","posText":"МРАК · ХАОС · ТЯЖЕСТЬ · РАЗРУШЕНИЕ · UNDERGROUND\n\nТёмная сторона вселенной: кроваво-красный свет, чёрная глянцевая органика, разорванная типографика и плотный дым. Это мир, в который входят — во тьму.","amwText":"БОЖЕСТВО · СВЕТ · ВЕЧНОСТЬ · ВОЗВЫШЕННОСТЬ · СОЗИДАНИЕ\n\nСветлая сторона: монументальная архитектура, золотые и платиновые поверхности, лучи и бесконечное пространство. Это мир, в который входят — в свет.","contactNote":""},"pressLinks":[],"ticketOperatorName":"билетного оператора"},"concerts":[],"releases":[{"id":"mus-01","title":"Гены","type":"single","world":"amwaposol","artist":"AMWA","feat":"","isNew":false,"date":"","coverUrl":"/media/music/covers/mus-01.jpg","desc":"","source":"Импорт SwissTransfer 2026-12-22 · AMWA - Гены.mp3","platforms":{},"isPublished":true,"sortOrder":1,"placement":{"slotId":"city-1","z":90.0,"side":1,"scale":1},"tracks":[{"title":"Гены","audioUrl":"/media/music/AMWA%20-%20%D0%93%D0%B5%D0%BD%D1%8B.mp3","duration":"2:02","extUrl":"","previewUrl":""}],"createdAt":"2026-12-29T02:15:58Z","updatedAt":"2026-12-29T02:15:58Z"},{"id":"mus-02","title":"FULL","type":"single","world":"amwaposol","artist":"AMWAPOSOL","feat":"","isNew":false,"date":"","coverUrl":"/media/music/covers/mus-02.jpg","desc":"","source":"Импорт SwissTransfer 2026-12-22 · AMWAPOSOL - FULL.mp3","platforms":{},"isPublished":true,"sortOrder":2,"placement":{"slotId":"city-2","z":94.8,"side":-1,"scale":1},"tracks":[{"title":"FULL","audioUrl":"/media/music/AMWAPOSOL%20-%20FULL.mp3","duration":"3:38","extUrl":"","previewUrl":""}],"createdAt":"2026-12-29T02:15:58Z","updatedAt":"2026-12-29T02:15:58Z"},{"id":"mus-03","title":"Можно","type":"single","world":"amwaposol","artist":"AMWAPOSOL","feat":"","isNew":false,"date":"","coverUrl":"/media/music/covers/mus-03.jpg","desc":"","source":"Импорт SwissTransfer 2026-12-22 · AMWAPOSOL - Можно.mp3","platforms":{},"isPublished":true,"sortOrder":3,"placement":{"slotId":"city-3","z":99.6,"side":1,"scale":1},"tracks":[{"title":"Можно","audioUrl":"/media/music/AMWAPOSOL%20-%20%D0%9C%D0%BE%D0%B6%D0%BD%D0%BE.mp3","duration":"2:14","extUrl":"","previewUrl":""}],"createdAt":"2026-12-29T02:15:58Z","updatedAt":"2026-12-29T02:15:58Z"},{"id":"mus-04","title":"Плавно","type":"single","world":"amwaposol","artist":"AMWAREMIX","feat":"","isNew":false,"date":"","coverUrl":"/media/music/covers/mus-04.jpg","desc":"","source":"Импорт SwissTransfer 2026-12-22 · AMWAREMIX Плавно.mp3","platforms":{},"isPublished":true,"sortOrder":4,"placement":{"slotId":"city-4","z":104.4,"side":-1,"scale":1},"tracks":[{"title":"Плавно","audioUrl":"/media/music/AMWAREMIX%20%D0%9F%D0%BB%D0%B0%D0%B2%D0%BD%D0%BE.mp3","duration":"2:22","extUrl":"","previewUrl":""}],"createdAt":"2026-12-29T02:15:58Z","updatedAt":"2026-12-29T02:15:58Z"},{"id":"mus-05","title":"ПЛАВНО2","type":"single","world":"amwaposol","artist":"AMWAREMIX","feat":"","isNew":false,"date":"","coverUrl":"/media/music/covers/mus-05.jpg","desc":"","source":"Импорт SwissTransfer 2026-12-22 · AMWAREMIX ПЛАВНО2.mp3","platforms":{},"isPublished":true,"sortOrder":5,"placement":{"slotId":"city-5","z":109.2,"side":1,"scale":1},"tracks":[{"title":"ПЛАВНО2","audioUrl":"/media/music/AMWAREMIX%20%D0%9F%D0%9B%D0%90%D0%92%D0%9D%D0%9E2.mp3","duration":"1:29","extUrl":"","previewUrl":""}],"createdAt":"2026-12-29T02:15:58Z","updatedAt":"2026-12-29T02:15:58Z"},{"id":"mus-06","title":"Эндшпиль","type":"single","world":"amwaposol","artist":"Полосы","feat":"","isNew":false,"date":"","coverUrl":"/media/music/covers/mus-06.jpg","desc":"","source":"Импорт SwissTransfer 2026-12-22 · Полосы - Эндшпиль.mp3","platforms":{},"isPublished":true,"sortOrder":6,"placement":{"slotId":"city-6","z":114.0,"side":-1,"scale":1},"tracks":[{"title":"Эндшпиль","audioUrl":"/media/music/%D0%9F%D0%BE%D0%BB%D0%BE%D1%81%D1%8B%20-%20%D0%AD%D0%BD%D0%B4%D1%88%D0%BF%D0%B8%D0%BB%D1%8C.mp3","duration":"4:30","extUrl":"","previewUrl":""}],"createdAt":"2026-12-29T02:15:58Z","updatedAt":"2026-12-29T02:15:58Z"},{"id":"mus-07","title":"Amwa","type":"single","world":"posolosop","artist":"ПосоЛосоП","feat":"","isNew":false,"date":"","coverUrl":"/media/music/covers/mus-07.jpg","desc":"","source":"Импорт SwissTransfer 2026-12-22 · ПосоЛосоП - Amwa.mp3","platforms":{},"isPublished":true,"sortOrder":1,"placement":{"slotId":"cave-1","z":8.0,"side":-1,"scale":1},"tracks":[{"title":"Amwa","audioUrl":"/media/music/%D0%9F%D0%BE%D1%81%D0%BE%D0%9B%D0%BE%D1%81%D0%BE%D0%9F%20-%20Amwa.mp3","duration":"2:22","extUrl":"","previewUrl":""}],"createdAt":"2026-12-29T02:15:58Z","updatedAt":"2026-12-29T02:15:58Z"},{"id":"mus-08","title":"Intro","type":"single","world":"posolosop","artist":"ПосоЛосоП","feat":"","isNew":false,"date":"","coverUrl":"/media/music/covers/mus-08.jpg","desc":"","source":"Импорт SwissTransfer 2026-12-22 · ПосоЛосоП - Intro.mp3","platforms":{},"isPublished":true,"sortOrder":2,"placement":{"slotId":"cave-2","z":12.4,"side":1,"scale":1},"tracks":[{"title":"Intro","audioUrl":"/media/music/%D0%9F%D0%BE%D1%81%D0%BE%D0%9B%D0%BE%D1%81%D0%BE%D0%9F%20-%20Intro.mp3","duration":"2:50","extUrl":"","previewUrl":""}],"createdAt":"2026-12-29T02:15:58Z","updatedAt":"2026-12-29T02:15:58Z"},{"id":"mus-09","title":"Авторитет","type":"single","world":"posolosop","artist":"ПосоЛосоП","feat":"","isNew":false,"date":"","coverUrl":"/media/posolosop/covers/apple-1655825609.jpg","desc":"","source":"Импорт SwissTransfer 2026-12-22 · ПосоЛосоП - Авторитет.mp3","platforms":{},"isPublished":true,"sortOrder":3,"placement":{"slotId":"cave-3","z":16.8,"side":-1,"scale":1},"tracks":[{"title":"Авторитет","audioUrl":"/media/music/%D0%9F%D0%BE%D1%81%D0%BE%D0%9B%D0%BE%D1%81%D0%BE%D0%9F%20-%20%D0%90%D0%B2%D1%82%D0%BE%D1%80%D0%B8%D1%82%D0%B5%D1%82.mp3","duration":"2:52","extUrl":"","previewUrl":""}],"createdAt":"2026-12-29T02:15:58Z","updatedAt":"2026-12-29T02:15:58Z"},{"id":"mus-10","title":"Альянс","type":"single","world":"posolosop","artist":"ПосоЛосоП","feat":"","isNew":false,"date":"","coverUrl":"/media/posolosop/covers/apple-1663099119.jpg","desc":"","source":"Импорт SwissTransfer 2026-12-22 · ПосоЛосоП - Альянс.mp3","platforms":{},"isPublished":true,"sortOrder":4,"placement":{"slotId":"cave-4","z":21.2,"side":1,"scale":1},"tracks":[{"title":"Альянс","audioUrl":"/media/music/%D0%9F%D0%BE%D1%81%D0%BE%D0%9B%D0%BE%D1%81%D0%BE%D0%9F%20-%20%D0%90%D0%BB%D1%8C%D1%8F%D0%BD%D1%81.mp3","duration":"1:52","extUrl":"","previewUrl":""}],"createdAt":"2026-12-29T02:15:58Z","updatedAt":"2026-12-29T02:15:58Z"},{"id":"mus-11","title":"Аминь","type":"single","world":"posolosop","artist":"ПосоЛосоП","feat":"","isNew":false,"date":"","coverUrl":"/media/music/covers/mus-11.jpg","desc":"","source":"Импорт SwissTransfer 2026-12-22 · ПосоЛосоП - Аминь.mp3","platforms":{},"isPublished":true,"sortOrder":5,"placement":{"slotId":"cave-5","z":25.6,"side":-1,"scale":1},"tracks":[{"title":"Аминь","audioUrl":"/media/music/%D0%9F%D0%BE%D1%81%D0%BE%D0%9B%D0%BE%D1%81%D0%BE%D0%9F%20-%20%D0%90%D0%BC%D0%B8%D0%BD%D1%8C.mp3","duration":"0:54","extUrl":"","previewUrl":""}],"createdAt":"2026-12-29T02:15:58Z","updatedAt":"2026-12-29T02:15:58Z"},{"id":"mus-12","title":"Ауф","type":"single","world":"posolosop","artist":"ПосоЛосоП","feat":"","isNew":false,"date":"","coverUrl":"/media/posolosop/covers/apple-1651381959.jpg","desc":"","source":"Импорт SwissTransfer 2026-12-22 · ПосоЛосоП - Ауф.mp3","platforms":{},"isPublished":true,"sortOrder":6,"placement":{"slotId":"cave-6","z":30.0,"side":1,"scale":1},"tracks":[{"title":"Ауф","audioUrl":"/media/music/%D0%9F%D0%BE%D1%81%D0%BE%D0%9B%D0%BE%D1%81%D0%BE%D0%9F%20-%20%D0%90%D1%83%D1%84.mp3","duration":"1:18","extUrl":"","previewUrl":""}],"createdAt":"2026-12-29T02:15:58Z","updatedAt":"2026-12-29T02:15:58Z"},{"id":"mus-13","title":"Блаж","type":"single","world":"posolosop","artist":"ПосоЛосоП","feat":"","isNew":false,"date":"","coverUrl":"/media/posolosop/covers/apple-1655814497.jpg","desc":"","source":"Импорт SwissTransfer 2026-12-22 · ПосоЛосоП - Блаж.mp3","platforms":{},"isPublished":true,"sortOrder":7,"placement":{"slotId":"cave-7","z":34.4,"side":-1,"scale":1},"tracks":[{"title":"Блаж","audioUrl":"/media/music/%D0%9F%D0%BE%D1%81%D0%BE%D0%9B%D0%BE%D1%81%D0%BE%D0%9F%20-%20%D0%91%D0%BB%D0%B0%D0%B6.mp3","duration":"1:37","extUrl":"","previewUrl":""}],"createdAt":"2026-12-29T02:15:58Z","updatedAt":"2026-12-29T02:15:58Z"},{"id":"mus-14","title":"Валюм","type":"single","world":"posolosop","artist":"Посолосоп","feat":"","isNew":false,"date":"","coverUrl":"/media/posolosop/covers/apple-1663173954.jpg","desc":"","source":"Импорт SwissTransfer 2026-12-22 · Посолосоп - Валюм.m4a","platforms":{},"isPublished":true,"sortOrder":8,"placement":{"slotId":"cave-8","z":38.8,"side":1,"scale":1},"tracks":[{"title":"Валюм","audioUrl":"/media/music/%D0%9F%D0%BE%D1%81%D0%BE%D0%BB%D0%BE%D1%81%D0%BE%D0%BF%20-%20%D0%92%D0%B0%D0%BB%D1%8E%D0%BC.m4a","duration":"1:07","extUrl":"","previewUrl":""}],"createdAt":"2026-12-29T02:15:58Z","updatedAt":"2026-12-29T02:15:58Z"},{"id":"mus-15","title":"Вещай","type":"single","world":"posolosop","artist":"ПосоЛосоП","feat":"","isNew":false,"date":"","coverUrl":"/media/music/covers/mus-15.jpg","desc":"","source":"Импорт SwissTransfer 2026-12-22 · ПосоЛосоП - Вещай.mp3","platforms":{},"isPublished":true,"sortOrder":9,"placement":{"slotId":"cave-9","z":43.2,"side":-1,"scale":1},"tracks":[{"title":"Вещай","audioUrl":"/media/music/%D0%9F%D0%BE%D1%81%D0%BE%D0%9B%D0%BE%D1%81%D0%BE%D0%9F%20-%20%D0%92%D0%B5%D1%89%D0%B0%D0%B9.mp3","duration":"0:59","extUrl":"","previewUrl":""}],"createdAt":"2026-12-29T02:15:58Z","updatedAt":"2026-12-29T02:15:58Z"},{"id":"mus-16","title":"Вчерашний","type":"single","world":"posolosop","artist":"ПосоЛосоП","feat":"","isNew":false,"date":"","coverUrl":"/media/posolosop/covers/apple-1651389314.jpg","desc":"","source":"Импорт SwissTransfer 2026-12-22 · ПосоЛосоП - Вчерашний.mp3","platforms":{},"isPublished":true,"sortOrder":10,"placement":{"slotId":"cave-10","z":47.6,"side":1,"scale":1},"tracks":[{"title":"Вчерашний","audioUrl":"/media/music/%D0%9F%D0%BE%D1%81%D0%BE%D0%9B%D0%BE%D1%81%D0%BE%D0%9F%20-%20%D0%92%D1%87%D0%B5%D1%80%D0%B0%D1%88%D0%BD%D0%B8%D0%B9.mp3","duration":"1:33","extUrl":"","previewUrl":""}],"createdAt":"2026-12-29T02:15:58Z","updatedAt":"2026-12-29T02:15:58Z"},{"id":"mus-17","title":"Доброе утро","type":"single","world":"posolosop","artist":"ПосоЛосоП","feat":"","isNew":false,"date":"","coverUrl":"/media/posolosop/covers/apple-1651202856.jpg","desc":"","source":"Импорт SwissTransfer 2026-12-22 · ПосоЛосоП - Доброе утро.mp3","platforms":{},"isPublished":true,"sortOrder":11,"placement":{"slotId":"cave-11","z":52.0,"side":-1,"scale":1},"tracks":[{"title":"Доброе утро","audioUrl":"/media/music/%D0%9F%D0%BE%D1%81%D0%BE%D0%9B%D0%BE%D1%81%D0%BE%D0%9F%20-%20%D0%94%D0%BE%D0%B1%D1%80%D0%BE%D0%B5%20%D1%83%D1%82%D1%80%D0%BE.mp3","duration":"3:42","extUrl":"","previewUrl":""}],"createdAt":"2026-12-29T02:15:58Z","updatedAt":"2026-12-29T02:15:58Z"},{"id":"mus-18","title":"Итак","type":"single","world":"posolosop","artist":"ПосоЛосоП","feat":"","isNew":false,"date":"","coverUrl":"/media/posolosop/covers/apple-1651191470.jpg","desc":"","source":"Импорт SwissTransfer 2026-12-22 · ПосоЛосоП - Итак.mp3","platforms":{},"isPublished":true,"sortOrder":12,"placement":{"slotId":"cave-12","z":56.4,"side":1,"scale":1},"tracks":[{"title":"Итак","audioUrl":"/media/music/%D0%9F%D0%BE%D1%81%D0%BE%D0%9B%D0%BE%D1%81%D0%BE%D0%9F%20-%20%D0%98%D1%82%D0%B0%D0%BA.mp3","duration":"1:50","extUrl":"","previewUrl":""}],"createdAt":"2026-12-29T02:15:58Z","updatedAt":"2026-12-29T02:15:58Z"},{"id":"mus-19","title":"Картина мира","type":"single","world":"posolosop","artist":"ПосоЛосоП","feat":"","isNew":false,"date":"","coverUrl":"/media/posolosop/covers/apple-1655820279.jpg","desc":"","source":"Импорт SwissTransfer 2026-12-22 · ПосоЛосоП - Картина мира.mp3","platforms":{},"isPublished":true,"sortOrder":13,"placement":{"slotId":"cave-13","z":60.8,"side":-1,"scale":1},"tracks":[{"title":"Картина мира","audioUrl":"/media/music/%D0%9F%D0%BE%D1%81%D0%BE%D0%9B%D0%BE%D1%81%D0%BE%D0%9F%20-%20%D0%9A%D0%B0%D1%80%D1%82%D0%B8%D0%BD%D0%B0%20%D0%BC%D0%B8%D1%80%D0%B0.mp3","duration":"1:44","extUrl":"","previewUrl":""}],"createdAt":"2026-12-29T02:15:58Z","updatedAt":"2026-12-29T02:15:58Z"},{"id":"mus-20","title":"Колесо","type":"single","world":"posolosop","artist":"ПосоЛосоП","feat":"","isNew":false,"date":"","coverUrl":"/media/music/covers/mus-20.jpg","desc":"","source":"Импорт SwissTransfer 2026-12-22 · ПосоЛосоП - Колесо.mp3","platforms":{},"isPublished":true,"sortOrder":14,"placement":{"slotId":"cave-14","z":65.2,"side":1,"scale":1},"tracks":[{"title":"Колесо","audioUrl":"/media/music/%D0%9F%D0%BE%D1%81%D0%BE%D0%9B%D0%BE%D1%81%D0%BE%D0%9F%20-%20%D0%9A%D0%BE%D0%BB%D0%B5%D1%81%D0%BE.mp3","duration":"2:01","extUrl":"","previewUrl":""}],"createdAt":"2026-12-29T02:15:58Z","updatedAt":"2026-12-29T02:15:58Z"},{"id":"mus-21","title":"Магдалена","type":"single","world":"posolosop","artist":"ПосоЛосоП","feat":"","isNew":false,"date":"","coverUrl":"/media/music/covers/mus-21.jpg","desc":"","source":"Импорт SwissTransfer 2026-12-22 · ПосоЛосоП - Магдалена.mp3","platforms":{},"isPublished":true,"sortOrder":15,"placement":{"slotId":"cave-15","z":69.6,"side":-1,"scale":1},"tracks":[{"title":"Магдалена","audioUrl":"/media/music/%D0%9F%D0%BE%D1%81%D0%BE%D0%9B%D0%BE%D1%81%D0%BE%D0%9F%20-%20%D0%9C%D0%B0%D0%B3%D0%B4%D0%B0%D0%BB%D0%B5%D0%BD%D0%B0.mp3","duration":"1:17","extUrl":"","previewUrl":""}],"createdAt":"2026-12-29T02:15:58Z","updatedAt":"2026-12-29T02:15:58Z"},{"id":"mus-22","title":"Момент","type":"single","world":"posolosop","artist":"Посолосоп","feat":"","isNew":false,"date":"","coverUrl":"/media/posolosop/covers/apple-1663143630.jpg","desc":"","source":"Импорт SwissTransfer 2026-12-22 · Посолосоп - Момент.m4a","platforms":{},"isPublished":true,"sortOrder":16,"placement":{"slotId":"cave-16","z":74.0,"side":1,"scale":1},"tracks":[{"title":"Момент","audioUrl":"/media/music/%D0%9F%D0%BE%D1%81%D0%BE%D0%BB%D0%BE%D1%81%D0%BE%D0%BF%20-%20%D0%9C%D0%BE%D0%BC%D0%B5%D0%BD%D1%82.m4a","duration":"1:15","extUrl":"","previewUrl":""}],"createdAt":"2026-12-29T02:15:58Z","updatedAt":"2026-12-29T02:15:58Z"},{"id":"mus-23","title":"На встречу","type":"single","world":"posolosop","artist":"ПосоЛосоП","feat":"","isNew":false,"date":"","coverUrl":"/media/music/covers/mus-23.jpg","desc":"","source":"Импорт SwissTransfer 2026-12-22 · ПосоЛосоП - На встречу.mp3","platforms":{},"isPublished":true,"sortOrder":17,"placement":null,"tracks":[{"title":"На встречу","audioUrl":"/media/music/%D0%9F%D0%BE%D1%81%D0%BE%D0%9B%D0%BE%D1%81%D0%BE%D0%9F%20-%20%D0%9D%D0%B0%20%D0%B2%D1%81%D1%82%D1%80%D0%B5%D1%87%D1%83.mp3","duration":"1:48","extUrl":"","previewUrl":""}],"createdAt":"2026-12-29T02:15:58Z","updatedAt":"2026-12-29T02:15:58Z"},{"id":"mus-24","title":"На Плаву","type":"single","world":"posolosop","artist":"Посолосоп","feat":"","isNew":false,"date":"","coverUrl":"/media/posolosop/covers/apple-1663284682.jpg","desc":"","source":"Импорт SwissTransfer 2026-12-22 · Посолосоп - На Плаву.m4a","platforms":{},"isPublished":true,"sortOrder":18,"placement":null,"tracks":[{"title":"На Плаву","audioUrl":"/media/music/%D0%9F%D0%BE%D1%81%D0%BE%D0%BB%D0%BE%D1%81%D0%BE%D0%BF%20-%20%D0%9D%D0%B0%20%D0%9F%D0%BB%D0%B0%D0%B2%D1%83.m4a","duration":"1:34","extUrl":"","previewUrl":""}],"createdAt":"2026-12-29T02:15:58Z","updatedAt":"2026-12-29T02:15:58Z"},{"id":"mus-25","title":"Не будет","type":"single","world":"posolosop","artist":"ПосоЛосоП","feat":"","isNew":false,"date":"","coverUrl":"/media/music/covers/mus-25.jpg","desc":"","source":"Импорт SwissTransfer 2026-12-22 · ПосоЛосоП - Не будет.mp3","platforms":{},"isPublished":true,"sortOrder":19,"placement":null,"tracks":[{"title":"Не будет","audioUrl":"/media/music/%D0%9F%D0%BE%D1%81%D0%BE%D0%9B%D0%BE%D1%81%D0%BE%D0%9F%20-%20%D0%9D%D0%B5%20%D0%B1%D1%83%D0%B4%D0%B5%D1%82.mp3","duration":"2:29","extUrl":"","previewUrl":""}],"createdAt":"2026-12-29T02:15:58Z","updatedAt":"2026-12-29T02:15:58Z"},{"id":"mus-26","title":"Не Знаю","type":"single","world":"posolosop","artist":"Посолосоп","feat":"","isNew":false,"date":"","coverUrl":"/media/music/covers/mus-26.jpg","desc":"","source":"Импорт SwissTransfer 2026-12-22 · Посолосоп - Не Знаю.mp3","platforms":{},"isPublished":true,"sortOrder":20,"placement":null,"tracks":[{"title":"Не Знаю","audioUrl":"/media/music/%D0%9F%D0%BE%D1%81%D0%BE%D0%BB%D0%BE%D1%81%D0%BE%D0%BF%20-%20%D0%9D%D0%B5%20%D0%97%D0%BD%D0%B0%D1%8E.mp3","duration":"2:37","extUrl":"","previewUrl":""}],"createdAt":"2026-12-29T02:15:58Z","updatedAt":"2026-12-29T02:15:58Z"},{"id":"mus-27","title":"Один","type":"single","world":"posolosop","artist":"Посолосоп","feat":"","isNew":false,"date":"","coverUrl":"/media/posolosop/covers/apple-1651202343.jpg","desc":"","source":"Импорт SwissTransfer 2026-12-22 · Посолосоп - Один.mp3","platforms":{},"isPublished":true,"sortOrder":21,"placement":null,"tracks":[{"title":"Один","audioUrl":"/media/music/%D0%9F%D0%BE%D1%81%D0%BE%D0%BB%D0%BE%D1%81%D0%BE%D0%BF%20-%20%D0%9E%D0%B4%D0%B8%D0%BD.mp3","duration":"1:58","extUrl":"","previewUrl":""}],"createdAt":"2026-12-29T02:15:58Z","updatedAt":"2026-12-29T02:15:58Z"},{"id":"mus-28","title":"Оущет","type":"single","world":"posolosop","artist":"ПосоЛосоП","feat":"","isNew":false,"date":"","coverUrl":"/media/posolosop/covers/apple-1663285545.jpg","desc":"","source":"Импорт SwissTransfer 2026-12-22 · ПосоЛосоП - Оущет.mp3","platforms":{},"isPublished":true,"sortOrder":22,"placement":null,"tracks":[{"title":"Оущет","audioUrl":"/media/music/%D0%9F%D0%BE%D1%81%D0%BE%D0%9B%D0%BE%D1%81%D0%BE%D0%9F%20-%20%D0%9E%D1%83%D1%89%D0%B5%D1%82.mp3","duration":"1:43","extUrl":"","previewUrl":""}],"createdAt":"2026-12-29T02:15:58Z","updatedAt":"2026-12-29T02:15:58Z"},{"id":"mus-29","title":"Помни","type":"single","world":"posolosop","artist":"ПосоЛосоП","feat":"","isNew":false,"date":"","coverUrl":"/media/posolosop/covers/apple-1651203872.jpg","desc":"","source":"Импорт SwissTransfer 2026-12-22 · ПосоЛосоП - Помни.mp3","platforms":{},"isPublished":true,"sortOrder":23,"placement":null,"tracks":[{"title":"Помни","audioUrl":"/media/music/%D0%9F%D0%BE%D1%81%D0%BE%D0%9B%D0%BE%D1%81%D0%BE%D0%9F%20-%20%D0%9F%D0%BE%D0%BC%D0%BD%D0%B8.mp3","duration":"1:51","extUrl":"","previewUrl":""}],"createdAt":"2026-12-29T02:15:58Z","updatedAt":"2026-12-29T02:15:58Z"},{"id":"mus-30","title":"Понятие","type":"single","world":"posolosop","artist":"ПосоЛосоП","feat":"","isNew":false,"date":"","coverUrl":"/media/posolosop/covers/apple-1663173663.jpg","desc":"","source":"Импорт SwissTransfer 2026-12-22 · ПосоЛосоП - Понятие.mp3","platforms":{},"isPublished":true,"sortOrder":24,"placement":null,"tracks":[{"title":"Понятие","audioUrl":"/media/music/%D0%9F%D0%BE%D1%81%D0%BE%D0%9B%D0%BE%D1%81%D0%BE%D0%9F%20-%20%D0%9F%D0%BE%D0%BD%D1%8F%D1%82%D0%B8%D0%B5.mp3","duration":"1:33","extUrl":"","previewUrl":""}],"createdAt":"2026-12-29T02:15:58Z","updatedAt":"2026-12-29T02:15:58Z"},{"id":"mus-31","title":"Посол","type":"single","world":"posolosop","artist":"ПосоЛосоП","feat":"","isNew":false,"date":"","coverUrl":"/media/music/covers/mus-31.jpg","desc":"","source":"Импорт SwissTransfer 2026-12-22 · ПосоЛосоП - Посол.mp3","platforms":{},"isPublished":true,"sortOrder":25,"placement":null,"tracks":[{"title":"Посол","audioUrl":"/media/music/%D0%9F%D0%BE%D1%81%D0%BE%D0%9B%D0%BE%D1%81%D0%BE%D0%9F%20-%20%D0%9F%D0%BE%D1%81%D0%BE%D0%BB.mp3","duration":"2:13","extUrl":"","previewUrl":""}],"createdAt":"2026-12-29T02:15:58Z","updatedAt":"2026-12-29T02:15:58Z"},{"id":"mus-32","title":"Правда","type":"single","world":"posolosop","artist":"Посолосоп","feat":"","isNew":false,"date":"","coverUrl":"/media/posolosop/covers/apple-1651190054.jpg","desc":"","source":"Импорт SwissTransfer 2026-12-22 · Посолосоп - Правда.m4a","platforms":{},"isPublished":true,"sortOrder":26,"placement":null,"tracks":[{"title":"Правда","audioUrl":"/media/music/%D0%9F%D0%BE%D1%81%D0%BE%D0%BB%D0%BE%D1%81%D0%BE%D0%BF%20-%20%D0%9F%D1%80%D0%B0%D0%B2%D0%B4%D0%B0.m4a","duration":"2:59","extUrl":"","previewUrl":""}],"createdAt":"2026-12-29T02:15:58Z","updatedAt":"2026-12-29T02:15:58Z"},{"id":"mus-33","title":"Приветствие","type":"single","world":"posolosop","artist":"ПосоЛосоП","feat":"","isNew":false,"date":"","coverUrl":"/media/posolosop/covers/apple-1663172532.jpg","desc":"","source":"Импорт SwissTransfer 2026-12-22 · ПосоЛосоП - Приветствие.mp3","platforms":{},"isPublished":true,"sortOrder":27,"placement":null,"tracks":[{"title":"Приветствие","audioUrl":"/media/music/%D0%9F%D0%BE%D1%81%D0%BE%D0%9B%D0%BE%D1%81%D0%BE%D0%9F%20-%20%D0%9F%D1%80%D0%B8%D0%B2%D0%B5%D1%82%D1%81%D1%82%D0%B2%D0%B8%D0%B5.mp3","duration":"1:14","extUrl":"","previewUrl":""}],"createdAt":"2026-12-29T02:15:58Z","updatedAt":"2026-12-29T02:15:58Z"},{"id":"mus-34","title":"Проектор","type":"single","world":"posolosop","artist":"ПосоЛосоП","feat":"","isNew":false,"date":"","coverUrl":"/media/music/covers/mus-34.jpg","desc":"","source":"Импорт SwissTransfer 2026-12-22 · ПосоЛосоП - Проектор.mp3","platforms":{},"isPublished":true,"sortOrder":28,"placement":null,"tracks":[{"title":"Проектор","audioUrl":"/media/music/%D0%9F%D0%BE%D1%81%D0%BE%D0%9B%D0%BE%D1%81%D0%BE%D0%9F%20-%20%D0%9F%D1%80%D0%BE%D0%B5%D0%BA%D1%82%D0%BE%D1%80.mp3","duration":"2:18","extUrl":"","previewUrl":""}],"createdAt":"2026-12-29T02:15:58Z","updatedAt":"2026-12-29T02:15:58Z"},{"id":"mus-35","title":"Свой Мир","type":"single","world":"posolosop","artist":"Посолосоп","feat":"","isNew":false,"date":"","coverUrl":"/media/posolosop/covers/apple-1656008940.jpg","desc":"","source":"Импорт SwissTransfer 2026-12-22 · Посолосоп - Свой Мир.mp3","platforms":{},"isPublished":true,"sortOrder":29,"placement":null,"tracks":[{"title":"Свой Мир","audioUrl":"/media/music/%D0%9F%D0%BE%D1%81%D0%BE%D0%BB%D0%BE%D1%81%D0%BE%D0%BF%20-%20%D0%A1%D0%B2%D0%BE%D0%B9%20%D0%9C%D0%B8%D1%80.mp3","duration":"2:44","extUrl":"","previewUrl":""}],"createdAt":"2026-12-29T02:15:58Z","updatedAt":"2026-12-29T02:15:58Z"},{"id":"mus-36","title":"Связь","type":"single","world":"posolosop","artist":"ПосоЛосоП","feat":"","isNew":false,"date":"","coverUrl":"/media/posolosop/covers/apple-1663710805.jpg","desc":"","source":"Импорт SwissTransfer 2026-12-22 · ПосоЛосоП - Связь.mp3","platforms":{},"isPublished":true,"sortOrder":30,"placement":null,"tracks":[{"title":"Связь","audioUrl":"/media/music/%D0%9F%D0%BE%D1%81%D0%BE%D0%9B%D0%BE%D1%81%D0%BE%D0%9F%20-%20%D0%A1%D0%B2%D1%8F%D0%B7%D1%8C.mp3","duration":"2:54","extUrl":"","previewUrl":""}],"createdAt":"2026-12-29T02:15:58Z","updatedAt":"2026-12-29T02:15:58Z"},{"id":"mus-37","title":"Сильнейший","type":"single","world":"posolosop","artist":"Посолосоп","feat":"","isNew":false,"date":"","coverUrl":"/media/posolosop/covers/apple-1651190410.jpg","desc":"","source":"Импорт SwissTransfer 2026-12-22 · Посолосоп - Сильнейший.mp3","platforms":{},"isPublished":true,"sortOrder":31,"placement":null,"tracks":[{"title":"Сильнейший","audioUrl":"/media/music/%D0%9F%D0%BE%D1%81%D0%BE%D0%BB%D0%BE%D1%81%D0%BE%D0%BF%20-%20%D0%A1%D0%B8%D0%BB%D1%8C%D0%BD%D0%B5%D0%B9%D1%88%D0%B8%D0%B9.mp3","duration":"1:53","extUrl":"","previewUrl":""}],"createdAt":"2026-12-29T02:15:58Z","updatedAt":"2026-12-29T02:15:58Z"},{"id":"mus-38","title":"Солнц","type":"single","world":"posolosop","artist":"Посолосоп","feat":"","isNew":false,"date":"","coverUrl":"/media/music/covers/mus-38.jpg","desc":"","source":"Импорт SwissTransfer 2026-12-22 · Посолосоп - Солнц.mp3","platforms":{},"isPublished":true,"sortOrder":32,"placement":null,"tracks":[{"title":"Солнц","audioUrl":"/media/music/%D0%9F%D0%BE%D1%81%D0%BE%D0%BB%D0%BE%D1%81%D0%BE%D0%BF%20-%20%D0%A1%D0%BE%D0%BB%D0%BD%D1%86.mp3","duration":"2:14","extUrl":"","previewUrl":""}],"createdAt":"2026-12-29T02:15:58Z","updatedAt":"2026-12-29T02:15:58Z"},{"id":"mus-39","title":"Я не злой","type":"single","world":"posolosop","artist":"ПосоЛосоП","feat":"","isNew":false,"date":"","coverUrl":"/media/music/covers/mus-39.jpg","desc":"","source":"Импорт SwissTransfer 2026-12-22 · ПосоЛосоП - Я не злой.mp3","platforms":{},"isPublished":true,"sortOrder":33,"placement":null,"tracks":[{"title":"Я не злой","audioUrl":"/media/music/%D0%9F%D0%BE%D1%81%D0%BE%D0%9B%D0%BE%D1%81%D0%BE%D0%9F%20-%20%D0%AF%20%D0%BD%D0%B5%20%D0%B7%D0%BB%D0%BE%D0%B9.mp3","duration":"3:26","extUrl":"","previewUrl":""}],"createdAt":"2026-12-29T02:15:58Z","updatedAt":"2026-12-29T02:15:58Z"},{"id":"mus-40","title":"Я","type":"single","world":"posolosop","artist":"ПосоЛосоП","feat":"","isNew":false,"date":"","coverUrl":"/media/music/covers/mus-40.jpg","desc":"","source":"Импорт SwissTransfer 2026-12-22 · ПосоЛосоП - Я.mp3","platforms":{},"isPublished":true,"sortOrder":34,"placement":null,"tracks":[{"title":"Я","audioUrl":"/media/music/%D0%9F%D0%BE%D1%81%D0%BE%D0%9B%D0%BE%D1%81%D0%BE%D0%9F%20-%20%D0%AF.mp3","duration":"1:50","extUrl":"","previewUrl":""}],"createdAt":"2026-12-29T02:15:58Z","updatedAt":"2026-12-29T02:15:58Z"},{"id":"mus-41","title":"Ясность","type":"single","world":"posolosop","artist":"Посолосоп","feat":"","isNew":false,"date":"","coverUrl":"/media/posolosop/covers/apple-1663710988.jpg","desc":"","source":"Импорт SwissTransfer 2026-12-22 · Посолосоп - Ясность.m4a","platforms":{},"isPublished":true,"sortOrder":35,"placement":null,"tracks":[{"title":"Ясность","audioUrl":"/media/music/%D0%9F%D0%BE%D1%81%D0%BE%D0%BB%D0%BE%D1%81%D0%BE%D0%BF%20-%20%D0%AF%D1%81%D0%BD%D0%BE%D1%81%D1%82%D1%8C.m4a","duration":"1:53","extUrl":"","previewUrl":""}],"createdAt":"2026-12-29T02:15:58Z","updatedAt":"2026-12-29T02:15:58Z"},{"id":"mus-42","title":"Сигма 2","type":"single","world":"posolosop","artist":"ПосоЛосоП","feat":"","isNew":false,"date":"","coverUrl":"/media/music/covers/mus-42.jpg","desc":"","source":"Импорт SwissTransfer 2026-12-22 · ПосоЛосоП-Сигма 2.mp3","platforms":{},"isPublished":true,"sortOrder":36,"placement":null,"tracks":[{"title":"Сигма 2","audioUrl":"/media/music/%D0%9F%D0%BE%D1%81%D0%BE%D0%9B%D0%BE%D1%81%D0%BE%D0%9F-%D0%A1%D0%B8%D0%B3%D0%BC%D0%B0%202.mp3","duration":"1:39","extUrl":"","previewUrl":""}],"createdAt":"2026-12-29T02:15:58Z","updatedAt":"2026-12-29T02:15:58Z"},{"id":"mus-43","title":"Сигма","type":"single","world":"posolosop","artist":"ПосоЛосоП","feat":"","isNew":false,"date":"","coverUrl":"/media/posolosop/covers/apple-1663103251.jpg","desc":"","source":"Импорт SwissTransfer 2026-12-22 · ПосоЛосоП-Сигма.mp3","platforms":{},"isPublished":true,"sortOrder":37,"placement":null,"tracks":[{"title":"Сигма","audioUrl":"/media/music/%D0%9F%D0%BE%D1%81%D0%BE%D0%9B%D0%BE%D1%81%D0%BE%D0%9F-%D0%A1%D0%B8%D0%B3%D0%BC%D0%B0.mp3","duration":"1:08","extUrl":"","previewUrl":""}],"createdAt":"2026-12-29T02:15:58Z","updatedAt":"2026-12-29T02:15:58Z"},{"id":"mus-44","title":"Прогон","type":"single","world":"posolosop","artist":"Посол","feat":"","isNew":false,"date":"","coverUrl":"/media/music/covers/mus-44.jpg","desc":"","source":"Импорт SwissTransfer 2026-12-22 · Посол-Прогон.mp3","platforms":{},"isPublished":true,"sortOrder":38,"placement":null,"tracks":[{"title":"Прогон","audioUrl":"/media/music/%D0%9F%D0%BE%D1%81%D0%BE%D0%BB-%D0%9F%D1%80%D0%BE%D0%B3%D0%BE%D0%BD.mp3","duration":"2:12","extUrl":"","previewUrl":""}],"createdAt":"2026-12-29T02:15:58Z","updatedAt":"2026-12-29T02:15:58Z"}],"videos":[{"id":"mus-video-01","title":"IMG_7695","kind":"clip","world":"amwaposol","youtubeId":"","fileUrl":"/media/music/IMG_7695.MP4","posterUrl":"","date":"","desc":"Видео из импорта SwissTransfer (IMG_7695.MP4)","createdAt":"2026-12-29T02:15:58Z","updatedAt":"2026-12-29T02:15:58Z"}],"gallery":[{"id":"gal-pos-hero","url":"/media/posolosop/images/hero-red.jpg","caption":"ПОСОЛОСОП — красная сторона. Основная графика проекта","category":"Вселенная","date":"","world":"posolosop"},{"id":"gal-amw-heaven","url":"/media/amwaposol/images/heaven.jpg","caption":"AMWAPOSOL — светлая сторона. Сгенерированная графика сайта","category":"Вселенная","date":"","world":"amwaposol"},{"id":"gal-sc-amw","url":"/media/shared/sc-amwaposol-avatar.jpg","caption":"Аватар профиля SoundCloud wwtwg0liukwn («Посол Данил», SaintP)","category":"Профили","date":"","world":"shared"},{"id":"gal-sc-pos","url":"/media/shared/sc-posolosop-avatar.jpg","caption":"Аватар профиля SoundCloud posolosop («Посол Данил»)","category":"Профили","date":"","world":"shared"}],"news":[{"id":"news-dual-open","tag":"Проект","date":"2026-12-22","world":"shared","title":"Две реальности открыты: ПОСОЛОСОП и AMWAPOSOL","lead":"Один проект — две противоположные вселенные. Выберите мир при входе или переключайтесь в любой момент.","body":"ПОСОЛОСОП — тёмная сторона: мрак, хаос, тяжесть, разрушение, underground.\n\nAMWAPOSOL — божественная сторона: свет, вечность, возвышенность, созидание.\n\nМузыка разделена по мирам строго по атрибуции источников: синглы ПосоЛосоП на Apple Music (2022–2023, лейбл AMWA) — в тёмной стороне; треки с кредитом AMWAPOSOL на официальном SoundCloud — в светлой. Переключение мира не сбрасывает контекст: открытые окна остаются на месте."},{"id":"news-amw-sc","tag":"Релиз","date":"","world":"amwaposol","title":"AMWAPOSOL на SoundCloud: 25 треков одним профилем","lead":"«На встречу», «Один», «Сигма», «Ясность», «Понятие» и другие — официальный профиль wwtwg0liukwn.","body":"На официальном профиле SoundCloud опубликованы 25 треков. Основная часть подписана AMWAPOSOL, первые две позиции — «НАМДАЛИ» и «Борьба» — с кредитом «Посол Данил». Слушать можно во вкладке «Музыка» — там встроен официальный плеер SoundCloud."}]};
  return {
    // Единственный готовый аккаунт — владелец. Стабильный ID: подписанный токен входа
    // остаётся валиден между cold start serverless-инстансов (Vercel).
    users: [
      mkUser('u-owner', 'owner@posolosop.ru', process.env.LV_OWNER_PASS || 'owner2026', 'owner', 'Владелец'),
    ],
    settings: SEED.settings,
    concerts: SEED.concerts || [],
    releases: SEED.releases || [],
    videos: SEED.videos || [],
    gallery: SEED.gallery || [],
    news: SEED.news || [],
    messages: [],       // заявки с форм (контакты/сотрудничество)
    subscribers: [],    // подписки
    ticketRequests: [], // не используется в этом проекте (оставлено для совместимости ядра)
    audit: [],
    musicCatalogVersion: MUSIC_CATALOG_VERSION,
  };
}

/* ---------------- utils ---------------- */
function uid() { return crypto.randomBytes(8).toString('hex'); }
function nowISO() { return new Date().toISOString(); }
function randInt(max) { return crypto.randomInt(max); }
function token() { return crypto.randomBytes(24).toString('hex'); }

for (const d of [DATA_DIR, UPLOAD_DIR]) { try { fs.mkdirSync(d, { recursive: true }); } catch (e) { /* read-only ФС на serverless */ } }

let saveTimer = null;
let state;
if (fs.existsSync(STATE_PATH)) {
  try { state = JSON.parse(fs.readFileSync(STATE_PATH, 'utf8')); }
  catch { state = seedState(); save(); }
} else { state = seedState(); save(); }
// мягкая миграция: дополнить отсутствующие поля сида, не трогая данные
function migrateState() {
  const s = seedState();
  // Миграция музыкального каталога — ДО generic-fill ниже: иначе fill проставит версию из сида,
  // и старая библиотека в живом хранилище (Redis/файл) не заменится новой (44 аудио + 1 видео).
  // Дальше каталогом управляет владелец из кабинета: версия совпадает, миграция не срабатывает
  // повторно и правки владельца не затираются.
  if (state.musicCatalogVersion !== MUSIC_CATALOG_VERSION) {
    state.releases = s.releases;
    state.videos = s.videos;
    state.musicCatalogVersion = MUSIC_CATALOG_VERSION;
  }
  for (const k of Object.keys(s)) if (!(k in state)) state[k] = s[k];
  for (const k of Object.keys(s.settings)) if (!(k in state.settings)) state.settings[k] = s.settings[k];
  if (!Array.isArray(state.users) || !state.users.length) state.users = s.users;
  // только владелец: старые готовые аккаунты больше не нужны
  state.users = state.users.filter(u => !['admin@posolosop.ru', 'manager@posolosop.ru', 'editor@posolosop.ru', 'admin@lovchii.ru', 'manager@lovchii.ru', 'editor@lovchii.ru'].includes(String(u.email || '').toLowerCase()));
}
migrateState();

/* ---------------- постоянное хранение в Redis (Vercel KV / Upstash) ----------------
   Если заданы KV_REST_API_URL+TOKEN (или UPSTASH_*), состояние хранится в Redis:
   релизы/новости/видео/настройки, добавленные в кабинете, видны всем посетителям
   и не теряются между serverless-инстансами. Без переменных — прежний режим (файл /tmp). */
const REDIS_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '';
const REDIS_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '';
const REDIS_KEY = process.env.POSOLOSOP_REDIS_KEY || process.env.LOVCHII_REDIS_KEY || process.env.STATE_REDIS_KEY || 'posolosop:state:v1'; // ключ этого сайта в общей базе
const redisOn = !!(REDIS_URL && REDIS_TOKEN);
let redisLoaded = false;
let redisInitPromise = null;
async function redisCmd(args) {
  const res = await fetch(REDIS_URL, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + REDIS_TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error('redis ' + res.status + ': ' + (j.error || ''));
  return j.result;
}
function ensureRedisLoaded() {
  if (!redisOn) return Promise.resolve(false);
  if (!redisInitPromise) {
    redisInitPromise = (async () => {
      try {
        const raw = await redisCmd(['GET', REDIS_KEY]);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && parsed.settings && Array.isArray(parsed.users)) { state = parsed; migrateState(); }
        }
        redisLoaded = true;
        if (!raw) await redisCmd(['SET', REDIS_KEY, JSON.stringify(state)]);
        return true;
      } catch (e) {
        console.error('redis load failed', e);
        redisInitPromise = null;
        return false;
      }
    })();
  }
  return redisInitPromise;
}

function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      const tmp = STATE_PATH + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(state, null, 2));
      fs.renameSync(tmp, STATE_PATH);
    } catch (e) { /* /tmp недоступен — состояние живёт в памяти (как на Vercel без БД) */ }
    if (redisOn && redisLoaded) {
      redisCmd(['SET', REDIS_KEY, JSON.stringify(state)]).catch(e => console.error('redis save failed', e));
    }
  }, 30);
}
function audit(user, action, details) {
  state.audit.unshift({ id: uid(), user: user ? (user.email + ' (' + user.role + ')') : 'guest', action, details: String(details || '').slice(0, 300), at: nowISO() });
  state.audit = state.audit.slice(0, 500);
}
function publicUser(u) { return u ? { id: u.id, email: u.email, name: u.name, role: u.role } : null; }
function verifyPass(user, pass) {
  if (!user || typeof pass !== 'string') return false;
  const h = crypto.scryptSync(pass, user.salt, 64).toString('hex');
  return crypto.timingSafeEqual(Buffer.from(h), Buffer.from(user.hash));
}

/* ---------------- sessions (cookie + bearer) ---------------- */
/* Подписанный токен (stateless): работает и на serverless (Vercel), где in-memory Map теряется при cold start. */
const AUTH_SECRET = process.env.LV_AUTH_SECRET || process.env.AUTH_SECRET || 'posolosop-change-me-in-production';
function makeToken(userId) {
  const payload = Buffer.from(String(userId)).toString('base64url') + '.' + (Date.now() + 30 * 24 * 3600 * 1000);
  const sig = crypto.createHmac('sha256', AUTH_SECRET).update(payload).digest('hex');
  return payload + '.' + sig;
}
function verifyToken(tok) {
  if (!tok || typeof tok !== 'string') return null;
  const parts = tok.split('.');
  if (parts.length !== 3) return null;
  const payload = parts[0] + '.' + parts[1];
  const exp = crypto.createHmac('sha256', AUTH_SECRET).update(payload).digest('hex');
  const sig = Buffer.from(parts[2]), expBuf = Buffer.from(exp);
  if (sig.length !== expBuf.length || !crypto.timingSafeEqual(sig, expBuf)) return null;
  if (Number(parts[1]) < Date.now()) return null;
  try { return Buffer.from(parts[0], 'base64url').toString('utf8'); } catch (e) { return null; }
}
function getSession(req) {
  let tok = '';
  const cookies = (req.headers.cookie || '').split(';').map(s2 => s2.trim());
  for (const c of cookies) if (c.startsWith('lv_session=')) tok = c.slice('lv_session='.length);
  // Bearer не принимаем: сессия живёт только в HttpOnly-cookie (lv_session), токен в JS не хранится
  const userId = verifyToken(tok);
  if (!userId) return null;
  return state.users.find(u => u.id === userId) || null;
}
function setSession(res, user) {
  const t = makeToken(user.id);
  res.setHeader('Set-Cookie', `lv_session=${t}; Path=/; Max-Age=${30 * 24 * 3600}; HttpOnly; SameSite=Lax`);
  return t;
}
function dropSession(req, res) {
  res.setHeader('Set-Cookie', 'lv_session=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax');
}

/* ---------------- http helpers ---------------- */
function sendJSON(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}
function readBody(req, limit = 2_000_000) {
  if (req._presetBody !== undefined) return Promise.resolve(req._presetBody); // Vercel уже распарсил JSON
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > limit) { reject(new Error('too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({});
      try { resolve(JSON.parse(raw)); } catch { resolve({}); }
    });
    req.on('error', reject);
  });
}
const ipHits = new Map();
function rateLimit(key, max, windowMs) {
  const now = Date.now();
  const arr = (ipHits.get(key) || []).filter(t => now - t < windowMs);
  arr.push(now); ipHits.set(key, arr);
  return arr.length <= max;
}
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function cleanStr(v, max = 5000) { return String(v ?? '').trim().slice(0, max); }
function cleanArr(v) { return Array.isArray(v) ? v : []; }

/* роли: owner > admin > manager/editor (по направлениям) */
const PERMS = {
  owner:   ['concerts', 'content', 'inbox', 'settings', 'users', 'media'],
  admin:   ['concerts', 'content', 'inbox', 'settings', 'media'],
  manager: ['concerts', 'inbox', 'media'],
  editor:  ['content', 'media'],
};
function can(user, perm) { return !!user && (PERMS[user.role] || []).includes(perm); }

/* ---------------- публичные данные ---------------- */
function publicSite() {
  const st = state.settings;
  return {
    settings: {
      artistName: st.artistName, artistLatin: st.artistLatin, tagline: st.tagline,
      heroPhoto: st.heroPhoto || '', aboutText: st.aboutText || '',
      socials: st.socials || {}, platforms: st.platforms || {},
      contacts: st.contacts || {}, merchUrl: st.merchUrl || '', texts: st.texts || {},
      pressLinks: cleanArr(st.pressLinks), ticketOperatorName: st.ticketOperatorName || 'билетного оператора',
    },
    concerts: state.concerts,
    releases: (state.releases || []).filter(r => r.isPublished !== false),
    videos: state.videos,
    gallery: state.gallery,
    news: state.news,
  };
}
function nextConcert() {
  const now = new Date(); now.setHours(0, 0, 0, 0);
  const ups = state.concerts.filter(c => ['soon', 'onsale', 'low'].includes(c.status) && c.dateISO && new Date(c.dateISO) >= now)
    .sort((a, b) => new Date(a.dateISO) - new Date(b.dateISO));
  return ups[0] || null;
}

/* ---------------- валидация/санитизация входных сущностей ---------------- */
function sanitizeConcert(c, prev = {}) {
  const statuses = ['soon', 'onsale', 'low', 'soldout', 'done', 'postponed', 'cancelled'];
  return {
    id: prev.id || uid(),
    city: cleanStr(c.city, 120), dateISO: cleanStr(c.dateISO, 40), time: cleanStr(c.time, 40),
    venue: cleanStr(c.venue, 200), address: cleanStr(c.address, 300),
    posterUrl: cleanStr(c.posterUrl, 600), desc: cleanStr(c.desc, 5000),
    ageLimit: cleanStr(c.ageLimit, 20), rules: cleanStr(c.rules, 3000),
    mapUrl: cleanStr(c.mapUrl, 600), ticketUrl: cleanStr(c.ticketUrl, 600),
    feePercent: Number(c.feePercent) || 0,
    status: statuses.includes(c.status) ? c.status : (prev.status || 'soon'),
    categories: cleanArr(c.categories).map((x, i) => ({
      id: x.id || uid() + i, name: cleanStr(x.name, 120),
      price: Number(x.price) || 0, desc: cleanStr(x.desc, 300),
    })).filter(x => x.name),
    createdAt: prev.createdAt || nowISO(), updatedAt: nowISO(),
  };
}
function sanitizePlacement(pl, prev) {
  const src = (pl && typeof pl === 'object') ? pl : prev;
  if (!src || !src.slotId) return null;
  const num = (v, dv, lo, hi) => { const nn = Number(v); return Number.isFinite(nn) ? Math.max(lo, Math.min(hi, nn)) : dv; };
  return {
    slotId: cleanStr(src.slotId, 40),
    z: num(src.z, 0, -20, 240),
    side: (src.side === 1 || src.side === '1') ? 1 : -1,
    scale: num(src.scale, 1, 0.3, 3),
  };
}
function sanitizeRelease(r, prev = {}) {
  return {
    id: prev.id || uid(), title: cleanStr(r.title, 300), type: cleanStr(r.type, 40) || 'single',
    artist: cleanStr(r.artist, 200) || prev.artist || '',
    isPublished: r.isPublished === undefined ? (prev.isPublished !== undefined ? !!prev.isPublished : true) : !!r.isPublished,
    sortOrder: Number.isFinite(Number(r.sortOrder)) ? Math.max(0, Math.min(9999, Math.round(Number(r.sortOrder)))) : (prev.sortOrder || 0),
    placement: sanitizePlacement(r.placement, prev.placement),
    world: cleanStr(r.world, 30) || prev.world || '', source: cleanStr(r.source, 300) || prev.source || '',
    isNew: !!r.isNew, date: cleanStr(r.date, 40), feat: cleanStr(r.feat, 120),
    coverUrl: cleanStr(r.coverUrl, 600), desc: cleanStr(r.desc, 5000),
    platforms: (r.platforms && typeof r.platforms === 'object') ? r.platforms : {},
    tracks: cleanArr(r.tracks).map(t => ({
      title: cleanStr(t.title, 300), audioUrl: cleanStr(t.audioUrl, 600), duration: cleanStr(t.duration, 40),
      extUrl: cleanStr(t.extUrl, 600), previewUrl: cleanStr(t.previewUrl, 900),
    })).filter(t => t.title || t.audioUrl || t.extUrl || t.previewUrl),
    createdAt: prev.createdAt || nowISO(), updatedAt: nowISO(),
  };
}
function sanitizeNews(n, prev = {}) {
  return {
    id: prev.id || uid(), tag: cleanStr(n.tag, 80), date: cleanStr(n.date, 40), world: cleanStr(n.world, 30) || prev.world || '',
    title: cleanStr(n.title, 300), lead: cleanStr(n.lead, 600),
    body: cleanStr(n.body, 20000), imageUrl: cleanStr(n.imageUrl, 600),
    createdAt: prev.createdAt || nowISO(), updatedAt: nowISO(),
  };
}
function sanitizeVideo(v, prev = {}) {
  return {
    id: prev.id || uid(), world: cleanStr(v.world, 30) || prev.world || '', title: cleanStr(v.title, 300), kind: cleanStr(v.kind, 60) || 'clip',
    youtubeId: cleanStr(v.youtubeId, 120), fileUrl: cleanStr(v.fileUrl, 600),
    posterUrl: cleanStr(v.posterUrl, 600), date: cleanStr(v.date, 40), desc: cleanStr(v.desc, 2000),
    createdAt: prev.createdAt || nowISO(), updatedAt: nowISO(),
  };
}
function sanitizeGalleryItem(g, prev = {}) {
  return {
    id: prev.id || uid(), world: cleanStr(g.world, 30) || prev.world || '', url: cleanStr(g.url, 800), caption: cleanStr(g.caption, 500),
    category: cleanStr(g.category, 80) || 'Жизнь', date: cleanStr(g.date, 40),
    createdAt: prev.createdAt || nowISO(),
  };
}

/* ---------------- API ---------------- */
async function api(req, res, url) {
  const method = req.method;
  const p = url.pathname;

  // --- публичные формы (POST, нужен заголовок приложения) ---
  if (method === 'POST' && ['/api/subscribe', '/api/messages', '/api/ticket-requests'].includes(p)) {
    if (req.headers['x-lv-app'] !== '1') return sendJSON(res, 403, { error: 'forbidden' });
    const body = await readBody(req, 200_000);
    if (body.website) return sendJSON(res, 200, { ok: true }); // honeypot
    if (p === '/api/subscribe') {
      const contact = cleanStr(body.contact, 200);
      if (!contact || contact.length < 3) return sendJSON(res, 400, { error: 'Укажите телефон или e-mail.' });
      if (state.subscribers.some(s => s.contact.toLowerCase() === contact.toLowerCase()))
        return sendJSON(res, 200, { ok: true, already: true, message: 'Вы уже подписаны — новые даты не пропустите.' });
      state.subscribers.unshift({ id: uid(), contact, city: cleanStr(body.city, 120), kind: cleanStr(body.kind, 60) || 'concerts', createdAt: nowISO() });
      save(); return sendJSON(res, 201, { ok: true, message: 'Подписка оформлена. Как только появятся новые даты — сообщим.' });
    }
    if (p === '/api/messages') {
      const name = cleanStr(body.name, 150), contact = cleanStr(body.contact, 250);
      if (!name || !contact) return sendJSON(res, 400, { error: 'Заполните имя и контакт для связи.' });
      if (body.consent !== true) return sendJSON(res, 400, { error: 'Нужно согласие на обработку данных.' });
      state.messages.unshift({
        id: uid(), type: cleanStr(body.type, 80) || 'general', name, company: cleanStr(body.company, 200),
        city: cleanStr(body.city, 120), date: cleanStr(body.date, 80), format: cleanStr(body.format, 120),
        contact, text: cleanStr(body.text, 5000), fileNote: cleanStr(body.fileNote, 300),
        status: 'new', createdAt: nowISO(),
      });
      save(); return sendJSON(res, 201, { ok: true, message: 'Заявка отправлена. Мы ответим на указанный контакт.' });
    }
    // ticket-requests
    const concert = state.concerts.find(c => c.id === body.concertId);
    if (!concert) return sendJSON(res, 404, { error: 'Мероприятие не найдено.' });
    const cat = (concert.categories || []).find(x => x.id === body.categoryId) || (concert.categories || [])[0];
    const qty = Math.min(10, Math.max(1, Number(body.qty) || 1));
    const name = cleanStr(body.name, 150), contact = cleanStr(body.contact, 250);
    if (!name || !contact) return sendJSON(res, 400, { error: 'Заполните имя и контакт.' });
    if (body.consent !== true) return sendJSON(res, 400, { error: 'Нужно согласие на обработку данных.' });
    const price = cat ? Number(cat.price) || 0 : 0;
    const fee = concert.feePercent ? Math.round(price * qty * concert.feePercent / 100 * 100) / 100 : 0;
    const rec = {
      id: uid(), concertId: concert.id, city: concert.city, dateISO: concert.dateISO,
      categoryId: cat ? cat.id : '', categoryName: cat ? cat.name : '', qty, price,
      fee, total: Math.round((price * qty + fee) * 100) / 100,
      name, contact, status: 'new', createdAt: nowISO(),
    };
    state.ticketRequests.unshift(rec);
    save();
    return sendJSON(res, 201, { ok: true, message: 'Заявка создана. Завершите покупку у билетного оператора — кнопка ниже.', request: rec, operatorUrl: concert.ticketUrl || '' });
  }

  const upMatch = p.match(/^\/api\/uploads\/([\w.\-]+)$/);
  if (method === 'GET' && upMatch) {
    const fp = path.join(UPLOAD_DIR, path.basename(upMatch[1]));
    fs.stat(fp, (err, st) => {
      if (err || !st.isFile()) { res.writeHead(404); return res.end('not found'); }
      const ext = path.extname(fp).toLowerCase();
      const type = MIME[ext] || 'application/octet-stream';
      res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'public, max-age=86400' });
      fs.createReadStream(fp).pipe(res);
    });
    return;
  }

  if (method === 'GET' && p === '/api/site') {
    return sendJSON(res, 200, { ...publicSite(), nextConcert: nextConcert() });
  }

  // --- auth ---
  if (method === 'POST' && p === '/api/auth/login') {
    if (req.headers['x-lv-app'] !== '1') return sendJSON(res, 403, { error: 'forbidden' });
    if (!rateLimit('login:' + (req.socket.remoteAddress || ''), 8, 5 * 60 * 1000))
      return sendJSON(res, 429, { error: 'Слишком много попыток. Попробуйте через несколько минут.' });
    const body = await readBody(req, 50_000);
    const user = state.users.find(u => u.email.toLowerCase() === cleanStr(body.email, 200).toLowerCase());
    if (!user || !verifyPass(user, body.password)) return sendJSON(res, 401, { error: 'Неверный логин или пароль.' });
    setSession(res, user);
    audit(user, 'login', '');
    return sendJSON(res, 200, { ok: true, user: publicUser(user) });
  }
  if (method === 'POST' && p === '/api/auth/logout') {
    dropSession(req, res);
    return sendJSON(res, 200, { ok: true });
  }
  if (method === 'GET' && p === '/api/auth/me') {
    const u = getSession(req);
    return sendJSON(res, 200, { user: publicUser(u) });
  }

  // --- admin ---
  if (p.startsWith('/api/admin/')) {
    // колбэк о завершении загрузки от Vercel Blob приходит без нашей сессии —
    // подлинность проверяет handleUpload по подписи x-vercel-signature
    const isBlobCallback = p === '/api/admin/blob-token' && !!req.headers['x-vercel-signature'];
    const user = isBlobCallback ? null : getSession(req);
    if (!user && !isBlobCallback) return sendJSON(res, 401, { error: 'Требуется вход.' });
    if (method === 'POST' || method === 'PATCH' || method === 'PUT' || method === 'DELETE') {
      // blob-token запрашивает SDK из браузера без нашего заголовка — там авторизация по cookie-сессии выше
      if (req.headers['x-lv-app'] !== '1' && p !== '/api/admin/blob-token') return sendJSON(res, 403, { error: 'forbidden' });
    }
    const sub = p.slice('/api/admin/'.length);

    // прямая загрузка файлов из браузера в Vercel Blob (обход лимита ~4,5 МБ у serverless)
    if (method === 'GET' && sub === 'blob-status') {
      return sendJSON(res, 200, { enabled: !!process.env.BLOB_READ_WRITE_TOKEN });
    }
    if (method === 'POST' && sub === 'blob-token') {
      const body = await readBody(req, 200_000);
      // токен выдаём только авторизованным; колбэк upload-completed проверяем по подписи внутри handleUpload
      if (body.type === 'blob.generate-client-token' && !can(user, 'media')) return sendJSON(res, 403, { error: 'Нет доступа.' });
      if (!process.env.BLOB_READ_WRITE_TOKEN) return sendJSON(res, 501, { error: 'Blob не подключён: создайте Blob store в Vercel (Storage → Blob) и подключите к проекту.' });
      let handleUpload;
      try { ({ handleUpload } = require('@vercel/blob/client')); }
      catch (e) { return sendJSON(res, 501, { error: 'Пакет @vercel/blob не установлен (нужен npm install).' }); }
      try {
        const result = await handleUpload({
          body,
          request: new Request('http://localhost/api/admin/blob-token', { method: 'POST', headers: { 'content-type': 'application/json', 'x-vercel-signature': req.headers['x-vercel-signature'] || '' }, body: JSON.stringify(body || {}) }),
          onBeforeGenerateToken: async pathname => {
            if (!can(user, 'media')) throw new Error('Нет доступа.');
            if (!String(pathname).startsWith('uploads/')) throw new Error('Недопустимый путь файла.');
            return {
              allowedContentTypes: ['image/png', 'image/jpeg', 'image/webp', 'image/avif', 'audio/mpeg', 'audio/mp4', 'audio/x-m4a', 'audio/wav', 'audio/x-wav', 'audio/ogg', 'audio/flac', 'audio/x-flac', 'audio/webm', 'video/mp4', 'video/webm'],
              maximumSizeInBytes: 500 * 1024 * 1024,
              tokenPayload: JSON.stringify({ userId: user.id }),
            };
          },
          onUploadCompleted: async () => { /* файл уже в Blob, ссылка приходит клиенту сразу */ },
        });
        if (result && typeof result.text === 'function' && typeof result.status === 'number') {
          const t = await result.text();
          res.writeHead(result.status, { 'Content-Type': 'application/json' });
          return res.end(t);
        }
        return sendJSON(res, 200, result);
      } catch (e) {
        console.error('blob-token', e);
        return sendJSON(res, 403, { error: (e && e.message) || 'Не удалось подготовить загрузку.' });
      }
    }

    if (method === 'GET' && sub === 'dashboard') {
      return sendJSON(res, 200, {
        counts: {
          concerts: state.concerts.length, releases: state.releases.length, news: state.news.length,
          videos: state.videos.length, gallery: state.gallery.length,
          messagesNew: state.messages.filter(m => m.status === 'new').length,
          subs: state.subscribers.length, ticketNew: state.ticketRequests.filter(x => x.status === 'new').length,
        },
        user: publicUser(user),
      });
    }

    if (method === 'GET' && sub === 'inbox') {
      if (!can(user, 'inbox')) return sendJSON(res, 403, { error: 'Нет доступа.' });
      return sendJSON(res, 200, { messages: state.messages, subscribers: state.subscribers, ticketRequests: state.ticketRequests });
    }
    if (method === 'PATCH' && /^inbox\/(messages|tickets)\/([\w]+)$/.test(sub)) {
      if (!can(user, 'inbox')) return sendJSON(res, 403, { error: 'Нет доступа.' });
      const [, kind, id] = sub.match(/^inbox\/(messages|tickets)\/([\w]+)$/);
      const body = await readBody(req, 50_000);
      const list = kind === 'messages' ? state.messages : state.ticketRequests;
      const rec = list.find(x => x.id === id);
      if (!rec) return sendJSON(res, 404, { error: 'Не найдено.' });
      if (['new', 'inwork', 'done', 'cancelled'].includes(body.status)) rec.status = body.status;
      audit(user, 'inbox.status', kind + '/' + id + ' -> ' + rec.status);
      save(); return sendJSON(res, 200, { ok: true, rec });
    }

    if (method === 'GET' && sub === 'settings') {
      if (!can(user, 'settings')) return sendJSON(res, 403, { error: 'Нет доступа.' });
      return sendJSON(res, 200, { settings: state.settings });
    }
    if (method === 'PUT' && sub === 'settings') {
      if (!can(user, 'settings')) return sendJSON(res, 403, { error: 'Нет доступа.' });
      const body = await readBody(req, 200_000);
      const s = body.settings || {};
      const cur = state.settings;
      cur.artistName = cleanStr(s.artistName, 120) || cur.artistName;
      cur.artistLatin = cleanStr(s.artistLatin, 120) || cur.artistLatin;
      const has = k => Object.prototype.hasOwnProperty.call(s, k);
      if (has('tagline')) cur.tagline = cleanStr(s.tagline, 300);
      if (has('heroPhoto')) cur.heroPhoto = cleanStr(s.heroPhoto, 600);
      if (has('aboutText')) cur.aboutText = cleanStr(s.aboutText, 20000);
      if (s.socials && typeof s.socials === 'object') cur.socials = { instagram: cleanStr(s.socials.instagram ?? cur.socials.instagram, 400), vk: cleanStr(s.socials.vk ?? cur.socials.vk, 400), telegram: cleanStr(s.socials.telegram ?? cur.socials.telegram, 400), youtube: cleanStr(s.socials.youtube ?? cur.socials.youtube, 400), tiktok: cleanStr(s.socials.tiktok ?? cur.socials.tiktok, 400) };
      if (s.platforms && typeof s.platforms === 'object') cur.platforms = { yandex: cleanStr(s.platforms.yandex ?? cur.platforms.yandex, 400), vkMusic: cleanStr(s.platforms.vkMusic ?? cur.platforms.vkMusic, 400), apple: cleanStr(s.platforms.apple ?? cur.platforms.apple, 400), spotify: cleanStr(s.platforms.spotify ?? cur.platforms.spotify, 400), youtubeMusic: cleanStr(s.platforms.youtubeMusic ?? cur.platforms.youtubeMusic, 400) };
      if (s.contacts && typeof s.contacts === 'object') cur.contacts = { bookingEmail: cleanStr(s.contacts.bookingEmail ?? cur.contacts.bookingEmail, 250), bookingPhone: cleanStr(s.contacts.bookingPhone ?? cur.contacts.bookingPhone, 250), pressEmail: cleanStr(s.contacts.pressEmail ?? cur.contacts.pressEmail, 250), supportEmail: cleanStr(s.contacts.supportEmail ?? cur.contacts.supportEmail, 250), supportPhone: cleanStr(s.contacts.supportPhone ?? cur.contacts.supportPhone, 250) };
      if (has('merchUrl')) cur.merchUrl = cleanStr(s.merchUrl, 600);
      if (s.texts && typeof s.texts === 'object') {
        const tx = s.texts, ct = cur.texts || {};
        cur.texts = {
          socialsNote: cleanStr(tx.socialsNote ?? ct.socialsNote ?? '', 2000), pressLead: cleanStr(tx.pressLead ?? ct.pressLead ?? '', 3000),
          subscribeLead: cleanStr(tx.subscribeLead ?? ct.subscribeLead ?? '', 2000), helpLead: cleanStr(tx.helpLead ?? ct.helpLead ?? '', 3000),
          merchText: cleanStr(tx.merchText ?? ct.merchText ?? '', 2000), faq: cleanStr(tx.faq ?? ct.faq ?? '', 20000),
          posText: cleanStr(tx.posText ?? ct.posText ?? '', 8000), amwText: cleanStr(tx.amwText ?? ct.amwText ?? '', 8000),
          contactNote: cleanStr(tx.contactNote ?? ct.contactNote ?? '', 3000),
        };
      }
      cur.ticketOperatorName = cleanStr(s.ticketOperatorName, 200) || cur.ticketOperatorName || 'билетного оператора';
      if (Array.isArray(s.pressLinks)) cur.pressLinks = s.pressLinks.map(x => ({ title: cleanStr(x.title, 200), url: cleanStr(x.url, 600) })).filter(x => x.url);
      audit(user, 'settings.update', '');
      save(); return sendJSON(res, 200, { ok: true, settings: cur });
    }

    // загрузка медиа (base64 JSON): картинки / аудио / видео — проверка magic bytes
    if (method === 'POST' && sub === 'upload') {
      if (!can(user, 'media')) return sendJSON(res, 403, { error: 'Нет доступа.' });
      const body = await readBody(req, 95_000_000);
      const m = /^data:([\w.+-]+\/[\w.+-]+);base64,(.+)$/.exec(body.data || '');
      if (!m) return sendJSON(res, 400, { error: 'Нужен файл (картинка, аудио или видео).' });
      const mime = m[1].toLowerCase();
      const buf = Buffer.from(m[2], 'base64');
      if (!buf.length) return sendJSON(res, 400, { error: 'Пустой файл.' });
      const hex = n => buf.subarray(0, n).toString('hex');
      const tag = (o, n) => buf.subarray(o, o + n).toString('latin1');
      let ext = null;
      if (mime === 'image/png' && hex(4) === '89504e47') ext = 'png';
      else if (mime === 'image/jpeg' && hex(2) === 'ffd8') ext = 'jpg';
      else if (mime === 'image/webp' && tag(0, 4) === 'RIFF' && tag(8, 4) === 'WEBP') ext = 'webp';
      else if (mime === 'audio/mpeg' && (tag(0, 3) === 'ID3' || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0))) ext = 'mp3';
      else if ((mime === 'audio/wav' || mime === 'audio/wave' || mime === 'audio/x-wav') && tag(0, 4) === 'RIFF' && tag(8, 4) === 'WAVE') ext = 'wav';
      else if (mime === 'audio/ogg' && tag(0, 4) === 'OggS') ext = 'ogg';
      else if ((mime === 'audio/mp4' || mime === 'audio/x-m4a' || mime === 'audio/m4a') && tag(4, 4) === 'ftyp') ext = 'm4a';
      else if (mime === 'video/mp4' && tag(4, 4) === 'ftyp') ext = 'mp4';
      else if ((mime === 'video/webm' || mime === 'audio/webm') && hex(4) === '1a45dfa3') ext = 'webm';
      else if ((mime === 'audio/flac' || mime === 'audio/x-flac') && tag(0, 4) === 'fLaC') ext = 'flac';
      else if (mime === 'image/avif' && tag(4, 4) === 'ftyp' && (tag(8, 4) === 'avif' || tag(8, 4) === 'avis')) ext = 'avif';
      if (!ext) return sendJSON(res, 400, { error: 'Файл не похож на картинку, аудио или видео.' });
      const name = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 20) + '.' + ext;
      try { fs.writeFileSync(path.join(UPLOAD_DIR, name), buf); }
      catch (e) { return sendJSON(res, 500, { error: 'Не удалось сохранить файл.' }); }
      audit(user, 'upload', name);
      return sendJSON(res, 201, { ok: true, url: '/assets/uploads/' + name, ext });
    }

    // пользователи (только owner)
    if (sub === 'users' && method === 'GET') {
      if (!can(user, 'users')) return sendJSON(res, 403, { error: 'Нет доступа.' });
      return sendJSON(res, 200, { users: state.users.map(publicUser) });
    }
    if (sub === 'users' && method === 'POST') {
      if (!can(user, 'users')) return sendJSON(res, 403, { error: 'Нет доступа.' });
      const body = await readBody(req, 50_000);
      const email = cleanStr(body.email, 200).toLowerCase(), pass = cleanStr(body.password, 200);
      const role = ['owner', 'admin', 'manager', 'editor'].includes(body.role) ? body.role : 'editor';
      if (!email.includes('@') || pass.length < 6) return sendJSON(res, 400, { error: 'E-mail и пароль (от 6 символов).' });
      if (state.users.some(u => u.email.toLowerCase() === email)) return sendJSON(res, 409, { error: 'Такой пользователь уже есть.' });
      const salt = crypto.randomBytes(16).toString('hex');
      const nu = { id: uid(), email, name: cleanStr(body.name, 150) || email, role, salt, hash: crypto.scryptSync(pass, salt, 64).toString('hex'), createdAt: nowISO() };
      state.users.push(nu); audit(user, 'user.create', email + ' ' + role); save();
      return sendJSON(res, 201, { ok: true, user: publicUser(nu) });
    }
    const um = sub.match(/^users\/([\w]+)$/);
    if (um && method === 'DELETE') {
      if (!can(user, 'users')) return sendJSON(res, 403, { error: 'Нет доступа.' });
      const target = state.users.find(u => u.id === um[1]);
      if (!target) return sendJSON(res, 404, { error: 'Не найдено.' });
      if (target.id === user.id) return sendJSON(res, 400, { error: 'Нельзя удалить себя.' });
      if (target.role === 'owner' && state.users.filter(u => u.role === 'owner').length <= 1)
        return sendJSON(res, 400, { error: 'Должен остаться хотя бы один владелец.' });
      state.users = state.users.filter(u => u.id !== target.id);
      audit(user, 'user.delete', target.email); save();
      return sendJSON(res, 200, { ok: true });
    }

    // CRUD сущностей
    const ENT = {
      concerts: { perm: 'concerts', san: sanitizeConcert },
      releases: { perm: 'content', san: sanitizeRelease },
      news: { perm: 'content', san: sanitizeNews },
      videos: { perm: 'content', san: sanitizeVideo },
      gallery: { perm: 'content', san: sanitizeGalleryItem },
    };
    const entMatch = sub.match(/^(concerts|releases|news|videos|gallery)(?:\/([\w]+))?$/);
    if (entMatch) {
      const [, kind, id] = entMatch;
      const cfg = ENT[kind];
      if (!can(user, cfg.perm)) return sendJSON(res, 403, { error: 'Нет доступа.' });
      const list = state[kind];
      if (method === 'GET' && !id) return sendJSON(res, 200, { items: list });
      if (method === 'POST' && !id) {
        const body = await readBody(req, 500_000);
        const item = cfg.san(body.item || body);
        list.unshift(item); audit(user, kind + '.create', item.title || item.city || item.caption || item.id);
        save(); return sendJSON(res, 201, { ok: true, item });
      }
      const idx = list.findIndex(x => x.id === id);
      if (idx < 0) return sendJSON(res, 404, { error: 'Не найдено.' });
      if (method === 'PATCH') {
        const body = await readBody(req, 500_000);
        list[idx] = cfg.san(body.item || body, list[idx]);
        audit(user, kind + '.update', id); save();
        return sendJSON(res, 200, { ok: true, item: list[idx] });
      }
      if (method === 'DELETE') {
        list.splice(idx, 1); audit(user, kind + '.delete', id); save();
        return sendJSON(res, 200, { ok: true });
      }
    }
    return sendJSON(res, 404, { error: 'admin route not found' });
  }

  return sendJSON(res, 404, { error: 'not found' });
}

/* ---------------- статика (с Range для аудио) ---------------- */
const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
  '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.m4a': 'audio/mp4',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.mp4': 'video/mp4', '.webm': 'video/webm',
};
function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel === '/') rel = '/index.html';
  const filePath = path.normalize(path.join(ROOT, rel));
  if (!filePath.startsWith(ROOT) || rel.startsWith('/data') || rel === '/server.js') {
    res.writeHead(404); return res.end('not found');
  }
  fs.stat(filePath, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('not found'); }
    const ext = path.extname(filePath).toLowerCase();
    const type = MIME[ext] || 'application/octet-stream';
    const range = req.headers.range;
    if (range && (ext === '.m4a' || ext === '.mp3' || ext === '.wav' || ext === '.ogg' || ext === '.mp4')) {
      const m = /bytes=(\d*)-(\d*)/.exec(range);
      if (m) {
        const start = m[1] ? parseInt(m[1], 10) : 0;
        const end = m[2] ? Math.min(parseInt(m[2], 10), st.size - 1) : st.size - 1;
        res.writeHead(206, {
          'Content-Type': type, 'Content-Range': `bytes ${start}-${end}/${st.size}`,
          'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1,
        });
        fs.createReadStream(filePath, { start, end }).pipe(res);
        return;
      }
    }
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': st.size, 'Cache-Control': (ext === '.html' || ext === '.js' || ext === '.css') ? 'no-cache' : 'public, max-age=86400' });
    fs.createReadStream(filePath).pipe(res);
  });
}

/* ---------------- server / serverless handler ---------------- */
async function handleRequest(req, res) {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname.startsWith('/api/')) { await ensureRedisLoaded(); await api(req, res, url); }
    else serveStatic(req, res, url.pathname);
  } catch (e) {
    console.error(e);
    if (!res.headersSent) sendJSON(res, 500, { error: 'server error' });
  }
}
const server = http.createServer(handleRequest);
if (require.main === module) {
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`POSOLOSOP: http://localhost:${PORT}  (owner owner@posolosop.ru / ${process.env.LV_OWNER_PASS || 'owner2026'})`);
  });
}
module.exports = handleRequest;
module.exports.handleRequest = handleRequest;
module.exports.server = server;
