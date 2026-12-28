#!/usr/bin/env node
/* ПОСОЛОСОП × AMWAPOSOL — локальный запуск: node server.js (порт 8907).
   На Vercel этот файл не используется: там работает api/[...slug].js
   (serverless), а статика отдаётся CDN. Ядро — api/_lib/handler.js. */
'use strict';
const http = require('http');
const handleRequest = require('./api/_lib/handler.js');
const PORT = process.env.PORT ? Number(process.env.PORT) : 8907;
if (require.main === module) {
  http.createServer(handleRequest).listen(PORT, '0.0.0.0', () => {
    console.log(`POSOLOSOP x AMWAPOSOL: http://localhost:${PORT}  (owner owner@posolosop.ru / ${process.env.LV_OWNER_PASS || 'owner2026'})`);
  });
}
module.exports = handleRequest;
