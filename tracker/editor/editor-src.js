// editor-src.js — editor markdown wiki (CodeMirror 6). Dibundel jadi public/vendor/editor.js:
//   npm run build:editor   (esbuild; hasilnya ikut di-commit, jadi server & Docker tidak butuh esbuild)
// Dipakai public/wiki-edit.js lewat global window.WikiEditor.
import { EditorView, keymap, placeholder as phExt, drawSelection, highlightActiveLine, MatchDecorator, Decoration, ViewPlugin, lineNumbers, highlightActiveLineGutter, WidgetType } from '@codemirror/view';
import { EditorState, EditorSelection, Compartment, StateField } from '@codemirror/state';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { syntaxHighlighting, HighlightStyle, syntaxTree } from '@codemirror/language';
import { autocompletion, completionKeymap, startCompletion } from '@codemirror/autocomplete';
import { search, searchKeymap, openSearchPanel, highlightSelectionMatches, SearchQuery, setSearchQuery } from '@codemirror/search';
import { tags as t } from '@lezer/highlight';
import * as Y from 'yjs';
import { yCollab, yUndoManagerKeymap, ySyncAnnotation } from 'y-codemirror.next';
import { Awareness, encodeAwarenessUpdate, applyAwarenessUpdate, removeAwarenessStates } from 'y-protocols/awareness';

