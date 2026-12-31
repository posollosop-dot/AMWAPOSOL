#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const excludedDirs = new Set(['.git', '.aidlc', 'node_modules', 'data', 'vendor', 'utils']);

function collectJavaScript(dir, files) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!excludedDirs.has(entry.name)) collectJavaScript(path.join(dir, entry.name), files);
    } else if (entry.isFile() && entry.name.endsWith('.js')) {
      files.push(path.join(dir, entry.name));
    }
  }
}

const files = [];
collectJavaScript(root, files);

let failed = false;
for (const file of files) {
  const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  if (result.status !== 0) {
    failed = true;
    process.stderr.write(`FAIL ${path.relative(root, file)}\n${result.stderr}`);
  }
}

const required = [
  'index.html',
  'server.js',
  'api/_lib/handler.js',
  'js/core.js',
  'js/site.js',
  'js/gallery.js',
  'js/admin.js',
];

for (const file of required) {
  if (!fs.existsSync(path.join(root, file))) {
    failed = true;
    process.stderr.write(`FAIL missing ${file}\n`);
  }
}

if (failed) process.exit(1);
process.stdout.write(`OK: ${files.length} JavaScript files passed syntax checks\n`);
