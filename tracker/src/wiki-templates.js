// wiki-templates.js — template halaman wiki baru (2026-12-05, gaya Obsidian).
//   Bawaan: Catatan sesi, NPC, Lokasi, Faksi.
//   Milik dunia: setiap catatan tracker di folder "Template" (atau "Templat", termasuk subfoldernya) = template.
//   Saat halaman dibuat, {{judul}} dan {{tanggal}} (WITA) diganti. Template sebaiknya diberi visibilitas "DM saja".
const wikiDb = require('./wiki-db');
const { DefError } = require('./defs');

const BUILTIN = [
  { id: 'b:sesi', title: 'Catatan sesi', body: `---
tags: session
---
# {{judul}}
**Tanggal main:** {{tanggal}} · **Hadir:**

## Ringkasan

## Kejadian penting
-

## NPC yang ditemui
-

## Loot & hadiah
-

## Benang cerita yang masih terbuka
-

:::dm
## Catatan DM
- Rencana sesi berikutnya:
:::
` },
  { id: 'b:npc', title: 'NPC', body: `---
tags: npc
---
# {{judul}}
**Peran:** · **Tempat:** · **Sikap ke party:**

## Penampilan

## Kepribadian & cara bicara

## Yang diketahui party
-

:::dm
## Rahasia & motivasi
-
:::
` },
  { id: 'b:lokasi', title: 'Lokasi', body: `---
tags: lokasi
---
# {{judul}}
**Wilayah:** · **Penguasa:**

## Gambaran

## Tempat penting
-

## Orang di sini
-

:::dm
## Rahasia & bahaya
-
:::
` },
  { id: 'b:faksi', title: 'Faksi', body: `---
tags: faksi
---
# {{judul}}
**Pemimpin:** · **Markas:** · **Hubungan dengan party:**

## Tujuan

## Anggota yang dikenal
-

:::dm
## Rencana tersembunyi
-
:::
` },
];

/** Folder template: "Template" / "Templat" (huruf besar/kecil bebas), termasuk subfolder. */
const isTemplateFolder = (folder) => /^templ(?:ate|at)(?:\/|$)/i.test(String(folder || '').trim());

/** Daftar template untuk penyunting: bawaan + catatan tracker di folder Template dunia ini. */
function list(viewer) {
  const own = wikiDb.pagesFor({ ...viewer, dm: true }).filter((p) => p.stored && isTemplateFolder(p.folder))
    .map((p) => ({ id: `p:${p.id}`, title: p.title, own: true }));
  return [...BUILTIN.map(({ id, title }) => ({ id, title, own: false })), ...own];
}

const today = () => new Date().toLocaleDateString('id-ID', { timeZone: 'Asia/Makassar', day: 'numeric', month: 'long', year: 'numeric' });

/** Isi halaman baru dari template id ('b:…' bawaan / 'p:<id baris>' catatan), dengan {{judul}} & {{tanggal}} diganti. */
function fill(viewer, templateId, title) {
  const id = String(templateId || '');
  let body;
  if (id.startsWith('b:')) body = (BUILTIN.find((b) => b.id === id) || {}).body;
  else if (id.startsWith('p:')) {
    const p = wikiDb.pagesFor({ ...viewer, dm: true }).find((x) => String(x.id) === id.slice(2) && x.stored && isTemplateFolder(x.folder));
    if (p) body = wikiDb.source(viewer.worldId, p.id).body;
  }
  if (body == null) throw new DefError('Template tidak ditemukan.');
  return String(body).replace(/\{\{\s*judul\s*\}\}/gi, title).replace(/\{\{\s*tanggal\s*\}\}/gi, today());
}

module.exports = { BUILTIN, list, fill, isTemplateFolder };
