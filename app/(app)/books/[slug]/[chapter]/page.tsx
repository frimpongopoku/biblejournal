"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import { ArrowRight, ChevronLeft, List, NotebookText, X } from "lucide-react";
import { useAuthStore } from "@/store/auth.store";
import { useFloatWindowsStore } from "@/store/floatWindows.store";
import { useBookReaderStore, LEADING, MEASURE, PAGE_THEMES } from "@/store/bookReader.store";
import { readingFontStyle } from "@/store/writing.store";
import { useBook, useBookMarks, useBookStates, useChapterNotes } from "@/hooks/useBooks";
import { assetUrl, type Book, type Chapter } from "@/lib/books/types";
import { bookProgress, chapterIndex, chapterName, chapterProgress, minutesLeft } from "@/lib/books/client";
import { deviceId, yourDevice, timeAgo } from "@/lib/books/device";
import { copyText, journalFromBook, prayFromBook, useMedia, type Passage } from "@/lib/books/share";
import { parseRef } from "@/lib/bible-ref-parser";
import { studyColorHex } from "@/lib/study-colors";
import {
  createBookMark, deleteBookMark, saveBookPlace, updateBookMark,
  type BookMark, type BookPlace, type BookState, type MarkKind,
} from "@/services/books.service";
import { BlockView } from "@/components/books/BlockView";
import { pointOffset } from "@/components/books/RichText";
import { SelectionBar, Toast, VersePop, type NoteDraft } from "@/components/books/ReaderPopovers";
import { ContentsList, Drawer, TextSettings } from "@/components/books/ReaderPanels";
import { FloatingFrame, NotesPanel } from "@/components/books/NotesPanel";
import { Pager, type PagerHandle } from "@/components/books/Pager";

/** Where the eye is while reading: this far down the screen. */
const READ_LINE = 0.22;

interface SelPart { blockId: string; start: number; end: number; quote: string }
interface Sel { parts: SelPart[]; rect: DOMRect; quote: string }
type ToastT = { text: string; action?: { label: string; run: () => void } } | null;

export default function ChapterPage() {
  const { slug, chapter } = useParams<{ slug: string; chapter: string }>();
  // A fresh reader per chapter: restore, measuring and selection all start clean.
  return <Suspense fallback={<ReaderSkeleton />}><ChapterReader key={`${slug}/${chapter}`} /></Suspense>;
}

