"use client";

import { useRef, useState } from "react";
import { NotebookPen, PanelRight, PictureInPicture2, X } from "lucide-react";
import type { Book, Chapter } from "@/lib/books/types";
import { chapterName } from "@/lib/books/client";
import { saveChapterNote, type BookMark, type ChapterNote, type MarkKind } from "@/services/books.service";
import { NoteBody, type NoteDraft } from "./ReaderPopovers";
import { MarksList } from "./ReaderPanels";

/**
 * Notes that live beside the page. Docked, it takes the right side on a
 * laptop (the bottom on a phone) and the pages re-flow around it; floating,
 * it's a small window you drag over the page. Either way you never leave the
 * book: write about the chapter, note a highlight, and jump to anything
 * you marked.
 */

export type NotesMode = "docked" | "floating";

interface Props {
  uid: string | undefined;
  book: Book;
  chapter: Chapter;
  /** Every mark in this book. */
  marks: BookMark[];
  /** Your notes for this book, by chapter id. */
  notes: Record<string, ChapterNote> | null;
  draft: NoteDraft | null;
  /** Changes when a different highlight is being noted, so the editor starts fresh. */
  draftKey: string;
  onDraftClose: () => void;
  onDraftSave: (d: { color: string; note: string; kind: MarkKind }) => void;
  onJournal: (quote: string, note: string) => void;
  onPray: (quote: string, note: string) => void;
  onGo: (m: BookMark) => void;
  mode: NotesMode;
  /** Floating is offered where there's room for it (not on phones). */
  canFloat: boolean;
  onMode: (m: NotesMode) => void;
  onClose: () => void;
  /** Floating only: drag the window by its header. */
  onHeaderPointerDown?: (e: React.PointerEvent) => void;
}

export function NotesPanel(p: Props) {
  const [scope, setScope] = useState<"chapter" | "book">("chapter");
  const shown = scope === "chapter" ? p.marks.filter((m) => m.chapterId === p.chapter.id) : p.marks;
  return (
    <section aria-label="Notes" className="flex flex-col h-full min-h-0" style={{ background: "var(--bj-bg-panel)", color: "var(--bj-ink)" }}>
      <header onPointerDown={p.onHeaderPointerDown}
        className="flex items-center gap-1 h-12 pl-4 pr-1.5 shrink-0"
        style={{ borderBottom: "1px solid var(--bj-line-soft)", cursor: p.onHeaderPointerDown ? "grab" : undefined, touchAction: p.onHeaderPointerDown ? "none" : undefined }}>
        <NotebookPen size={15} style={{ color: "var(--bj-gold)" }} />
        <span className="font-sans text-[14px] font-semibold ml-1.5">Notes</span>
        <span className="font-sans text-[12px] truncate ml-1.5 min-w-0" style={{ color: "var(--bj-ink4)" }}>{chapterName(p.chapter)}</span>
        <span className="flex-1" />
        {p.canFloat && (
          <button type="button" onClick={() => p.onMode(p.mode === "docked" ? "floating" : "docked")}
            aria-label={p.mode === "docked" ? "Float the notes over the page" : "Dock the notes beside the page"}
            title={p.mode === "docked" ? "Float over the page" : "Dock beside the page"}
            className="bj-btn-icon w-9 h-9 rounded-lg flex items-center justify-center" style={{ color: "var(--bj-ink3)" }}>
            {p.mode === "docked" ? <PictureInPicture2 size={16} /> : <PanelRight size={16} />}
          </button>
        )}
        <button type="button" onClick={p.onClose} aria-label="Close notes" className="bj-btn-icon w-9 h-9 rounded-lg flex items-center justify-center" style={{ color: "var(--bj-ink3)" }}>
          <X size={17} />
        </button>
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain">
        {p.draft && (
          <div style={{ borderBottom: "1px solid var(--bj-line-soft)", background: "color-mix(in oklch, var(--bj-gold) 4%, transparent)" }}>
            <NoteBody key={p.draftKey} draft={p.draft} onClose={p.onDraftClose} onSave={p.onDraftSave}
              onJournal={(note) => p.onJournal(p.draft!.quote, note)} onPray={(note) => p.onPray(p.draft!.quote, note)} />
          </div>
        )}

        <ChapterPad key={p.chapter.id} uid={p.uid} slug={p.book.slug} chapterId={p.chapter.id} note={p.notes?.[p.chapter.id]} />

        <div className="px-4 pt-2 pb-1 flex items-center justify-between gap-3">
          <span className="font-sans text-[12px]" style={{ color: "var(--bj-ink4)" }}>Your marks</span>
          <div className="bj-well flex p-0.5 rounded-lg" role="radiogroup" aria-label="Show marks from">
            {(["chapter", "book"] as const).map((s) => (
              <button key={s} type="button" role="radio" aria-checked={scope === s} onClick={() => setScope(s)}
                className="h-7 px-2.5 rounded-md font-sans text-[12px]"
                style={{ background: scope === s ? "var(--bj-bg-soft)" : "transparent", color: scope === s ? "var(--bj-ink)" : "var(--bj-ink3)" }}>
                {s === "chapter" ? "This chapter" : "Whole book"}
              </button>
            ))}
          </div>
        </div>
        <MarksList book={p.book} marks={shown} onGo={p.onGo}
          empty={scope === "chapter" ? "Nothing marked in this chapter yet. Select words on the page to highlight them or add a note here." : undefined} />
      </div>
    </section>
  );
}

