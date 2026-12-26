// unlockable.js — "Unlockable Skill" (dulu Extra Skill; terbuka di wiki sejak 2026-12-26) dari note Class Lists → skill sumber 'extra'.
//
// Diimpor DM lewat tab Data → Skill → "Impor Unlockable Skill" (link HackMD / teks), tidak pernah lewat Class Lists di tracker
// (di sana bagian ini ditolak). Setelah impor pertama, sumbernya = note (kv extra_owner = 'note'): tab ExtraSkill Sheet tidak
// dipakai lagi supaya tidak saling menimpa. Skill dikenali dari Class + Nama → yang sudah dimiliki karakter tetap menempel.
// Format: di bawah "### Unlockable Skill", ":::spoiler Level N", baris "* Nama (biaya) : deskripsi".
// biaya: Tier 1–3 · Gratis · Pasif · "25% HP, min. 10 HP". Versi "… Ex" menempel di skill dasarnya (x.ex, kolom ex_json) →
// penanda "Upgradable" di wiki, kartu, dan tab Data yang membuka isinya. Diambil per karakter lewat actions.skillUpgrade (butuh skill dasarnya).
const { db } = require('./db');
const { plain } = require('./classlist');
const { isSpoilerHead } = require('./spoiler-head');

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
  let group = false; let cls = null; let on = false; let level = null;
  lines.forEach((line, n) => {
    const h = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (h) {
      if (h[1].length === 1) { group = /^(melee|ranged|extra)$/i.test(h[2].trim()); cls = null; }
      if (h[1].length === 2) cls = group ? h[2].split('//')[0].trim() : null;
      if (h[1].length <= 3) { on = h[1].length === 3 && !!cls && isSpoilerHead(h[2]); level = null; }
      return;
    }
    if (!on) return;
    const sp = /^:::\s*spoiler\s*(.*)$/i.exec(line.trim());
    if (sp) { level = Number(/level\s*(\d+)/i.exec(sp[1])?.[1]) || null; return; }
    if (!/^\s*[*-]\s+\S/.test(line)) return;
    const m = /^\s*[*-]\s+(.+?)\s*\(([^()]*)\)\s*[*_]*\s*:\s*(.*)$/.exec(line);
    const name = m && plain(m[1]).replace(/[*_]/g, '').trim();
    const cost = m && readCost(m[2]);
    if (!cost || !name) { warnings.push(`baris ${n + 1}: ${cls}: tidak terbaca "${plain(line).slice(0, 60)}"`); return; }
    const isEx = /\sEx$/i.test(name);
    if ((isEx ? exes : list).some((x) => x.cls === cls && x.name.toLowerCase() === name.toLowerCase())) { warnings.push(`baris ${n + 1}: ${cls}/${name} dobel, dilewati`); return; }
    if (cost.unsure) warnings.push(`baris ${n + 1}: ${cls}/${name}: "${m[2].trim()}" tanpa tier, dianggap Tier ${cost.tier}`);
    const text = m[3].replace(/<(ins|u)>(.*?)<\/\1>/gi, '++$2++').trim(); // garis bawah HTML di note → tanda wiki tracker
    (isEx ? exes : list).push({ cls, level, name, mp: 0, tier: cost.tier, passive: cost.passive, hpPct: cost.hpPct, hpMin: cost.hpMin, desc: plain(text).replace(/\+\+(\S.*?)\+\+/g, '$1').slice(0, 1000), descMd: text.slice(0, 2000) });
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
 * Impor (apply = false: hanya ringkasan). p = { link } atau { text }.
 * @returns {{ total, added, gone, warnings, upgrades, applied }}
 */
async function run(worldId, p, actor) {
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
  if (p.apply) db.transaction(() => { skills.importExtra(worldId, list, actor); kvSet.run(); })();
  return {
    total: list.length, added: list.filter((x) => !had.has(key(x))).map((x) => `${x.cls}/${x.name}`),
    gone: now.filter((x) => !next.has(key(x))).map((x) => `${x.cls}/${x.name}`), warnings: warnings.slice(0, 50), upgrades: list.filter((x) => x.ex).map((x) => `${x.cls}/${x.ex.name}`), applied: !!p.apply,
  };
}

module.exports = { parse, run, owned, UnlockError };