function ChapterReader() {
  const { slug, chapter: chapterId } = useParams<{ slug: string; chapter: string }>();
  const search = useSearchParams();
  const router = useRouter();
  const uid = useAuthStore((s) => s.user?.uid);
  const { book, error } = useBook(slug);
  const states = useBookStates();
  const state = states?.[slug] ?? null;
  const marks = useBookMarks(slug);
  const chapterNotes = useChapterNotes(slug);
  const prefs = useBookReaderStore();
  const openAsk = useFloatWindowsStore((s) => s.openAsk);
  const openBibleAt = useFloatWindowsStore((s) => s.openBibleAt);
  const touch = useMedia("(pointer: coarse)");
  const wide = useMedia("(min-width: 1280px)");
  // The notes panel can float over the page where there's room; on phones it docks along the bottom.
  const canFloat = useMedia("(min-width: 1024px)");
  const notesFloating = prefs.notesOpen && prefs.notesMode === "floating" && canFloat;
  const notesDocked = prefs.notesOpen && !notesFloating;
  // Pages (curl or slide) are the default; scrolling one long column is a setting.
  const paged = prefs.turn !== "scroll";

  const chapter = book?.chapters.find((c) => c.id === chapterId) ?? null;
  const idx = book && chapter ? chapterIndex(book, chapter.id) : -1;
  const next = book && idx >= 0 ? book.chapters[idx + 1] ?? null : null;
  const prev = book && idx > 0 ? book.chapters[idx - 1] : null;

  const scrollRef = useRef<HTMLDivElement>(null);
  const pagerRef = useRef<PagerHandle>(null);
  const [pagerReady, setPagerReady] = useState(false);
  const articleRef = useRef<HTMLElement>(null);
  const [pct, setPct] = useState(0);
  const [barHidden, setBarHidden] = useState(false);
  const [panel, setPanel] = useState<"contents" | "text" | null>(null);
  const [sel, setSel] = useState<Sel | null>(null);
  const [active, setActive] = useState<{ mark: BookMark; rect: DOMRect } | null>(null);
  const [draft, setDraft] = useState<(NoteDraft & { parts?: SelPart[]; markId?: string }) | null>(null);
  const [verse, setVerse] = useState<{ label: string; rect: DOMRect; blockId?: string } | null>(null);
  const [toast, setToast] = useState<ToastT>(null);
  const [remote, setRemote] = useState<BookState | null>(null);
  const [flash, setFlash] = useState<string | null>(null);

  const byBlock = useMemo(() => {
    const m = new Map<string, BookMark[]>();
    for (const x of marks ?? []) if (x.chapterId === chapterId) m.set(x.blockId, [...(m.get(x.blockId) ?? []), x]);
    return m;
  }, [marks, chapterId]);
  const blockText = useCallback((id: string) => {
    const b = chapter?.blocks.find((x) => x.id === id);
    return b && "text" in b ? b.text : "";
  }, [chapter]);
  const where = chapter ? `${book?.title}, ${chapterName(chapter)}` : "";

  useEffect(() => { if (chapter && book) document.title = `${chapter.title} · ${book.title}`; }, [chapter, book]);

  // ── Place: measure, save, restore ────────────────────────────

  const restored = useRef(false);
  const openedAt = useRef(0);
  const dismissedAt = useRef(0);
  const lastSaved = useRef<BookPlace | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** The paragraph you're on, kept up to date so switching between pages and scrolling keeps your place. */
  const anchorRef = useRef<{ blockId: string; within: number } | null>(null);
  const latest = useRef({ book, chapter, state, uid, paged });
  useEffect(() => { latest.current = { book, chapter, state, uid, paged }; }, [book, chapter, state, uid, paged]);
  useEffect(() => { openedAt.current = Date.now(); }, []);

  const measure = useCallback((): { place: BookPlace; pct: number; end: boolean } | null => {
    const sc = scrollRef.current, ch = latest.current.chapter;
    if (latest.current.paged) {
      const m = pagerRef.current?.measure();
      if (!m || !ch) return null;
      const end = m.page >= m.pages - 1;
      return { place: { chapterId: ch.id, blockId: m.blockId, within: m.within }, pct: end ? 1 : chapterProgress(ch, m.blockId, m.within), end };
    }
    if (!sc || !ch) return null;
    const els = Array.from(sc.querySelectorAll<HTMLElement>("[data-block]"));
    if (!els.length) return null;
    const scTop = sc.getBoundingClientRect().top;
    const line = sc.clientHeight * READ_LINE;
    let hit = els[0], within = 0;
    for (const el of els) {
      const r = el.getBoundingClientRect();
      if (r.top - scTop <= line) { hit = el; within = Math.max(0, Math.min(1, (line - (r.top - scTop)) / Math.max(1, r.height))); }
      else break;
    }
    const end = sc.scrollTop + sc.clientHeight >= sc.scrollHeight - 120;
    const blockId = hit.dataset.block!;
    return { place: { chapterId: ch.id, blockId, within }, pct: end ? 1 : chapterProgress(ch, blockId, within), end };
  }, []);

  const save = useCallback((force = false) => {
    const { book: b, chapter: ch, state: st, uid: u } = latest.current;
    if (!b || !ch || !u || !restored.current) return;
    const m = measure();
    if (!m) return;
    const prev = lastSaved.current;
    if (!force && prev && prev.chapterId === m.place.chapterId && prev.blockId === m.place.blockId && Math.abs(prev.within - m.place.within) < 0.08) return;
    lastSaved.current = m.place;
    const furthest = Math.max(st?.chapters[ch.id]?.pct ?? 0, m.pct);
    void saveBookPlace(u, b.slug, m.place, bookProgress(b, ch.id, m.place.blockId, m.place.within),
      { pct: furthest, read: m.end && !st?.chapters[ch.id]?.readAt }, !st);
  }, [measure]);

  const scrollToPlace = useCallback((p: { blockId: string; within?: number }, smooth = false) => {
    const sc = scrollRef.current;
    const el = sc?.querySelector<HTMLElement>(`[data-block="${CSS.escape(p.blockId)}"]`);
    if (!sc || !el) return false;
    const top = el.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop;
    sc.scrollTo({ top: Math.max(0, top + (p.within ?? 0) * el.offsetHeight - sc.clientHeight * READ_LINE + 4), behavior: smooth ? "smooth" : "instant" });
    return true;
  }, []);

  /** Show a place in whichever layout is on: a page jump, or a scroll. */
  const goToPlace = useCallback((p: { blockId: string; within?: number } | "start" | "end", smooth = false) => {
    if (latest.current.paged) return pagerRef.current?.goTo(typeof p === "string" ? p : { blockId: p.blockId, within: p.within ?? 0 }) ?? false;
    const sc = scrollRef.current;
    if (p === "start") { sc?.scrollTo({ top: 0 }); return true; }
    if (p === "end") { sc?.scrollTo({ top: sc.scrollHeight }); return true; }
    return scrollToPlace(p, smooth);
  }, [scrollToPlace]);

  // Restore once the chapter, your saved place and the fonts are all ready.
  useEffect(() => {
    if (restored.current || !chapter || states === null || marks === null) return;
    if (paged && !pagerReady) return;
    let live = true;
    (document.fonts?.ready ?? Promise.resolve()).then(() => requestAnimationFrame(() => {
      if (!live || restored.current) return;
      const at = search.get("at"), m = search.get("m");
      if (at === "start" || at === "end") {
        goToPlace(at);
      } else if (at) {
        goToPlace({ blockId: at, within: 0 });
        if (m) { setFlash(m); setTimeout(() => setFlash(null), 1600); }
      } else if (state?.place?.chapterId === chapter.id) {
        goToPlace(state.place);
        lastSaved.current = state.place;
        if (state.device.id && state.device.id !== deviceId()) {
          setToast({ text: `Picked up where you left off on ${yourDevice(state.device.label)}` });
        }
      }
      restored.current = true;
      const now = measure();
      anchorRef.current = now?.place ?? null;
      if (!paged) setPct(now?.pct ?? 0);
    }));
    return () => { live = false; };
  }, [chapter, states, marks, state, search, goToPlace, measure, paged, pagerReady]);

  // Switching between pages and scrolling mid-chapter keeps the paragraph you were on.
  const onPagerReady = useCallback(() => {
    if (restored.current && anchorRef.current) pagerRef.current?.goTo(anchorRef.current);
    else setPagerReady(true);
  }, []);
  useEffect(() => {
    if (paged || !restored.current || !anchorRef.current) return;
    const a = anchorRef.current;
    const id = requestAnimationFrame(() => scrollToPlace(a));
    return () => cancelAnimationFrame(id);
  }, [paged, scrollToPlace]);

  // Opening a chapter and staying a moment counts as being there.
  useEffect(() => {
    const t = setTimeout(() => save(), 4000);
    return () => clearTimeout(t);
  }, [chapterId, save]);

  // Save when the page goes to the background (switching apps, closing the laptop) and on the way out.
  useEffect(() => {
    const flush = () => { if (document.visibilityState === "hidden") save(true); };
    const leave = () => save(true);
    document.addEventListener("visibilitychange", flush);
    window.addEventListener("pagehide", leave);
    return () => {
      document.removeEventListener("visibilitychange", flush);
      window.removeEventListener("pagehide", leave);
      if (saveTimer.current) clearTimeout(saveTimer.current);
      save(true);
    };
  }, [save]);

  // Another device moved on while this one was open: offer, never yank.
  useEffect(() => {
    if (!state?.place || !restored.current) return;
    if (state.device.id === deviceId() || state.at <= openedAt.current || state.at <= dismissedAt.current) return;
    const here = measure()?.place;
    if (here && here.chapterId === state.place.chapterId && here.blockId === state.place.blockId) return;
    // A snapshot from Firestore (an outside system) arriving: showing the offer is the point of this effect.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRemote(state);
  }, [state, measure]);

  // ── Scrolling ────────────────────────────────────────────────

  const lastY = useRef(0);
  const raf = useRef(0);
  const readSelectionRef = useRef<() => void>(() => {});
  const onScroll = useCallback(() => {
    if (raf.current) return;
    raf.current = requestAnimationFrame(() => {
      raf.current = 0;
      const sc = scrollRef.current;
      if (!sc) return;
      const y = sc.scrollTop;
      const nearEnd = y + sc.clientHeight >= sc.scrollHeight - 40;
      if (Math.abs(y - lastY.current) > 6) {
        setBarHidden(y > 140 && y > lastY.current && !nearEnd);
        lastY.current = y;
      }
      const m = measure();
      if (m) { setPct((p) => (Math.abs(p - m.pct) > 0.004 ? m.pct : p)); if (restored.current) anchorRef.current = m.place; }
      setActive(null);
      if (window.getSelection()?.isCollapsed === false) readSelectionRef.current();
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(() => save(), 1200);
    });
  }, [measure, save]);

  // ── Pages ────────────────────────────────────────────────────

  const onPage = useCallback((page: number, pages: number, byYou: boolean) => {
    setPct(pages > 1 ? page / (pages - 1) : 1);
    setActive(null);
    if (!restored.current) return;
    const m = measure();
    if (m) anchorRef.current = m.place;
    // On a phone the bars step aside once you start turning; tap the middle to bring them back.
    if (byYou && touch) setBarHidden(true);
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => save(), 1200);
  }, [measure, save, touch]);

  const onEdge = useCallback((dir: 1 | -1) => {
    if (dir === 1 && next) router.push(`/books/${slug}/${next.id}?at=start`);
    if (dir === -1 && prev) router.push(`/books/${slug}/${prev.id}?at=end`);
  }, [next, prev, router, slug]);

  const toggleBars = useCallback(() => setBarHidden((h) => !h), []);

  // ── Selection ────────────────────────────────────────────────

  const readSelection = useCallback(() => {
    const s = window.getSelection();
    const art = articleRef.current;
    if (!s || s.isCollapsed || !s.rangeCount || !art) { setSel(null); return; }
    const range = s.getRangeAt(0);
    if (!art.contains(range.commonAncestorContainer)) { setSel(null); return; }
    const parts: SelPart[] = [];
    for (const el of Array.from(art.querySelectorAll<HTMLElement>("[data-block]"))) {
      if (!range.intersectsNode(el)) continue;
      const id = el.dataset.block!;
      const text = blockText(id);
      if (!text) continue;
      let start = el.contains(range.startContainer) ? pointOffset(el, range.startContainer, range.startOffset) : 0;
      let end = el.contains(range.endContainer) ? pointOffset(el, range.endContainer, range.endOffset) : text.length;
      start = Math.max(0, Math.min(text.length, start)); end = Math.max(start, Math.min(text.length, end));
      while (start < end && /\s/.test(text[start])) start++;
      while (end > start && /\s/.test(text[end - 1])) end--;
      if (end > start) parts.push({ blockId: id, start, end, quote: text.slice(start, end) });
    }
    if (!parts.length) { setSel(null); return; }
    setActive(null);
    setSel({ parts, rect: range.getBoundingClientRect(), quote: parts.map((p) => p.quote).join(" … ") });
  }, [blockText]);
  useEffect(() => { readSelectionRef.current = readSelection; }, [readSelection]);

  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const on = () => { clearTimeout(t); t = setTimeout(readSelection, touch ? 250 : 80); };
    document.addEventListener("selectionchange", on);
    return () => { document.removeEventListener("selectionchange", on); clearTimeout(t); };
  }, [readSelection, touch]);

  // Clicking away closes the menu on a highlight.
  useEffect(() => {
    if (!active) return;
    const down = (e: PointerEvent) => { if (!(e.target as Element).closest?.("[role=toolbar], .bk-mark")) setActive(null); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setActive(null); };
    window.addEventListener("pointerdown", down);
    window.addEventListener("keydown", key);
    return () => { window.removeEventListener("pointerdown", down); window.removeEventListener("keydown", key); };
  }, [active]);

  const clearSelection = () => { window.getSelection()?.removeAllRanges(); setSel(null); };

  const createFrom = (parts: SelPart[], kind: MarkKind, color: string, note = "") => {
    if (!uid) return;
    parts.forEach((p, i) => createBookMark(uid, {
      slug, chapterId, blockId: p.blockId, start: p.start, end: p.end, quote: p.quote,
      kind: i === 0 ? kind : "highlight", color, note: i === 0 ? note : "",
    }));
  };

  const passage = (quote: string, note?: string): Passage => ({ quote, note, where });

  /** Notes are written in the notes panel, beside the page: open it with this highlight in the editor. */
  const startNote = (d: NoteDraft & { parts?: SelPart[]; markId?: string }) => {
    setDraft(d);
    if (!prefs.notesOpen) prefs.set({ notesOpen: true });
  };
  const draftKey = draft ? draft.markId ?? `${draft.parts?.[0]?.blockId}:${draft.parts?.[0]?.start}` : "";

  /** Jump to a mark: on this chapter's pages, or the chapter it's in. Either way, still reading. */
  const goToMark = (m: BookMark) => {
    if (m.chapterId === chapterId) {
      goToPlace({ blockId: m.blockId }, true);
      setFlash(m.id); setTimeout(() => setFlash(null), 1600);
    } else router.push(`/books/${slug}/${m.chapterId}?at=${encodeURIComponent(m.blockId)}&m=${m.id}`);
  };

  const toJournal = async (p: Passage) => {
    if (!uid || !book) return;
    const id = await journalFromBook(uid, book.title, [p]);
    setToast({ text: "Added to your journal", action: { label: "Open", run: () => router.push(`/journal?entry=${id}`) } });
  };

  const askAbout = (quote: string) => {
    openAsk(`In the book "${book?.title}" (${chapter ? chapterName(chapter) : ""}), I read: "${quote}"\n\nHelp me understand this, and show me what the Bible says about it.`);
  };

  const onRef = useCallback((label: string, el: HTMLElement, blockId: string) => setVerse({ label, rect: el.getBoundingClientRect(), blockId }), []);
  const onMark = useCallback((mark: BookMark, el: HTMLElement) => {
    window.getSelection()?.removeAllRanges(); setSel(null);
    setActive({ mark, rect: el.getBoundingClientRect() });
  }, []);
  const clearToast = useCallback(() => setToast(null), []);

  // ── Remote device pill ───────────────────────────────────────

  const goRemote = () => {
    if (!remote?.place) return;
    dismissedAt.current = remote.at;
    if (remote.place.chapterId === chapterId) goToPlace(remote.place, true);
    else router.push(`/books/${slug}/${remote.place.chapterId}`);
    setRemote(null);
  };

  // ── Render ───────────────────────────────────────────────────

  const notesPanel = (startDrag?: (e: React.PointerEvent) => void) => book && chapter && (
    <NotesPanel uid={uid} book={book} chapter={chapter} marks={marks ?? []} notes={chapterNotes}
      draft={draft} draftKey={draftKey}
      onDraftClose={() => setDraft(null)}
      onDraftSave={({ color, note, kind }) => {
        if (!draft || !uid) return;
        if (draft.markId) void updateBookMark(uid, draft.markId, { color, note, kind });
        else if (draft.parts) createFrom(draft.parts, kind, color, note);
        setDraft(null);
        setToast({ text: kind === "question" ? "Question saved" : note ? "Note saved" : "Highlight saved" });
      }}
      onJournal={(quote, note) => { void toJournal(passage(quote, note)); }}
      onPray={(quote, note) => {
        if (!uid) return;
        prayFromBook(uid, passage(quote, note));
        setToast({ text: "Added to your prayer list" });
      }}
      onGo={goToMark}
      mode={prefs.notesMode} canFloat={canFloat} onMode={(m) => prefs.set({ notesMode: m })}
      onClose={() => { prefs.set({ notesOpen: false }); setDraft(null); }}
      onHeaderPointerDown={startDrag} />
  );

  const themeVars = prefs.theme === "app" ? {} : PAGE_THEMES[prefs.theme].vars;
  const dark = prefs.theme === "app" ? undefined : PAGE_THEMES[prefs.theme].dark;

  if (error) return <Missing text="This book couldn’t be opened." slug={null} />;
  if (book && !chapter) return <Missing text="There’s no chapter here." slug={slug} />;
  if (!book || !chapter) return <ReaderSkeleton />;

  const remoteChapter = remote?.place ? book.chapters.find((c) => c.id === remote.place!.chapterId) : null;
  const left = minutesLeft(chapter, pct);
  const part = book.parts.find((p) => p.id === chapter.partId);

  return (
    <div className="relative h-full flex flex-col lg:flex-row" data-reader-theme={prefs.theme}
      style={{ ...(themeVars as React.CSSProperties), background: "var(--bj-bg)", color: "var(--bj-ink)", colorScheme: dark === undefined ? undefined : dark ? "dark" : "light" }}>
      <div className="relative flex-1 min-h-0 min-w-0">

      {/* Top bar */}
      <header className="bk-bar absolute top-0 left-0 right-0 z-30" data-hidden={barHidden || undefined}
        style={{ paddingTop: "env(safe-area-inset-top)", background: "color-mix(in oklch, var(--bj-bg) 86%, transparent)", backdropFilter: "blur(18px) saturate(160%)", WebkitBackdropFilter: "blur(18px) saturate(160%)" }}>
        <div className="flex items-center gap-1 h-14 px-2 sm:px-4">
          <Link href={`/books/${slug}`} className="bj-btn-ghost h-10 pl-1.5 pr-3 rounded-lg flex items-center gap-1 font-sans text-[13.5px] min-w-0" style={{ color: "var(--bj-ink3)" }}>
            <ChevronLeft size={18} className="shrink-0" /><span className="truncate max-w-[34vw] sm:max-w-[220px]">{book.title}</span>
          </Link>
          <div className="flex-1 min-w-0 text-center hidden sm:block">
            <div className="font-sans text-[12.5px] truncate" style={{ color: "var(--bj-ink2)" }}>
              {chapter.n != null ? `${chapter.label} · ` : ""}<span className="italic" style={{ fontFamily: "var(--font-literata), Georgia, serif" }}>{chapter.title}</span>
            </div>
            <div className="font-sans text-[11px] tabular-nums" style={{ color: "var(--bj-ink4)" }}>{pct >= 0.99 ? "End of chapter" : `${left} min left in chapter`}</div>
          </div>
          <div className="flex-1 sm:hidden" />
          <IconBtn label="Contents" onClick={() => setPanel("contents")}><List size={19} /></IconBtn>
          <IconBtn label="Text and page" onClick={() => setPanel("text")}><span className="text-[17px] leading-none" style={{ fontFamily: "var(--font-literata), Georgia, serif" }} aria-hidden="true">Aa</span></IconBtn>
          <IconBtn label={prefs.notesOpen ? "Hide notes" : "Notes"} pressed={prefs.notesOpen} onClick={() => prefs.set({ notesOpen: !prefs.notesOpen })}>
            <NotebookText size={18} />
            {!!marks?.filter((m) => m.kind !== "bookmark").length && (
              <span className="absolute top-1.5 right-1 min-w-4 h-4 px-1 rounded-full font-sans text-[9.5px] font-semibold flex items-center justify-center tabular-nums"
                style={{ background: "var(--bj-gold)", color: "var(--bj-bg)" }}>{marks.filter((m) => m.kind !== "bookmark").length}</span>
            )}
          </IconBtn>
        </div>
        <div className="h-[2px] w-full" style={{ background: "var(--bj-line-soft)" }} role="progressbar" aria-label="Chapter progress" aria-valuenow={Math.round(pct * 100)} aria-valuemin={0} aria-valuemax={100}>
          <div className="h-full origin-left" style={{ background: "var(--bj-gold)", transform: `scaleX(${pct})`, transition: "transform 0.25s var(--ease-out)" }} />
        </div>
      </header>

      {paged ? (
        <Pager ref={pagerRef} articleRef={articleRef} articleClass="bk-prose"
          articleStyle={{ ...readingFontStyle(prefs.font, prefs.size), lineHeight: LEADING[prefs.leading] }}
          measure={MEASURE[prefs.measure]} layoutKey={`${prefs.font}/${prefs.size}/${prefs.leading}`}
          enabled={!panel && !verse}
          onPage={onPage} onEdge={onEdge} onTapCenter={toggleBars} onReady={onPagerReady}>
          <PagedOpener book={book} chapter={chapter} partLabel={part ? `${part.label} · ${part.title}` : null} />
          {chapter.blocks.map((b, i) => (
            <BlockView key={b.id} block={b} slug={slug} marks={byBlock.get(b.id) ?? EMPTY} flash={flash}
              indent={b.t === "p" && chapter.blocks[i - 1]?.t === "p"}
              onRef={onRef} onMark={onMark} />
          ))}
          <ChapterEnd book={book} next={next} prev={prev} paged />
        </Pager>
      ) : (
        <div ref={scrollRef} onScroll={onScroll} className="bk-scroller h-full overflow-y-auto">
          <Opener book={book} chapter={chapter} partLabel={part ? `${part.label} · ${part.title}` : null} />

          <article ref={articleRef} className="bk-prose mx-auto px-6 sm:px-8"
            style={{ ...readingFontStyle(prefs.font, prefs.size), lineHeight: LEADING[prefs.leading], maxWidth: MEASURE[prefs.measure] + 64 }}>
            {chapter.blocks.map((b, i) => (
              <div key={b.id} className="relative">
                <BlockView block={b} slug={slug} marks={byBlock.get(b.id) ?? EMPTY} flash={flash}
                  indent={b.t === "p" && chapter.blocks[i - 1]?.t === "p"}
                  onRef={onRef} onMark={onMark} />
                {wide && <MarginNotes marks={byBlock.get(b.id)} onOpen={onMark} />}
              </div>
            ))}
          </article>

          <ChapterEnd book={book} next={next} prev={prev} />
        </div>
      )}

      {/* Another device is further on */}
      <AnimatePresence>
        {remote && remoteChapter && (
          <motion.div key="remote" className="bj-pop absolute z-40 left-1/2 rounded-2xl flex items-center gap-2 pl-4 pr-1.5 py-1.5 max-w-[calc(100%-24px)]"
            style={{ top: "calc(70px + env(safe-area-inset-top))", x: "-50%" }}
            initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8, transition: { duration: 0.12 } }}
            transition={{ duration: 0.22, ease: [0.23, 1, 0.32, 1] }}>
            <span className="font-sans text-[13px] leading-snug min-w-0" style={{ color: "var(--bj-ink2)" }}>
              On {yourDevice(remote.device.label)} {timeAgo(remote.at)}: <b className="font-medium" style={{ color: "var(--bj-ink)" }}>{remoteChapter.id === chapterId ? "further in this chapter" : chapterName(remoteChapter)}</b>
            </span>
            <button type="button" onClick={goRemote} className="bj-gold h-9 px-3.5 rounded-xl font-sans text-[13px] font-semibold shrink-0">Go there</button>
            <button type="button" aria-label="Stay here" onClick={() => { dismissedAt.current = remote.at; setRemote(null); }}
              className="bj-btn-icon w-9 h-9 rounded-xl flex items-center justify-center shrink-0" style={{ color: "var(--bj-ink4)" }}><X size={15} /></button>
          </motion.div>
        )}
      </AnimatePresence>
      </div>

      {/* Notes: docked beside the page (below it on a phone), or floating over it */}
      {notesDocked && marks && (
        <aside className="shrink-0 h-[46%] lg:h-full lg:w-[380px] min-h-0"
          style={{ borderTop: "1px solid var(--bj-line)", borderLeft: "1px solid var(--bj-line)" }}>
          {notesPanel()}
        </aside>
      )}
      {notesFloating && marks && (
        <FloatingFrame pos={prefs.notesPos ?? { x: Math.max(16, window.innerWidth - 384), y: 72 }} onPos={(pos) => prefs.set({ notesPos: pos })}>
          {(startDrag) => notesPanel(startDrag)}
        </FloatingFrame>
      )}

      {/* New selection */}
      <SelectionBar rect={sel ? sel.rect : active ? active.rect : null} docked={touch} mark={active?.mark ?? null}
        onColor={(c) => {
          if (active) { if (uid) void updateBookMark(uid, active.mark.id, { color: c }); setActive({ ...active, mark: { ...active.mark, color: c } }); return; }
          if (sel) { createFrom(sel.parts, "highlight", c); clearSelection(); }
        }}
        onNote={() => {
          if (active) { startNote({ quote: active.mark.quote, color: active.mark.color, note: active.mark.note, kind: active.mark.kind, where, markId: active.mark.id }); setActive(null); return; }
          if (sel) { startNote({ quote: sel.quote, color: "gold", note: "", kind: "highlight", where, parts: sel.parts }); clearSelection(); }
        }}
        onQuestion={() => {
          if (active) {
            const kind = active.mark.kind === "question" ? "highlight" : "question";
            if (kind === "question" && !active.mark.note) { startNote({ quote: active.mark.quote, color: active.mark.color, note: "", kind, where, markId: active.mark.id }); setActive(null); return; }
            if (uid) void updateBookMark(uid, active.mark.id, { kind }); setActive(null); return;
          }
          if (sel) { startNote({ quote: sel.quote, color: "sky", note: "", kind: "question", where, parts: sel.parts }); clearSelection(); }
        }}
        onAsk={() => { askAbout(active?.mark.quote ?? sel?.quote ?? ""); setActive(null); clearSelection(); }}
        onJournal={() => { void toJournal(passage(active?.mark.quote ?? sel?.quote ?? "", active?.mark.note)); setActive(null); clearSelection(); }}
        onCopy={() => { void copyText(passage(active?.mark.quote ?? sel?.quote ?? "", active?.mark.note)); }}
        onDelete={active ? () => {
          const m = active.mark;
          if (uid) void deleteBookMark(uid, m.id);
          setActive(null);
          setToast({ text: m.note ? "Note removed" : "Highlight removed", action: { label: "Undo", run: () => uid && createBookMark(uid, { slug, chapterId: m.chapterId, blockId: m.blockId, start: m.start, end: m.end, quote: m.quote, kind: m.kind, color: m.color, note: m.note }) } });
        } : undefined} />

      <VersePop label={verse?.label ?? null} rect={verse?.rect ?? null} docked={touch}
        saved={!!verse && !!marks?.some((m) => m.kind === "verse" && m.ref === verse.label)}
        onClose={() => setVerse(null)}
        onSave={() => {
          if (!verse || !uid) return;
          createBookMark(uid, { slug, chapterId, blockId: verse.blockId ?? chapter.blocks[0].id, start: 0, end: 0, quote: verse.label, kind: "verse", color: "gold", ref: verse.label });
        }}
        onOpen={() => {
          // The floating Bible opens over the page; the book stays where it is.
          const r = verse && parseRef(verse.label.replace("–", "-"));
          setVerse(null);
          if (r) openBibleAt({ book: r.book, chapter: r.chapter, verse: r.verse });
        }} />

      <Drawer open={panel === "contents"} side="left" label="Contents" onClose={() => setPanel(null)}>
        <ContentsList book={book} state={state} current={chapterId} onPick={() => setPanel(null)}
          onSection={(id) => { setPanel(null); requestAnimationFrame(() => goToPlace({ blockId: id }, true)); }} />
      </Drawer>
      <TextSettings open={panel === "text"} onClose={() => setPanel(null)} />
      <Toast toast={toast} onDone={clearToast} />
    </div>
  );
}

