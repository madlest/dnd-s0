// starter-kit.js — senjata & item awal karakter baru (pemilik repo 2026-12-26: senjata juga memakan slot item box).
// Sumbernya dokumen class di wiki: bagian "### Senjata Awal" dan "### Item Awal" (class_defs.more_md); tidak ada tabel sendiri.
//   * Pedang — Melee, 1d10 damage.       → 1 Pedang
//   * 5x Healing Herb (+15 HP)           → 5 Healing Herb   (0x = tidak diberikan)
//   * 20 Gold                            → dompet (nama/singkatan mata uang campaign di dunia ini, atau "uang")
// Nama dicocokkan PERSIS (huruf besar/kecil bebas) dengan tab Data → Item; yang belum terdaftar tetap diberikan dengan nama itu
// dan disebutkan ke DM. Nama yang mirip sengaja tidak ditebak ("Crossbow" bukan "Crossbow Kecil").
const defs = require('./defs');
const skills = require('./skills');

const HEAD = /^#{3,6}\s+(senjata|item)(?:\s+awal)?\s*$/i;

/** Teks tanpa tanda markdown: **tebal**, ==sorot==, ++garis++, [teks](link). */
const plain = (s) => s
  .replace(/<!--[\s\S]*?-->/g, '')
  .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/\[\[(?:[a-z]+:)?([^\]|#]+)[^\]]*\]\]/gi, '$1')
  .replace(/<[^>]+>/g, '')
  .replace(/\*\*|==|\+\+|~~|`|\\/g, '')
  .trim();

/** Baca bagian Senjata & Item → [{ name, qty, times, kind }]. times = ditulis "5x" (bukan "20 Gold"). */
function parse(md) {
  const out = [];
  let kind = null;
  for (const raw of String(md || '').split('\n')) {
    if (/^#{1,6}\s/.test(raw)) { const m = raw.match(HEAD); kind = m ? m[1].toLowerCase() : null; continue; }
    const li = kind && raw.match(/^[*+-]\s+(.+)$/); // hanya butir tingkat pertama; anak butir = keterangan
    if (!li) continue;
    const text = plain(li[1]);
    const m = text.match(/^(?:(\d{1,4})\s*([x×])?\s+)?(.+)$/i);
    // Nama = sampai tanda pisah pertama: " — ", " - ", " (", ":" .
    const name = m[3].split(/\s+[—–-]\s+|\s*\(|\s*:\s*/)[0].replace(/[*.,;\s]+$/, '').trim().slice(0, 60);
    if (name) out.push({ name, qty: m[1] === undefined ? 1 : Number(m[1]), times: !!m[2], kind });
  }
  return out;
}

/**
 * Senjata & item awal satu class.
 * @returns {{ items: { name, qty, kind, known }[], money: number }}
 */
function kitOf(worldId, className) {
  const cls = skills.q.classes.all(skills.ruleWorld(worldId) ?? -1).find((c) => !c.missing && c.name === className);
  const known = new Map(defs.items(worldId).map((i) => [i.name.toLowerCase(), i.name]));
  const coins = new Set(defs.currencyWords(worldId).map((w) => String(w).toLowerCase()));
  const items = new Map();
  let money = 0;
  for (const e of parse(cls && cls.more_md)) {
    if (!e.qty) continue;
    const key = e.name.toLowerCase();
    if (!e.times && coins.has(key)) { money += e.qty; continue; }
    const cur = items.get(key);
    if (cur) cur.qty += e.qty;
    else items.set(key, { name: known.get(key) || e.name, qty: e.qty, kind: e.kind, known: known.has(key) });
  }
  return { items: [...items.values()], money };
}

module.exports = { parse, kitOf };