/**
 * Free notes on the chapter. Saved as you type and synced; while you're not
 * typing it shows whatever was last saved, from any device.
 */
function ChapterPad({ uid, slug, chapterId, note }: { uid: string | undefined; slug: string; chapterId: string; note: ChapterNote | undefined }) {
  const [local, setLocal] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, setPending] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const text = local ?? note?.text ?? "";

  const flush = (v: string) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setPending(false);
    if (!uid) return;
    void saveChapterNote(uid, slug, chapterId, v).then(() => setSaved(true));
  };

  return (
    <label className="block px-4 pt-4 pb-3">
      <span className="flex items-baseline justify-between font-sans text-[12px] mb-1.5" style={{ color: "var(--bj-ink4)" }}>
        Your notes on this chapter
        <span aria-live="polite">{pending ? "Saving…" : saved ? "Saved on every device" : ""}</span>
      </span>
      <textarea value={text} rows={6}
        placeholder="Write as you read: what stands out, what you want to remember, what you'll do about it."
        onChange={(e) => {
          const v = e.target.value;
          setLocal(v); setSaved(false); setPending(true);
          if (timer.current) clearTimeout(timer.current);
          timer.current = setTimeout(() => flush(v), 600);
        }}
        onBlur={() => { if (local !== null) { flush(local); setLocal(null); } }}
        className="bj-well w-full rounded-xl px-3.5 py-3 font-sans text-[16px] md:text-[14.5px] leading-relaxed resize-none outline-none"
        style={{ color: "var(--bj-ink)", minHeight: 132, fieldSizing: "content" } as React.CSSProperties} />
    </label>
  );
}

/** The floating notes window: dragged by its header, kept on screen, and remembered. */
export function FloatingFrame({ pos, onPos, children }: {
  pos: { x: number; y: number };
  onPos: (p: { x: number; y: number }) => void;
  children: (startDrag: (e: React.PointerEvent) => void) => React.ReactNode;
}) {
  const startDrag = (e: React.PointerEvent) => {
    if ((e.target as Element).closest("button, a, input, textarea")) return;
    const el = (e.currentTarget as HTMLElement).closest<HTMLElement>("[data-float-frame]");
    const parent = el?.offsetParent as HTMLElement | null;
    if (!el || !parent) return;
    e.preventDefault();
    const r = el.getBoundingClientRect(), pr = parent.getBoundingClientRect();
    const ox = e.clientX - r.left, oy = e.clientY - r.top;
    let x = r.left - pr.left, y = r.top - pr.top;
    const move = (ev: PointerEvent) => {
      x = Math.max(8, Math.min(pr.width - r.width - 8, ev.clientX - pr.left - ox));
      y = Math.max(8, Math.min(pr.height - 56, ev.clientY - pr.top - oy));
      el.style.left = `${x}px`; el.style.top = `${y}px`;
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      onPos({ x, y });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  return (
    <div data-float-frame className="bj-pop absolute z-40 rounded-2xl overflow-hidden flex flex-col"
      style={{ left: pos.x, top: pos.y, width: 360, height: "min(580px, calc(100% - 96px))" }}>
      {children(startDrag)}
    </div>
  );
}
