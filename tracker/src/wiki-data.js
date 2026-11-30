// wiki-data.js — halaman wiki yang dibuat dari DATABASE (TODO 9 tahap A, gaya "ensiklopedia" seperti Kanka):
//   class            daftar class per grup (Melee / Ranged / Extra)
//   class-<nama>     satu class: kotak Stats + bagian lain (Senjata, Item awal) di samping, skill sebagai kartu
//   skill            semua skill per class (tabel ringkas)
//
// Isi dari skills.js (class_defs/skill_defs/boost_defs/feat_defs, kolom *_md = markdown asli).
// HANYA skill dari Class Lists (source 'classlist'): Extra Skill (spoiler) dan skill buatan DM TIDAK PERNAH masuk.
// Teks berformat diubah ke HTML lewat ctx.md (render wiki.js: aman, tanpa HTML mentah; :::dm dll. tetap berlaku).
// Semua teks lain di-escape di sini.
const skills = require('./skills');
const defs = require('./defs');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const slugOf = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
/** Id heading seperti HackMD (sama dengan wiki.js), untuk daftar isi & link #Bagian. */
const hid = (text) => String(text).trim().replace(/\s+/g, '-').replace(/[!"#$%&'()*+,./:;<=>?@[\\\]^`{|}~]/g, '');
const signed = (n) => (n == null ? null : n > 0 ? `+${n}` : String(n));

const GROUPS = ['Melee', 'Ranged', 'Extra'];
const CLASS_INDEX = 'class';
const SKILL_INDEX = 'skill';
const CLASS_PREFIX = 'class-';

/** Label slot singkat: Passive → PASIF, Cantrip 1 → C1, Spell Tier 2 → T2. */
function slotShort(slot) {
  const s = String(slot || '');
  if (/^passive$/i.test(s)) return 'PASIF';
  const c = /^cantrip\s*(\d+)/i.exec(s);
  if (c) return `C${c[1]}`;
  const t = /tier\s*(\d+)/i.exec(s);
  if (t) return `T${t[1]}`;
  return s.toUpperCase();
}
const costOf = (s) => [s.mp && `${s.mp} MP`, s.hp && `${s.hp} HP`].filter(Boolean).join(' + ');

/** Data class & skill dunia ini (hanya yang boleh dilihat semua orang). */
function load(worldId) {
  const w = skills.ruleWorld(worldId);
  if (w == null) return { classes: [], skills: [], boosts: new Map(), feats: new Map() };
  const classes = skills.q.classes.all(w).filter((c) => !c.missing);
  const list = skills.q.skillsOf.all(w, 'classlist').filter((s) => !s.missing); // BUKAN 'extra' / 'manual'
  const ids = new Set(list.map((s) => s.id));
  const by = (rows) => {
    const m = new Map();
    for (const r of rows) if (ids.has(r.skill_id)) { if (!m.has(r.skill_id)) m.set(r.skill_id, []); m.get(r.skill_id).push(r); }
    return m;
  };
  return { classes, skills: list, boosts: by(skills.q.boosts.all(w)), feats: by(skills.q.feats.all(w)) };
}

/** Halaman data yang ada untuk dunia ini (untuk daftar menu & pencarian). */
function pages(worldId) {
  const d = load(worldId);
  if (!d.classes.length) return [];
  const cls = d.classes.map((c) => ({ id: `${CLASS_PREFIX}${slugOf(c.name)}`, title: c.name, data: 'class', name: c.name }));
  return [
    { id: CLASS_INDEX, title: 'Class', data: 'class-index', icon: '⚔', count: d.classes.length, children: cls },
    { id: SKILL_INDEX, title: 'Skill', data: 'skill-index', icon: '✨', count: d.skills.length, children: [] },
  ];
}

/**
 * Nama status dunia ini di teks HTML → <span class="stl …" data-tip="…"> (keterangan muncul saat disorot / diketuk).
 * Hanya teks di luar tag dan di luar <a>…</a>. Huruf besar/kecil harus sama (status ditulis kapital).
 */
function linkStatuses(html, statuses) {
  if (!statuses.length) return html;
  const byName = new Map(statuses.map((s) => [s.name, s]));
  const names = [...byName.keys()].sort((a, b) => b.length - a.length).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const re = new RegExp(`(^|[^\\p{L}\\p{N}])(${names.join('|')})(?![\\p{L}\\p{N}])`, 'gu');
  let inA = 0;
  return html.split(/(<[^>]+>)/).map((part) => {
    if (part.startsWith('<')) {
      if (/^<a[\s>]/i.test(part)) inA += 1;
      else if (/^<\/a>/i.test(part)) inA = Math.max(0, inA - 1);
      return part;
    }
    if (inA) return part;
    return part.replace(re, (all, pre, name) => {
      const s = byName.get(name);
      const tip = [s.category && `${s.name} · ${s.category}`, s.desc].filter(Boolean).join('\n') || s.name;
      return `${pre}<span class="stl ${s.groupCls}" tabindex="0" data-tip="${esc(tip)}">${name}</span>`;
    });
  }).join('');
}

/** Kelas warna status (sama dengan statusGroupOf di common.js). */
function groupCls(category) {
  const c = String(category || '').toLowerCase();
  if (/\bdot\b|damage over time/.test(c)) return 'st-dot';
  if (/debuff/.test(c)) return 'st-debuff';
  if (/mekanik/.test(c)) return 'st-class';
  if (/buff/.test(c) || !c) return 'st-buff';
  if (/kondisi/.test(c)) return 'st-kondisi';
  return 'st-other';
}

/**
 * Buat satu halaman data.
 * @param {object} meta dari pages() (atau anaknya)
 * @param {object} ctx { worldId, md(text) → html, chars: [{ id, title, char }] }
 * @returns {{ html, toc, tags, head }} head = { alias, chips: [{ text, cls }], crumb: [{ text, id }] }
 */
function build(meta, ctx) {
  const d = load(ctx.worldId);
  const statuses = defs.statuses(ctx.worldId).map((s) => ({ name: s.name, category: s.category, desc: s.desc, groupCls: groupCls(s.category) }));
  const md = (text) => linkStatuses(ctx.md(text || ''), statuses);
  md.plain = (text) => linkStatuses(esc(text), statuses); // teks polos (data lama tanpa markdown)
  if (meta.data === 'class-index') return classIndex(d);
  if (meta.data === 'skill-index') return skillIndex(d);
  const c = d.classes.find((x) => x.name === meta.name);
  if (!c) return { html: '<p class="muted">Class ini tidak ada lagi.</p>', toc: [], tags: [], head: {} };
  return classPage(c, d, md, ctx);
}

function classIndex(d) {
  const toc = [];
  const out = ['<div class="ent-index">'];
  for (const g of [...GROUPS, '']) {
    const list = d.classes.filter((c) => (g ? c.grp === g : !GROUPS.includes(c.grp)));
    if (!list.length) continue;
    const title = g || 'Lainnya';
    toc.push({ level: 2, text: title, id: hid(title) });
    out.push(`<h2 id="h-${esc(hid(title))}">${esc(title)}</h2>`, '<div class="ent-cards">');
    for (const c of list) {
      const n = d.skills.filter((s) => s.cls === c.name).length;
      out.push(`<a class="ent-card" href="#${CLASS_PREFIX}${slugOf(c.name)}"><strong>${esc(c.name)}</strong>${c.alias ? ` <span class="ent-alias">// ${esc(c.alias)}</span>` : ''}`
        + `<span class="ent-card-stats"><span>HP <b>${c.hp_max}</b></span><span>MP <b>${c.mp_max}</b></span>${c.ac != null ? `<span>AC <b>${c.ac}</b></span>` : ''}</span>`
        + `<span class="ent-card-n">${n} skill</span></a>`);
    }
    out.push('</div>');
  }
  out.push('</div>');
  return { html: out.join(''), toc, tags: ['class'], head: { chips: [{ text: `${d.classes.length} class` }] } };
}

function skillIndex(d) {
  const toc = [];
  const out = ['<div class="ent-index">'];
  for (const c of d.classes) {
    const list = d.skills.filter((s) => s.cls === c.name);
    if (!list.length) continue;
    toc.push({ level: 2, text: c.name, id: hid(c.name) });
    out.push(`<h2 id="h-${esc(hid(c.name))}">${esc(c.name)}</h2>`, '<table class="ent-table"><tbody>');
    for (const s of list) {
      out.push(`<tr><td class="ent-slot"><span class="slot">${esc(slotShort(s.slot))}</span></td>`
        + `<td><a href="#${CLASS_PREFIX}${slugOf(c.name)}/${encodeURIComponent(hid(s.name))}">${esc(s.name)}</a></td>`
        + `<td class="ent-cost">${costOf(s) ? `<span class="cost">${esc(costOf(s))}</span>` : ''}</td></tr>`);
    }
    out.push('</tbody></table>');
  }
  out.push('</div>');
  return { html: out.join(''), toc, tags: ['skill'], head: { chips: [{ text: `${d.skills.length} skill` }] } };
}

function classPage(c, d, md, ctx) {
  const toc = [{ level: 2, text: 'Skill', id: 'Skill' }];
  const list = d.skills.filter((s) => s.cls === c.name);
  const main = [];
  if (c.intro_md) main.push(`<div class="ent-lead">${md(c.intro_md)}</div>`);
  main.push('<h2 id="h-Skill">Skill</h2>');
  if (!list.length) main.push('<p class="muted">Belum ada skill.</p>');
  for (const s of list) {
    toc.push({ level: 3, text: s.name, id: hid(s.name) });
    const passive = /^passive$/i.test(s.slot);
    const cost = costOf(s);
    const body = s.descr_md ? md(s.descr_md) : s.descr ? `<p>${md.plain(s.descr)}</p>` : '';
    const boosts = d.boosts.get(s.id) || [];
    const feats = d.feats.get(s.id) || [];
    const parts = [`<section class="ent-skill${passive ? ' pasif' : ''}">`,
      `<div class="ent-skill-h"><span class="slot">${esc(slotShort(s.slot))}</span><h3 id="h-${esc(hid(s.name))}">${esc(s.name)}</h3>${cost ? `<span class="cost">${esc(cost)}</span>` : ''}</div>`,
      `<div class="ent-skill-body">${body}</div>`];
    if (boosts.length) {
      const pick = boosts.filter((b) => !b.repeatable).length > 1 ? 'Boost (pilih satu)' : 'Boost';
      parts.push(`<details class="ent-fold"><summary>${pick}</summary><ul>${boosts.map((b) => {
        const label = b.repeatable ? `Per ${b.mp} MP` : `+${b.mp} MP`;
        const text = b.effect_md ? md(b.effect_md).replace(/^<p>([\s\S]*)<\/p>\s*$/, '$1') : md.plain(b.effect);
        return `<li><span class="mp">${label}</span> ${text}</li>`;
      }).join('')}</ul></details>`);
    }
    for (const f of feats) {
      parts.push(`<details class="ent-fold"><summary>Feat${f.level ? ` (buka di level ${f.level})` : ''}</summary>${f.effect_md ? md(f.effect_md) : `<p>${md.plain(f.effect)}</p>`}</details>`);
    }
    parts.push('</section>');
    main.push(parts.join(''));
  }

  // Kotak info di samping: stats + bagian lain dari Class Lists (### Senjata, ### Item, …) + karakter class ini.
  const stat = (label, value, wide) => (value == null || value === '' ? '' : `<div${wide ? ' class="wide"' : ''}><small>${esc(label)}</small><b>${value}</b></div>`);
  const atk = [c.atk_melee != null && `${esc(signed(c.atk_melee))} <i>Melee</i>`, c.atk_ranged != null && `${esc(signed(c.atk_ranged))} <i>Ranged</i>`].filter(Boolean).join(' · ');
  const info = ['<aside class="ent-info"><h3 class="ent-info-h">Stats awal</h3><div class="ent-stats">',
    stat('HP', c.hp_max), stat('MP', c.mp_max), stat('AC', c.ac), stat('INIT', esc(signed(c.init) ?? '')),
    stat('ATK', atk, !!(c.atk_melee != null && c.atk_ranged != null)), stat('DEF', esc(signed(c.def) ?? '')),
    stat('Gerakan', c.move_feet != null ? `${c.move_feet} <i>Feet</i>` : null, true), stat('Jangkauan', esc(c.reach), true),
    '</div>'];
  for (const sec of String(c.more_md || '').split(/^###\s+/m).map((x) => x.trim()).filter(Boolean)) {
    const nl = sec.indexOf('\n');
    const title = nl < 0 ? sec : sec.slice(0, nl);
    const body = nl < 0 ? '' : sec.slice(nl + 1);
    if (/^extra\s*skills?\b/i.test(title)) continue; // pengaman ganda: Extra Skill tidak pernah tampil
    info.push(`<div class="ent-rel"><small>${esc(title)}${/^(senjata|item)$/i.test(title.trim()) ? ' awal' : ''}</small>${md(body)}</div>`);
  }
  const chars = (ctx.chars || []).filter((p) => p.char && p.char.class === c.name);
  if (chars.length) info.push(`<div class="ent-rel"><small>Karakter</small><p>${chars.map((p) => `<a href="#${encodeURIComponent(p.id)}">${esc(p.title)}</a>`).join(' · ')}</p></div>`);
  info.push('</aside>');

  return {
    html: `<div class="ent"><div class="ent-main">${main.join('')}</div>${info.join('')}</div>`,
    toc,
    tags: ['class', slugOf(c.grp || 'lainnya')].filter(Boolean),
    head: { alias: c.alias || '', chips: c.grp ? [{ text: c.grp, cls: 'grp' }] : [], crumb: [{ text: 'Class', id: CLASS_INDEX }, ...(c.grp ? [{ text: c.grp, id: `${CLASS_INDEX}/${hid(c.grp)}` }] : [])] },
  };
}

module.exports = { pages, build, linkStatuses, slotShort, CLASS_INDEX, SKILL_INDEX };
