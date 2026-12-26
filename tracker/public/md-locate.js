// md-locate.js — "Edit dari sini": letak teks pratinjau di markdown-nya. Yang dibandingkan hanya huruf & angka, jadi tanda markdown
// (**, ==, tautan, tabel) tidak mengganggu. Tanpa DOM, supaya bisa diuji di Node (test/55-edit-from-preview).
(function () {
  const LETTER = /[\p{L}\p{N}]/u;
  // Bagian markdown yang tidak tampil di pratinjau.
  const HIDDEN = [/^\s*---\n[\s\S]*?\n---(?=\n|$)/g, /<!--[\s\S]*?-->/g, /<style[\s\S]*?<\/style>/gi, /<\/?[a-z][^>\n]*>/gi, /\]\((?:[^()\n]|\([^()\n]*\))*\)/g,
    /\[\[[^\]|\n]*\|/g, /\[\[[a-z]+:/gi, /:(?:ic-[a-z0-9-]+|upgradable):/gi, /\{\{[^}\n]*\}\}/g, /^:::\s*\w+/gm];

  /** Huruf & angka saja (huruf kecil) + letak tiap huruf di teks asalnya. */
  function squeeze(text, hidden) {
    const src = String(text);
    const skip = new Uint8Array(src.length);
    if (hidden) for (const re of HIDDEN) for (const m of src.matchAll(re)) skip.fill(1, m.index, m.index + m[0].length);
    let out = ''; const at = [];
    for (let i = 0; i < src.length; i++) {
      if (skip[i] || !LETTER.test(src[i])) continue;
      const c = src[i].toLowerCase();
      out += c;
      for (let k = 0; k < c.length; k++) at.push(i);
    }
    return { out, at };
  }
  const key = (t) => squeeze(String(t || '')).out;

  /** Semua tempat `needle` muncul; yang mulai di awal kata didahulukan (kalau ada). */
  function hits(src, text, needle) {
    const all = [];
    for (let i = src.out.indexOf(needle); i >= 0; i = src.out.indexOf(needle, i + 1)) all.push(i);
    const whole = all.filter((i) => src.at[i] === 0 || !LETTER.test(text[src.at[i] - 1]));
    const list = whole.length ? whole : all;
    if (needle.endsWith('ex')) return list;
    // "Create Bonfire" jangan tertukar dengan versi upgrade-nya, "Create Bonfire Ex".
    const base = list.filter((i) => !/^[^\p{L}\p{N}\n]{1,8}Ex(?![\p{L}\p{N}])/u.test(text.slice(src.at[i + needle.length - 1] + 1)));
    return base.length ? base : list;
  }

  /**
   * @param {string} markdown isi editor
   * @param {{ text: string, before?: string, after?: string }} sel text = yang disorot (boleh beberapa baris); before = judul terdekat di
   *   atasnya; after = teks sesudahnya. Keduanya hanya untuk memilih kalau teks yang sama muncul di beberapa tempat.
   * @returns {{ from: number, to: number, exact: boolean } | null} exact false = hanya awal teks / judul bagiannya yang ketemu
   */
  function locate(markdown, sel) {
    const text = String(markdown);
    const src = squeeze(text, true);
    const before = key(sel.before); const after = key(sel.after).slice(0, 60);
    const range = (i, n, exact) => ({ from: src.at[i], to: src.at[i + n - 1] + 1, exact });
    const pick = (needle, from = 0) => {
      const list = hits(src, text, needle).filter((i) => i >= from);
      if (list.length < 2) return list.length ? list[0] : -1;
      const heads = before && before !== needle ? hits(src, text, before) : [];
      const score = (i) => {
        let same = 0; // teks sesudahnya cocok berapa huruf (melewati sisa baris: biaya, level, …)
        if (after) { const rest = src.out.slice(i + needle.length, i + needle.length + 200); for (let n = after.length; n >= 6 && !same; n -= 6) if (rest.includes(after.slice(0, n))) same = n; }
        const head = heads.filter((h) => h <= i).pop();
        return [head === undefined ? Infinity : i - head, -same];
      };
      const s = new Map(list.map((i) => [i, score(i)]));
      return list.sort((a, b) => (s.get(a)[0] === s.get(b)[0] ? 0 : s.get(a)[0] - s.get(b)[0]) || s.get(a)[1] - s.get(b)[1] || a - b)[0];
    };
    const whole = key(sel.text);
    if (!whole) return null;
    let i = pick(whole);
    if (i >= 0) return range(i, whole.length, true);
    // Sorotan melewati beberapa baris / memuat label buatan tracker (biaya, "Level 3"): cari baris pertama, lalu baris terakhir sesudahnya.
    const lines = String(sel.text).split(/\n+/).map(key).filter((l) => l.length > 2);
    for (const [n, line] of lines.entries()) {
      i = pick(line);
      if (i < 0) continue;
      const r = range(i, line.length, false);
      for (const last of lines.slice(n + 1).reverse()) {
        const j = src.out.indexOf(last, i + line.length);
        if (j >= 0 && j - i < whole.length * 3 + 200) return { from: r.from, to: src.at[j + last.length - 1] + 1, exact: false };
      }
      return r;
    }
    // Awal teksnya saja (sisanya mis. disisipkan dari database).
    for (let n = Math.min(whole.length, 60); n >= 12; n -= 4) { i = pick(whole.slice(0, n)); if (i >= 0) return range(i, n, false); }
    if (before) { i = hits(src, text, before)[0] ?? -1; if (i >= 0) return range(i, before.length, false); }
    return null;
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { locate };
  else window.MdLocate = { locate };
}());
