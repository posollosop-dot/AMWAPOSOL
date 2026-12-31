(function (root, factory) {
  const graphics = factory();
  if (typeof module === 'object' && module.exports) module.exports = graphics;
  root.GalGraphics = graphics;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const profileOrder = ['ultra', 'high', 'medium', 'low'];
  const presets = Object.freeze({
    ultra: Object.freeze({ dpr: 2.5, shadows: true, shadowSize: 4096, post: true, samples: 8, particles: 20000 }),
    high: Object.freeze({ dpr: 1.75, shadows: true, shadowSize: 1024, post: true, samples: 2, particles: 5200 }),
    medium: Object.freeze({ dpr: 1.5, shadows: true, shadowSize: 768, post: true, samples: 0, particles: 3800 }),
    low: Object.freeze({ dpr: 1.25, shadows: false, shadowSize: 0, post: false, samples: 0, particles: 2600 }),
  });

  function normalizePreference(value) {
    if (value === 'mobile' || value === 'lite') return 'low';
    if (value === 'full') return 'auto';
    return value === 'auto' || profileOrder.includes(value) ? value : 'auto';
  }

  function classifyDevice({ cores = 4, memory = 4, gpu = '', coarse = false } = {}) {
    const weakGpu = /swiftshader|llvmpipe|software|basic render|mali-[t4-8]\d\d|adreno\s?(3\d\d|4\d\d)|videocore/i.test(gpu);
    if (weakGpu || cores <= 2 || memory <= 2) return 'low';
    if (cores <= 4 || memory <= 4 || coarse) return 'medium';
    return 'high';
  }

  function selectProfile(preference, tier) {
    const normalized = normalizePreference(preference);
    return normalized === 'auto' ? (tier === 'low' || tier === 'medium' ? tier : 'high') : normalized;
  }

  function stepProfile(profile, direction) {
    const index = profileOrder.indexOf(profile);
    if (index < 0) return 'high';
    return profileOrder[Math.max(0, Math.min(profileOrder.length - 1, index + (direction < 0 ? -1 : 1)))];
  }

  return Object.freeze({ presets, profileOrder: Object.freeze(profileOrder), normalizePreference, classifyDevice, selectProfile, stepProfile });
});
