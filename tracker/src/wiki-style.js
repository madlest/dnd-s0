// wiki-style.js — gaya (CSS) wiki DI LUAR markdown (keputusan pemilik repo 2026-11-30: per halaman + satu gaya dunia).
//   halaman tracker : wiki_pages.style_css
//   Class Lists     : kv 'classlist_style'
//   gaya dunia      : kv 'wiki_style:<worldId>' (semua halaman wiki dunia itu, termasuk Kompendium & panduan)
// Keamanan: hanya penyunting (DM/Admin) yang menyimpan. CSS diperiksa (tanpa @import / url() / escape "\" / "<"),
// lalu SETIAP selektor dibatasi ke isi halaman (SCOPE), jadi tidak bisa mengubah tampilan tracker di luar isi wiki.
// ".markdown-body" (gaya HackMD) otomatis diarahkan ke isi halaman.
const { db } = require('./db');
const { DefError } = require('./defs');
require('./wiki-db'); // tabel wiki_pages harus ada sebelum kolom style_css ditambahkan

const SCOPE = '.wiki-user-css';
const MAX = 20000;

for (const [col, def] of [['style_css', "TEXT NOT NULL DEFAULT ''"]]) {
  if (!db.prepare('PRAGMA table_info(wiki_pages)').all().some((c) => c.name === col)) db.exec(`ALTER TABLE wiki_pages ADD COLUMN ${col} ${def}`);
}
const q = {
  kvGet: db.prepare('SELECT value FROM kv WHERE key = ?'),
  kvSet: db.prepare('INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value'),
  kvDel: db.prepare('DELETE FROM kv WHERE key = ?'),
  pageGet: db.prepare('SELECT style_css FROM wiki_pages WHERE world_id = ? AND note_id = ?'),
  pageSet: db.prepare('UPDATE wiki_pages SET style_css = ? WHERE world_id = ? AND note_id = ?'),
};

