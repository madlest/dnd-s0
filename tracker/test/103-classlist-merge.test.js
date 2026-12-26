// Note "Class Lists" dilebur ke Kompendium → Class; Unlockable Skill (+ Ex) diedit di editor Class Lists yang sama; aturan Skill Upgradable
// di wiki dari database. Jalan SETELAH 102 (memakai impor "Unlockable Skill" dari uji itu).
const { parse, mergeText } = require('../src/unlockable');
const { baseSkills } = require('../src/classlist-source');
const NOTE = `---
tags: rules
---
# Class Lists
Pembuka umum.
## Aturan Uji Charge
### Kapasitas
Isi kapasitas, lihat [Warrior](#Warrior--Petarung).
## Melee
- [Warrior](#Warrior--Petarung)
---
# Melee
## Warrior // Petarung
### Stats
| HP | 50/50 |
### Skills
#### Spell Tier 1: Leap
Lompat.
### Unlockable Skill (Beli Pakai Point)
:::spoiler Level 3
* Rahasia Satu (Tier 2) : efek satu
:::
:::spoiler Level 6
* Rahasia Satu Ex (Tier 3) : lebih kuat
:::
### Senjata
* Pedang
---
## Barbarian
### Stats
| HP | 70/70 |
### Skills
#### Cantrip 1: Pukul
Pukul.
`;

