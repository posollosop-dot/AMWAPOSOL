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
function seedState() {
  const mkUser = (id, email, pass, role, name) => {
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = crypto.scryptSync(pass, salt, 64).toString('hex');
    return { id, email, name, role, salt, hash, createdAt: nowISO() };
  };
  const SEED = {"settings": {"artistName": "ПОСОЛОСОП × AMWAPOSOL", "artistLatin": "POSOLOSOP × AMWAPOSOL", "tagline": "Две стороны одной музыкальной вселенной", "heroPhoto": "/media/posolosop/images/hero-red.jpg", "aboutText": "ПОСОЛОСОП × AMWAPOSOL — один проект, две реальности. Тёмная сторона — мрак, хаос и underground. Светлая — божество, свет и вечность. Выберите мир у входа или переключайтесь в любой момент — контекст не потеряется.", "socials": {"instagram": "https://www.instagram.com/amwaposol/", "vk": "https://vk.ru/notselff", "telegram": "https://t.me/amwaposol", "youtube": "", "tiktok": ""}, "platforms": {"yandex": "https://music.yandex.ru/artist/5969994", "vkMusic": "", "apple": "https://music.apple.com/ru/artist/1650481433", "spotify": "", "youtubeMusic": ""}, "contacts": {"bookingEmail": "posollosop@gmail.com", "bookingPhone": "", "pressEmail": "", "supportEmail": "", "supportPhone": ""}, "merchUrl": "", "texts": {"socialsNote": "", "pressLead": "", "subscribeLead": "", "helpLead": "", "merchText": "", "faq": "", "posText": "МРАК · ХАОС · ТЯЖЕСТЬ · РАЗРУШЕНИЕ · UNDERGROUND\n\nТёмная сторона вселенной: кроваво-красный свет, чёрная глянцевая органика, разорванная типографика и плотный дым. Это мир, в который входят — во тьму.", "amwText": "БОЖЕСТВО · СВЕТ · ВЕЧНОСТЬ · ВОЗВЫШЕННОСТЬ · СОЗИДАНИЕ\n\nСветлая сторона: монументальная архитектура, золотые и платиновые поверхности, лучи и бесконечное пространство. Это мир, в который входят — в свет.", "contactNote": ""}, "pressLinks": [], "ticketOperatorName": "билетного оператора"}, "concerts": [], "releases": [{"id": "pos-1663285545", "title": "Оущет - Single", "type": "single", "isNew": false, "date": "2023-01-20", "feat": "", "world": "posolosop", "coverUrl": "/media/posolosop/covers/apple-1663285545.jpg", "desc": "Сингл ПосоЛосоП · Apple Music · лейбл AMWA.", "source": "Apple Music (iTunes API, artist 1650481433)", "platforms": {"apple": "https://music.apple.com/ru/album/1663285545"}, "tracks": [{"title": "Оущет", "audioUrl": "", "duration": "", "extUrl": "https://music.apple.com/ru/album/1663285545", "previewUrl": "https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview123/v4/69/aa/68/69aa6889-fd60-6378-2bb7-c811ca9d52ae/mzaf_8626193020982757123.plus.aac.p.m4a"}]}, {"id": "pos-1663710805", "title": "Связь - Single", "type": "single", "isNew": false, "date": "2023-01-20", "feat": "", "world": "posolosop", "coverUrl": "/media/posolosop/covers/apple-1663710805.jpg", "desc": "Сингл ПосоЛосоП · Apple Music · лейбл AMWA.", "source": "Apple Music (iTunes API, artist 1650481433)", "platforms": {"apple": "https://music.apple.com/ru/album/1663710805"}, "tracks": [{"title": "Связь", "audioUrl": "", "duration": "", "extUrl": "https://music.apple.com/ru/album/1663710805", "previewUrl": "https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview113/v4/29/a5/23/29a523a6-6b25-4d6f-e51f-87f32ecff003/mzaf_3778695220108296447.plus.aac.p.m4a"}]}, {"id": "pos-1663711105", "title": "Пушка - Single", "type": "single", "isNew": false, "date": "2023-01-20", "feat": "", "world": "posolosop", "coverUrl": "/media/posolosop/covers/apple-1663711105.jpg", "desc": "Сингл ПосоЛосоП · Apple Music · лейбл AMWA.", "source": "Apple Music (iTunes API, artist 1650481433)", "platforms": {"apple": "https://music.apple.com/ru/album/1663711105"}, "tracks": [{"title": "Пушка", "audioUrl": "", "duration": "", "extUrl": "https://music.apple.com/ru/album/1663711105", "previewUrl": "https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview123/v4/2b/b9/8c/2bb98c54-c8a5-e07b-e6cd-94ca4e5b767f/mzaf_11548336102185037131.plus.aac.p.m4a"}]}, {"id": "pos-1663284682", "title": "На Плаву - Single", "type": "single", "isNew": false, "date": "2023-01-20", "feat": "", "world": "posolosop", "coverUrl": "/media/posolosop/covers/apple-1663284682.jpg", "desc": "Сингл ПосоЛосоП · Apple Music · лейбл AMWA.", "source": "Apple Music (iTunes API, artist 1650481433)", "platforms": {"apple": "https://music.apple.com/ru/album/1663284682"}, "tracks": [{"title": "На Плаву", "audioUrl": "", "duration": "", "extUrl": "https://music.apple.com/ru/album/1663284682", "previewUrl": "https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview113/v4/b9/7c/69/b97c6937-c7e6-190e-3074-e92426766174/mzaf_1638010602666878329.plus.aac.p.m4a"}]}, {"id": "pos-1663173957", "title": "По соли - Single", "type": "single", "isNew": false, "date": "2023-01-20", "feat": "", "world": "posolosop", "coverUrl": "/media/posolosop/covers/apple-1663173957.jpg", "desc": "Сингл ПосоЛосоП · Apple Music · лейбл AMWA.", "source": "Apple Music (iTunes API, artist 1650481433)", "platforms": {"apple": "https://music.apple.com/ru/album/1663173957"}, "tracks": [{"title": "По соли", "audioUrl": "", "duration": "", "extUrl": "https://music.apple.com/ru/album/1663173957", "previewUrl": "https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview123/v4/4a/4d/48/4a4d4820-5f0f-470f-00b7-d5876bb02392/mzaf_18144743451833834547.plus.aac.p.m4a"}]}, {"id": "pos-1663143630", "title": "Момент - Single", "type": "single", "isNew": false, "date": "2023-01-20", "feat": "", "world": "posolosop", "coverUrl": "/media/posolosop/covers/apple-1663143630.jpg", "desc": "Сингл ПосоЛосоП · Apple Music · лейбл AMWA.", "source": "Apple Music (iTunes API, artist 1650481433)", "platforms": {"apple": "https://music.apple.com/ru/album/1663143630"}, "tracks": [{"title": "Момент", "audioUrl": "", "duration": "", "extUrl": "https://music.apple.com/ru/album/1663143630", "previewUrl": "https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview113/v4/9a/32/69/9a32696d-7679-5492-7a78-aef670b8aa31/mzaf_4773957322527746114.plus.aac.p.m4a"}]}, {"id": "pos-1663710988", "title": "Ясность - Single", "type": "single", "isNew": false, "date": "2023-01-20", "feat": "", "world": "posolosop", "coverUrl": "/media/posolosop/covers/apple-1663710988.jpg", "desc": "Сингл ПосоЛосоП · Apple Music · лейбл AMWA.", "source": "Apple Music (iTunes API, artist 1650481433)", "platforms": {"apple": "https://music.apple.com/ru/album/1663710988"}, "tracks": [{"title": "Ясность", "audioUrl": "", "duration": "", "extUrl": "https://music.apple.com/ru/album/1663710988", "previewUrl": "https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview113/v4/cf/99/e4/cf99e4d2-02ce-74c9-4679-1c861a95942c/mzaf_2297490061261631521.plus.aac.p.m4a"}]}, {"id": "pos-1663174163", "title": "Время - Single", "type": "single", "isNew": false, "date": "2023-01-20", "feat": "", "world": "posolosop", "coverUrl": "/media/posolosop/covers/apple-1663174163.jpg", "desc": "Сингл ПосоЛосоП · Apple Music · лейбл AMWA.", "source": "Apple Music (iTunes API, artist 1650481433)", "platforms": {"apple": "https://music.apple.com/ru/album/1663174163"}, "tracks": [{"title": "Время", "audioUrl": "", "duration": "", "extUrl": "https://music.apple.com/ru/album/1663174163", "previewUrl": "https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview113/v4/1d/ee/03/1dee03ea-2651-f19f-8522-ec2c100947ec/mzaf_5360248065244209226.plus.aac.p.m4a"}]}, {"id": "pos-1663144426", "title": "Заглянул - Single", "type": "single", "isNew": false, "date": "2023-01-20", "feat": "", "world": "posolosop", "coverUrl": "/media/posolosop/covers/apple-1663144426.jpg", "desc": "Сингл ПосоЛосоП · Apple Music · лейбл AMWA.", "source": "Apple Music (iTunes API, artist 1650481433)", "platforms": {"apple": "https://music.apple.com/ru/album/1663144426"}, "tracks": [{"title": "Заглянул", "audioUrl": "", "duration": "", "extUrl": "https://music.apple.com/ru/album/1663144426", "previewUrl": "https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview113/v4/f1/af/15/f1af1513-1cd0-cf0b-f1bd-0fff5f54f9d0/mzaf_8891985966922396839.plus.aac.p.m4a"}]}, {"id": "pos-1663173954", "title": "Валюм - Single", "type": "single", "isNew": false, "date": "2023-01-20", "feat": "", "world": "posolosop", "coverUrl": "/media/posolosop/covers/apple-1663173954.jpg", "desc": "Сингл ПосоЛосоП · Apple Music · лейбл AMWA.", "source": "Apple Music (iTunes API, artist 1650481433)", "platforms": {"apple": "https://music.apple.com/ru/album/1663173954"}, "tracks": [{"title": "Валюм", "audioUrl": "", "duration": "", "extUrl": "https://music.apple.com/ru/album/1663173954", "previewUrl": "https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview113/v4/b6/47/21/b6472168-45d3-2009-95c6-c9f0ceb1ebf4/mzaf_13690048313672399460.plus.aac.p.m4a"}]}, {"id": "pos-1663172532", "title": "Приветствие - Single", "type": "single", "isNew": false, "date": "2023-01-20", "feat": "", "world": "posolosop", "coverUrl": "/media/posolosop/covers/apple-1663172532.jpg", "desc": "Сингл ПосоЛосоП · Apple Music · лейбл AMWA.", "source": "Apple Music (iTunes API, artist 1650481433)", "platforms": {"apple": "https://music.apple.com/ru/album/1663172532"}, "tracks": [{"title": "Приветствие", "audioUrl": "", "duration": "", "extUrl": "https://music.apple.com/ru/album/1663172532", "previewUrl": "https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview123/v4/e2/e1/1e/e2e11eb2-98a4-0986-f6f0-19a988ba6dba/mzaf_15192609436835031001.plus.aac.p.m4a"}]}, {"id": "pos-1663173340", "title": "Famide? - Single", "type": "single", "isNew": false, "date": "2023-01-20", "feat": "", "world": "posolosop", "coverUrl": "/media/posolosop/covers/apple-1663173340.jpg", "desc": "Сингл ПосоЛосоП · Apple Music · лейбл AMWA.", "source": "Apple Music (iTunes API, artist 1650481433)", "platforms": {"apple": "https://music.apple.com/ru/album/1663173340"}, "tracks": [{"title": "Famide?", "audioUrl": "", "duration": "", "extUrl": "https://music.apple.com/ru/album/1663173340", "previewUrl": "https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview113/v4/c4/2a/33/c42a33da-6817-e2af-4451-97331f16d153/mzaf_1654135610585470813.plus.aac.p.m4a"}]}, {"id": "pos-1663143796", "title": "Жость - Single", "type": "single", "isNew": false, "date": "2023-01-20", "feat": "", "world": "posolosop", "coverUrl": "/media/posolosop/covers/apple-1663143796.jpg", "desc": "Сингл ПосоЛосоП · Apple Music · лейбл AMWA.", "source": "Apple Music (iTunes API, artist 1650481433)", "platforms": {"apple": "https://music.apple.com/ru/album/1663143796"}, "tracks": [{"title": "Жость", "audioUrl": "", "duration": "3:17", "extUrl": "https://music.apple.com/ru/album/1663143796", "previewUrl": "https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview113/v4/c1/81/ff/c181ff46-8b10-d5dc-9a96-12940f48b996/mzaf_7588545219376051912.plus.aac.p.m4a"}]}, {"id": "pos-1663144282", "title": "Интерес - Single", "type": "single", "isNew": false, "date": "2023-01-20", "feat": "", "world": "posolosop", "coverUrl": "/media/posolosop/covers/apple-1663144282.jpg", "desc": "Сингл ПосоЛосоП · Apple Music · лейбл AMWA.", "source": "Apple Music (iTunes API, artist 1650481433)", "platforms": {"apple": "https://music.apple.com/ru/album/1663144282"}, "tracks": [{"title": "Интерес", "audioUrl": "", "duration": "", "extUrl": "https://music.apple.com/ru/album/1663144282", "previewUrl": "https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview113/v4/8d/ad/80/8dad807e-32c3-2c4c-5670-baf5512cf50c/mzaf_7443491885637555151.plus.aac.p.m4a"}]}, {"id": "pos-1663173663", "title": "Понятие - Single", "type": "single", "isNew": false, "date": "2023-01-20", "feat": "", "world": "posolosop", "coverUrl": "/media/posolosop/covers/apple-1663173663.jpg", "desc": "Сингл ПосоЛосоП · Apple Music · лейбл AMWA.", "source": "Apple Music (iTunes API, artist 1650481433)", "platforms": {"apple": "https://music.apple.com/ru/album/1663173663"}, "tracks": [{"title": "Понятие", "audioUrl": "", "duration": "", "extUrl": "https://music.apple.com/ru/album/1663173663", "previewUrl": "https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview113/v4/97/1d/18/971d18c9-2deb-c703-0cec-e99aeca3892a/mzaf_15414358474059277228.plus.aac.p.m4a"}]}, {"id": "pos-1663173964", "title": "Среди немых - Single", "type": "single", "isNew": false, "date": "2023-01-20", "feat": "", "world": "posolosop", "coverUrl": "/media/posolosop/covers/apple-1663173964.jpg", "desc": "Сингл ПосоЛосоП · Apple Music · лейбл AMWA.", "source": "Apple Music (iTunes API, artist 1650481433)", "platforms": {"apple": "https://music.apple.com/ru/album/1663173964"}, "tracks": [{"title": "Среди немых", "audioUrl": "", "duration": "", "extUrl": "https://music.apple.com/ru/album/1663173964", "previewUrl": "https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview123/v4/cf/c7/37/cfc7372c-1340-8cef-facf-05eab4b5ef48/mzaf_7571338528826967858.plus.aac.p.m4a"}]}, {"id": "pos-1663174442", "title": "Всне - Single", "type": "single", "isNew": false, "date": "2023-01-20", "feat": "", "world": "posolosop", "coverUrl": "/media/posolosop/covers/apple-1663174442.jpg", "desc": "Сингл ПосоЛосоП · Apple Music · лейбл AMWA.", "source": "Apple Music (iTunes API, artist 1650481433)", "platforms": {"apple": "https://music.apple.com/ru/album/1663174442"}, "tracks": [{"title": "Всне", "audioUrl": "", "duration": "", "extUrl": "https://music.apple.com/ru/album/1663174442", "previewUrl": "https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview113/v4/ca/c7/3c/cac73cc9-6400-672e-dbd1-1e033586fbe3/mzaf_16778540148541213082.plus.aac.p.m4a"}]}, {"id": "pos-1663099119", "title": "Альянс - Single", "type": "single", "isNew": false, "date": "2023-01-19", "feat": "", "world": "posolosop", "coverUrl": "/media/posolosop/covers/apple-1663099119.jpg", "desc": "Сингл ПосоЛосоП · Apple Music · лейбл AMWA.", "source": "Apple Music (iTunes API, artist 1650481433)", "platforms": {"apple": "https://music.apple.com/ru/album/1663099119"}, "tracks": [{"title": "Альянс", "audioUrl": "", "duration": "", "extUrl": "https://music.apple.com/ru/album/1663099119", "previewUrl": "https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview123/v4/9f/fe/28/9ffe2847-4208-6d72-5fb0-ad3fc97658a6/mzaf_9091394479317378253.plus.aac.p.m4a"}]}, {"id": "pos-1663103251", "title": "Сигма - Single", "type": "single", "isNew": false, "date": "2023-01-19", "feat": "", "world": "posolosop", "coverUrl": "/media/posolosop/covers/apple-1663103251.jpg", "desc": "Сингл ПосоЛосоП · Apple Music · лейбл AMWA.", "source": "Apple Music (iTunes API, artist 1650481433)", "platforms": {"apple": "https://music.apple.com/ru/album/1663103251"}, "tracks": [{"title": "Сигма", "audioUrl": "", "duration": "", "extUrl": "https://music.apple.com/ru/album/1663103251", "previewUrl": "https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview123/v4/b9/4f/e9/b94fe9e8-18ec-7311-4a9c-2d550f602264/mzaf_7951394552967400511.plus.aac.p.m4a"}]}, {"id": "pos-1655820279", "title": "Картина мира - Single", "type": "single", "isNew": false, "date": "2022-12-08", "feat": "", "world": "posolosop", "coverUrl": "/media/posolosop/covers/apple-1655820279.jpg", "desc": "Сингл ПосоЛосоП · Apple Music · лейбл AMWA.", "source": "Apple Music (iTunes API, artist 1650481433)", "platforms": {"apple": "https://music.apple.com/ru/album/1655820279"}, "tracks": [{"title": "Картина мира", "audioUrl": "", "duration": "", "extUrl": "https://music.apple.com/ru/album/1655820279", "previewUrl": "https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview112/v4/e7/21/24/e72124e9-d68b-c5a1-bded-d6e9a5c4d470/mzaf_9999756123954294191.plus.aac.p.m4a"}]}, {"id": "pos-1655814497", "title": "Блаж - Single", "type": "single", "isNew": false, "date": "2022-12-08", "feat": "", "world": "posolosop", "coverUrl": "/media/posolosop/covers/apple-1655814497.jpg", "desc": "Сингл ПосоЛосоП · Apple Music · лейбл AMWA.", "source": "Apple Music (iTunes API, artist 1650481433)", "platforms": {"apple": "https://music.apple.com/ru/album/1655814497"}, "tracks": [{"title": "Блаж", "audioUrl": "", "duration": "", "extUrl": "https://music.apple.com/ru/album/1655814497", "previewUrl": "https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview122/v4/bf/b4/30/bfb430ba-19fa-b7f0-d37a-6d33b014e83a/mzaf_8814617410615296994.plus.aac.p.m4a"}]}, {"id": "pos-1655825609", "title": "Авторитет - Single", "type": "single", "isNew": false, "date": "2022-12-08", "feat": "", "world": "posolosop", "coverUrl": "/media/posolosop/covers/apple-1655825609.jpg", "desc": "Сингл ПосоЛосоП · Apple Music · лейбл AMWA.", "source": "Apple Music (iTunes API, artist 1650481433)", "platforms": {"apple": "https://music.apple.com/ru/album/1655825609"}, "tracks": [{"title": "Авторитет", "audioUrl": "", "duration": "", "extUrl": "https://music.apple.com/ru/album/1655825609", "previewUrl": "https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview122/v4/f2/60/49/f2604960-cbf3-7bf6-2c5b-dd5ff7b36e05/mzaf_5367458692706888550.plus.aac.p.m4a"}]}, {"id": "pos-1651389314", "title": "Вчерашний - Single", "type": "single", "isNew": false, "date": "2022-11-10", "feat": "", "world": "posolosop", "coverUrl": "/media/posolosop/covers/apple-1651389314.jpg", "desc": "Сингл ПосоЛосоП · Apple Music · лейбл AMWA.", "source": "Apple Music (iTunes API, artist 1650481433)", "platforms": {"apple": "https://music.apple.com/ru/album/1651389314"}, "tracks": [{"title": "Вчерашний", "audioUrl": "", "duration": "", "extUrl": "https://music.apple.com/ru/album/1651389314", "previewUrl": "https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview122/v4/12/8f/49/128f4917-e365-6b24-41f9-5560b4c80b2e/mzaf_1527718680703124667.plus.aac.p.m4a"}]}, {"id": "pos-1651191107", "title": "Выход - Single", "type": "single", "isNew": false, "date": "2022-11-09", "feat": "", "world": "posolosop", "coverUrl": "/media/posolosop/covers/apple-1651191107.jpg", "desc": "Сингл ПосоЛосоП · Apple Music · лейбл AMWA.", "source": "Apple Music (iTunes API, artist 1650481433)", "platforms": {"apple": "https://music.apple.com/ru/album/1651191107"}, "tracks": [{"title": "Выход", "audioUrl": "", "duration": "", "extUrl": "https://music.apple.com/ru/album/1651191107", "previewUrl": "https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview122/v4/0b/4f/a1/0b4fa1e9-9c6a-ee52-e4a3-9b7803390129/mzaf_7945851750423850388.plus.aac.p.m4a"}]}, {"id": "pos-1651381959", "title": "Ауф - Single", "type": "single", "isNew": false, "date": "2022-11-09", "feat": "", "world": "posolosop", "coverUrl": "/media/posolosop/covers/apple-1651381959.jpg", "desc": "Сингл ПосоЛосоП · Apple Music · лейбл AMWA.", "source": "Apple Music (iTunes API, artist 1650481433)", "platforms": {"apple": "https://music.apple.com/ru/album/1651381959"}, "tracks": [{"title": "Ауф", "audioUrl": "", "duration": "", "extUrl": "https://music.apple.com/ru/album/1651381959", "previewUrl": "https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview122/v4/8c/e6/31/8ce6313b-b26a-9a14-6107-b94a7f4fd951/mzaf_1854680865376979407.plus.aac.p.m4a"}]}, {"id": "pos-1651190054", "title": "Правда - Single", "type": "single", "isNew": false, "date": "2022-11-09", "feat": "", "world": "posolosop", "coverUrl": "/media/posolosop/covers/apple-1651190054.jpg", "desc": "Сингл ПосоЛосоП · Apple Music · лейбл AMWA.", "source": "Apple Music (iTunes API, artist 1650481433)", "platforms": {"apple": "https://music.apple.com/ru/album/1651190054"}, "tracks": [{"title": "Правда", "audioUrl": "", "duration": "", "extUrl": "https://music.apple.com/ru/album/1651190054", "previewUrl": "https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview122/v4/1e/6f/ce/1e6fce05-7f83-88fd-a18e-095aad4a8098/mzaf_9497556937201971400.plus.aac.p.m4a"}]}, {"id": "pos-1651191470", "title": "Итак - Single", "type": "single", "isNew": false, "date": "2022-11-09", "feat": "", "world": "posolosop", "coverUrl": "/media/posolosop/covers/apple-1651191470.jpg", "desc": "Сингл ПосоЛосоП · Apple Music · лейбл AMWA.", "source": "Apple Music (iTunes API, artist 1650481433)", "platforms": {"apple": "https://music.apple.com/ru/album/1651191470"}, "tracks": [{"title": "Итак", "audioUrl": "", "duration": "", "extUrl": "https://music.apple.com/ru/album/1651191470", "previewUrl": "https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview112/v4/c9/60/9d/c9609d85-dead-7277-56ec-3531e1376095/mzaf_4741165975836134363.plus.aac.p.m4a"}]}, {"id": "pos-1651191544", "title": "Зарешал - Single", "type": "single", "isNew": false, "date": "2022-11-09", "feat": "", "world": "posolosop", "coverUrl": "/media/posolosop/covers/apple-1651191544.jpg", "desc": "Сингл ПосоЛосоП · Apple Music · лейбл AMWA.", "source": "Apple Music (iTunes API, artist 1650481433)", "platforms": {"apple": "https://music.apple.com/ru/album/1651191544"}, "tracks": [{"title": "Зарешал", "audioUrl": "", "duration": "", "extUrl": "https://music.apple.com/ru/album/1651191544", "previewUrl": "https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview112/v4/93/1b/06/931b066a-244c-1cff-6a7e-7e5c6e460ea3/mzaf_9573228034734268402.plus.aac.p.m4a"}]}, {"id": "pos-1651190410", "title": "Сильнейший - Single", "type": "single", "isNew": false, "date": "2022-11-09", "feat": "", "world": "posolosop", "coverUrl": "/media/posolosop/covers/apple-1651190410.jpg", "desc": "Сингл ПосоЛосоП · Apple Music · лейбл AMWA.", "source": "Apple Music (iTunes API, artist 1650481433)", "platforms": {"apple": "https://music.apple.com/ru/album/1651190410"}, "tracks": [{"title": "Сильнейший", "audioUrl": "", "duration": "", "extUrl": "https://music.apple.com/ru/album/1651190410", "previewUrl": "https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview112/v4/ee/81/2e/ee812e6d-a27e-0bcd-1da6-66e93688291b/mzaf_17791344639061615327.plus.aac.p.m4a"}]}, {"id": "pos-1656008940", "title": "Свой мир - Single", "type": "single", "isNew": false, "date": "2022-11-08", "feat": "", "world": "posolosop", "coverUrl": "/media/posolosop/covers/apple-1656008940.jpg", "desc": "Сингл ПосоЛосоП · Apple Music · лейбл AMWA.", "source": "Apple Music (iTunes API, artist 1650481433)", "platforms": {"apple": "https://music.apple.com/ru/album/1656008940"}, "tracks": [{"title": "Свой мир", "audioUrl": "", "duration": "", "extUrl": "https://music.apple.com/ru/album/1656008940", "previewUrl": "https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview122/v4/0c/c9/2d/0cc92dbd-f0fc-757c-505b-4227991de995/mzaf_11680252443942090668.plus.aac.p.m4a"}]}, {"id": "pos-1651202856", "title": "Доброе утро - Single", "type": "single", "isNew": false, "date": "2022-11-08", "feat": "", "world": "posolosop", "coverUrl": "/media/posolosop/covers/apple-1651202856.jpg", "desc": "Сингл ПосоЛосоП · Apple Music · лейбл AMWA.", "source": "Apple Music (iTunes API, artist 1650481433)", "platforms": {"apple": "https://music.apple.com/ru/album/1651202856"}, "tracks": [{"title": "Доброе утро", "audioUrl": "", "duration": "", "extUrl": "https://music.apple.com/ru/album/1651202856", "previewUrl": "https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview112/v4/6d/77/a9/6d77a973-b54a-306a-1bcd-81258fb71c17/mzaf_10087577518927522204.plus.aac.p.m4a"}]}, {"id": "pos-1651203872", "title": "Помни - Single", "type": "single", "isNew": false, "date": "2022-11-08", "feat": "", "world": "posolosop", "coverUrl": "/media/posolosop/covers/apple-1651203872.jpg", "desc": "Сингл ПосоЛосоП · Apple Music · лейбл AMWA.", "source": "Apple Music (iTunes API, artist 1650481433)", "platforms": {"apple": "https://music.apple.com/ru/album/1651203872"}, "tracks": [{"title": "Помни", "audioUrl": "", "duration": "", "extUrl": "https://music.apple.com/ru/album/1651203872", "previewUrl": "https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview112/v4/d7/2d/a7/d72da75b-6162-3278-134c-89c860386f10/mzaf_11078970164983876497.plus.aac.p.m4a"}]}, {"id": "pos-1651202343", "title": "Один - Single", "type": "single", "isNew": false, "date": "2022-11-08", "feat": "", "world": "posolosop", "coverUrl": "/media/posolosop/covers/apple-1651202343.jpg", "desc": "Сингл ПосоЛосоП · Apple Music · лейбл AMWA.", "source": "Apple Music (iTunes API, artist 1650481433)", "platforms": {"apple": "https://music.apple.com/ru/album/1651202343"}, "tracks": [{"title": "Один", "audioUrl": "", "duration": "", "extUrl": "https://music.apple.com/ru/album/1651202343", "previewUrl": "https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview122/v4/81/b3/06/81b3065c-d9b5-8fae-c909-e106328e6a1d/mzaf_15814028774862968392.plus.aac.p.m4a"}]}, {"id": "amw-namdali", "title": "НАМДАЛИ", "type": "track", "isNew": false, "date": "", "feat": "", "world": "amwaposol", "coverUrl": "/media/amwaposol/covers/avatar.jpg", "desc": "SoundCloud · кредит: Посол Данил · 12 прослушиваний на момент снапшота профиля. Опубликовано на официальном профиле SoundCloud (SaintP), ~10 мес. назад на момент снапшота.", "source": "SoundCloud soundcloud.com/wwtwg0liukwn", "platforms": {"soundcloud": "https://soundcloud.com/wwtwg0liukwn/namdali"}, "tracks": [{"title": "НАМДАЛИ", "audioUrl": "", "duration": "", "extUrl": "https://soundcloud.com/wwtwg0liukwn/namdali"}]}, {"id": "amw-borba", "title": "Борьба", "type": "track", "isNew": false, "date": "", "feat": "", "world": "amwaposol", "coverUrl": "/media/amwaposol/covers/avatar.jpg", "desc": "SoundCloud · кредит: Посол Данил · 166 прослушиваний на момент снапшота профиля. Опубликовано на официальном профиле SoundCloud (SaintP), ~10 мес. назад на момент снапшота.", "source": "SoundCloud soundcloud.com/wwtwg0liukwn", "platforms": {"soundcloud": "https://soundcloud.com/wwtwg0liukwn/borba"}, "tracks": [{"title": "Борьба", "audioUrl": "", "duration": "", "extUrl": "https://soundcloud.com/wwtwg0liukwn/borba"}]}, {"id": "amw-na-vstrechu", "title": "На встречу", "type": "track", "isNew": false, "date": "", "feat": "", "world": "amwaposol", "coverUrl": "/media/amwaposol/covers/avatar.jpg", "desc": "SoundCloud · кредит: AMWAPOSOL · Hip-hop & Rap · 5 прослушиваний на момент снапшота профиля. Опубликовано на официальном профиле SoundCloud (SaintP), ~10 мес. назад на момент снапшота.", "source": "SoundCloud soundcloud.com/wwtwg0liukwn", "platforms": {"soundcloud": "https://soundcloud.com/wwtwg0liukwn/na-vstrechu"}, "tracks": [{"title": "На встречу", "audioUrl": "", "duration": "", "extUrl": "https://soundcloud.com/wwtwg0liukwn/na-vstrechu"}]}, {"id": "amw-odin", "title": "Один", "type": "track", "isNew": false, "date": "", "feat": "", "world": "amwaposol", "coverUrl": "/media/amwaposol/covers/avatar.jpg", "desc": "SoundCloud · кредит: AMWAPOSOL · Hip-hop & Rap · 143 прослушиваний на момент снапшота профиля. Опубликовано на официальном профиле SoundCloud (SaintP), ~10 мес. назад на момент снапшота.", "source": "SoundCloud soundcloud.com/wwtwg0liukwn", "platforms": {"soundcloud": "https://soundcloud.com/wwtwg0liukwn/odin"}, "tracks": [{"title": "Один", "audioUrl": "", "duration": "", "extUrl": "https://soundcloud.com/wwtwg0liukwn/odin"}]}, {"id": "amw-pervyj", "title": "Первый", "type": "track", "isNew": false, "date": "", "feat": "", "world": "amwaposol", "coverUrl": "/media/amwaposol/covers/avatar.jpg", "desc": "SoundCloud · кредит: AMWAPOSOL · Hip-hop & Rap · 153 прослушиваний на момент снапшота профиля. Опубликовано на официальном профиле SoundCloud (SaintP), ~10 мес. назад на момент снапшота.", "source": "SoundCloud soundcloud.com/wwtwg0liukwn", "platforms": {"soundcloud": "https://soundcloud.com/wwtwg0liukwn/pervyj"}, "tracks": [{"title": "Первый", "audioUrl": "", "duration": "", "extUrl": "https://soundcloud.com/wwtwg0liukwn/pervyj"}]}, {"id": "amw-sigma", "title": "Сигма", "type": "track", "isNew": false, "date": "", "feat": "", "world": "amwaposol", "coverUrl": "/media/amwaposol/covers/avatar.jpg", "desc": "SoundCloud · кредит: AMWAPOSOL · Hip-hop & Rap · 165 прослушиваний на момент снапшота профиля. Опубликовано на официальном профиле SoundCloud (SaintP), ~10 мес. назад на момент снапшота.", "source": "SoundCloud soundcloud.com/wwtwg0liukwn", "platforms": {"soundcloud": "https://soundcloud.com/wwtwg0liukwn/sigma"}, "tracks": [{"title": "Сигма", "audioUrl": "", "duration": "", "extUrl": "https://soundcloud.com/wwtwg0liukwn/sigma"}]}, {"id": "amw-vidimost", "title": "Видимость", "type": "track", "isNew": false, "date": "", "feat": "", "world": "amwaposol", "coverUrl": "/media/amwaposol/covers/avatar.jpg", "desc": "SoundCloud · кредит: AMWAPOSOL · 187 прослушиваний на момент снапшота профиля. Опубликовано на официальном профиле SoundCloud (SaintP), ~10 мес. назад на момент снапшота.", "source": "SoundCloud soundcloud.com/wwtwg0liukwn", "platforms": {"soundcloud": "https://soundcloud.com/wwtwg0liukwn/vidimost"}, "tracks": [{"title": "Видимость", "audioUrl": "", "duration": "", "extUrl": "https://soundcloud.com/wwtwg0liukwn/vidimost"}]}, {"id": "amw-zhost", "title": "Жость", "type": "track", "isNew": false, "date": "", "feat": "", "world": "amwaposol", "coverUrl": "/media/amwaposol/covers/avatar.jpg", "desc": "SoundCloud · кредит: AMWAPOSOL · 167 прослушиваний на момент снапшота профиля. Опубликовано на официальном профиле SoundCloud (SaintP), ~10 мес. назад на момент снапшота.", "source": "SoundCloud soundcloud.com/wwtwg0liukwn", "platforms": {"soundcloud": "https://soundcloud.com/wwtwg0liukwn/zhost"}, "tracks": [{"title": "Жость", "audioUrl": "", "duration": "", "extUrl": "https://soundcloud.com/wwtwg0liukwn/zhost"}]}, {"id": "amw-znaniya", "title": "Знания", "type": "track", "isNew": false, "date": "", "feat": "", "world": "amwaposol", "coverUrl": "/media/amwaposol/covers/avatar.jpg", "desc": "SoundCloud · кредит: AMWAPOSOL · 147 прослушиваний на момент снапшота профиля. Опубликовано на официальном профиле SoundCloud (SaintP), ~10 мес. назад на момент снапшота.", "source": "SoundCloud soundcloud.com/wwtwg0liukwn", "platforms": {"soundcloud": "https://soundcloud.com/wwtwg0liukwn/znaniya"}, "tracks": [{"title": "Знания", "audioUrl": "", "duration": "", "extUrl": "https://soundcloud.com/wwtwg0liukwn/znaniya"}]}, {"id": "amw-okolo", "title": "Около", "type": "track", "isNew": false, "date": "", "feat": "", "world": "amwaposol", "coverUrl": "/media/amwaposol/covers/avatar.jpg", "desc": "SoundCloud · кредит: AMWAPOSOL · 155 прослушиваний на момент снапшота профиля. Опубликовано на официальном профиле SoundCloud (SaintP), ~10 мес. назад на момент снапшота.", "source": "SoundCloud soundcloud.com/wwtwg0liukwn", "platforms": {"soundcloud": "https://soundcloud.com/wwtwg0liukwn/okolo"}, "tracks": [{"title": "Около", "audioUrl": "", "duration": "", "extUrl": "https://soundcloud.com/wwtwg0liukwn/okolo"}]}, {"id": "amw-oushhet", "title": "Оущет ۳", "type": "track", "isNew": false, "date": "", "feat": "", "world": "amwaposol", "coverUrl": "/media/amwaposol/covers/avatar.jpg", "desc": "SoundCloud · кредит: AMWAPOSOL · 162 прослушиваний на момент снапшота профиля. Опубликовано на официальном профиле SoundCloud (SaintP), ~10 мес. назад на момент снапшота.", "source": "SoundCloud soundcloud.com/wwtwg0liukwn", "platforms": {"soundcloud": "https://soundcloud.com/wwtwg0liukwn/oushhet"}, "tracks": [{"title": "Оущет ۳", "audioUrl": "", "duration": "", "extUrl": "https://soundcloud.com/wwtwg0liukwn/oushhet"}]}, {"id": "amw-pesenka-moya", "title": "Песенка моя", "type": "track", "isNew": false, "date": "", "feat": "", "world": "amwaposol", "coverUrl": "/media/amwaposol/covers/avatar.jpg", "desc": "SoundCloud · кредит: AMWAPOSOL · 186 прослушиваний на момент снапшота профиля. Опубликовано на официальном профиле SoundCloud (SaintP), ~10 мес. назад на момент снапшота.", "source": "SoundCloud soundcloud.com/wwtwg0liukwn", "platforms": {"soundcloud": "https://soundcloud.com/wwtwg0liukwn/pesenka-moya"}, "tracks": [{"title": "Песенка моя", "audioUrl": "", "duration": "", "extUrl": "https://soundcloud.com/wwtwg0liukwn/pesenka-moya"}]}, {"id": "amw-ponyatie", "title": "Понятие", "type": "track", "isNew": false, "date": "", "feat": "", "world": "amwaposol", "coverUrl": "/media/amwaposol/covers/avatar.jpg", "desc": "SoundCloud · кредит: AMWAPOSOL · 1479 прослушиваний на момент снапшота профиля. Опубликовано на официальном профиле SoundCloud (SaintP), ~10 мес. назад на момент снапшота.", "source": "SoundCloud soundcloud.com/wwtwg0liukwn", "platforms": {"soundcloud": "https://soundcloud.com/wwtwg0liukwn/ponyatie"}, "tracks": [{"title": "Понятие", "audioUrl": "", "duration": "", "extUrl": "https://soundcloud.com/wwtwg0liukwn/ponyatie"}]}, {"id": "amw-privety", "title": "Приветы", "type": "track", "isNew": false, "date": "", "feat": "", "world": "amwaposol", "coverUrl": "/media/amwaposol/covers/avatar.jpg", "desc": "SoundCloud · кредит: AMWAPOSOL · 300 прослушиваний на момент снапшота профиля. Опубликовано на официальном профиле SoundCloud (SaintP), ~10 мес. назад на момент снапшота.", "source": "SoundCloud soundcloud.com/wwtwg0liukwn", "platforms": {"soundcloud": "https://soundcloud.com/wwtwg0liukwn/privety"}, "tracks": [{"title": "Приветы", "audioUrl": "", "duration": "", "extUrl": "https://soundcloud.com/wwtwg0liukwn/privety"}]}, {"id": "amw-pushka", "title": "Пушка", "type": "track", "isNew": false, "date": "", "feat": "", "world": "amwaposol", "coverUrl": "/media/amwaposol/covers/avatar.jpg", "desc": "SoundCloud · кредит: AMWAPOSOL · 155 прослушиваний на момент снапшота профиля. Опубликовано на официальном профиле SoundCloud (SaintP), ~10 мес. назад на момент снапшота.", "source": "SoundCloud soundcloud.com/wwtwg0liukwn", "platforms": {"soundcloud": "https://soundcloud.com/wwtwg0liukwn/pushka"}, "tracks": [{"title": "Пушка", "audioUrl": "", "duration": "", "extUrl": "https://soundcloud.com/wwtwg0liukwn/pushka"}]}, {"id": "amw-svoim", "title": "Своим", "type": "track", "isNew": false, "date": "", "feat": "", "world": "amwaposol", "coverUrl": "/media/amwaposol/covers/avatar.jpg", "desc": "SoundCloud · кредит: AMWAPOSOL · 146 прослушиваний на момент снапшота профиля. Опубликовано на официальном профиле SoundCloud (SaintP), ~10 мес. назад на момент снапшота.", "source": "SoundCloud soundcloud.com/wwtwg0liukwn", "platforms": {"soundcloud": "https://soundcloud.com/wwtwg0liukwn/svoim"}, "tracks": [{"title": "Своим", "audioUrl": "", "duration": "", "extUrl": "https://soundcloud.com/wwtwg0liukwn/svoim"}]}, {"id": "amw-sredi-nemyx", "title": "Среди Немых", "type": "track", "isNew": false, "date": "", "feat": "", "world": "amwaposol", "coverUrl": "/media/amwaposol/covers/avatar.jpg", "desc": "SoundCloud · кредит: AMWAPOSOL · 189 прослушиваний на момент снапшота профиля. Опубликовано на официальном профиле SoundCloud (SaintP), ~10 мес. назад на момент снапшота.", "source": "SoundCloud soundcloud.com/wwtwg0liukwn", "platforms": {"soundcloud": "https://soundcloud.com/wwtwg0liukwn/sredi-nemyx"}, "tracks": [{"title": "Среди Немых", "audioUrl": "", "duration": "", "extUrl": "https://soundcloud.com/wwtwg0liukwn/sredi-nemyx"}]}, {"id": "amw-titry", "title": "Титры", "type": "track", "isNew": false, "date": "", "feat": "", "world": "amwaposol", "coverUrl": "/media/amwaposol/covers/avatar.jpg", "desc": "SoundCloud · кредит: AMWAPOSOL · 153 прослушиваний на момент снапшота профиля. Опубликовано на официальном профиле SoundCloud (SaintP), ~10 мес. назад на момент снапшота.", "source": "SoundCloud soundcloud.com/wwtwg0liukwn", "platforms": {"soundcloud": "https://soundcloud.com/wwtwg0liukwn/titry"}, "tracks": [{"title": "Титры", "audioUrl": "", "duration": "", "extUrl": "https://soundcloud.com/wwtwg0liukwn/titry"}]}, {"id": "amw-yasnost", "title": "Ясность", "type": "track", "isNew": false, "date": "", "feat": "", "world": "amwaposol", "coverUrl": "/media/amwaposol/covers/avatar.jpg", "desc": "SoundCloud · кредит: AMWAPOSOL · Hip-hop & Rap · 1014 прослушиваний на момент снапшота профиля. Опубликовано на официальном профиле SoundCloud (SaintP), ~10 мес. назад на момент снапшота.", "source": "SoundCloud soundcloud.com/wwtwg0liukwn", "platforms": {"soundcloud": "https://soundcloud.com/wwtwg0liukwn/yasnost"}, "tracks": [{"title": "Ясность", "audioUrl": "", "duration": "", "extUrl": "https://soundcloud.com/wwtwg0liukwn/yasnost"}]}, {"id": "amw-full", "title": "FULL", "type": "track", "isNew": false, "date": "", "feat": "", "world": "amwaposol", "coverUrl": "/media/amwaposol/covers/avatar.jpg", "desc": "SoundCloud · кредит: AMWAPOSOL. Опубликовано на официальном профиле SoundCloud (SaintP), ~10 мес. назад на момент снапшота.", "source": "SoundCloud soundcloud.com/wwtwg0liukwn", "platforms": {"soundcloud": "https://soundcloud.com/wwtwg0liukwn/full"}, "tracks": [{"title": "FULL", "audioUrl": "", "duration": "", "extUrl": "https://soundcloud.com/wwtwg0liukwn/full"}]}, {"id": "amw-mozhno", "title": "Можно", "type": "track", "isNew": false, "date": "", "feat": "", "world": "amwaposol", "coverUrl": "/media/amwaposol/covers/avatar.jpg", "desc": "SoundCloud · кредит: AMWAPOSOL · 176 прослушиваний на момент снапшота профиля. Опубликовано на официальном профиле SoundCloud (SaintP), ~10 мес. назад на момент снапшота.", "source": "SoundCloud soundcloud.com/wwtwg0liukwn", "platforms": {"soundcloud": "https://soundcloud.com/wwtwg0liukwn/mozhno"}, "tracks": [{"title": "Можно", "audioUrl": "", "duration": "", "extUrl": "https://soundcloud.com/wwtwg0liukwn/mozhno"}]}, {"id": "amw-yamix", "title": "ЯMIX", "type": "track", "isNew": false, "date": "", "feat": "", "world": "amwaposol", "coverUrl": "/media/amwaposol/covers/avatar.jpg", "desc": "SoundCloud · кредит: AMWAPOSOL · Hip-hop & Rap · 136 прослушиваний на момент снапшота профиля. Опубликовано на официальном профиле SoundCloud (SaintP), ~10 мес. назад на момент снапшота.", "source": "SoundCloud soundcloud.com/wwtwg0liukwn", "platforms": {"soundcloud": "https://soundcloud.com/wwtwg0liukwn/yamix"}, "tracks": [{"title": "ЯMIX", "audioUrl": "", "duration": "", "extUrl": "https://soundcloud.com/wwtwg0liukwn/yamix"}]}, {"id": "amw-amin", "title": "Аминь", "type": "track", "isNew": false, "date": "", "feat": "", "world": "amwaposol", "coverUrl": "/media/amwaposol/covers/avatar.jpg", "desc": "SoundCloud · кредит: AMWAPOSOL · 1 прослушиваний на момент снапшота профиля. Опубликовано на официальном профиле SoundCloud (SaintP), ~10 мес. назад на момент снапшота.", "source": "SoundCloud soundcloud.com/wwtwg0liukwn", "platforms": {"soundcloud": "https://soundcloud.com/wwtwg0liukwn/amin"}, "tracks": [{"title": "Аминь", "audioUrl": "", "duration": "", "extUrl": "https://soundcloud.com/wwtwg0liukwn/amin"}]}, {"id": "amw-omen", "title": "Oмен", "type": "track", "isNew": false, "date": "", "feat": "", "world": "amwaposol", "coverUrl": "/media/amwaposol/covers/avatar.jpg", "desc": "SoundCloud · кредит: AMWAPOSOL · 181 прослушиваний на момент снапшота профиля. Опубликовано на официальном профиле SoundCloud (SaintP), ~10 мес. назад на момент снапшота.", "source": "SoundCloud soundcloud.com/wwtwg0liukwn", "platforms": {"soundcloud": "https://soundcloud.com/wwtwg0liukwn/omen"}, "tracks": [{"title": "Oмен", "audioUrl": "", "duration": "", "extUrl": "https://soundcloud.com/wwtwg0liukwn/omen"}]}, {"id": "amw-inkarnacziya", "title": "Инкарнация", "type": "track", "isNew": false, "date": "", "feat": "", "world": "amwaposol", "coverUrl": "/media/amwaposol/covers/avatar.jpg", "desc": "SoundCloud · кредит: AMWAPOSOL · 15 прослушиваний на момент снапшота профиля. Опубликовано на официальном профиле SoundCloud (SaintP), ~10 мес. назад на момент снапшота.", "source": "SoundCloud soundcloud.com/wwtwg0liukwn", "platforms": {"soundcloud": "https://soundcloud.com/wwtwg0liukwn/inkarnacziya"}, "tracks": [{"title": "Инкарнация", "audioUrl": "", "duration": "", "extUrl": "https://soundcloud.com/wwtwg0liukwn/inkarnacziya"}]}], "videos": [], "gallery": [{"id": "gal-pos-hero", "url": "/media/posolosop/images/hero-red.jpg", "caption": "ПОСОЛОСОП — красная сторона. Основная графика проекта", "category": "Вселенная", "date": "", "world": "posolosop"}, {"id": "gal-amw-heaven", "url": "/media/amwaposol/images/heaven.jpg", "caption": "AMWAPOSOL — светлая сторона. Сгенерированная графика сайта", "category": "Вселенная", "date": "", "world": "amwaposol"}, {"id": "gal-sc-amw", "url": "/media/shared/sc-amwaposol-avatar.jpg", "caption": "Аватар профиля SoundCloud wwtwg0liukwn («Посол Данил», SaintP)", "category": "Профили", "date": "", "world": "shared"}, {"id": "gal-sc-pos", "url": "/media/shared/sc-posolosop-avatar.jpg", "caption": "Аватар профиля SoundCloud posolosop («Посол Данил»)", "category": "Профили", "date": "", "world": "shared"}], "news": [{"id": "news-dual-open", "tag": "Проект", "date": "2026-12-22", "world": "shared", "title": "Две реальности открыты: ПОСОЛОСОП и AMWAPOSOL", "lead": "Один проект — две противоположные вселенные. Выберите мир при входе или переключайтесь в любой момент.", "body": "ПОСОЛОСОП — тёмная сторона: мрак, хаос, тяжесть, разрушение, underground.\n\nAMWAPOSOL — божественная сторона: свет, вечность, возвышенность, созидание.\n\nМузыка разделена по мирам строго по атрибуции источников: синглы ПосоЛосоП на Apple Music (2022–2023, лейбл AMWA) — в тёмной стороне; треки с кредитом AMWAPOSOL на официальном SoundCloud — в светлой. Переключение мира не сбрасывает контекст: открытые окна остаются на месте."}, {"id": "news-amw-sc", "tag": "Релиз", "date": "", "world": "amwaposol", "title": "AMWAPOSOL на SoundCloud: 25 треков одним профилем", "lead": "«На встречу», «Один», «Сигма», «Ясность», «Понятие» и другие — официальный профиль wwtwg0liukwn.", "body": "На официальном профиле SoundCloud опубликованы 25 треков. Основная часть подписана AMWAPOSOL, первые две позиции — «НАМДАЛИ» и «Борьба» — с кредитом «Посол Данил». Слушать можно во вкладке «Музыка» — там встроен официальный плеер SoundCloud."}]};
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
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ')) tok = auth.slice(7);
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
    releases: state.releases,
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
function sanitizeRelease(r, prev = {}) {
  return {
    id: prev.id || uid(), title: cleanStr(r.title, 300), type: cleanStr(r.type, 40) || 'single',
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
    const t = setSession(res, user);
    audit(user, 'login', '');
    return sendJSON(res, 200, { ok: true, user: publicUser(user), token: t });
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
              allowedContentTypes: ['image/png', 'image/jpeg', 'image/webp', 'audio/mpeg', 'audio/mp4', 'audio/x-m4a', 'audio/wav', 'audio/x-wav', 'audio/ogg', 'audio/webm', 'video/mp4', 'video/webm'],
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