const EMPTY: BookMark[] = [];

function IconBtn({ label, onClick, pressed, children }: { label: string; onClick: () => void; pressed?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} aria-pressed={pressed}
      className="bj-btn-icon relative w-10 h-10 rounded-lg flex items-center justify-center shrink-0"
      style={{ color: pressed ? "var(--bj-gold)" : "var(--bj-ink3)", background: pressed ? "color-mix(in oklch, var(--bj-gold) 12%, transparent)" : undefined }}>
      {children}
    </button>
  );
}

function Opener({ book, chapter, partLabel }: { book: Book; chapter: Chapter; partLabel: string | null }) {
  const sections = chapter.sections.length;
  const meta = `${chapter.minutes} min${sections ? ` · ${sections} section${sections === 1 ? "" : "s"}` : ""}`;
  if (!chapter.art) {
    return (
      <header className="mx-auto px-6 sm:px-8 pt-28 sm:pt-36 pb-10 max-w-[704px]">
        {partLabel && <div className="bk-label mb-4" style={{ color: "var(--bj-gold)" }}>{partLabel}</div>}
        <h1 className="font-display text-[44px] sm:text-[60px] font-semibold leading-[0.98]" style={{ color: "var(--bj-ink)", letterSpacing: "-0.015em" }}>{chapter.title}</h1>
        {chapter.subtitle && <p className="mt-3 italic text-[19px]" style={{ fontFamily: "var(--font-literata), Georgia, serif", color: "var(--bj-ink3)" }}>{chapter.subtitle}</p>}
        <div className="font-sans text-[12.5px] mt-5" style={{ color: "var(--bj-ink4)" }}>{meta}</div>
      </header>
    );
  }
  return (
    <header className="relative overflow-hidden" style={{ height: "min(82svh, 820px)", minHeight: 460 }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={assetUrl(book.slug, chapter.art)} alt="" className="bk-art absolute inset-0 w-full h-full object-cover" style={{ objectPosition: "center 45%" }} />
      <div className="absolute inset-0" style={{ background: "linear-gradient(180deg, rgba(5,7,10,.35) 0%, rgba(5,7,10,0) 30%, rgba(5,7,10,.25) 58%, var(--bj-bg) 100%)" }} />
      <div className="absolute left-0 right-0 bottom-0 mx-auto px-6 sm:px-8 pb-12 max-w-[704px]">
        {partLabel && <div className="bk-label mb-4" style={{ color: "color-mix(in oklch, var(--bj-gold), white 25%)", textShadow: "0 1px 12px rgba(0,0,0,.5)" }}>{partLabel}</div>}
        {chapter.n != null && <div className="font-display italic text-[22px]" style={{ color: "rgba(246,242,234,.85)", textShadow: "0 1px 12px rgba(0,0,0,.5)" }}>{chapter.label}</div>}
        <h1 className="font-display font-semibold leading-[0.95] mt-1" style={{ fontSize: "clamp(46px, 9vw, 96px)", letterSpacing: "-0.02em", color: "#f6f2ea", textShadow: "0 2px 30px rgba(0,0,0,.45)" }}>{chapter.title}</h1>
        <div className="font-sans text-[12.5px] mt-5" style={{ color: "rgba(246,242,234,.75)" }}>{meta}</div>
      </div>
    </header>
  );
}

function MarginNotes({ marks, onOpen }: { marks?: BookMark[]; onOpen: (m: BookMark, el: HTMLElement) => void }) {
  const notes = (marks ?? []).filter((m) => m.note && m.kind !== "verse");
  if (!notes.length) return null;
  return (
    <div className="absolute top-0 flex flex-col gap-2 w-[232px]" style={{ left: "calc(100% + 40px)" }} data-skip>
      {notes.map((m) => (
        <button key={m.id} type="button" onClick={(e) => onOpen(m, e.currentTarget)}
          className="bj-btn-ghost text-left rounded-xl px-3 py-2.5 font-sans text-[13px] leading-snug"
          style={{ background: "color-mix(in oklch, var(--bj-bg-soft) 70%, transparent)", borderLeft: `2px solid ${studyColorHex(m.color)}`, color: "var(--bj-ink2)" }}>
          {m.kind === "question" && <span className="block bk-label mb-1" style={{ color: studyColorHex(m.color), fontSize: 9.5 }}>Question</span>}
          <span className="line-clamp-6">{m.note}</span>
        </button>
      ))}
    </div>
  );
}

/**
 * The chapter's first page when reading in pages: its picture fills the page
 * (the left-hand page of a spread), like a printed chapter opener.
 */
function PagedOpener({ book, chapter, partLabel }: { book: Book; chapter: Chapter; partLabel: string | null }) {
  const meta = `${chapter.minutes} min`;
  if (!chapter.art) {
    return (
      <header className="bk-keep" style={{ padding: "12% 0 1.6em" }}>
        {partLabel && <div className="bk-label mb-3" style={{ color: "var(--bj-gold)" }}>{partLabel}</div>}
        <h1 className="font-display font-semibold leading-[0.98]" style={{ fontSize: "clamp(38px, 2.4em, 60px)", letterSpacing: "-0.015em", color: "var(--bj-ink)" }}>{chapter.title}</h1>
        {chapter.subtitle && <p className="mt-2 italic text-[0.9em]" style={{ color: "var(--bj-ink3)" }}>{chapter.subtitle}</p>}
        <div className="font-sans text-[12px] mt-4" style={{ color: "var(--bj-ink4)" }}>{meta}</div>
      </header>
    );
  }
  return (
    <header className="relative overflow-hidden" style={{ height: "var(--page-h)", margin: "0 calc(var(--gap) / -2)", breakAfter: "column", breakInside: "avoid", borderRadius: 6 }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={assetUrl(book.slug, chapter.art)} alt="" className="bk-art absolute inset-0 w-full h-full object-cover" style={{ objectPosition: "center 45%" }} />
      <div className="absolute inset-0" style={{ background: "linear-gradient(180deg, rgba(5,7,10,.25) 0%, rgba(5,7,10,0) 30%, rgba(5,7,10,.2) 55%, rgba(5,7,10,.82) 100%)" }} />
      <div className="absolute left-0 right-0 bottom-0" style={{ padding: "0 calc(var(--gap) / 2) 9%" }}>
        {partLabel && <div className="bk-label mb-3" style={{ color: "color-mix(in oklch, var(--bj-gold), white 25%)" }}>{partLabel}</div>}
        {chapter.n != null && <div className="font-display italic text-[20px]" style={{ color: "rgba(246,242,234,.85)" }}>{chapter.label}</div>}
        <h1 className="font-display font-semibold leading-[0.95] mt-1" style={{ fontSize: "clamp(40px, 2.9em, 84px)", letterSpacing: "-0.02em", color: "#f6f2ea", textShadow: "0 2px 30px rgba(0,0,0,.45)", textAlign: "left" }}>{chapter.title}</h1>
        <div className="font-sans text-[12px] mt-4" style={{ color: "rgba(246,242,234,.75)" }}>{meta}</div>
      </div>
    </header>
  );
}

function ChapterEnd({ book, next, prev, paged }: { book: Book; next: Chapter | null; prev: Chapter | null; paged?: boolean }) {
  return (
    <footer className={paged ? "pt-6 flex flex-col gap-4" : "mx-auto px-6 sm:px-8 pt-16 pb-28 max-w-[704px] flex flex-col gap-4"}>
      <div className="flex items-center gap-3 my-4" aria-hidden="true">
        <span className="flex-1 h-px" style={{ background: "var(--bj-line)" }} />
        <span className="font-display text-[20px]" style={{ color: "var(--bj-gold)" }}>⁂</span>
        <span className="flex-1 h-px" style={{ background: "var(--bj-line)" }} />
      </div>
      {next ? (
        <Link href={`/books/${book.slug}/${next.id}?at=start`} className="bk-keep bj-raised bj-lift rounded-2xl overflow-hidden flex items-stretch min-h-[112px]" style={{ textIndent: 0 }}>
          {next.art && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={assetUrl(book.slug, next.art)} alt="" loading="lazy" className="w-[88px] sm:w-[120px] object-cover shrink-0" />
          )}
          <span className="flex-1 min-w-0 flex flex-col justify-center gap-1 px-5 py-4">
            <span className="bk-label" style={{ color: "var(--bj-gold)" }}>Next{next.n != null ? ` · ${next.label}` : ""}</span>
            <span className="font-display text-[26px] font-semibold leading-tight" style={{ color: "var(--bj-ink)" }}>{next.title}</span>
            <span className="font-sans text-[12.5px]" style={{ color: "var(--bj-ink4)" }}>{next.minutes} min</span>
          </span>
          <span className="flex items-center pr-5" style={{ color: "var(--bj-ink3)" }}><ArrowRight size={20} /></span>
        </Link>
      ) : (
        <div className="bk-keep bj-raised rounded-2xl px-6 py-7 text-center">
          <div className="font-display text-[28px] font-semibold" style={{ color: "var(--bj-ink)" }}>You finished {book.title}</div>
          <p className="font-sans text-[13.5px] mt-2" style={{ color: "var(--bj-ink3)" }}>Everything you marked is waiting in the Notebook.</p>
          <div className="flex justify-center gap-2 mt-5">
            <Link href="/books/notebook" className="bj-gold h-10 px-4 rounded-xl font-sans text-[13.5px] font-semibold flex items-center">Open the Notebook</Link>
            <Link href={`/books/${book.slug}`} className="bj-btn-ghost h-10 px-4 rounded-xl font-sans text-[13.5px] flex items-center" style={{ color: "var(--bj-ink2)" }}>Back to the book</Link>
          </div>
        </div>
      )}
      <div className="flex justify-between font-sans text-[13px]">
        {prev ? <Link href={`/books/${book.slug}/${prev.id}`} className="bj-btn-ghost h-10 px-3 -mx-3 rounded-lg flex items-center gap-1" style={{ color: "var(--bj-ink3)" }}><ChevronLeft size={15} /> {prev.title}</Link> : <span />}
        <Link href={`/books/${book.slug}`} className="bj-btn-ghost h-10 px-3 -mx-3 rounded-lg flex items-center" style={{ color: "var(--bj-ink3)" }}>Contents</Link>
      </div>
    </footer>
  );
}

function ReaderSkeleton() {
  return (
    <div className="h-full overflow-hidden" aria-busy="true" aria-label="Opening the book">
      <div className="bj-well w-full" style={{ height: "min(60svh, 560px)", border: 0, borderRadius: 0 }} />
      <div className="mx-auto max-w-[640px] px-6 pt-10 flex flex-col gap-3">
        {[92, 100, 96, 88, 100, 64].map((w, i) => <span key={i} className="bj-well block h-4 rounded" style={{ width: `${w}%`, border: 0 }} />)}
      </div>
    </div>
  );
}

function Missing({ text, slug }: { text: string; slug: string | null }) {
  return (
    <div className="h-full flex flex-col items-center justify-center gap-4 px-6 text-center">
      <p className="font-display text-[26px]" style={{ color: "var(--bj-ink)" }}>{text}</p>
      <Link href={slug ? `/books/${slug}` : "/books"} className="bj-gold h-10 px-4 rounded-xl font-sans text-[13.5px] font-semibold flex items-center">
        {slug ? "Back to the book" : "Back to Books"}
      </Link>
    </div>
  );
}