module.exports = async (t) => {
  const { codes, check, BASE, WIKI } = t;
  const dm = await t.as(codes.DM);
  const p1 = await t.as(codes.K1);
  const cookie = async (code) => (await t.login(code)).cookie;
  const [dmC, k1C] = [await cookie(codes.DM), await cookie(codes.K1)];
  const req = async (url, c, body) => {
    const r = await fetch(`${BASE}${url}`, body === undefined ? { headers: { cookie: c } }
      : { method: 'POST', headers: { cookie: c, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { status: r.status, ...(await r.json().catch(() => ({}))) };
  };
  const wait = async (cond) => { for (let i = 0; i < 80 && !cond(); i++) await new Promise((r) => setTimeout(r, 25)); return cond(); };
  const extra = (n) => dm.last().rules.extraSkills.find((s) => s.name === n);

  // ===== Teks =====
  check('judul Skills → Base Skills (hanya di dalam class)', /### Base Skills\n#### Spell/.test(baseSkills(NOTE)) && !baseSkills(NOTE).includes('### Skills') && baseSkills('### Skills\n') === '### Skills\n');
  const kosong = NOTE.replace(/### Unlockable[\s\S]*?(?=### Senjata)/, '');
  const gabung = mergeText(kosong, NOTE);
  check('impor menyisipkan bagian sesudah Base Skills', /Lompat\.\n+### Unlockable Skill\n[\s\S]*Rahasia Satu Ex[\s\S]*:::\n+### Senjata/.test(gabung) && parse(gabung).list.length === 1, gabung);
  check('impor ulang mengganti, tidak menggandakan', mergeText(gabung, NOTE) === gabung && (gabung.match(/### Unlockable/g) || []).length === 1);
  check('bagian lain tidak berubah', gabung.replace(/### Unlockable[\s\S]*?(?=### Senjata)/, '').replace(/\n+/g, '\n') === kosong.replace(/\n+/g, '\n'));

  // ===== Note di daftar wiki, sebelum & sesudah dipindah =====
  await fetch(`http://127.0.0.1:${WIKI.fakePort}/_classlist`, { method: 'PUT', body: NOTE });
  await dm.emit2('refreshSources', {});
  const url = (await req('/api/wiki-src/classlist', dmC)).hackmd;
  WIKI.notes['@tim/ClassLists'] = NOTE; WIKI.notes.ClassLists = NOTE;
  const reg = await dm.emit2('defSave', { kind: 'wiki', values: { title: 'Class Lists', linksText: url, folder: 'Uji', visibility: 'semua' } });
  await dm.emit2('defSave', { kind: 'wiki', values: { title: 'Penunjuk Class', linksText: '', folder: 'Uji', visibility: 'semua' } });
  const nav = async (c) => JSON.stringify((await req('/api/wiki', c)).pages || (await req('/api/wiki', c)));
  const ids = [...(await nav(dmC)).matchAll(/"id":"([^"]+)","title":"(Class Lists|Penunjuk Class)"/g)].reduce((o, m) => ({ ...o, [m[2]]: m[1] }), {});
  const noteId = ids['Class Lists'];
  check('masih di HackMD: note tampil biasa di menu', reg.ok && !!noteId && !(await req(`/api/wiki/${encodeURIComponent(noteId)}`, dmC)).moved, JSON.stringify([reg, ids]));
  // komentar lama di bagian "Skills" (class pertama)
  const cm = await req('/api/wiki-comment', k1C, { page: noteId, section: 'Skills', kind: 'umum', body: 'Komentar lama' });
  const mv = await req('/api/wiki-move', dmC, { id: 'classlist' });
  check('pindah ke tracker', mv.ok, JSON.stringify(mv));

  check('note hilang dari menu (DM & pemain)', !(await nav(dmC)).includes(`"${noteId}"`) && !(await nav(k1C)).includes(`"${noteId}"`));
  const old = await req(`/api/wiki/${encodeURIComponent(noteId)}`, k1C);
  check('alamat lama diteruskan ke bagian yang sama', old.moved === 'class' && old.anchors['Warrior--Petarung'] === 'class-warrior' && old.anchors.Skills === 'class-warrior/Skill'
    && old.anchors['Skills-1'] === 'class-barbarian/Skill' && old.anchors['Base-Skills'] === 'class-warrior/Skill' && old.anchors['Spell-Tier-1-Leap'] === 'class-warrior/Leap'
    && old.anchors.Kapasitas === 'class/Kapasitas' && old.anchors.Melee === 'class/Melee', JSON.stringify(old.anchors));
  const wc = JSON.stringify(await req('/api/wiki-panel?page=class-warrior', k1C));
  check('komentar lama ikut pindah ke Base Skills class itu', !cm.ok || (wc.includes('Komentar lama') && /"section":"Skill"/.test(wc)), JSON.stringify([cm, wc]));
  check('komentar bisa dibuat (uji di atas berarti)', !!cm.ok, JSON.stringify(cm));

  const idx = await req('/api/wiki/class', k1C);
  check('halaman Class memuat aturan pembuka, tanpa daftar link lama', /id="h-Aturan-Uji-Charge"/.test(idx.html) && /id="h-Kapasitas"/.test(idx.html) && (idx.html.match(/id="h-Melee"/g) || []).length === 1 && !/<h1/.test(idx.html));
  check('link #Bagian di aturan → halaman class', idx.html.includes('<a href="#class-warrior">Warrior</a>'), idx.html.slice(-900));
  check('aturan Upgradable + tabel dari database', /id="h-Skill-Upgradable"/.test(idx.html) && idx.html.includes('#class-warrior/Rahasia-Satu-Ex') && /skill dasarnya sudah dimiliki/.test(idx.html));
  check('daftar isi halaman Class', ['Skill-Upgradable', 'Aturan-Uji-Charge', 'Melee'].every((x) => idx.toc.some((h) => h.id === x)));
  const war = await req('/api/wiki/class-warrior', dmC);
  check('halaman class: judul Base Skills, tombol Edit satu', war.html.includes('<h2 id="h-Skill">Base Skills</h2>') && war.editLabel === 'Edit' && war.editUrl === '/wiki-edit#class:Warrior');
  const pv = await req('/api/wiki-preview', dmC, { body: `[[Class Lists]] [[Class Lists#Kapasitas]] [a](${url}#Skills)` });
  check('link catatan ke Class Lists → Kompendium', pv.html.includes('href="/wiki#class"') && pv.html.includes('href="/wiki#class/Kapasitas"') && pv.html.includes('href="/wiki#class-warrior/Skill"'), pv.html);
  const pageId = ids['Penunjuk Class'];
  const src = pageId && await req(`/api/wiki-src/${encodeURIComponent(pageId)}`, dmC);
  if (src && src.status === 200 && !src.stored) await req('/api/wiki-save', dmC, { id: pageId, body: 'x', base: src.version });
  const rawat = await req('/api/wiki-maintenance', dmC);
  check('perawatan: Class Lists bukan catatan yatim / HackMD', !JSON.stringify([rawat.orphans, rawat.hackmd]).includes('"Class Lists"'));

  // ===== Unlockable Skill diedit di editor yang sama =====
  const s = await req('/api/wiki-src/classlist', dmC);
  check('isi editor memuat Unlockable Skill', s.stored && /### Unlockable Skill/.test(s.body) && s.counts.unlockables === 1, JSON.stringify(s.counts));
  const body = s.body.replace('* Rahasia Satu (Tier 2) : efek satu', '* Rahasia Satu (Tier 1) : efek ==baru==\n* Rahasia Editor (Pasif) : dari editor').replace('lebih kuat', 'jauh lebih kuat');
  const sv = await req('/api/wiki-save', dmC, { id: 'classlist', body, base: s.version });
  check('simpan → Unlockable & Ex ikut berubah', sv.ok && sv.counts.unlockables === 2 && await wait(() => !!extra('Rahasia Editor')) && extra('Rahasia Satu').tier === 1 && extra('Rahasia Satu').ex.desc === 'jauh lebih kuat', JSON.stringify(sv));
  check('status: bagian itu ada di Class Lists', dm.last().classlist.unlockInText === true);
  const tanpa = await req('/api/wiki-save', dmC, { id: 'classlist', body: body.replace(/### Unlockable[\s\S]*?(?=### Senjata)/, ''), base: sv.version });
  check('teks tanpa bagian itu: daftar tersimpan tidak terhapus + peringatan', tanpa.ok && tanpa.warnings.some((w) => /tidak diubah/.test(w)) && !!extra('Rahasia Editor'), JSON.stringify(tanpa));

  // ===== Tombol impor = menyalin ke Class Lists =====
  const imp = await dm.emit2('unlockableImport', { text: NOTE.replace('efek satu', 'dari impor'), apply: true });
  const s2 = await req('/api/wiki-src/classlist', dmC);
  check('impor → tertulis di Class Lists (versi baru)', imp.ok && !imp.data.merged && s2.version === tanpa.version + 1 && s2.body.includes('dari impor') && extra('Rahasia Satu').desc === 'dari impor' && !extra('Rahasia Editor'), JSON.stringify(imp));

  // ===== Kolaborasi realtime: ketikan di bagian Unlockable langsung dipakai, turun drastis ditahan =====
  const { editor, wait: cw } = require('./collab-client');
  const ce = await editor(BASE, dmC, 'class:Warrior');
  ce.set(ce.text.toString().replace('dari impor', 'dari ketikan').replace(/### Unlockable Skill\n/, '### Unlockable Skill\n:::spoiler Level 3\n* Rahasia B (Tier 1) : b\n* Rahasia C (Tier 1) : c\n* Rahasia D (Tier 1) : d\n:::\n'));
  check('impor: versi Ex di note lama ditulis di bagian Upgraded Skill', /### Upgraded Skill\n+:::spoiler Level 6\n\* Rahasia Satu Ex/.test(s2.body), s2.body);
  check('ketikan → Unlockable Skill berubah', await cw(() => extra('Rahasia Satu')?.desc === 'dari ketikan' && !!extra('Rahasia D')));
  ce.set(ce.text.toString().replace(/\* Rahasia [BCD] [^\n]*\n/g, ''));
  check('Unlockable turun drastis: ditahan', await cw(() => ce.saved.some((x) => x.drastic)) && !!extra('Rahasia D'));
  ce.close();
  check('pemain tidak menerima teks/daftar Unlockable orang lain', !JSON.stringify(p1.last().rules).includes('Rahasia D'));

  // Kembalikan keadaan
  await req('/api/classlist-hackmd', dmC, {});
  for (const w of dm.last().wikiPages || []) if (/^(Class Lists|Penunjuk Class)$/.test(w.title)) await dm.emit2('defDelete', { kind: 'wiki', id: w.id });
};
