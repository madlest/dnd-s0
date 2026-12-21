// spoiler-head.js — judul bagian yang SPOILER (DM-ONLY) di note: "Extra Skill" (nama lama) dan "Unlockable Skill"
// (nama baru sejak Spell Charge, 2026-12-21). Satu-satunya tempat pola ini, supaya semua pengaman mengenali judul yang sama:
// classlist.js, classlist-source.js, classlist-export.js, wiki.js, wiki-data.js.
const HEAD = /^[\s*_=+~`]*(?:extra|unlock(?:able|ed)?)\s*-?\s*skills?\b/i;

/** Teks judul (tanpa tanda #) = bagian spoiler? */
const isSpoilerHead = (title) => HEAD.test(String(title));

/** Ada judul bagian spoiler di teks markdown ini? */
const hasSpoilerHead = (text) => String(text).split(/\r?\n/).some((l) => {
  const h = /^\s{0,3}#{1,6}\s+(.*)$/.exec(l);
  return !!h && isSpoilerHead(h[1]);
});

module.exports = { isSpoilerHead, hasSpoilerHead };
