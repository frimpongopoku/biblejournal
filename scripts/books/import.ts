/**
 * Book importer: turns a PDF into a BibJournal book.
 *
 *   npm run book:inspect -- <slug> <file.pdf>    guess a profile, print every font with samples
 *   npm run book:build   -- <slug> [file.pdf]    build public/books/<slug>/ and update the catalog
 *
 * How it works: poppler's `pdftohtml -xml` gives every line of the PDF with
 * its font (size, family, colour) and position. A book uses each font for one
 * job (body text, section heading, scripture quote, caption…), so the
 * profile at books/<slug>/profile.json maps each font to a role, and the
 * builder walks the pages turning lines into blocks. Full-page pictures
 * become chapter art; inset pictures become figures.
 *
 * The whole process, step by step: .claude/skills/import-book/SKILL.md
 * Needs poppler (pdftohtml, pdftoppm). Uses macOS `sips` to shrink pictures
 * when it is there, and copies them as they are when it is not.
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { findProseRefs, parseRef } from "../../lib/bible-ref-parser";
import {
  BOOK_SCHEMA,
  type Block, type Book, type CatalogEntry, type Chapter, type Format, type Part, type RefSpan,
} from "../../lib/books/types";

const ROOT = path.resolve(__dirname, "../..");
const ROLES = [
  "body", "dropcap", "heading", "chapterLabel", "chapterTitle", "partLabel", "partTitle",
  "quote", "quoteRef", "pull", "calloutLabel", "calloutBody", "caption",
  "itemNumber", "itemTitle", "itemBody", "description", "skip", "unknown",
] as const;
type Role = (typeof ROLES)[number];

interface Profile {
  slug: string;
  /** Where the PDF was last imported from (a hint; the command line wins). */
  pdf?: string;
  meta: { title: string; subtitle?: string; author?: string; series?: string };
  /** Page rendered as the cover picture. */
  coverPage: number;
  /** font key ("size|family|colour") → role */
  fonts: Record<string, Role>;
  /** Text fixes applied to every block after building: { "wrong": "right" }. */
  fixes?: Record<string, string>;
  /** Fixes for picture captions only (they are where broken letter-spacing shows up). */
  captionFixes?: Record<string, string>;
  /** First and last page of the book's content (Introduction to the end); front matter and back cover sit outside. */
  contentPages?: [number, number];
  /** Pages to ignore completely. */
  skipPages?: number[];
}

// ── PDF → lines ────────────────────────────────────────────────

interface Seg { text: string; i: boolean; b: boolean }
interface Line { page: number; top: number; left: number; width: number; key: string; size: number; segs: Seg[]; link: boolean }
interface Img { page: number; top: number; left: number; width: number; height: number; file: string; full: boolean }
interface PageData { n: number; width: number; height: number; lines: Line[]; images: Img[] }

const decode = (s: string) => s
  .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(+d))
  .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
  .replace(/&nbsp;| /g, " ").replace(/&amp;/g, "&");

function parseSegs(html: string): { segs: Seg[]; link: boolean } {
  const link = /<a\b/.test(html);
  const segs: Seg[] = [];
  let i = false, b = false;
  for (const part of html.split(/(<\/?[a-z]+[^>]*>)/i)) {
    if (!part) continue;
    const tag = part.match(/^<(\/?)([a-z]+)/i);
    if (tag) {
      const on = !tag[1];
      if (tag[2].toLowerCase() === "i") i = on;
      if (tag[2].toLowerCase() === "b") b = on;
      continue;
    }
    segs.push({ text: decode(part), i, b });
  }
  return { segs, link };
}

