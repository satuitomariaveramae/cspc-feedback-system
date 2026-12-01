// Phosphor duotone icons (https://phosphoricons.com) rendered as inline SVG.
// Reads the SVG files from node_modules once and caches them.
const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '..', 'node_modules', '@phosphor-icons', 'core', 'assets', 'duotone');
const cache = new Map();

module.exports = function ph(name, size = 24, cls = '') {
  if (!/^[a-z0-9-]+$/.test(name)) return '';
  let svg = cache.get(name);
  if (svg === undefined) {
    try {
      svg = fs.readFileSync(path.join(DIR, `${name}-duotone.svg`), 'utf8').trim();
    } catch (e) {
      svg = '';
    }
    cache.set(name, svg);
  }
  if (!svg) return '';
  return svg.replace(
    '<svg ',
    `<svg class="ph ${cls}" width="${size}" height="${size}" aria-hidden="true" focusable="false" `
  );
};
