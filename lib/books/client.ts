"use client";

import type { Block, Book, CatalogEntry, Chapter } from "./types";

/**
 * Books are static files (public/books/<slug>/book.json) made by the
 * importer. Each is fetched once per session and kept in memory, so moving
 * between the library, a book and its chapters never waits twice.
 */

let catalog: Promise<CatalogEntry[]> | null = null;
const books = new Map<string, Promise<Book>>();
const ready = new Map<string, Book>();

export function loadCatalog(): Promise<CatalogEntry[]> {
  catalog ??= fetch("/books/catalog.json", { cache: "no-cache" })
    .then((r) => (r.ok ? r.json() : []))
    .catch(() => { catalog = null; return []; });
  return catalog;
}

export function loadBook(slug: string): Promise<Book> {
  let p = books.get(slug);
  if (!p) {
    // The catalog carries the import time, so a re-imported book is fetched fresh.
    p = loadCatalog()
      .then((c) => c.find((e) => e.slug === slug)?.importedAt ?? "")
      .then((v) => fetch(`/books/${slug}/book.json${v ? `?v=${encodeURIComponent(v)}` : ""}`))
      .then((r) => { if (!r.ok) throw new Error(`Book not found (${r.status})`); return r.json() as Promise<Book>; })
      .then((b) => { ready.set(slug, b); return b; })
      .catch((e) => { books.delete(slug); throw e; });
    books.set(slug, p);
  }
  return p;
}

/** The book if it has already loaded this session (for instant first paint). */
export const cachedBook = (slug: string) => ready.get(slug);

// ── Positions ──────────────────────────────────────────────────

const blockWords = (b: Block) => ("text" in b ? b.text.split(/\s+/).length : 0) + (b.t === "item" ? b.title.split(/\s+/).length : 0);

/**
 * How far through the book a place is, 0..1, by words — the same on every
 * screen size, unlike page numbers.
 */
export function bookProgress(book: Book, chapterId: string, blockId?: string, within = 0): number {
  const total = book.chapters.reduce((n, c) => n + c.words, 0) || 1;
  let before = 0;
  for (const c of book.chapters) {
    if (c.id !== chapterId) { before += c.words; continue; }
    return Math.min(1, (before + chapterWordsBefore(c, blockId, within)) / total);
  }
  return 0;
}

export function chapterWordsBefore(c: Chapter, blockId?: string, within = 0): number {
  if (!blockId) return 0;
  let n = 0;
  for (const b of c.blocks) {
    if (b.id === blockId) return n + blockWords(b) * within;
    n += blockWords(b);
  }
  return n;
}

export function chapterProgress(c: Chapter, blockId?: string, within = 0): number {
  return c.words ? Math.min(1, chapterWordsBefore(c, blockId, within) / c.words) : 0;
}

export const minutesLeft = (c: Chapter, pct: number) => Math.max(1, Math.round(c.minutes * (1 - pct)));

export function chapterIndex(book: Book, id: string) {
  return book.chapters.findIndex((c) => c.id === id);
}

export function chapterName(c: Chapter): string {
  return c.n != null ? `${c.label} · ${c.title}` : c.title;
}

/** Every Bible reference in the book, in order of first appearance. */
export function bookScripture(book: Book): string[] {
  const seen = new Set<string>();
  for (const c of book.chapters) for (const b of c.blocks) {
    if (b.t === "quote" && b.ref) seen.add(b.ref);
    if (b.t === "p") for (const r of b.refs ?? []) seen.add(r[2]);
  }
  return [...seen];
}
