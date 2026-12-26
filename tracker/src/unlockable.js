// unlockable.js — "Unlockable Skill" (dulu Extra Skill; terbuka di wiki sejak 2026-12-26) dari note Class Lists → skill sumber 'extra'.
//
// Ditulis di Class Lists tracker (editor yang sama dengan skill lain): setiap kali Class Lists disimpan, bagian ini ikut dibaca
// (classlist-source.js → fromText/store). "Impor Unlockable Skill" (tab Data → Skill, link HackMD / teks) = menyalin bagian itu dari
// note lain ke Class Lists tracker (mergeText). Setelah tersimpan, sumbernya = Class Lists (kv extra_owner = 'note'): tab
// ExtraSkill Sheet tidak dipakai lagi supaya tidak saling menimpa. Skill dikenali dari Class + Nama → yang sudah dimiliki karakter tetap menempel.
// Format: di bawah "### Unlockable Skill", ":::spoiler Level N", baris "* Nama (biaya) : deskripsi".
// Versi upgrade ditulis di bagian sendiri, "### Upgraded Skill" (format sama); yang masih tercampur di Unlockable Skill tetap terbaca.
// biaya: Tier 1–3 · Gratis · Pasif · "25% HP, min. 10 HP". Versi "… Ex" menempel di skill dasarnya (x.ex, kolom ex_json) →
// penanda "Upgradable" di wiki, kartu, dan tab Data yang membuka isinya. Diambil per karakter lewat actions.skillUpgrade (butuh skill dasarnya).
const { db } = require('./db');
const { plain } = require('./classlist');
const { isSpoilerHead, isUpgradeHead, hasSpoilerHead } = require('./spoiler-head');

db.exec('CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
const kvGet = db.prepare("SELECT value FROM kv WHERE key = 'extra_owner'");
const kvSet = db.prepare("INSERT INTO kv (key, value) VALUES ('extra_owner', 'note') ON CONFLICT (key) DO UPDATE SET value = 'note'");
const owned = () => kvGet.get()?.value === 'note';

/** "Tier 2" / "Gratis" / "Pasif" / "25% HP, min. 10 HP" → { tier, passive, hpPct, hpMin, unsure } atau null. */
function readCost(text) {
  const t = String(text).trim();
  const base = { tier: 0, passive: false, hpPct: null, hpMin: null, unsure: false };
  let m = /^tier\s*([1-3])$/i.exec(t);
  if (m) return { ...base, tier: Number(m[1]) };
  if (/^pasif\b|^passive\b/i.test(t)) return { ...base, passive: true };
  if (/^gratis\b/i.test(t)) return base;
  m = /^(\d{1,3})\s*MP$/i.exec(t); // dunia yang masih memakai MP
  if (m) return { ...base, mp: Number(m[1]) };
  m = /^(\d{1,2})\s*%\s*HP(?:\s*,\s*min\.?\s*(\d{1,3})\s*HP)?$/i.exec(t);
  if (m) return { ...base, hpPct: Number(m[1]), hpMin: m[2] ? Number(m[2]) : 0 };
  // TODO(rules): "(2 Charge)" tidak menyebut tier. Skill yang sama di class lain tertulis "Tier 2", jadi dianggap Tier 2.
  if (/^2\s*charge$/i.test(t)) return { ...base, tier: 2, unsure: true };
  return null;
}

/** @returns {{ list: object[], warnings: string[] }} */
function parse(markdown) {
  const lines = String(markdown).replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, '')).split(/\r?\n/);
  const list = []; const warnings = []; const exes = [];
  let group = false; let cls = null; let on = false; let up = false; let level = null;
  lines.forEach((line, n) => {
    const h = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (h) {
      if (h[1].length === 1) { group = /^(melee|ranged|extra)$/i.test(h[2].trim()); cls = null; }
      if (h[1].length === 2) cls = group ? h[2].split('//')[0].trim() : null;
      if (h[1].length <= 3) { on = h[1].length === 3 && !!cls && isSpoilerHead(h[2]); up = on && isUpgradeHead(h[2]); level = null; }
      return;
    }
    if (!on) return;
    const sp = /^:::\s*spoiler\s*(.*)$/i.exec(line.trim());
    if (sp) { level = Number(/level\s*(\d+)/i.exec(sp[1])?.[1]) || null; return; }
    if (!/^\s*[*-]\s+\S/.test(line)) return;
    const m = /^\s*[*-]\s+(.+?)\s*\(([^()]*)\)\s*[*_]*\s*:\s*(.*)$/.exec(line);
    // "Nama\*" / "Nama \*Ex" = tanda upgradable penulis note (2026-12-26), bukan bagian nama.
    let name = m && plain(m[1].replace(/\\([*_])/g, ' ')).replace(/[*_\\]/g, '').replace(/\s+/g, ' ').trim();
    const cost = m && readCost(m[2]);
    if (!cost || !name) { warnings.push(`baris ${n + 1}: ${cls}: tidak terbaca "${plain(line).slice(0, 60)}"`); return; }
    if (up && !/\sEx$/i.test(name)) name += ' Ex'; // di bagian Upgraded Skill akhiran "Ex" boleh tidak ditulis
    const isEx = /\sEx$/i.test(name);
    if ((isEx ? exes : list).some((x) => x.cls === cls && x.name.toLowerCase() === name.toLowerCase())) { warnings.push(`baris ${n + 1}: ${cls}/${name} dobel, dilewati`); return; }
    if (cost.unsure) warnings.push(`baris ${n + 1}: ${cls}/${name}: "${m[2].trim()}" tanpa tier, dianggap Tier ${cost.tier}`);
    const text = m[3].replace(/<(ins|u)>(.*?)<\/\1>/gi, '++$2++').trim(); // garis bawah HTML di note → tanda wiki tracker
    (isEx ? exes : list).push({ cls, level, name, mp: cost.mp || 0, tier: cost.tier, passive: cost.passive, hpPct: cost.hpPct, hpMin: cost.hpMin, desc: plain(text).replace(/\+\+(\S.*?)\+\+/g, '$1').slice(0, 1000), descMd: text.slice(0, 2000) });
  });
  for (const { cls: c, mp, ...ex } of exes) { // "Nama Ex" → upgrade milik "Nama" di class yang sama
    const base = ex.name.replace(/\s+Ex$/i, '').toLowerCase();
    const skill = list.find((x) => x.cls === c && x.name.toLowerCase() === base);
    if (skill) skill.ex = ex;
    else warnings.push(`${c}/${ex.name}: skill dasarnya tidak ditemukan, dilewati`);
  }
  return { list, warnings };
}