function extract(pdf: string, work: string): PageData[] {
  fs.mkdirSync(work, { recursive: true });
  const base = path.join(work, "b");
  execFileSync("pdftohtml", ["-xml", "-q", pdf, base], { stdio: "ignore" });
  const xml = fs.readFileSync(`${base}.xml`, "utf8");
  const fonts = new Map<string, { key: string; size: number }>();
  for (const m of xml.matchAll(/<fontspec id="(\d+)" size="([\d.]+)" family="([^"]+)" color="([^"]+)"\s*\/>/g)) {
    const family = m[3].replace(/^[A-Z]{6}\+/, "");
    fonts.set(m[1], { key: `${m[2]}|${family}|${m[4]}`, size: +m[2] });
  }
  const pages: PageData[] = [];
  for (const pm of xml.matchAll(/<page number="(\d+)"[^>]*?height="(\d+)" width="(\d+)">([\s\S]*?)<\/page>/g)) {
    const n = +pm[1], height = +pm[2], width = +pm[3];
    const lines: Line[] = [];
    for (const m of pm[4].matchAll(/<text top="(-?\d+)" left="(-?\d+)" width="(\d+)" height="(\d+)" font="(\d+)">([\s\S]*?)<\/text>/g)) {
      const f = fonts.get(m[5]);
      if (!f) continue;
      const { segs, link } = parseSegs(m[6]);
      if (!segs.some((s) => s.text.trim())) continue;
      lines.push({ page: n, top: +m[1], left: +m[2], width: +m[3], key: f.key, size: f.size, segs, link });
    }
    const images: Img[] = [];
    for (const m of pm[4].matchAll(/<image top="(-?\d+)" left="(-?\d+)" width="(\d+)" height="(\d+)" src="([^"]+)"\s*\/>/g)) {
      const img = { page: n, top: +m[1], left: +m[2], width: +m[3], height: +m[4], file: path.resolve(work, path.basename(m[5])), full: false };
      // pdftohtml also lists the neighbouring page's picture off-canvas; keep only what is on this page.
      if (img.left < 0 || img.top < 0 || img.left >= width || img.width < 40 || img.height < 40) continue;
      img.full = img.width >= width * 0.9 && img.height >= height * 0.9;
      images.push(img);
    }
    pages.push({ n, width, height, lines, images });
  }
  return pages;
}

/**
 * pdftohtml splits a line wherever the style changes (an italic word, a
 * cross-reference link in another colour); put the pieces of one row back
 * together when they play the same role.
 */
function mergeRows(lines: Line[], same: (a: Line, b: Line) => boolean): Line[] {
  const sorted = [...lines].sort((a, b) => a.top - b.top || a.left - b.left);
  const out: Line[] = [];
  for (const l of sorted) {
    const prev = out[out.length - 1];
    if (prev && same(prev, l) && Math.abs(prev.top - l.top) <= 3 && l.left >= prev.left) {
      const gap = l.left - (prev.left + prev.width);
      const lastText = prev.segs[prev.segs.length - 1]?.text ?? "";
      const needsSpace = gap > 2 && !/\s$/.test(lastText) && !/^\s/.test(l.segs[0]?.text ?? "");
      prev.segs.push(...(needsSpace ? [{ text: " ", i: false, b: false }] : []), ...l.segs);
      prev.width = l.left + l.width - prev.left;
      prev.link ||= l.link;
    } else out.push({ ...l, segs: [...l.segs] });
  }
  return out;
}

const plain = (l: Line) => l.segs.map((s) => s.text).join("");

// ── Text helpers ───────────────────────────────────────────────

/** "C H A P T E R   1 2" → "CHAPTER 12". Letter-spaced labels use single spaces inside words, wider gaps between. */
function despace(s: string): string {
  const t = s.replace(/ /g, " ").trim();
  const toks = t.split(/ /).filter(Boolean);
  const singles = toks.filter((x) => x.length === 1).length;
  if (toks.length < 3 || singles / toks.length < 0.6) return t.replace(/\s+/g, " ");
  return t.split(/\s{2,}/).map((w) => w.replace(/ /g, "")).join(" ").replace(/\s*·\s*/g, " · ");
}

const SMALL = new Set(["a", "an", "and", "as", "at", "but", "by", "for", "in", "of", "on", "or", "the", "to", "with"]);
function titleCase(s: string): string {
  return s.toLowerCase().split(" ").map((w, i) =>
    i > 0 && SMALL.has(w) ? w : w.replace(/^(\p{L})/u, (c) => c.toUpperCase())).join(" ");
}

const slugify = (s: string) => s.toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

let DICT: Set<string> | null = null;
function dict(): Set<string> {
  if (DICT) return DICT;
  DICT = new Set();
  for (const f of ["/usr/share/dict/words", "/usr/share/dict/web2"]) {
    if (fs.existsSync(f)) for (const w of fs.readFileSync(f, "utf8").split("\n")) if (w) DICT.add(w.toLowerCase());
  }
  return DICT;
}
// Short tokens are where broken spacing hides ("A ND", "SEAL ED"), so only common short words count as words.
const COMMON = new Set(("a i an am as at be by do go he if in is it me my no of oh on or so to up us we ye " +
  "all and any are ask bed bow boy but can cry day did dry end eye far few fig god had has her him his how its " +
  "job key law lay led let lie low man may men new nor not now oil old one our out own pay put red run sat saw " +
  "say sea see set she sin sky son sun ten the too two use war was way who why yes yet you " +
  "for pig eat ate add age ago aid air arm art ash bad bag bar bat bee big bit box bud cap car cow cup cut dew " +
  "die dig dog dot dye ear egg elm ewe fan fat fed fee fit fly fog fox fur gap gem hat hen hid hit hot hut ice " +
  "ink jar jaw joy kid kin lap leg lid lip log lot map mat mix mud net nod nut oak odd owl ox pan pen pet pie " +
  "pin pit pot raw ray rib rod row rub sad sat sew six sow tax tea tie tin tip toe top toy tub vow wax web wet " +
  "win wit woe won").split(" "));

