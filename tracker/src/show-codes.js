// Tampilkan semua kode login per campaign (untuk Admin / DM / uji coba). Jalankan: npm run codes
const { db } = require('./db');

const rows = db.prepare(`
  SELECT a.code, a.role, a.campaign_id, a.char_id, c.char_name, c.class, k.name AS campaign
  FROM access a
  LEFT JOIN characters c ON c.id = a.char_id
  LEFT JOIN campaigns k ON k.id = a.campaign_id
  ORDER BY a.campaign_id IS NOT NULL, a.campaign_id, CASE a.role WHEN 'Admin' THEN 0 WHEN 'DM' THEN 1 ELSE 2 END, a.char_id
`).all();

if (!rows.length) console.log('Belum ada kode. Jalankan server sekali dulu (npm start).');
let last;
for (const r of rows) {
  const group = r.role === 'Admin' ? '(semua campaign)' : r.campaign || `campaign ${r.campaign_id}`;
  if (group !== last) { console.log(`\n== ${group} ==`); last = group; }
  const who = r.role === 'Admin' ? 'Admin' : r.role === 'DM' ? 'DM' : `${r.char_id} ${r.char_name} (${r.class})`;
  console.log(`${r.code}  ${who}`);
}
