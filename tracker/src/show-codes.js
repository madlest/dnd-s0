// Tampilkan semua kode login (untuk DM / uji coba). Jalankan: npm run codes
const { db } = require('./db');

const rows = db.prepare(`
  SELECT a.code, a.role, a.char_id, a.name, c.char_name, c.class
  FROM access a LEFT JOIN characters c ON c.id = a.char_id
  ORDER BY a.role, a.char_id
`).all();

if (!rows.length) console.log('Belum ada kode. Jalankan server sekali dulu (npm start).');
for (const r of rows) {
  const who = r.role === 'DM' ? 'DM'
    : r.role === 'Kontributor' ? `Kontributor wiki: ${r.name}`
    : `${r.char_id} ${r.char_name} (${r.class})`;
  console.log(`${r.code}  ${who}`);
}