class UnlockError extends Error {}

const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
/** Baris teks + keterangannya: { line, h: tingkat judul (0 = bukan), title, cls } — judul di blok kode & komentar tidak dihitung. */
function outline(text) {
  let fence = false; let comment = false; let group = false; let cls = null;
  return String(text).split(/\r?\n/).map((line) => {
    if (!comment && /^\s*(```|~~~)/.test(line)) fence = !fence;
    const h = !fence && !comment ? HEADING.exec(line) : null;
    if (!fence) { // komentar <!-- … --> bisa beberapa baris
      const open = line.lastIndexOf('<!--'); const close = line.lastIndexOf('-->');
      if (open > close) comment = true; else if (close > open) comment = false;
    }
    const level = h ? h[1].length : 0;
    if (level === 1) { group = /^(melee|ranged|extra)$/i.test(h[2].trim()); cls = null; }
    if (level === 2) cls = group ? h[2].split('//')[0].trim() : null;
    return { line, h: level, title: h ? h[2] : '', cls };
  });
}

/**
 * Salin bagian Unlockable Skill & Upgraded Skill dari `note` ke teks Class Lists `text`: bagian lama class itu diganti, letaknya sesudah Base Skills
 * (sebelum ### berikutnya). Bagian lain tidak disentuh.
 */
function mergeText(text, note) {
  const take = new Map(); // nama class (huruf kecil) → baris bagian Unlockable di note
  let on = null;
  for (const r of outline(note)) {
    if (r.h && r.h <= 3) {
      on = r.h === 3 && r.cls && isSpoilerHead(r.title) ? r.cls.toLowerCase() : null;
      if (on) take.set(on, [...(take.has(on) ? [...take.get(on), ''] : []), isUpgradeHead(r.title) ? '### Upgraded Skill' : '### Unlockable Skill']);
      continue;
    }
    if (on) take.get(on).push(r.line);
  }
  const trim = (rows) => { while (rows.length && /^\s*(-{3,})?\s*$/.test(rows[rows.length - 1])) rows.pop(); return rows; };
  const out = []; let skip = false; let pending = null; // pending = class yang bagiannya belum ditulis
  const flush = () => {
    if (!pending) return;
    const rows = trim(take.get(pending)); pending = null;
    const tail = []; while (out.length && /^\s*(-{3,})?\s*$/.test(out[out.length - 1])) tail.unshift(out.pop());
    out.push('', ...rows, '', ...(tail.some((l) => l.trim()) ? ['---', ''] : [])); // garis pemisah antar class tetap di akhir
  };
  let seenSkills = false;
  for (const r of outline(text)) {
    if (r.h && r.h <= 3) {
      skip = false;
      if (r.h < 3) { flush(); seenSkills = false; pending = r.h === 2 && r.cls && take.has(r.cls.toLowerCase()) ? r.cls.toLowerCase() : null; }
      else if (r.cls && isSpoilerHead(r.title)) skip = take.has(r.cls.toLowerCase());
      else if (seenSkills) flush();
      if (/^(default |base )?skills?$/i.test(r.title.trim())) seenSkills = true;
    }
    if (!skip) out.push(r.line);
  }
  flush();
  return `${out.join('\n').replace(/\n{4,}/g, '\n\n\n').trimEnd()}\n`;
}

/**
 * Bagian Unlockable Skill di teks Class Lists → { list | null, warnings }. list null = teks ini tidak memuatnya (atau tidak ada satu pun
 * yang terbaca): daftar di database JANGAN disentuh. `classes` = nama class yang terbaca di teks yang sama.
 */
function fromText(text, classes) {
  if (!hasSpoilerHead(text)) return { list: null, warnings: [] };
  const { list, warnings } = parse(text);
  const known = new Set(classes);
  const ok = list.filter((x) => known.has(x.cls));
  for (const c of new Set(list.filter((x) => !known.has(x.cls)).map((x) => x.cls))) warnings.push(`${c}: class tidak terbaca, Unlockable Skill-nya dilewati`);
  if (!ok.length) return { list: null, warnings: [...warnings, 'Bagian "Unlockable Skill" ada, tapi tidak ada skill yang terbaca. Format: ":::spoiler Level 3", lalu "* Nama (Tier 1) : efek".'] };
  return { list: ok, warnings };
}

/** Tulis ke database dunia pertama + tandai sumbernya Class Lists. @returns {string[]} perubahan */
function store(list, actor) {
  const skills = require('./skills');
  return db.transaction(() => { kvSet.run(); return skills.importExtra(skills.firstWorldId(), list, actor); })();
}
const stored = () => { const skills = require('./skills'); return skills.bundle(skills.firstWorldId()).extraSkills; };

/** Unduh note. Hanya hackmd.io (atau server yang sama dengan CLASSLIST_URL) supaya server tidak bisa disuruh membuka alamat lain. */
async function fetchNote(link) {
  let u;
  try { u = new URL(String(link).trim()); } catch { throw new UnlockError('Link tidak valid.'); }
  const own = process.env.CLASSLIST_URL ? new URL(process.env.CLASSLIST_URL).origin : null;
  if (u.origin !== 'https://hackmd.io' && u.origin !== own) throw new UnlockError('Link harus dari https://hackmd.io.');
  u.search = ''; u.hash = '';
  if (!/\/download\/?$/.test(u.pathname)) u.pathname = `${u.pathname.replace(/\/+$/, '')}/download`;
  let r;
  try { r = await fetch(u, { redirect: 'follow', signal: AbortSignal.timeout(15000) }); } catch { throw new UnlockError('HackMD tidak menjawab.'); }
  if (!r.ok) throw new UnlockError(`HackMD membalas ${r.status} (note privat atau link salah?).`);
  const text = await r.text();
  if (text.length > 1e6 || /^\s*<!doctype html/i.test(text)) throw new UnlockError('Yang terunduh bukan note markdown.');
  return text;
}

/**
 * Impor (apply = false: hanya ringkasan). p = { link } atau { text }. Class Lists di tracker (classList.owned()) → bagiannya disalin ke
 * teks Class Lists (versi baru), jadi sesudahnya diedit di editor yang sama; kalau masih di HackMD → langsung ke database.
 * @returns {{ total, added, gone, warnings, upgrades, applied }}
 */
async function run(worldId, p, actor, { classList = null, author = '' } = {}) {
  const skills = require('./skills');
  if (worldId !== skills.firstWorldId()) throw new UnlockError('Class Lists milik dunia pertama; impor dari campaign dunia itu.');
  const text = p.text ? String(p.text) : await fetchNote(p.link);
  const { list, warnings } = parse(text);
  if (!list.length) throw new UnlockError('Tidak ada Unlockable Skill yang terbaca di note ini.');
  const known = skills.bundle(worldId).classes;
  const bad = [...new Set(list.map((x) => x.cls))].filter((c) => !known[c]);
  if (bad.length) throw new UnlockError(`Class belum ada di Class Lists tracker: ${bad.join(', ')}.`);
  const key = (x) => `${x.cls}/${x.name}`.toLowerCase();
  const now = skills.bundle(worldId).extraSkills;
  const had = new Set(now.map(key)); const next = new Set(list.map(key));
  let merged = null;
  if (p.apply) {
    if (classList && classList.owned()) {
      const cd = require('./class-docs');
      merged = cd.compose(cd.split(mergeText(classList.doc().text, text), classList.docs()).map((d) => ({ ...d, body: cd.upgradesApart(d.body) }))).text; // versi upgrade di note lama masih tercampur
      // Diperiksa dulu: yang terbaca dari teks gabungan harus sama banyaknya dengan yang di note.
      if (parse(merged).list.length < list.length) throw new UnlockError('Bagian Unlockable Skill tidak bisa disisipkan ke Class Lists tracker (nama class di note berbeda?).');
      classList.saveText(merged, { base: classList.version(), author, note: 'Impor Unlockable Skill', force: true });
    }
    store(list, actor);
  }
  return {
    total: list.length, added: list.filter((x) => !had.has(key(x))).map((x) => `${x.cls}/${x.name}`),
    gone: now.filter((x) => !next.has(key(x))).map((x) => `${x.cls}/${x.name}`), warnings: warnings.slice(0, 50), upgrades: list.filter((x) => x.ex).map((x) => `${x.cls}/${x.ex.name}`), applied: !!p.apply, merged,
  };
}

module.exports = { parse, run, owned, fromText, mergeText, store, stored, outline, UnlockError };
