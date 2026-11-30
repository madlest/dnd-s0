// Ikon Tabler (MIT) untuk HTML buatan server (wiki). Data dari src/icons.json (npm run build:icons).
const DATA = require('./icons.json');

/** Ikon sebagai teks <svg> (aman: nama hanya dari kode / daftar yang dikenal). */
function icon(name, cls = '') {
  const d = DATA[name];
  if (d == null) return '';
  const fill = d[0] === 'F';
  return `<svg xmlns="http://www.w3.org/2000/svg" class="ic${cls ? ` ${cls}` : ''}" viewBox="0 0 24 24" aria-hidden="true" focusable="false" ${
    fill ? 'fill="currentColor" stroke="none">' : 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">'
  }${fill ? d.slice(1) : d}</svg>`;
}

const has = (name) => Object.hasOwn(DATA, name);

module.exports = { icon, has };