function isWord(tok: string): boolean {
  const w = tok.toLowerCase().replace(/^[^a-z]+|[^a-z']+$/g, "");
  if (!w) return true;
  if (w.length <= 3) return COMMON.has(w);
  const d = dict();
  if (!d.size) return true;
  if (d.has(w)) return true;
  const stem = (x: string) => x.length >= 3 && d.has(x);
  for (const suf of ["s", "es", "ed", "d", "ing", "'s"]) if (w.endsWith(suf) && stem(w.slice(0, -suf.length))) return true;
  if (w.endsWith("ies") && stem(w.slice(0, -3) + "y")) return true;
  if (/ours?$/.test(w) && stem(w.replace(/ours?$/, "or"))) return true; // British spelling: colours
  return false;
}

/** Captions set in spaced capitals come out as "T WO PAT HS"; glue fragments back into words. */
function fixKerning(s: string): { text: string; doubtful: string[] } {
  const toks = s.replace(/\s+/g, " ").replace(/ ([.,;:!?])/g, "$1").replace(/(\w)- (\w)/g, "$1-$2").trim().split(" ");
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = 0; i < toks.length && !changed; i++) {
      if (isWord(toks[i])) continue;
      // Join with the next fragment first, then the previous, then both.
      const tries: [number, number][] = [[i, 2], [i - 1, 2], [i - 1, 3], [i, 3]];
      for (const [a, len] of tries) {
        if (a < 0 || a + len > toks.length) continue;
        const joined = toks.slice(a, a + len).join("");
        if (isWord(joined)) { toks.splice(a, len, joined); changed = true; break; }
      }
    }
  }
  return { text: toks.join(" "), doubtful: toks.filter((t) => !isWord(t)) };
}

/** Growing text with formatting ranges, joined the way a reader expects across line ends. */
class Text {
  text = "";
  f: Format[] = [];
  add(segs: Seg[]) {
    for (const [k, s] of segs.entries()) {
      let t = s.text.replace(/\s+/g, " ");
      if (k === 0 && this.text) {
        t = t.replace(/^ /, "");
        // Line ended on a hyphen or dash: the word continues ("made-" + "up").
        const glue = /[-—–]$/.test(this.text) && /^\S/.test(t) ? "" : this.text.endsWith(" ") ? "" : " ";
        this.text += glue;
      } else if (this.text.endsWith(" ")) t = t.replace(/^ /, "");
      const start = this.text.length;
      this.text += t;
      const end = this.text.trimEnd().length;
      if (s.i && end > start) this.mark(start, end, "i");
      if (s.b && end > start) this.mark(start, end, "b");
    }
  }
  private mark(from: number, to: number, kind: "i" | "b") {
    const last = this.f[this.f.length - 1];
    // Join "<i>Choose</i> <i>you this day</i>" across the space between.
    if (last && last[2] === kind && /^\s*$/.test(this.text.slice(last[1], from))) last[1] = to;
    else this.f.push([from, to, kind]);
  }
  done(): { text: string; f?: Format[] } {
    const lead = this.text.length - this.text.trimStart().length;
    const text = this.text.trim();
    const f = this.f
      .map(([a, b, k]) => [Math.max(0, a - lead), Math.min(text.length, b - lead), k] as Format)
      .filter(([a, b]) => b > a);
    return f.length ? { text, f } : { text };
  }
}

// ── Lines → book ───────────────────────────────────────────────

