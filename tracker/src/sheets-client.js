// sheets-client.js — penghubung ke Google Sheets (lewat service account).
// Hanya berisi baca/tulis mentah. Logika sinkron ada di sync.js.
//
// Bentuk yang sama dipakai "sheet palsu" di uji (test/6-sheets.test.js), jadi kalau
// fungsi di sini berubah, ubah juga yang di sana.
const fs = require('fs');
const { sheets, auth } = require('@googleapis/sheets');

/** Nomor kolom (1 = A) → huruf kolom. */
function colLetter(n) {
  let s = '';
  for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

const quote = (tab) => `'${tab.replace(/'/g, "''")}'`;

/**
 * @param {string} spreadsheetId ID Sheet (bagian URL di antara /d/ dan /edit)
 * @param {string} keyFile lokasi file JSON service account
 */
function createSheetsClient(spreadsheetId, keyFile) {
  const key = JSON.parse(fs.readFileSync(keyFile, 'utf8'));
  const api = sheets({
    version: 'v4',
    auth: new auth.JWT({
      email: key.client_email,
      key: key.private_key,
      scopes: ['https://www.googleapis.com/auth/spreadsheets'],
    }),
  });

  return {
    /**
     * Baca beberapa tab sekaligus.
     * @param {Record<string, string>} ranges { namaTab: 'A1:Z' }
     * @returns {Promise<Record<string, {sheetId:number, values:any[][]}>>} tab yang tidak ada tidak ikut
     */
    async read(ranges) {
      const meta = await api.spreadsheets.get({ spreadsheetId, fields: 'sheets.properties(sheetId,title)' });
      const ids = Object.fromEntries(meta.data.sheets.map((s) => [s.properties.title, s.properties.sheetId]));
      const names = Object.keys(ranges).filter((n) => n in ids);
      if (!names.length) return {};
      const r = await api.spreadsheets.values.batchGet({
        spreadsheetId,
        ranges: names.map((n) => `${quote(n)}!${ranges[n]}`),
        valueRenderOption: 'UNFORMATTED_VALUE',
        dateTimeRenderOption: 'FORMATTED_STRING',
      });
      const out = {};
      names.forEach((n, i) => { out[n] = { sheetId: ids[n], values: r.data.valueRanges[i].values || [] }; });
      return out;
    },

    /** Tulis sel/baris. updates: [{ tab, row, col, values: [...] }] (row & col mulai dari 1). */
    async write(updates) {
      if (!updates.length) return;
      await api.spreadsheets.values.batchUpdate({
        spreadsheetId,
        requestBody: {
          valueInputOption: 'RAW', // RAW: teks seperti kode "23E45678" tidak diubah jadi angka
          data: updates.map((u) => ({
            range: `${quote(u.tab)}!${colLetter(u.col)}${u.row}`,
            values: [u.values],
          })),
        },
      });
    },

    /** Hapus baris. rows: [{ sheetId, row }]. Dihapus dari bawah ke atas agar nomor baris tidak bergeser. */
    async deleteRows(rows) {
      if (!rows.length) return;
      const sorted = [...rows].sort((a, b) => b.row - a.row);
      await api.spreadsheets.batchUpdate({
        spreadsheetId,
        requestBody: {
          requests: sorted.map((r) => ({
            deleteDimension: { range: { sheetId: r.sheetId, dimension: 'ROWS', startIndex: r.row - 1, endIndex: r.row } },
          })),
        },
      });
    },

    /** Buat tab baru (kosong). Judul kolom ditulis kemudian oleh sync.js. */
    async addTabs(names) {
      if (!names.length) return;
      await api.spreadsheets.batchUpdate({
        spreadsheetId,
        requestBody: { requests: names.map((title) => ({ addSheet: { properties: { title } } })) },
      });
    },

    /** Tambah baris di bawah data terakhir (dipakai untuk Log). */
    async append(tab, rows) {
      if (!rows.length) return;
      await api.spreadsheets.values.append({
        spreadsheetId,
        range: `${quote(tab)}!A1`,
        valueInputOption: 'RAW',
        insertDataOption: 'INSERT_ROWS',
        requestBody: { values: rows },
      });
    },
  };
}

module.exports = { createSheetsClient, colLetter };
