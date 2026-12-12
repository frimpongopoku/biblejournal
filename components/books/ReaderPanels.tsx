"use client";

import { useEffect } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import { Check, Minus, Plus, X } from "lucide-react";
import { READ_FACES, face, faceStack } from "@/lib/typeface";
import { studyColorHex } from "@/lib/study-colors";
import { chapterName } from "@/lib/books/client";
import type { Book } from "@/lib/books/types";
import type { BookMark, BookState } from "@/services/books.service";
import { PAGE_THEMES, useBookReaderStore, type PageTheme } from "@/store/bookReader.store";
import { Sheet } from "./ReaderPopovers";

// ── Drawer ─────────────────────────────────────────────────────

export function Drawer({ open, side, label, onClose, children }: { open: boolean; side: "left" | "right"; label: string; onClose: () => void; children: React.ReactNode }) {
  const reduce = useReducedMotion();
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, onClose]);
  if (typeof document === "undefined") return null;
  const off = side === "left" ? "translateX(-100%)" : "translateX(100%)";
  return createPortal(
    <AnimatePresence>
      {open && (
        <div key="drawer" className="fixed inset-0 z-[80]">
          <motion.div className="bj-scrim absolute inset-0" onClick={onClose}
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} />
          <motion.aside role="dialog" aria-modal="true" aria-label={label}
            className={`bj-pop absolute top-0 bottom-0 ${side === "left" ? "left-0 border-r" : "right-0 border-l"} w-[min(400px,92vw)] flex flex-col`}
            style={{ borderRadius: 0, paddingTop: "env(safe-area-inset-top)", paddingBottom: "env(safe-area-inset-bottom)" }}
            initial={reduce ? { opacity: 0 } : { transform: off }} animate={reduce ? { opacity: 1 } : { transform: "translateX(0%)" }}
            exit={reduce ? { opacity: 0 } : { transform: off, transition: { duration: 0.2, ease: [0.32, 0.72, 0, 1] } }}
            transition={{ duration: 0.3, ease: [0.32, 0.72, 0, 1] }}>
            <div className="flex items-center justify-between px-5 pt-4 pb-2 shrink-0">
              <h2 className="font-sans text-[15px] font-semibold" style={{ color: "var(--bj-ink)" }}>{label}</h2>
              <button type="button" onClick={onClose} aria-label="Close" className="bj-btn-icon w-9 h-9 rounded-lg flex items-center justify-center -mr-2" style={{ color: "var(--bj-ink4)" }}><X size={17} /></button>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto">{children}</div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

// ── Contents ───────────────────────────────────────────────────

export function ContentsList({ book, state, current, onPick, onSection }: {
  book: Book;
  state: BookState | null;
  current?: string;
  onPick?: () => void;
  onSection?: (blockId: string) => void;
}) {
  const rows: React.ReactNode[] = [];
  let part: string | undefined = "∅";
  for (const c of book.chapters) {
    if (c.partId !== part) {
      part = c.partId;
      const p = book.parts.find((x) => x.id === c.partId);
      if (p) rows.push(
        <div key={`p-${p.id}`} className="bk-label px-5 pt-5 pb-2" style={{ color: "var(--bj-gold)" }}>{p.label} · {p.title}</div>,
      );
      else if (rows.length) rows.push(<div key={`gap-${c.id}`} className="h-3" />);
    }
    const st = state?.chapters[c.id];
    const read = !!st?.readAt || (st?.pct ?? 0) > 0.97;
    const here = c.id === current;
    rows.push(
      <div key={c.id}>
        <Link href={`/books/${book.slug}/${c.id}`} onClick={onPick} aria-current={here ? "page" : undefined}
          className="bj-list-row flex items-center gap-3 mx-2 px-3 min-h-[44px] rounded-xl"
          style={{ background: here ? "var(--bj-bg-soft)" : undefined }}>
          <span className="w-6 font-sans text-[12px] tabular-nums shrink-0" style={{ color: "var(--bj-ink4)" }}>{c.n ?? ""}</span>
          <span className="flex-1 min-w-0 py-2 text-[15px] leading-snug" style={{ fontFamily: "var(--font-literata), Georgia, serif", color: here ? "var(--bj-ink)" : read ? "var(--bj-ink3)" : "var(--bj-ink)" }}>
            {c.title}
          </span>
          {read ? <Check size={14} style={{ color: "var(--bj-sage)" }} aria-label="Read" />
            : st?.pct ? <span className="font-sans text-[11.5px] tabular-nums" style={{ color: "var(--bj-gold)" }}>{Math.round(st.pct * 100)}%</span>
              : <span className="font-sans text-[11.5px] tabular-nums" style={{ color: "var(--bj-ink4)" }}>{c.minutes} min</span>}
        </Link>
        {here && onSection && c.sections.length > 0 && (
          <div className="ml-[52px] mr-2 mb-1 flex flex-col">
            {c.sections.map((s) => (
              <button key={s.id} type="button" onClick={() => onSection(s.id)}
                className="bj-btn-ghost text-left px-3 py-1.5 rounded-lg font-sans text-[13px]" style={{ color: "var(--bj-ink3)" }}>{s.title}</button>
            ))}
          </div>
        )}
      </div>,
    );
  }
  return <nav aria-label="Contents" className="pb-6">{rows}</nav>;
}

// ── Marks list (in the reader) ─────────────────────────────────

export function MarksList({ book, marks, onGo, empty }: { book: Book; marks: BookMark[]; onGo: (m: BookMark) => void; empty?: string }) {
  const visible = marks.filter((m) => m.kind !== "bookmark");
  if (!visible.length) {
    return <p className="px-5 py-6 font-sans text-[13.5px] leading-relaxed" style={{ color: "var(--bj-ink4)" }}>{empty ?? "Select any words to highlight them, write a note, or save a question. Everything you mark shows up here, on every device."}</p>;
  }
  const order = new Map(book.chapters.map((c, i) => [c.id, i]));
  const blockOrder = (m: BookMark) => {
    const c = book.chapters.find((x) => x.id === m.chapterId);
    return c ? c.blocks.findIndex((b) => b.id === m.blockId) : 0;
  };
  const sorted = [...visible].sort((a, b) => (order.get(a.chapterId) ?? 0) - (order.get(b.chapterId) ?? 0) || blockOrder(a) - blockOrder(b) || a.start - b.start);
  const groups: { id: string; items: BookMark[] }[] = [];
  for (const m of sorted) {
    const g = groups[groups.length - 1];
    if (g?.id === m.chapterId) g.items.push(m); else groups.push({ id: m.chapterId, items: [m] });
  }
  return (
    <div className="flex flex-col gap-5 px-4 pb-8 pt-2">
      {groups.map((g) => {
        const c = book.chapters.find((x) => x.id === g.id);
        return (
          <section key={g.id} className="flex flex-col gap-2">
            <h3 className="bk-label px-1" style={{ color: "var(--bj-ink4)" }}>{c ? chapterName(c) : g.id}</h3>
            {g.items.map((m) => (
              <button key={m.id} type="button" onClick={() => onGo(m)}
                className="bj-raised bj-lift text-left rounded-xl px-3.5 py-3 flex gap-3">
                <span className="w-[3px] self-stretch rounded-full shrink-0" style={{ background: studyColorHex(m.color) }} />
                <span className="flex flex-col gap-1.5 min-w-0">
                  {m.kind === "verse"
                    ? <span className="font-sans text-[13.5px] font-semibold" style={{ color: "var(--bj-ink)" }}>{m.ref}</span>
                    : <span className="text-[14px] leading-snug line-clamp-4" style={{ fontFamily: "var(--font-literata), Georgia, serif", color: "var(--bj-ink)" }}>{m.quote}</span>}
                  {m.note && <span className="font-sans text-[13px] leading-snug" style={{ color: "var(--bj-gold-deep)" }}>{m.kind === "question" ? "? " : ""}{m.note}</span>}
                </span>
              </button>
            ))}
          </section>
        );
      })}
    </div>
  );
}

// ── Text settings ──────────────────────────────────────────────

const THEMES: { id: PageTheme; label: string; bg: string; ink: string }[] = [
  { id: "app", label: "App", bg: "var(--bj-bg)", ink: "var(--bj-ink)" },
  { id: "paper", label: PAGE_THEMES.paper.label, bg: PAGE_THEMES.paper.vars["--bj-bg"], ink: PAGE_THEMES.paper.vars["--bj-ink"] },
  { id: "sepia", label: PAGE_THEMES.sepia.label, bg: PAGE_THEMES.sepia.vars["--bj-bg"], ink: PAGE_THEMES.sepia.vars["--bj-ink"] },
  { id: "night", label: PAGE_THEMES.night.label, bg: PAGE_THEMES.night.vars["--bj-bg"], ink: PAGE_THEMES.night.vars["--bj-ink"] },
];

export function TextSettings({ open, onClose }: { open: boolean; onClose: () => void }) {
  const s = useBookReaderStore();
  return (
    <Sheet open={open} onClose={onClose} label="Text and page">
      <div className="px-5 pt-4 pb-6 flex flex-col gap-5">
        <div className="flex items-center justify-between">
          <h2 className="font-sans text-[15px] font-semibold" style={{ color: "var(--bj-ink)" }}>Text and page</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="bj-btn-icon w-9 h-9 rounded-lg flex items-center justify-center -mr-2" style={{ color: "var(--bj-ink4)" }}><X size={17} /></button>
        </div>
        <div className="grid grid-cols-4 gap-2" role="radiogroup" aria-label="Page colour">
          {THEMES.map((t) => (
            <button key={t.id} type="button" role="radio" aria-checked={s.theme === t.id} onClick={() => s.set({ theme: t.id })}
              className="bj-chip flex flex-col items-center gap-1.5 py-2 rounded-xl">
              <span className="w-12 h-12 rounded-full flex items-center justify-center font-serif text-[17px]"
                style={{ background: t.bg, color: t.ink, boxShadow: s.theme === t.id ? "0 0 0 2px var(--bj-gold)" : "inset 0 0 0 1px var(--bj-line)", fontFamily: "var(--font-literata), Georgia, serif" }}>Aa</span>
              <span className="font-sans text-[12px]" style={{ color: s.theme === t.id ? "var(--bj-ink)" : "var(--bj-ink3)" }}>{t.label}</span>
            </button>
          ))}
        </div>
        <div className="flex items-center gap-3">
          <button type="button" aria-label="Smaller text" onClick={() => s.set({ size: Math.max(15, s.size - 1) })}
            className="bj-btn-action w-11 h-11 rounded-xl flex items-center justify-center" style={{ background: "var(--bj-bg-soft)", color: "var(--bj-ink2)" }}><Minus size={16} /></button>
          <div className="flex-1 text-center font-sans text-[13px] tabular-nums" style={{ color: "var(--bj-ink3)" }}>{s.size}px</div>
          <button type="button" aria-label="Larger text" onClick={() => s.set({ size: Math.min(30, s.size + 1) })}
            className="bj-btn-action w-11 h-11 rounded-xl flex items-center justify-center" style={{ background: "var(--bj-bg-soft)", color: "var(--bj-ink2)" }}><Plus size={16} /></button>
        </div>
        <div className="flex flex-col gap-1" role="radiogroup" aria-label="Typeface">
          {READ_FACES.map((f) => (
            <button key={f.id} type="button" role="radio" aria-checked={s.font === f.id} onClick={() => s.set({ font: f.id })}
              className="bj-list-row flex items-center justify-between px-3 h-11 rounded-xl text-left"
              style={{ background: s.font === f.id ? "var(--bj-bg-soft)" : undefined }}>
              <span style={{ fontFamily: faceStack(face(READ_FACES, f.id)), fontSize: 17 * f.scale, color: "var(--bj-ink)" }}>{f.label}</span>
              {s.font === f.id && <Check size={15} style={{ color: "var(--bj-gold)" }} />}
            </button>
          ))}
        </div>
        <Segmented label="Reading" value={s.turn} onChange={(v) => s.set({ turn: v })}
          options={[["pages", "Pages"], ["scroll", "Scroll"]]} />
        <Segmented label="Line spacing" value={s.leading} onChange={(v) => s.set({ leading: v })}
          options={[["snug", "Snug"], ["normal", "Normal"], ["airy", "Airy"]]} />
        <Segmented label="Line length" value={s.measure} onChange={(v) => s.set({ measure: v })}
          options={[["narrow", "Narrow"], ["normal", "Normal"], ["wide", "Wide"]]} />
      </div>
    </Sheet>
  );
}

function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="font-sans text-[12px]" style={{ color: "var(--bj-ink4)" }}>{label}</span>
      <div className="bj-well grid p-1 rounded-xl" role="radiogroup" aria-label={label} style={{ gridTemplateColumns: `repeat(${options.length}, 1fr)` }}>
        {options.map(([v, l]) => (
          <button key={v} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(v)}
            className="h-9 rounded-lg font-sans text-[13px]"
            style={{ background: value === v ? "var(--bj-bg-soft)" : "transparent", color: value === v ? "var(--bj-ink)" : "var(--bj-ink3)", boxShadow: value === v ? "0 1px 2px rgba(0,0,0,.15)" : "none" }}>
            {l}
          </button>
        ))}
      </div>
    </div>
  );
}
