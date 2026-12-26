// spoiler-head.js — judul bagian Unlockable Skill di note Class Lists ("Extra Skill" = nama lama). BUKAN rahasia lagi (keputusan DM
// 2026-12-26), tapi isinya tetap punya sumber sendiri (Impor Unlockable Skill → database), jadi pembaca/ekspor/editor Class Lists
// melewati bagian ini supaya tidak dobel. Dipakai: classlist.js, classlist-source.js, classlist-export.js, unlockable.js, wiki-data.js.
const HEAD = /^[\s*_=+~`]*(?:extra|unlock(?:able|ed)?)\s*-?\s*skills?\b/i;

/** Teks judul (tanpa tanda #) = bagian Unlockable Skill? */
const isSpoilerHead = (title) => HEAD.test(String(title));

/** Ada judul bagian Unlockable Skill di teks markdown ini? */
const hasSpoilerHead = (text) => String(text).split(/\r?\n/).some((l) => {
  const h = /^\s{0,3}#{1,6}\s+(.*)$/.exec(l);
  return !!h && isSpoilerHead(h[1]);
});

module.exports = { isSpoilerHead, hasSpoilerHead };