// Warna dari variabel CSS tracker (tema terang & gelap ikut).
const theme = EditorView.theme({
  '&': { color: 'var(--text)', backgroundColor: 'var(--panel)', border: '1px solid var(--border)', borderRadius: '8px', fontSize: '15px' },
  '&.cm-focused': { outline: '2px solid color-mix(in srgb, var(--accent) 60%, transparent)' },
  '.cm-content': { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', padding: '10px 0', caretColor: 'var(--accent)' },
  '.cm-line': { padding: '0 12px' },
  '.cm-gutters': { backgroundColor: 'var(--panel)', color: 'var(--faint)', border: 'none', borderRight: '1px solid var(--border)', borderRadius: '8px 0 0 8px', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: '12px' },
  '.cm-lineNumbers .cm-gutterElement': { padding: '0 8px 0 10px', minWidth: '28px' },
  '.cm-activeLineGutter': { backgroundColor: 'color-mix(in srgb, var(--accent) 12%, transparent)', color: 'var(--accent)', fontWeight: '700' },
  '.cm-panels': { backgroundColor: 'var(--panel-2)', color: 'var(--text)', borderRadius: '8px 8px 0 0', zIndex: 3 },
  '.cm-panels.cm-panels-top': { borderBottom: '1px solid var(--border)' },
  '.cm-panel.cm-search': { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px', padding: '8px 36px 8px 10px', fontFamily: 'inherit' },
  '.cm-panel.cm-search br': { flexBasis: '100%', width: '100%', content: '""', display: 'block', height: 0 },
  '.cm-panel.cm-search input, .cm-panel.cm-search button, .cm-panel.cm-search label': { margin: 0, fontSize: '13px' },
  '.cm-panel.cm-search label': { display: 'inline-flex', alignItems: 'center', gap: '4px', color: 'var(--muted)' },
  '.cm-panel.cm-search input[type=checkbox]': { width: '15px', height: '15px', minHeight: 0, padding: 0 },
  '.cm-panel.cm-search .cm-textfield': { width: '200px', minHeight: '32px', padding: '4px 8px', backgroundColor: 'var(--panel)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: '6px' },
  '.cm-panel.cm-search .cm-button': { minHeight: '32px', padding: '4px 10px', backgroundImage: 'none', backgroundColor: 'var(--panel-3)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: '6px', textTransform: 'capitalize' },
  '.cm-panel.cm-search [name=close]': { position: 'absolute', top: '8px', right: '8px', width: '28px', height: '28px', minHeight: 0, padding: 0, fontSize: '18px', color: 'var(--muted)' },
  '.cm-searchMatch': { backgroundColor: 'color-mix(in srgb, var(--accent) 30%, transparent)', borderRadius: '2px' },
  '.cm-searchMatch.cm-searchMatch-selected': { backgroundColor: 'color-mix(in srgb, var(--accent) 65%, transparent)' },
  '.cm-selectionMatch': { backgroundColor: 'color-mix(in srgb, var(--mp) 22%, transparent)' },
  '.cm-wl': { textDecoration: 'underline dotted', textUnderlineOffset: '3px', textDecorationColor: 'var(--mp)' },
  '.cm-scroller': { lineHeight: '1.55' },
  '.cm-activeLine': { backgroundColor: 'color-mix(in srgb, var(--accent) 6%, transparent)' },
  '&.cm-focused .cm-cursor': { borderLeftColor: 'var(--accent)' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': { backgroundColor: 'color-mix(in srgb, var(--accent) 30%, transparent) !important' },
  '.cm-placeholder': { color: 'var(--faint)' },
  '.cm-tooltip': { backgroundColor: 'var(--panel)', border: '1px solid var(--border)', borderRadius: '8px', color: 'var(--text)' },
  '.cm-tooltip-autocomplete > ul > li': { padding: '4px 10px' },
  '.cm-tooltip-autocomplete > ul > li[aria-selected]': { backgroundColor: 'var(--panel-3)', color: 'var(--accent)' },
  '.cm-completionDetail': { color: 'var(--muted)', fontStyle: 'normal', marginLeft: '8px' },
});
const hl = HighlightStyle.define([
  { tag: t.heading, fontWeight: '700', color: 'var(--accent)' },
  { tag: t.strong, fontWeight: '700' },
  { tag: t.emphasis, fontStyle: 'italic' },
  { tag: t.strikethrough, textDecoration: 'line-through' },
  { tag: [t.link, t.url], color: 'var(--mp)' },
  { tag: t.monospace, color: 'var(--ok)' },
  { tag: [t.processingInstruction, t.meta, t.contentSeparator], color: 'var(--muted)' },
  { tag: t.quote, color: 'var(--muted)', fontStyle: 'italic' },
  { tag: t.list, color: 'var(--accent)' },
]);

/**
 * Saran "[[": ketik [[ lalu nama → daftar halaman, status, skill, item, class… (dari opts.links()).
 * Pilihan menulis [[jenis:Nama]] (jenis dipakai supaya nama yang sama di dua jenis tidak tertukar).
 */
function linkSource(getLinks) {
  return async (ctx) => {
    const m = ctx.matchBefore(/\[\[[^\]\n]{0,60}/);
    if (!m) return null;
    const links = await getLinks();
    const after = ctx.state.sliceDoc(ctx.pos, ctx.pos + 2);
    return {
      from: m.from + 2,
      to: after === ']]' ? ctx.pos + 2 : ctx.pos,
      options: links.map((l) => ({ label: l.label, detail: l.kind, apply: `${l.ref}]]`, type: 'text' })),
      validFor: /^[^\]\n]*$/,
    };
  };
}

/** Saran "{{": lore, daftar, dan keterangan item/status (dari opts.tokens()): { label, detail, ref }. */
function tokenSource(getTokens) {
  return async (ctx) => {
    const m = ctx.matchBefore(/\{\{[^{}\n]{0,60}/);
    if (!m) return null;
    const tokens = await getTokens();
    return {
      from: m.from + 2,
      to: ctx.state.sliceDoc(ctx.pos, ctx.pos + 2) === '}}' ? ctx.pos + 2 : ctx.pos,
      options: tokens.map((x) => ({ label: x.label, detail: x.detail, apply: `${x.ref}}}`, type: 'text' })),
      validFor: /^[^{}\n]*$/,
    };
  };
}

// Panel cari & ganti (Ctrl+F) berbahasa Indonesia.
const PHRASES = EditorState.phrases.of({
  Find: 'Cari', Replace: 'Ganti dengan', next: 'Berikutnya', previous: 'Sebelumnya', all: 'Pilih semua', 'match case': 'huruf besar/kecil', 'by word': 'kata utuh', regexp: 'regex',
  replace: 'Ganti', 'replace all': 'Ganti semua', close: 'Tutup', 'current match': 'hasil sekarang', 'replaced $ matches': '$ diganti', 'replaced match on line $': 'diganti di baris $', 'on line': 'di baris',
});

// Link [[…]] diberi tanda (garis bawah tipis); Ctrl/Cmd+klik = buka tujuannya (opts.onLinkOpen(ref)).
const WL_RE = /\[\[([^[\]\n]{1,200})\]\]/g;
const wlMarks = new MatchDecorator({
  regexp: WL_RE,
  decoration: () => Decoration.mark({ class: 'cm-wl', attributes: { title: 'Ctrl+klik untuk membuka' } }),
});
const wlPlugin = ViewPlugin.fromClass(class {
  constructor(view) { this.decorations = wlMarks.createDeco(view); }
  update(u) { this.decorations = wlMarks.updateDeco(u, this.decorations); }
}, { decorations: (v) => v.decorations });
/** Isi [[…]] di posisi pos (tanpa |teks), atau null. */
function linkAt(state, pos) {
  const line = state.doc.lineAt(pos);
  WL_RE.lastIndex = 0;
  for (let m; (m = WL_RE.exec(line.text));) {
    const from = line.from + m.index;
    if (pos >= from && pos <= from + m[0].length) return m[1].replace(/\|.*$/, '').trim();
  }
  return null;
}

// ===== Live preview ala Obsidian (mode "Live") =====
// Teks tetap markdown, tapi tampil berformat: judul besar, tebal/miring/coret/kode/==sorot==/++garis bawah++, [[link]] = labelnya,
// daftar = "•". Tanda markdown disembunyikan KECUALI di bagian yang sedang disentuh kursor (judul: barisnya) supaya tetap bisa diedit.
class BulletWidget extends WidgetType {
  toDOM() { const s = document.createElement('span'); s.className = 'cm-live-bullet'; s.textContent = '•'; return s; }
  eq() { return true; }
}
/** :upgradable: → penanda yang sama dengan halaman wiki (.ex-star; ikon dari vendor/icons.js). */
class UpgradableWidget extends WidgetType {
  toDOM() {
    const s = document.createElement('span');
    s.className = 'ex-star'; s.dataset.tip = 'Upgradable'; s.setAttribute('role', 'img'); s.setAttribute('aria-label', 'Upgradable');
    if (window.icon) s.append(window.icon('flare-fill'));
    return s;
  }
  eq() { return true; }
}
const HIDE = Decoration.replace({});
const INLINE = { StrongEmphasis: ['cm-live-b', 'EmphasisMark'], Emphasis: ['cm-live-i', 'EmphasisMark'], Strikethrough: ['cm-live-s', 'StrikethroughMark'], InlineCode: ['cm-live-code', 'CodeMark'] };
const PAIRS = [[/==(?=\S)((?:[^=\n]|=(?!=))*?\S)==/g, 'cm-live-mark'], [/\+\+(?=\S)((?:[^+\n]|\+(?!\+))*?\S)\+\+/g, 'cm-live-u']];
const WIKILINK = /\[\[([^[\]\n|]{1,200})(?:\|([^[\]\n]{1,200}))?\]\]/g;
function buildLive(view) {
  const { state } = view;
  const tree = syntaxTree(state);
  const sel = state.selection.ranges;
  const touches = (from, to) => sel.some((r) => r.from <= to && r.to >= from);
  const activeLines = new Set(sel.map((r) => state.doc.lineAt(r.head).number));
  const out = [];
  const inCode = (pos) => { for (let n = tree.resolveInner(pos, 1); n; n = n.parent) if (n.name === 'FencedCode' || n.name === 'CodeBlock') return true; return false; };
  for (const { from, to } of view.visibleRanges) {
    tree.iterate({ from, to, enter: (node) => {
      const h = /^ATXHeading(\d)$/.exec(node.name);
      if (h) {
        const line = state.doc.lineAt(node.from);
        out.push(Decoration.line({ class: `cm-live-h cm-live-h${h[1]}` }).range(line.from));
        const mark = node.node.getChild('HeaderMark');
        if (mark && !activeLines.has(line.number)) out.push(HIDE.range(mark.from, Math.min(line.to, mark.to + (state.sliceDoc(mark.to, mark.to + 1) === ' ' ? 1 : 0))));
        return;
      }
      const inl = INLINE[node.name];
      if (inl) {
        out.push(Decoration.mark({ class: inl[0] }).range(node.from, node.to));
        if (!touches(node.from, node.to)) for (let c = node.node.firstChild; c; c = c.nextSibling) if (c.name === inl[1] && c.to > c.from) out.push(HIDE.range(c.from, c.to));
        return;
      }
      if (node.name === 'ListMark') {
        const line = state.doc.lineAt(node.from);
        if (/^[*+-]$/.test(state.sliceDoc(node.from, node.to)) && !activeLines.has(line.number)) out.push(Decoration.replace({ widget: new BulletWidget() }).range(node.from, node.to));
      }
      if (node.name === 'QuoteMark') out.push(Decoration.mark({ class: 'cm-live-qmark' }).range(node.from, node.to));
    } });
    // Sintaks khusus tracker (bukan bagian parser markdown): ::: blok, ==sorot==, ++garis bawah++, [[link]].
    for (let pos = from; pos <= to;) {
      const line = state.doc.lineAt(pos);
      pos = line.to + 1;
      if (!line.text || inCode(line.from)) continue;
      if (/^\s*:::/.test(line.text)) { out.push(Decoration.line({ class: 'cm-live-fence' }).range(line.from)); continue; }
      for (const [re, cls] of PAIRS) {
        re.lastIndex = 0;
        for (let m; (m = re.exec(line.text));) {
          const a = line.from + m.index; const b = a + m[0].length;
          out.push(Decoration.mark({ class: cls }).range(a, b));
          if (!touches(a, b)) out.push(HIDE.range(a, a + 2), HIDE.range(b - 2, b));
        }
      }
      for (const m of line.text.matchAll(/:upgradable:/gi)) {
        const a = line.from + m.index; const b = a + m[0].length;
        if (!touches(a, b) && tree.resolveInner(a, 1).name !== 'InlineCode') out.push(Decoration.replace({ widget: new UpgradableWidget() }).range(a, b));
      }
      WIKILINK.lastIndex = 0;
      for (let m; (m = WIKILINK.exec(line.text));) {
        const a = line.from + m.index; const b = a + m[0].length;
        if (touches(a, b)) continue;
        const labelStart = m[2] != null ? a + 2 + m[1].length + 1 : a + 2;
        out.push(HIDE.range(a, labelStart), Decoration.mark({ class: 'cm-live-link' }).range(labelStart, b - 2), HIDE.range(b - 2, b));
      }
    }
  }
  return Decoration.set(out, true);
}
const livePlugin = ViewPlugin.fromClass(class {
  constructor(view) { this.decorations = buildLive(view); }
  update(u) { if (u.docChanged || u.viewportChanged || u.selectionSet) this.decorations = buildLive(u.view); }
}, { decorations: (v) => v.decorations });

const liveExt = [livePlugin, EditorView.editorAttributes.of({ class: 'cm-live' })];

// ===== Mode bagian: hanya SATU bagian dokumen yang tampil & bisa diubah (mis. satu class di Class Lists) =====
// Dokumennya tetap utuh (kolaborasi, simpan, dan pemeriksaan tidak berubah); sisanya disembunyikan dan dijaga dari ketikan,
// Ctrl+A, dan "Ganti semua". Perubahan orang lain di luar bagian ini tetap masuk seperti biasa.
// find(text, nama) → { key, from, to } | null ; posisi dihitung ulang setelah perubahan dari luar.
function sectionMode(start, find) {
  const decoOf = (state, r) => {
    const out = [];
    if (r.from > 0) out.push(Decoration.replace({ block: true }).range(0, r.from - 1));
    if (r.to < state.doc.length) out.push(Decoration.replace({ block: true }).range(r.to + 1, state.doc.length));
    return Decoration.set(out);
  };
  const field = StateField.define({
    create: (state) => ({ ...start, deco: decoOf(state, start) }),
    update(v, tr) {
      if (!tr.docChanged) return v;
      let r = { key: v.key, from: tr.changes.mapPos(v.from, -1), to: tr.changes.mapPos(v.to, 1) };
      if (tr.annotation(ySyncAnnotation)) { // orang lain / Undo / versi dikembalikan: batasnya dicari lagi dari judulnya
        const hit = find(tr.newDoc.toString(), v.key);
        if (hit) r = { key: hit.key, from: hit.from, to: hit.to };
      } else {
        const m = /^##\s+([^\n]+?)\s*$/.exec(tr.newDoc.lineAt(r.from).text); // class diganti nama di sini → ikut
        if (m && /^##\s/.test(tr.startState.doc.lineAt(v.from).text)) r.key = m[1].split('//')[0].replace(/[*_]/g, '').trim() || v.key;
      }
      r.from = tr.newDoc.lineAt(Math.min(r.from, tr.newDoc.length)).from;
      r.to = Math.max(r.from, tr.newDoc.lineAt(Math.min(r.to, tr.newDoc.length)).to);
      return { ...r, deco: decoOf(tr.state, r) };
    },
    provide: (f) => [EditorView.decorations.from(f, (v) => v.deco), EditorView.atomicRanges.of((view) => view.state.field(f).deco)],
  });
  const keep = EditorState.changeFilter.of((tr) => {
    if (tr.annotation(ySyncAnnotation)) return true;
    const { from, to } = tr.startState.field(field);
    let inside = true;
    tr.changes.iterChangedRanges((a, b) => { if (a < from || b > to) inside = false; });
    return inside || [0, from, to, tr.startState.doc.length];
  });
  const clamp = EditorState.transactionFilter.of((tr) => {
    const extra = [];
    for (const e of tr.effects) { // Cari & ganti hanya di bagian ini
      if (e.is(setSearchQuery) && !e.value.test) {
        const q = e.value;
        extra.push({ effects: setSearchQuery.of(new SearchQuery({ search: q.search, caseSensitive: q.caseSensitive, literal: q.literal, regexp: q.regexp, replace: q.replace, wholeWord: q.wholeWord,
          test: (m, state, a, b) => { const r = state.field(field, false); return !r || (a >= r.from && b <= r.to); } })), sequential: true });
      }
    }
    if (tr.selection && !tr.annotation(ySyncAnnotation)) {
      const v = tr.startState.field(field);
      const from = tr.changes.mapPos(v.from, -1); const to = tr.changes.mapPos(v.to, 1);
      const fit = (p) => Math.min(to, Math.max(from, p));
      if (tr.newSelection.ranges.some((r) => r.from < from || r.to > to)) {
        extra.push({ selection: EditorSelection.create(tr.newSelection.ranges.map((r) => EditorSelection.range(fit(r.anchor), fit(r.head))), tr.newSelection.mainIndex), sequential: true });
      }
    }
    return extra.length ? [tr, ...extra] : tr;
  });
  return { field, ext: [field, keep, clamp] };
}

function create(parent, opts = {}) {
  // opts.section = { key, from, to, find } → mode bagian.
  const sec = opts.section ? sectionMode({ key: opts.section.key, from: opts.section.from, to: opts.section.to }, opts.section.find) : null;
  const secOf = (state) => (sec ? state.field(sec.field) : { key: null, from: 0, to: state.doc.length });
  // Nomor baris dihitung dari awal bagian.
  const lineNo = (n, state) => {
    const r = state.field(sec.field, false);
    if (!r || n > state.doc.lines) return String(n);
    const line = state.doc.line(n);
    return line.from < r.from || line.from > r.to ? '' : String(n - state.doc.lineAt(r.from).number + 1);
  };
  // Nomor baris (gutter) bisa dinyalakan/dimatikan tanpa membuat ulang editor.
  const gutter = new Compartment();
  const live = new Compartment();
  const gutterExt = (on) => (on ? [lineNumbers(sec ? { formatNumber: lineNo } : {}), highlightActiveLineGutter()] : []);
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: opts.collab ? opts.collab.ytext.toString() : opts.doc || '',
      ...(sec ? { selection: { anchor: opts.section.from } } : {}),
      extensions: [
        sec ? sec.ext : [],
        // Kolaborasi: undo per orang (Y.UndoManager) menggantikan history CodeMirror.
        opts.collab ? [yCollab(opts.collab.ytext, opts.collab.awareness, { undoManager: opts.collab.undoManager }), keymap.of(yUndoManagerKeymap)] : history(),
        gutter.of(gutterExt(opts.lineNumbers !== false)),
        live.of(opts.live ? liveExt : []),
        drawSelection(),
        PHRASES,
        search({ top: true }),
        highlightSelectionMatches({ minSelectionLength: 3 }),
        highlightActiveLine(),
        EditorView.lineWrapping,
        markdown({ base: markdownLanguage }), // + GFM: ~~coret~~, tabel
        syntaxHighlighting(hl),
        theme,
        wlPlugin,
        EditorView.domEventHandlers({
          mousedown(e, v) {
            if (!(e.ctrlKey || e.metaKey) || e.button !== 0 || !opts.onLinkOpen) return false;
            const pos = v.posAtCoords({ x: e.clientX, y: e.clientY });
            const ref = pos == null ? null : linkAt(v.state, pos);
            if (!ref) return false;
            e.preventDefault();
            opts.onLinkOpen(ref);
            return true;
          },
        }),
        phExt(opts.placeholder || ''),
        autocompletion({ override: [linkSource(opts.links || (async () => [])), tokenSource(opts.tokens || (async () => []))], activateOnTyping: true }),
        keymap.of([
          { key: 'Mod-b', run: () => (wrap('**', '**', 'teks tebal'), true) },
          { key: 'Mod-i', run: () => (wrap('*', '*', 'teks miring'), true) },
          { key: 'Mod-u', run: () => (wrap('++', '++', 'teks bergaris bawah'), true) },
          { key: 'Mod-Shift-x', run: () => (wrap('~~', '~~', 'teks dicoret'), true) },
          { key: 'Mod-Shift-s', run: () => { if (opts.onDraft) opts.onDraft(); return true; } },
          { key: 'Mod-s', run: () => { if (opts.onSave) opts.onSave(); return true; } },
          ...completionKeymap, ...searchKeymap, ...(opts.collab ? [] : historyKeymap), ...defaultKeymap, indentWithTab,
        ]),
        EditorView.updateListener.of((u) => {
          if (u.docChanged && opts.onChange) opts.onChange();
          if ((u.docChanged || u.selectionSet) && opts.onCursor) opts.onCursor();
        }),
      ],
    }),
  });

  /**
   * Tombol format nyala/mati: bungkus teks terpilih (kosong = contoh teks yang langsung terpilih).
   * Kalau teks itu SUDAH berformat (tanda di dalam/di luar sorotan, atau kursor di dalam **…** tanpa sorotan)
   * → tandanya dibuang. Untuk "*" (miring) dihitung deret bintang: **x** = tebal saja, ***x*** = tebal + miring.
   * Satu langkah Undo.
   */
  function wrap(before, after, sample = '') {
    const { state } = view;
    const sym = before === after && /^(.)\1?$/.test(before) ? before[0] : null; // "*", "**", "~~", "++", "=="
    const k = before.length;
    const has = (L, R) => {
      if (L < k || R < k) return false;
      if (sym === '*' && k === 1) return L % 2 === 1 && R % 2 === 1; // miring: deret ganjil (*x* / ***x***)
      return true;
    };
    const runBack = (pos, min) => { let n = 0; while (pos - n > min && state.sliceDoc(pos - n - 1, pos - n) === sym) n++; return n; };
    const runFwd = (pos, max) => { let n = 0; while (pos + n < max && state.sliceDoc(pos + n, pos + n + 1) === sym) n++; return n; };
    const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const tr = state.changeByRange((r) => {
      if (sym) {
        // 1) Sorotan (atau kursor) diapit tanda: hitung deret tanda di dalam + di luar sorotan.
        const line = state.doc.lineAt(r.from);
        const endLine = state.doc.lineAt(r.to);
        const li = r.empty ? 0 : runFwd(r.from, r.to);
        const ri = r.empty || li === r.to - r.from ? 0 : runBack(r.to, r.from + li);
        const cs = r.from + li, ce = r.to - ri; // isi tanpa tanda
        const L = li + runBack(r.from, line.from), R = ri + runFwd(r.to, endLine.to);
        if (!(r.empty) && has(L, R)) {
          return {
            changes: [{ from: cs - k, to: cs, insert: '' }, { from: ce, to: ce + k, insert: '' }],
            range: EditorSelection.range(cs - k, ce - k),
          };
        }
        // 2) Tanpa sorotan, kursor di dalam **…** pada baris yang sama → buang tandanya.
        if (r.empty) {
          const m0 = esc(before);
          const c = esc(sym);
          const re = new RegExp(`(?<!${c})${m0}(?![${c}\\s])(.+?)(?<![${c}\\s])${m0}(?!${c})`, 'g');
          for (const m of line.text.matchAll(re)) {
            const s = line.from + m.index, e = s + m[0].length;
            if (r.from > s && r.from < e) {
              const pos = Math.min(Math.max(r.from - k, s), e - 2 * k);
              return {
                changes: [{ from: s, to: s + k, insert: '' }, { from: e - k, to: e, insert: '' }],
                range: EditorSelection.cursor(pos),
              };
            }
          }
        }
        if (!r.empty && (li || ri)) {
          // Sorotan memuat tanda lain (mis. *x* lalu Tebal) → bungkus isinya, bukan tandanya: ***x***.
          const text = state.sliceDoc(cs, ce);
          return {
            changes: [{ from: cs, insert: before }, { from: ce, insert: after }],
            range: EditorSelection.range(cs + k, cs + k + text.length),
          };
        }
      }
      const text = state.sliceDoc(r.from, r.to) || sample;
      return {
        changes: { from: r.from, to: r.to, insert: before + text + after },
        range: EditorSelection.range(r.from + before.length, r.from + before.length + text.length),
      };
    });
    view.dispatch(state.update(tr, { scrollIntoView: true, userEvent: 'input' }));
    view.focus();
  }
  /** Awali tiap baris terpilih (mis. "## ", "* "). prefix = fungsi(nomor urut) untuk daftar bernomor ("1. ", "2. ", …). */
  function prefixLines(prefix) {
    const { state } = view;
    const changes = [];
    const seen = new Set();
    let n = 0;
    // Daftar bernomor: kalau semua baris terpilih sudah bernomor → nomornya dibuang (tombol = nyala/mati).
    const numbered = typeof prefix === 'function';
    let allNum = numbered;
    if (numbered) {
      for (const r of state.selection.ranges) {
        for (let pos = r.from; pos <= r.to;) { const line = state.doc.lineAt(pos); if (!/^\d+\. /.test(line.text)) allNum = false; pos = line.to + 1; }
      }
    }
    for (const r of state.selection.ranges) {
      for (let pos = r.from; pos <= r.to;) {
        const line = state.doc.lineAt(pos);
        if (!seen.has(line.number)) {
          seen.add(line.number);
          const cur = /^(#{1,6} |\* |- |\d+\. |> )/.exec(line.text);
          const add = numbered ? (allNum ? '' : prefix(++n)) : (cur && cur[0] === prefix ? '' : prefix);
          changes.push({ from: line.from, to: line.from + (cur ? cur[0].length : 0), insert: add });
        }
        pos = line.to + 1;
      }
    }
    view.dispatch({ changes, userEvent: 'input' });
    view.focus();
  }
  /**
   * Sisipkan blok di baris sendiri, mis. ":::dm\n…\n:::". Teks terpilih jadi isinya; kalau kosong, "sample" terpilih.
   */
  function block(open, close, sample = '') {
    const tr = view.state.changeByRange((r) => {
      const line = view.state.doc.lineAt(r.from);
      const pre = r.from === line.from ? '' : '\n';
      const inner = view.state.sliceDoc(r.from, r.to) || sample;
      const head = `${pre}${open}\n`;
      return {
        changes: { from: r.from, to: r.to, insert: `${head}${inner}\n${close}\n` },
        range: EditorSelection.range(r.from + head.length, r.from + head.length + inner.length),
      };
    });
    view.dispatch(view.state.update(tr, { scrollIntoView: true, userEvent: 'input' }));
    view.focus();
  }
  /** Sisipkan penanda di kanan teks terpilih / kursor (teksnya tetap), dengan spasi seperlunya. */
  function insertMark(mark) {
    const { state } = view;
    const at = state.selection.main.to;
    const line = state.doc.lineAt(at);
    const before = state.sliceDoc(line.from, at), after = state.sliceDoc(at, line.to);
    const insert = `${/\S$/.test(before) ? ' ' : ''}${mark}${/^[^\s*_=~+.,;:!?)]/.test(after) ? ' ' : ''}`;
    view.dispatch({ changes: { from: at, insert }, selection: { anchor: at + insert.length }, scrollIntoView: true, userEvent: 'input' });
    view.focus();
  }
  function insertLink() {
    const r = view.state.selection.main;
    const text = view.state.sliceDoc(r.from, r.to);
    view.dispatch({ changes: { from: r.from, to: r.to, insert: `[[${text}` }, selection: { anchor: r.from + 2 + text.length }, userEvent: 'input' });
    view.focus();
    startCompletion(view);
  }
  /** Gulir & taruh kursor di baris pertama yang cocok (mis. judul bagian). */
  function goToLine(test) {
    for (let n = 1; n <= view.state.doc.lines; n++) {
      const line = view.state.doc.line(n);
      if (test(line.text)) {
        view.dispatch({ selection: { anchor: line.from }, effects: EditorView.scrollIntoView(line.from, { y: 'start', yMargin: 40 }) });
        return true;
      }
    }
    return false;
  }

  return {
    view,
    getText: () => view.state.doc.toString(),
    setText: (s) => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: s } }),
    wrap, prefixLines, block, insertMark, insertLink, goToLine,
    openSearch: () => openSearchPanel(view),
    /** Bagian yang sedang diedit: { key, from, to } (mode biasa: seluruh isi, key null). */
    section: () => { const r = secOf(view.state); return { key: r.key, from: r.from, to: r.to }; },
    /** Ganti isi bagian ini saja (satu langkah Undo). */
    setSection: (s) => { const r = secOf(view.state); view.dispatch({ changes: { from: r.from, to: r.to, insert: s }, selection: { anchor: r.from }, userEvent: 'input' }); },
    /** Teks yang sedang disorot. */
    selected: () => { const r = view.state.selection.main; return view.state.sliceDoc(r.from, r.to); },
    setLineNumbers: (on) => view.dispatch({ effects: gutter.reconfigure(gutterExt(on)) }),
    // Kelas cm-live lewat editorAttributes (CodeMirror menulis ulang class elemennya saat fokus berubah — kelas manual hilang).
    setLive: (on) => view.dispatch({ effects: live.reconfigure(on ? liveExt : []) }),
    /** Posisi kursor: { line, col } (mulai 1). */
    cursor: () => { const pos = view.state.selection.main.head; const l = view.state.doc.lineAt(pos); const r = secOf(view.state); const first = view.state.doc.lineAt(r.from).number; return { line: l.number - first + 1, col: pos - l.from + 1, lines: view.state.doc.lineAt(r.to).number - first + 1 }; },
    focus: () => view.focus(),
  };
}

// ===== Kolaborasi realtime (server: src/collab.js, Socket.IO namespace /collab) =====
const COLORS = [['#e0ac52', '#e0ac5233'], ['#6aa9ff', '#6aa9ff33'], ['#5cc98a', '#5cc98a33'], ['#e06c75', '#e06c7533'], ['#c678dd', '#c678dd33'], ['#56b6c2', '#56b6c233']];
/**
 * Sambung ke dokumen bersama. opts = { id, name, onReady({ytext, awareness, undoManager}), onStatus(s), onSaved(info), onPeers(list) }.
 * Status: 'connecting' | 'online' | 'offline' | { error }. Perubahan selama terputus dikirim saat tersambung lagi (digabung Yjs).
 */
function connectCollab(opts) {
  const ydoc = new Y.Doc();
  const ytext = ydoc.getText('md');
  const awareness = new Awareness(ydoc);
  const [color, colorLight] = COLORS[ydoc.clientID % COLORS.length];
  awareness.setLocalStateField('user', { name: opts.name || 'DM', color, colorLight });
  const undoManager = new Y.UndoManager(ytext);
  const socket = window.io('/collab', { transports: ['websocket', 'polling'] });
  let joined = false;
  let ready = false;
  const peers = () => {
    const out = [];
    awareness.getStates().forEach((st, id) => { if (id !== ydoc.clientID && st.user) out.push({ id, ...st.user }); });
    if (opts.onPeers) opts.onPeers(out);
  };
  socket.on('connect', () => {
    if (opts.onStatus) opts.onStatus('connecting');
    socket.emit('collab:join', { id: opts.id }, (res) => {
      if (!res || res.error) { if (opts.onStatus) opts.onStatus({ error: (res && res.error) || 'Gagal membuka dokumen.' }); return; }
      Y.applyUpdate(ydoc, new Uint8Array(res.state), 'remote');
      if (res.awareness) applyAwarenessUpdate(awareness, new Uint8Array(res.awareness), 'remote');
      joined = true;
      // Kirim semua yang kita punya (termasuk ketikan selama terputus); server menggabungkan tanpa dobel.
      socket.emit('collab:update', Y.encodeStateAsUpdate(ydoc));
      socket.emit('collab:awareness', encodeAwarenessUpdate(awareness, [ydoc.clientID]));
      if (opts.onStatus) opts.onStatus('online');
      if (!ready) { ready = true; if (opts.onReady) opts.onReady({ ytext, awareness, undoManager }); }
      peers();
    });
  });
  socket.on('connect_error', (err) => { if (opts.onStatus) opts.onStatus({ error: err.message }); });
  socket.on('disconnect', () => {
    joined = false;
    const others = [...awareness.getStates().keys()].filter((id) => id !== ydoc.clientID);
    if (others.length) removeAwarenessStates(awareness, others, 'remote');
    if (opts.onStatus) opts.onStatus('offline');
  });
  ydoc.on('update', (u, origin) => { if (origin !== 'remote' && joined) socket.emit('collab:update', u); });
  socket.on('collab:update', (u) => Y.applyUpdate(ydoc, new Uint8Array(u), 'remote'));
  awareness.on('update', ({ added, updated, removed }, origin) => {
    if (origin !== 'remote' && joined) socket.emit('collab:awareness', encodeAwarenessUpdate(awareness, added.concat(updated, removed)));
    peers();
  });
  socket.on('collab:awareness', (u) => applyAwarenessUpdate(awareness, new Uint8Array(u), 'remote'));
  socket.on('collab:saved', (info) => { if (opts.onSaved) opts.onSaved(info); });
  return {
    ydoc, ytext, awareness, undoManager, socket,
    destroy() { removeAwarenessStates(awareness, [ydoc.clientID], 'local'); socket.close(); ydoc.destroy(); },
  };
}

window.WikiEditor = { create, connectCollab };
