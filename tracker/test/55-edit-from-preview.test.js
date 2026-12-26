// "Edit dari sini": teks yang disorot di pratinjau → letaknya di markdown (public/md-locate.js).
const { locate } = require('../public/md-locate');
module.exports = async ({ check }) => {
  const md = ['---', 'tags: suplex', '---', '### Stats', '| HP | 50/50 |', '### Base Skills', '#### Cantrip 1: Battlecry (Gratis)', 'Seranganmu ==dapat **bonus** +2 damage==.',
    '### Unlockable Skill', ':::spoiler Level 3', '* Suplex (Tier 1) : pindahkan musuh ke belakang', '* Jari Kejut (Tier 1) : kena [**Dazed**](https://x.y/a#Dazed "Suplex palsu") sebentar', ':::',
    ':::spoiler Level 6', '* Bantingan (Tier 2) : pindahkan musuh ke samping. Lanjutan [[skill:Suplex|Suplex]] <!-- Suplex rahasia -->', ':::'].join('\n');
  const at = (text, o = {}) => { const r = locate(md, { text, ...o }); return r && md.slice(r.from, r.to); };
  const line = (text, o) => { const r = locate(md, { text, ...o }); return r && md.slice(0, r.from).split('\n').length; };
  check('tanda markdown di tengah sorotan tidak mengganggu', at('dapat bonus +2') === 'dapat **bonus** +2' && at('kena Dazed sebentar').startsWith('kena [**Dazed**]'));
  check('metadata, alamat link, dan komentar tidak ikut dicari', line('Suplex') === 11);
  check('teks yang sama di dua tempat: dipilih yang di bawah judulnya', line('pindahkan musuh ke', { before: 'Bantingan' }) === 15 && line('pindahkan musuh ke', { before: 'Suplex' }) === 11);
  check('judul yang disorot: dipilih menurut teks sesudahnya', line('Suplex', { before: 'Level', after: 'pindahkan musuh ke belakang' }) === 11);
  check('beberapa baris + label buatan tracker', (() => { const r = locate(md, { text: 'Jari Kejut\nLevel 3\n1 Charge T1\nkena Dazed sebentar' }); return r && !r.exact && md.slice(r.from, r.to).startsWith('Jari Kejut') && md.slice(r.from, r.to).endsWith('sebentar'); })());
  check('label saja → ke judul bagiannya; tidak ada sama sekali → null', at('1 Charge T9', { before: 'Battlecry' }) === 'Battlecry' && locate(md, { text: 'isi dari database' }) === null);
  const up = '* **Api\\*** (Gratis, hanya di luar encounter) : area 3x3\n* **Api \\*Ex** (Tier 2) : area 3x3 lebih lama';
  const upLine = (o) => up.slice(0, locate(up, o).from).split('\n').length;
  check('skill dasar tidak tertukar dengan versi Ex', upLine({ text: 'area 3x3', before: 'Api' }) === 1 && upLine({ text: 'area 3x3', before: 'Api Ex' }) === 2 && upLine({ text: 'Api' }) === 1 && upLine({ text: 'Api Ex' }) === 2);
  check('angka stats', at('HP\n50') === 'HP | 50' && line('Battlecry') === 7);
};
