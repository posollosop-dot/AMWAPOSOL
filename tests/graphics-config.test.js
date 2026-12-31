'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const graphics = require('../js/graphics-config.js');

test('auto quality respects low-power hardware and coarse devices', () => {
  assert.equal(graphics.classifyDevice({ cores: 1, memory: 2, gpu: 'SwiftShader' }), 'low');
  assert.equal(graphics.classifyDevice({ cores: 4, memory: 8, coarse: true }), 'medium');
  assert.equal(graphics.classifyDevice({ cores: 12, memory: 16 }), 'high');
  assert.equal(graphics.selectProfile('auto', 'low'), 'low');
});

test('four profiles have valid budgets and legacy Mobile preference maps to Low', () => {
  assert.deepEqual(graphics.profileOrder, ['ultra', 'high', 'medium', 'low']);
  for (const profile of graphics.profileOrder) {
    assert.ok(graphics.presets[profile].dpr > 0);
    assert.ok(graphics.presets[profile].particles > 0);
  }
  assert.equal(graphics.normalizePreference('mobile'), 'low');
  assert.equal(graphics.normalizePreference('full'), 'auto');
  assert.equal(graphics.selectProfile('auto', 'medium'), 'medium');
});

test('adaptive profile changes stay within supported quality bounds', () => {
  assert.equal(graphics.stepProfile('ultra', -1), 'ultra');
  assert.equal(graphics.stepProfile('ultra', 1), 'high');
  assert.equal(graphics.stepProfile('high', 1), 'medium');
  assert.equal(graphics.stepProfile('medium', 1), 'low');
  assert.equal(graphics.stepProfile('low', 1), 'low');
});