interface Draft {
  chapters: (Chapter & { titleBuf: string[]; drafts: DraftBlock[] })[];
  parts: Part[];
  description: string[];
}
type DraftBlock =
  | { t: "p"; buf: Text; drop?: boolean; page: number; lastTop: number }
  | { t: "h"; buf: Text; page: number; lastTop: number }
  | { t: "quote"; buf: Text; ref?: string; page: number; lastTop: number }
  | { t: "pull"; buf: Text; page: number; lastTop: number }
  | { t: "callout"; label: string; buf: Text; page: number; lastTop: number }
  | { t: "figure"; img: Img; caption: string[] }
  | { t: "item"; n: string; title: Text; buf: Text; page: number; lastTop: number };

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
}
function mode(xs: number[]): number {
  const c = new Map<number, number>();
  for (const x of xs) c.set(x, (c.get(x) ?? 0) + 1);
  return [...c.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
}

function buildDraft(rawPages: PageData[], profile: Profile) {
  const roleOf = (l: Line): Role => profile.fonts[l.key] ?? "unknown";
  const pages = rawPages.map((p) => ({ ...p, lines: mergeRows(p.lines, (a, b) => roleOf(a) === roleOf(b)) }));
  const skip = new Set(profile.skipPages ?? []);
  const [from, to] = profile.contentPages ?? [1, Infinity];
  const unknown = new Map<string, string[]>();

  // Measure the body text: its left edge, its first-line indent and its line spacing.
  const body = pages.flatMap((p) => p.lines.filter((l) => roleOf(l) === "body"));
  const baseLeft = mode(body.map((l) => l.left));
  const indentLeft = mode(body.map((l) => l.left).filter((x) => x > baseLeft && x < baseLeft + 40)) || baseLeft + 18;
  const gaps: number[] = [];
  for (const p of pages) {
    const b = p.lines.filter((l) => roleOf(l) === "body");
    for (let i = 1; i < b.length; i++) gaps.push(b[i].top - b[i - 1].top);
  }
  const lh = median(gaps.filter((g) => g > 0)) || 30;

  const d: Draft = { chapters: [], parts: [], description: [] };
  let pendingArt: Img | null = null;
  let dropcap: string | null = null;
  let descBuf: Text | null = null, descTop = 0, descGap = 0, descPage = 0;
  const cur = () => d.chapters[d.chapters.length - 1];
  const last = () => cur()?.drafts[cur().drafts.length - 1];

  for (const page of pages) {
    if (skip.has(page.n)) continue;
    const inBody = page.n >= from && page.n <= to;
    const roles = page.lines.map((l) => {
      const r = roleOf(l);
      // Outside the content pages only the book's description is read.
      return inBody || r === "description" ? r : "skip";
    });
    for (const img of inBody ? page.images : []) {
      if (img.full) { pendingArt = img; continue; }
      if (cur()) cur().drafts.push({ t: "figure", img, caption: [] });
    }
    for (const [idx, line] of page.lines.entries()) {
      const role = roles[idx];
      const text = plain(line);
      if (role === "skip") continue;
      if (role === "unknown") {
        const s = unknown.get(line.key) ?? [];
        if (s.length < 3) s.push(`p${page.n}: ${text.trim().slice(0, 60)}`);
        unknown.set(line.key, s);
        continue;
      }
      const ch = cur();
      const prev = last();
      const samePage = (b: { page: number }) => b.page === page.n;
      const near = (b: { page: number; lastTop: number }, k = 1.45) => samePage(b) && line.top - b.lastTop <= lh * k;

      switch (role) {
        case "description": {
          // Paragraphs here are told apart by a slightly wider gap than the line spacing.
          const gap = line.top - descTop;
          const newPage = page.n !== descPage;
          const breaks = !descBuf || (!newPage && descGap > 0 && gap > descGap * 1.06) ||
            (newPage && /[.!?]$/.test(descBuf.text.trim()));
          if (breaks) {
            if (descBuf) d.description.push(descBuf.done().text);
            descBuf = new Text();
          }
          if (!newPage && !breaks && (!descGap || gap < descGap)) descGap = gap;
          descBuf!.add(line.segs);
          descTop = line.top; descPage = page.n;
          break;
        }
        case "partLabel": {
          const label = titleCase(despace(text));
          const part: Part = { id: `part-${d.parts.length + 1}`, label, title: "" };
          if (pendingArt?.page === page.n) { part.art = pendingArt.file; pendingArt = null; }
          d.parts.push(part);
          break;
        }
        case "partTitle": {
          const p = d.parts[d.parts.length - 1];
          if (p) p.title = (p.title ? p.title + " " : "") + text.trim();
          break;
        }
        case "chapterLabel": {
          const raw = despace(text).toUpperCase();
          const m = raw.match(/^CHAPTER\s+(\d+)$/);
          const n = m ? +m[1] : null;
          const label = m ? `Chapter ${n}` : titleCase(raw);
          const c = {
            id: n != null ? String(n) : slugify(label), n, label, title: n != null ? "" : label,
            partId: d.parts[d.parts.length - 1]?.id, words: 0, minutes: 0, sections: [], blocks: [],
            titleBuf: [] as string[], drafts: [] as DraftBlock[],
          } as Draft["chapters"][number];
          // Back matter after the last part sits outside it.
          if (n == null && d.chapters.some((x) => x.n != null)) c.partId = undefined;
          if (pendingArt) { c.art = pendingArt.file; pendingArt = null; }
          d.chapters.push(c);
          dropcap = null;
          break;
        }
        case "chapterTitle": {
          if (ch && ch.drafts.length === 0) ch.titleBuf.push(text.trim());
          break;
        }
        case "dropcap": dropcap = text.trim(); break;
        case "body": {
          if (!ch) break;
          if (dropcap) {
            // The drop cap joins its word: "I" + "t is two in the morning…"
            const cap = dropcap;
            const buf = new Text();
            buf.add(line.segs.map((s, k) => (k === 0 ? { ...s, text: cap + s.text.replace(/^\s+/, "") } : s)));
            ch.drafts.push({ t: "p", buf, drop: true, page: page.n, lastTop: line.top });
            dropcap = null;
            break;
          }
          const indented = Math.abs(line.left - indentLeft) <= 3;
          let target: DraftBlock | undefined = prev;
          // Text interrupted by a picture carries on after it.
          if (target?.t === "figure" && !indented) {
            const before = ch.drafts[ch.drafts.length - 2];
            if (before?.t === "p" && !/[.!?:"”’)]$/.test(before.buf.text.trim())) target = before;
          }
          const carries = target?.t === "p" && !indented &&
            (near(target) || (target.page !== page.n && page.n - target.page <= 2));
          if (carries && target?.t === "p") {
            target.buf.add(line.segs);
            target.page = page.n; target.lastTop = line.top;
          } else {
            const buf = new Text();
            buf.add(line.segs);
            ch.drafts.push({ t: "p", buf, page: page.n, lastTop: line.top });
          }
          break;
        }
        case "heading": {
          if (!ch) break;
          if (prev?.t === "h" && near(prev)) { prev.buf.add(line.segs); prev.lastTop = line.top; break; }
          const buf = new Text(); buf.add(line.segs.map((s) => ({ ...s, b: false })));
          ch.drafts.push({ t: "h", buf, page: page.n, lastTop: line.top });
          break;
        }
        case "quote": {
          if (!ch) break;
          if (prev?.t === "quote" && !prev.ref && (near(prev, 1.6) || prev.page !== page.n)) {
            prev.buf.add(line.segs); prev.page = page.n; prev.lastTop = line.top; break;
          }
          const buf = new Text(); buf.add(line.segs);
          ch.drafts.push({ t: "quote", buf, page: page.n, lastTop: line.top });
          break;
        }
        case "quoteRef": {
          const q = [...(ch?.drafts ?? [])].reverse().find((b) => b.t === "quote") as Extract<DraftBlock, { t: "quote" }> | undefined;
          if (q) q.ref = ((q.ref ? q.ref + " " : "") + despace(text)).trim();
          break;
        }
        case "pull": {
          if (!ch) break;
          if (prev?.t === "pull" && near(prev, 1.6)) { prev.buf.add(line.segs); prev.lastTop = line.top; break; }
          const buf = new Text(); buf.add(line.segs);
          ch.drafts.push({ t: "pull", buf, page: page.n, lastTop: line.top });
          break;
        }
        case "calloutLabel": {
          if (!ch) break;
          ch.drafts.push({ t: "callout", label: titleCase(despace(text)), buf: new Text(), page: page.n, lastTop: line.top });
          break;
        }
        case "calloutBody": {
          const c = [...(ch?.drafts ?? [])].reverse().find((b) => b.t === "callout") as Extract<DraftBlock, { t: "callout" }> | undefined;
          if (c) { c.buf.add(line.segs); c.page = page.n; c.lastTop = line.top; }
          break;
        }
        case "caption": {
          const fig = [...(ch?.drafts ?? [])].reverse().find((b) => b.t === "figure") as Extract<DraftBlock, { t: "figure" }> | undefined;
          if (fig) fig.caption.push(text.trim());
          break;
        }
        case "itemNumber": {
          if (!ch) break;
          ch.drafts.push({ t: "item", n: text.trim(), title: new Text(), buf: new Text(), page: page.n, lastTop: line.top });
          break;
        }
        case "itemTitle": case "itemBody": {
          const it = [...(ch?.drafts ?? [])].reverse().find((b) => b.t === "item") as Extract<DraftBlock, { t: "item" }> | undefined;
          if (!it) break;
          if (role === "itemTitle") it.title.add(line.segs.map((s) => ({ ...s, b: false })));
          else it.buf.add(line.segs);
          it.page = page.n; it.lastTop = line.top;
          break;
        }
      }
    }
  }
  if (descBuf) d.description.push((descBuf as Text).done().text);
  return { draft: d, unknown, metrics: { baseLeft, indentLeft, lh } };
}

// ── Draft → JSON + pictures ────────────────────────────────────

function applyFixes(s: string, fixes: Record<string, string>) {
  let out = s;
  for (const [a, b] of Object.entries(fixes)) out = out.split(a).join(b);
  return out;
}

function shrink(src: string, dest: string, maxEdge: number) {
  try {
    execFileSync("sips", ["-s", "format", "jpeg", "-s", "formatOptions", "72", "-Z", String(maxEdge), src, "--out", dest], { stdio: "ignore" });
  } catch {
    fs.copyFileSync(src, dest);
  }
}

function refLabel(raw: string): string | undefined {
  const r = parseRef(titleCase(raw.replace(/\s*[-–]\s*/g, "-")));
  if (!r) return undefined;
  return `${r.book} ${r.chapter}${r.verse ? `:${r.verse}${r.verseEnd ? `–${r.verseEnd}` : ""}` : ""}`;
}

function finish(d: Draft, profile: Profile, outDir: string) {
  const fixes = profile.fixes ?? {};
  const warnings: string[] = [];
  const copied = new Map<string, string>();
  const place = (src: string, name: string, edge: number) => {
    if (copied.has(src)) return copied.get(src)!;
    shrink(src, path.join(outDir, name), edge);
    copied.set(src, name);
    return name;
  };

  const chapters: Chapter[] = d.chapters.map((c) => {
    const blocks: Block[] = [];
    let k = 0;
    const id = () => `${c.id}.${++k}`;
    for (const b of c.drafts) {
      if (b.t === "figure") {
        const name = place(b.img.file, `${c.id}-fig-${k + 1}.jpg`, 1200);
        const raw = b.caption.join(" ");
        const kerned = raw ? fixKerning(despace(raw)).text : "";
        const text = applyFixes(applyFixes(kerned, profile.captionFixes ?? {}), fixes);
        const doubtful = text.split(" ").filter((t) => !isWord(t));
        if (doubtful.length) warnings.push(`caption in ${c.label} has odd words: ${doubtful.join(", ")} — add a captionFix to the profile if they're wrong`);
        blocks.push({ id: id(), t: "figure", src: name, w: b.img.width, h: b.img.height, ...(text ? { caption: text } : {}) });
        continue;
      }
      const { text, f } = (b.t === "item" ? b.buf : b.buf).done();
      const fixed = applyFixes(text, fixes);
      const fmt = fixed === text ? f : undefined; // a fix shifts offsets; drop formatting rather than misplace it
      if (!fixed && b.t !== "callout") continue;
      switch (b.t) {
        case "p": {
          const refs: RefSpan[] = findProseRefs(fixed).map((r) => [r.from, r.to, r.label]);
          blocks.push({ id: id(), t: "p", text: fixed, ...(fmt ? { f: fmt } : {}), ...(refs.length ? { refs } : {}), ...(b.drop ? { drop: true } : {}) });
          break;
        }
        case "h": blocks.push({ id: id(), t: "h", text: fixed }); break;
        case "quote": {
          const ref = b.ref ? refLabel(b.ref) : undefined;
          if (b.ref && !ref) warnings.push(`${c.label}: couldn't read the reference "${b.ref}"`);
          blocks.push({ id: id(), t: "quote", text: fixed, ...(fmt ? { f: fmt } : {}), ...(ref ? { ref } : {}) });
          break;
        }
        case "pull": blocks.push({ id: id(), t: "pull", text: fixed, ...(fmt ? { f: fmt } : {}) }); break;
        case "callout": blocks.push({ id: id(), t: "callout", label: b.label, text: fixed, ...(fmt ? { f: fmt } : {}) }); break;
        case "item": blocks.push({ id: id(), t: "item", n: b.n, title: applyFixes(b.title.done().text, fixes), text: fixed, ...(fmt ? { f: fmt } : {}) }); break;
      }
    }
    const words = blocks.reduce((n, b) => n + ("text" in b ? b.text.split(/\s+/).filter(Boolean).length : 0), 0);
    const titleJoined = c.titleBuf.join(" ").trim();
    const title = c.n != null ? titleJoined || c.label : c.label;
    const subtitle = c.n == null && titleJoined && titleJoined !== c.label ? titleJoined : undefined;
    const art = c.art ? place(c.art, `${c.id}-art.jpg`, 1400) : undefined;
    if (!blocks.length) warnings.push(`${c.label} came out empty`);
    return {
      id: c.id, n: c.n, label: c.label, title: applyFixes(title, fixes), ...(subtitle ? { subtitle } : {}),
      ...(c.partId ? { partId: c.partId } : {}), ...(art ? { art } : {}),
      words, minutes: Math.max(1, Math.round(words / 220)),
      sections: blocks.filter((b) => b.t === "h").map((b) => ({ id: b.id, title: (b as { text: string }).text })),
      blocks,
    };
  });

  const ids = new Set<string>();
  for (const c of chapters) {
    if (ids.has(c.id)) warnings.push(`two chapters share the id "${c.id}"`);
    ids.add(c.id);
  }
  const parts = d.parts.map((p) => ({ ...p, ...(p.art ? { art: place(p.art, `${p.id}-art.jpg`, 1400) } : {}) }));
  return { chapters, parts, warnings };
}

// ── Commands ───────────────────────────────────────────────────

const profilePath = (slug: string) => path.join(ROOT, "books", slug, "profile.json");

function readProfile(slug: string): Profile {
  const p = profilePath(slug);
  if (!fs.existsSync(p)) throw new Error(`No profile at ${path.relative(ROOT, p)}. Run book:inspect first.`);
  return JSON.parse(fs.readFileSync(p, "utf8"));
}

function fontTable(pages: PageData[]) {
  const rows = new Map<string, { chars: number; pages: Set<number>; samples: string[]; lefts: number[]; italic: number; size: number; links: number; spaced: number }>();
  for (const p of pages) for (const l of mergeRows(p.lines, (a, b) => a.key === b.key)) {
    const t = plain(l).trim();
    const r = rows.get(l.key) ?? { chars: 0, pages: new Set(), samples: [], lefts: [], italic: 0, size: l.size, links: 0, spaced: 0 };
    r.chars += t.length; r.pages.add(p.n); r.lefts.push(l.left);
    if (l.segs.some((s) => s.i)) r.italic++;
    if (l.link) r.links++;
    if (despace(t) !== t.replace(/\s+/g, " ")) r.spaced++;
    if (r.samples.length < 4 && t.length > 0 && !r.samples.includes(t)) r.samples.push(`p${p.n}: ${t.slice(0, 70)}`);
    rows.set(l.key, r);
  }
  return [...rows.entries()].sort((a, b) => b[1].chars - a[1].chars);
}

function guessRoles(table: ReturnType<typeof fontTable>): Record<string, Role> {
  const out: Record<string, Role> = {};
  const [bodyKey, body] = table[0] ?? [];
  for (const [key, r] of table) {
    let role: Role = "unknown";
    const n = r.lefts.length;
    if (key === bodyKey) role = "body";
    else if (r.links / n > 0.5) role = "skip";
    else if (r.samples.every((s) => /^p\d+: \d+$/.test(s))) role = "skip"; // page numbers
    else if (body && r.size >= body.size * 2 && r.chars / n <= 1.5) role = "dropcap";
    else if (body && key.split("|")[1] === bodyKey.split("|")[1] && r.size === body.size && r.italic / n > 0.6) role = "quote";
    out[key] = role;
  }
  return out;
}

function inspect(slug: string, pdf: string) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "bj-book-"));
  const pages = extract(pdf, work);
  const table = fontTable(pages);
  const p = profilePath(slug);
  let profile: Profile;
  if (fs.existsSync(p)) {
    profile = JSON.parse(fs.readFileSync(p, "utf8"));
    const guessed = guessRoles(table);
    for (const [k] of table) if (!(k in profile.fonts)) profile.fonts[k] = guessed[k];
    profile.pdf = pdf;
  } else {
    profile = { slug, pdf, meta: { title: "", author: "" }, coverPage: 1, fonts: guessRoles(table), fixes: {} };
  }
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(profile, null, 2) + "\n");
  console.log(`${pages.length} pages · ${pages.reduce((n, pg) => n + pg.images.length, 0)} pictures (${pages.reduce((n, pg) => n + pg.images.filter((i) => i.full).length, 0)} full-page)\n`);
  console.log("Fonts, most text first. Set each one's role in", path.relative(ROOT, p));
  console.log(`Roles: ${ROLES.join(", ")}\n`);
  for (const [key, r] of table) {
    const pages = [...r.pages];
    console.log(`"${key}"  → ${profile.fonts[key]}`);
    console.log(`    ${r.chars} chars on ${pages.length} pages (${Math.min(...pages)}–${Math.max(...pages)}), left ${mode(r.lefts)}${r.italic ? `, italic ${Math.round((r.italic / r.lefts.length) * 100)}%` : ""}${r.spaced ? ", letter-spaced" : ""}${r.links ? ", links" : ""}`);
    for (const s of r.samples) console.log(`    ${s}`);
  }
  fs.rmSync(work, { recursive: true, force: true });
}