/** Periksa CSS dari penyunting. Kosong boleh. */
function clean(css, what = 'Gaya') {
  const s = String(css ?? '').replace(/\r\n?/g, '\n').trim();
  if (s.length > MAX) throw new DefError(`${what} terlalu panjang (maks. ${MAX / 1000} ribu huruf).`);
  const bad = [
    [/@import/i, '@import'], [/url\s*\(/i, 'url(…)'], [/image-set\s*\(/i, 'image-set(…)'], [/expression\s*\(/i, 'expression(…)'], [/javascript:/i, 'javascript:'],
    [/\\/, 'tanda \\ (escape)'], [/</, 'tanda <'], [/@font-face/i, '@font-face'], [/behavior\s*:|-moz-binding/i, 'behavior/binding'],
  ].find(([re]) => re.test(s));
  if (bad) throw new DefError(`${what}: ${bad[1]} tidak diizinkan (gaya tidak boleh memuat file/situs luar).`);
  let depth = 0;
  for (const ch of s.replace(/\/\*[\s\S]*?\*\//g, '')) {
    if (ch === '{') depth++;
    else if (ch === '}' && --depth < 0) break;
  }
  if (depth !== 0) throw new DefError(`${what}: kurung kurawal { } tidak seimbang.`);
  return s;
}

/** Pisah selektor di koma tingkat atas (koma di dalam :is(...) tidak dipisah). */
function splitSelectors(text) {
  const out = [];
  let cur = '';
  let par = 0;
  for (const ch of text) {
    if (ch === '(') par++;
    else if (ch === ')') par--;
    if (ch === ',' && par === 0) { out.push(cur); cur = ''; } else cur += ch;
  }
  out.push(cur);
  return out.map((x) => x.trim()).filter(Boolean);
}
function scopeSelector(s, scope) {
  let x = s.replace(/^(?:html|body|:root)\b\s*/i, `${scope} `).replace(/\.(?:markdown-body|wiki-content)\b/g, scope).trim();
  if (!x.startsWith(scope)) x = `${scope} ${x}`;
  return x.replace(/\s+/g, ' ');
}

/**
 * Batasi semua aturan CSS ke `scope`. @media / @supports dipertahankan (isinya ikut dibatasi); @-rule lain dibuang.
 * Masukan dianggap sudah lolos clean().
 */
function scope(css, sc = SCOPE) {
  const src = String(css || '').replace(/\/\*[\s\S]*?\*\//g, '');
  let i = 0;
  const readUntil = (stops) => { const start = i; while (i < src.length && !stops.includes(src[i])) i++; return src.slice(start, i); };
  const skipBlock = () => { let d = 0; for (; i < src.length; i++) { if (src[i] === '{') d++; else if (src[i] === '}' && --d === 0) { i++; return; } } };
  function rules() {
    let out = '';
    while (i < src.length) {
      const pre = readUntil(['{', '}']).trim();
      if (i >= src.length) break;
      if (src[i] === '}') { i++; break; } // akhir blok @media
      if (/^@(media|supports)\b/i.test(pre)) { i++; out += `${pre}{${rules()}}`; continue; }
      if (pre.startsWith('@') || !pre) { skipBlock(); continue; }
      i++; // '{'
      const decl = readUntil(['}']);
      i++;
      out += `${splitSelectors(pre).map((s) => scopeSelector(s, sc)).join(', ')}{${decl.trim()}}\n`;
    }
    return out;
  }
  return rules();
}

/** Pisahkan blok <style>…</style> dari markdown: { body, css }. Blok kode ``` tidak disentuh. */
function splitStyle(text) {
  const css = [];
  const out = [];
  let fence = null;
  let inStyle = false;
  for (const line of String(text || '').split('\n')) {
    const f = /^\s*(`{3,}|~{3,})/.exec(line);
    if (!inStyle && f) { if (!fence) fence = f[1][0]; else if (f[1][0] === fence) fence = null; }
    if (fence) { out.push(line); continue; }
    if (!inStyle && /^\s*<style[\s>]/i.test(line)) {
      inStyle = true;
      const rest = line.replace(/^\s*<style[^>]*>/i, '');
      if (/<\/style>/i.test(rest)) { css.push(rest.replace(/<\/style>[\s\S]*$/i, '')); inStyle = false; } else if (rest.trim()) css.push(rest);
      continue;
    }
    if (inStyle) {
      if (/<\/style>/i.test(line)) { css.push(line.replace(/<\/style>[\s\S]*$/i, '')); inStyle = false; } else css.push(line);
      continue;
    }
    out.push(line);
  }
  // Baris kosong berlebih di awal (bekas <style> di paling atas) dirapikan.
  const body = out.join('\n').replace(/^\s*\n/, '');
  const dedent = (lines) => { const ind = Math.min(...lines.filter((l) => l.trim()).map((l) => /^\s*/.exec(l)[0].length)); return lines.map((l) => l.slice(Number.isFinite(ind) ? ind : 0)); };
  return { body, css: dedent(css).join('\n').trim() };
}

// ===== Simpan / baca =====
const worldKey = (worldId) => `wiki_style:${worldId}`;
const getWorld = (worldId) => q.kvGet.get(worldKey(worldId))?.value ?? '';
function setWorld(worldId, css) {
  const c = clean(css, 'Gaya dunia');
  if (c) q.kvSet.run(worldKey(worldId), c); else q.kvDel.run(worldKey(worldId));
  return c;
}
const getClassList = () => q.kvGet.get('classlist_style')?.value ?? '';
function setClassList(css) {
  const c = clean(css, 'Gaya halaman');
  if (c) q.kvSet.run('classlist_style', c); else q.kvDel.run('classlist_style');
  return c;
}
const getPage = (worldId, noteId) => q.pageGet.get(worldId, String(noteId))?.style_css ?? '';
function setPage(worldId, noteId, css) {
  const c = clean(css, 'Gaya halaman');
  q.pageSet.run(c, worldId, String(noteId));
  return c;
}

/** CSS siap pakai (sudah dibatasi) untuk satu halaman: gaya dunia dulu, lalu gaya halaman (menimpa). */
function cssFor(worldId, pageCss = '') {
  const parts = [getWorld(worldId), pageCss].filter((x) => x && x.trim());
  if (!parts.length) return '';
  try { return parts.map((p) => scope(p)).join('\n'); } catch { return ''; }
}

/** Gaya halaman yang hanya berlaku di dalam satu kotak (Class Lists: kotak aturan di halaman Class, bukan kartu-kartunya). */
function cssInside(css, inside) {
  if (!css || !css.trim()) return '';
  try { return scope(css).split(SCOPE).join(`${SCOPE} ${inside}`); } catch { return ''; }
}

module.exports = { SCOPE, cssInside, clean, scope, splitStyle, getWorld, setWorld, getPage, setPage, getClassList, setClassList, cssFor };
