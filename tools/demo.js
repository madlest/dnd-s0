// Demo lokal: data contoh + daftar wiki dari HackMD asli (hanya baca, lewat /download). Tanpa sinkron Sheet.
// Pakai (Node 26): DATA_DIR=<folder sementara> PORT=8792 node tools/demo.js
// Kode login demo: DATA_DIR=<folder itu> node tracker/src/show-codes.js
const path = require('path');
if (!process.env.DATA_DIR) { console.error('Isi DATA_DIR dengan folder sementara (di luar repo).'); process.exit(1); }
process.env.DATA_DIR = path.resolve(process.env.DATA_DIR);
delete process.env.SHEET_ID; // demo tidak boleh menyinkron Sheet produksi
const T = path.resolve(__dirname, '../tracker');
const rules = require(path.join(T, 'src/rules.js'));
const raw = rules.getRaw();
const notes = [
  ['rajelasdnd~ClassLists', 'Class Lists', 'https://hackmd.io/@rajelasdnd/ClassLists'],
  ['rajelasdnd~dnd-s0-status-effects', 'Status Effects', 'https://hackmd.io/@rajelasdnd/dnd-s0-status-effects'],
  ['rajelasdnd~dnd-s0-aturan-dasar', 'Aturan Dasar', 'https://hackmd.io/@rajelasdnd/dnd-s0-aturan-dasar'],
  ['rajelasdnd~dnd-s0-item-list', 'Item List', 'https://hackmd.io/@rajelasdnd/dnd-s0-item-list'],
];
rules.setRules({ ...raw, wiki: notes.map(([id, title, u], i) => ({ id, title, order: i + 1, folder: 'DnD S0', src: `${u}/download`, edit: u, aliases: [u] })) });
process.chdir(T);
require(path.join(T, 'src/server.js'));