function build(slug: string, pdfArg?: string) {
  const profile = readProfile(slug);
  const pdf = pdfArg ?? profile.pdf;
  if (!pdf || !fs.existsSync(pdf)) throw new Error(`PDF not found: ${pdf ?? "(none given)"}`);
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "bj-book-"));
  const pages = extract(pdf, work);
  const { draft, unknown, metrics } = buildDraft(pages, profile);

  const outDir = path.join(ROOT, "public", "books", slug);
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  const { chapters, parts, warnings } = finish(draft, profile, outDir);

  // Cover: the cover page as printed, title and all.
  execFileSync("pdftoppm", ["-jpeg", "-r", "200", "-f", String(profile.coverPage), "-l", String(profile.coverPage), "-singlefile", pdf, path.join(work, "cover")]);
  shrink(path.join(work, "cover.jpg"), path.join(outDir, "cover.jpg"), 1200);

  const book: Book = {
    v: BOOK_SCHEMA, slug,
    title: profile.meta.title, subtitle: profile.meta.subtitle, author: profile.meta.author, series: profile.meta.series,
    description: draft.description.map((s) => applyFixes(s, profile.fixes ?? {})),
    cover: "cover.jpg", importedAt: new Date().toISOString(), parts, chapters,
  };
  fs.writeFileSync(path.join(outDir, "book.json"), JSON.stringify(book));

  const words = chapters.reduce((n, c) => n + c.words, 0);
  const entry: CatalogEntry = {
    slug, title: book.title, subtitle: book.subtitle, author: book.author, series: book.series, cover: book.cover,
    chapters: chapters.length, words, minutes: Math.round(words / 220), importedAt: book.importedAt,
  };
  const catPath = path.join(ROOT, "public", "books", "catalog.json");
  const catalog: CatalogEntry[] = fs.existsSync(catPath) ? JSON.parse(fs.readFileSync(catPath, "utf8")) : [];
  fs.writeFileSync(catPath, JSON.stringify([entry, ...catalog.filter((c) => c.slug !== slug)], null, 2) + "\n");
  fs.rmSync(work, { recursive: true, force: true });

  // Report
  const kb = Math.round(fs.statSync(path.join(outDir, "book.json")).size / 1024);
  console.log(`Built ${book.title} → public/books/${slug}/ (book.json ${kb} KB, ${fs.readdirSync(outDir).length - 1} pictures)`);
  console.log(`body left ${metrics.baseLeft}, indent ${metrics.indentLeft}, line ${metrics.lh}px · ${words} words · ~${entry.minutes} min\n`);
  for (const p of parts) console.log(`  ${p.label} · ${p.title}${p.art ? " [art]" : ""}`);
  for (const c of chapters) {
    const n = (t: string) => c.blocks.filter((b) => b.t === t).length;
    console.log(`  ${c.id.padEnd(22)} ${c.title.slice(0, 34).padEnd(34)} ${String(c.words).padStart(5)}w  p${n("p")} h${n("h")} q${n("quote")} pull${n("pull")} call${n("callout")} fig${n("figure")} item${n("item")}${c.art ? " art" : ""}${c.partId ? ` ${c.partId}` : ""}`);
  }
  if (unknown.size) {
    console.log("\nFonts with no role (their text was left out):");
    for (const [k, s] of unknown) console.log(`  "${k}"\n    ${s.join("\n    ")}`);
  }
  if (warnings.length) console.log("\nCheck:\n  " + warnings.join("\n  "));
}

const [cmd, slug, file] = process.argv.slice(2);
try {
  if (cmd === "inspect" && slug && file) inspect(slug, path.resolve(file.replace(/^~/, os.homedir())));
  else if (cmd === "build" && slug) build(slug, file ? path.resolve(file.replace(/^~/, os.homedir())) : undefined);
  else {
    console.log("Usage:\n  npm run book:inspect -- <slug> <file.pdf>\n  npm run book:build -- <slug> [file.pdf]");
    process.exit(1);
  }
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
}
