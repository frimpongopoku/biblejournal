"use client";

import { Suspense, useCallback, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Download, NotebookPen, Search, Check, RotateCcw } from "lucide-react";
import { useAuthStore } from "@/store/auth.store";
import { useBook, useBookMarks, useCatalog } from "@/hooks/useBooks";
import { chapterName } from "@/lib/books/client";
import { journalFromBook, prayFromBook } from "@/lib/books/share";
import { timeAgo } from "@/lib/books/device";
import { STUDY_COLORS, studyColorHex } from "@/lib/study-colors";
import type { Book } from "@/lib/books/types";
import { updateBookMark, type BookMark } from "@/services/books.service";
import { BooksTabs } from "@/components/books/BooksTabs";
import { Toast } from "@/components/books/ReaderPopovers";

type Filter = "all" | "highlight" | "note" | "question" | "verse";
const FILTERS: [Filter, string][] = [["all", "Everything"], ["highlight", "Highlights"], ["note", "Notes"], ["question", "Questions"], ["verse", "Saved verses"]];

export default function NotebookPage() {
  return <Suspense fallback={null}><Notebook /></Suspense>;
}

function Notebook() {
  const params = useSearchParams();
  const router = useRouter();
  const uid = useAuthStore((s) => s.user?.uid);
  const catalog = useCatalog();
  const all = useBookMarks(null);
  const slug = params.get("book") ?? catalog?.[0]?.slug ?? "";
  const { book } = useBook(slug);
  const [filter, setFilter] = useState<Filter>("all");
  const [color, setColor] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [toast, setToast] = useState<{ text: string; action?: { label: string; run: () => void } } | null>(null);
  const [pick, setPick] = useState(0);
  const clearToast = useCallback(() => setToast(null), []);

  const marks = useMemo(() => (all ?? []).filter((m) => m.slug === slug && m.kind !== "bookmark"), [all, slug]);
  const shown = useMemo(() => marks.filter((m) => {
    if (filter === "note" ? !(m.note && m.kind === "highlight") : filter !== "all" && m.kind !== filter) return false;
    if (color && m.color !== color) return false;
    if (q.trim()) { const t = q.toLowerCase(); return `${m.quote} ${m.note} ${m.ref ?? ""}`.toLowerCase().includes(t); }
    return true;
  }), [marks, filter, color, q]);

  const where = (m: BookMark) => {
    const c = book?.chapters.find((x) => x.id === m.chapterId);
    return `${book?.title ?? ""}${c ? `, ${chapterName(c)}` : ""}`;
  };

  // One highlight comes back each day; "Another" moves on.
  const pool = marks.filter((m) => m.kind === "highlight");
  const [day] = useState(() => Math.floor(Date.now() / 86400000));
  const remember = pool.length ? pool[(day + pick) % pool.length] : null;
  const questions = marks.filter((m) => m.kind === "question");

  const exportMd = () => {
    if (!book) return;
    const lines = [`# ${book.title}`, book.author ? `_${book.author}_` : "", ""];
    for (const g of grouped(shown, book)) {
      lines.push(`## ${g.title}`, "");
      for (const m of g.items) {
        lines.push(m.kind === "verse" ? `- **${m.ref}** (saved verse)` : `> ${m.quote}`);
        if (m.note) lines.push("", `${m.kind === "question" ? "**Question:** " : ""}${m.note}`);
        lines.push("");
      }
    }
    const blob = new Blob([lines.join("\n")], { type: "text/markdown" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${book.slug}-notes.md`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  const sendAll = async () => {
    if (!uid || !book || !shown.length) return;
    const items = grouped(shown, book).flatMap((g) => g.items).filter((m) => m.kind !== "verse")
      .map((m) => ({ quote: m.quote, note: m.note || undefined, where: where(m) }));
    const id = await journalFromBook(uid, book.title, items, `Notes from ${book.title}`);
    setToast({ text: `${items.length} passages added to your journal`, action: { label: "Open", run: () => router.push(`/journal?entry=${id}`) } });
  };

  return (
    <div className="bj-page max-w-[1180px] mx-auto px-4 sm:px-8 pt-6 sm:pt-8 pb-16 flex flex-col gap-7">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <h1 className="font-display text-[38px] sm:text-[42px] font-semibold leading-none" style={{ color: "var(--bj-ink)" }}>Notebook</h1>
        <BooksTabs active="notebook" />
        <label className="bj-well ml-auto flex items-center gap-2 h-10 px-3 rounded-xl w-full sm:w-[280px]" style={{ color: "var(--bj-ink4)" }}>
          <Search size={15} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search your marks" aria-label="Search your marks"
            className="flex-1 min-w-0 bg-transparent outline-none font-sans text-[16px] sm:text-[14px]" style={{ color: "var(--bj-ink)" }} />
        </label>
      </header>

      <div className="grid gap-8 lg:grid-cols-[220px_1fr_300px]">
        <aside className="flex flex-col gap-5 min-w-0">
          {catalog && catalog.length > 1 && (
            <select value={slug} onChange={(e) => router.replace(`/books/notebook?book=${e.target.value}`)} aria-label="Book"
              className="bj-well h-10 px-3 rounded-xl font-sans text-[14px]" style={{ color: "var(--bj-ink)" }}>
              {catalog.map((c) => <option key={c.slug} value={c.slug}>{c.title}</option>)}
            </select>
          )}
          <div className="flex lg:flex-col gap-1 overflow-x-auto -mx-4 px-4 lg:mx-0 lg:px-0" role="radiogroup" aria-label="Show">
            {FILTERS.map(([id, label]) => {
              const count = id === "all" ? marks.length : id === "note" ? marks.filter((m) => m.note && m.kind === "highlight").length : marks.filter((m) => m.kind === id).length;
              return (
                <button key={id} type="button" role="radio" aria-checked={filter === id} onClick={() => setFilter(id)}
                  className="bj-nav-item shrink-0 flex items-center justify-between gap-3 h-10 px-3 rounded-xl font-sans text-[13.5px]"
                  data-active={filter === id || undefined}
                  style={{ background: filter === id ? "var(--bj-bg-soft)" : undefined, color: filter === id ? "var(--bj-ink)" : "var(--bj-ink3)" }}>
                  {label}<span className="tabular-nums text-[12px]" style={{ color: "var(--bj-ink4)" }}>{count}</span>
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-2 px-1" role="group" aria-label="Colour">
            {STUDY_COLORS.slice(0, 4).map((c) => (
              <button key={c.id} type="button" aria-label={`${c.label} only`} aria-pressed={color === c.id} onClick={() => setColor(color === c.id ? null : c.id)}
                className="bj-swatch w-9 h-9 rounded-full flex items-center justify-center">
                <span className="w-5 h-5 rounded-full" style={{ background: c.hex, boxShadow: color === c.id ? `0 0 0 2px var(--bj-bg), 0 0 0 4px ${c.hex}` : "none" }} />
              </button>
            ))}
          </div>
          <div className="hidden lg:flex flex-col gap-2 mt-2">
            <button type="button" onClick={exportMd} disabled={!shown.length} className="bj-btn-ghost h-10 rounded-xl font-sans text-[13px] flex items-center justify-center gap-2 disabled:opacity-50" style={{ border: "1px solid var(--bj-line)", color: "var(--bj-ink2)" }}><Download size={14} /> Export as Markdown</button>
            <button type="button" onClick={sendAll} disabled={!shown.length} className="bj-btn-ghost h-10 rounded-xl font-sans text-[13px] flex items-center justify-center gap-2 disabled:opacity-50" style={{ border: "1px solid var(--bj-line)", color: "var(--bj-ink2)" }}><NotebookPen size={14} /> Send these to journal</button>
          </div>
        </aside>

        <main className="flex flex-col gap-7 min-w-0">
          {all === null || !book ? (
            <div className="flex flex-col gap-3" aria-busy="true">{[0, 1, 2].map((i) => <div key={i} className="bj-well h-24 rounded-xl" style={{ border: 0 }} />)}</div>
          ) : !shown.length ? (
            <div className="py-10 text-center flex flex-col items-center gap-3">
              <p className="font-display text-[24px]" style={{ color: "var(--bj-ink)" }}>{marks.length ? "Nothing matches" : "Nothing marked yet"}</p>
              <p className="font-sans text-[13.5px] max-w-[380px]" style={{ color: "var(--bj-ink3)" }}>
                {marks.length ? "Try another filter or search." : "While you read, select any words to highlight them, add a note, or save a question."}
              </p>
              {!marks.length && <Link href={`/books/${slug}`} className="bj-gold h-10 px-4 rounded-xl font-sans text-[13.5px] font-semibold flex items-center mt-2">Open {book.title}</Link>}
            </div>
          ) : grouped(shown, book).map((g) => (
            <section key={g.id} className="flex flex-col gap-2.5">
              <h2 className="flex items-baseline gap-2.5 flex-wrap">
                <span className="bk-label" style={{ color: "var(--bj-ink4)" }}>{g.label}</span>
                <span className="italic text-[14px]" style={{ fontFamily: "var(--font-literata), Georgia, serif", color: "var(--bj-ink3)" }}>{g.title}</span>
              </h2>
              {g.items.map((m) => (
                <article key={m.id} className="rounded-xl px-4 sm:px-5 py-4 flex gap-4" style={{ background: "var(--bj-bg-soft)", border: "1px solid var(--bj-line-soft)" }}>
                  <span className="w-1 self-stretch rounded-full shrink-0" style={{ background: studyColorHex(m.color) }} />
                  <div className="flex-1 min-w-0 flex flex-col gap-2">
                    {m.kind === "verse"
                      ? <p className="font-sans text-[15px] font-semibold" style={{ color: "var(--bj-ink)" }}>{m.ref} <span className="font-normal text-[12px]" style={{ color: "var(--bj-ink4)" }}>saved verse</span></p>
                      : <p className="text-[16px] leading-relaxed" style={{ fontFamily: "var(--font-literata), Georgia, serif", color: "var(--bj-ink)" }}>{m.quote}</p>}
                    {m.note && (
                      <p className="font-sans text-[13.5px] leading-relaxed rounded-lg px-3 py-2" style={{ background: "color-mix(in oklch, var(--bj-gold) 10%, transparent)", color: "var(--bj-ink2)" }}>
                        {m.kind === "question" && <b className="font-semibold" style={{ color: "var(--bj-gold-deep)" }}>Question · </b>}{m.note}
                      </p>
                    )}
                    <div className="flex items-center gap-3 font-sans text-[12px]" style={{ color: "var(--bj-ink4)" }}>
                      <span>{timeAgo(+m.createdAt)}</span>
                      {m.kind === "question" && (
                        <button type="button" onClick={() => uid && updateBookMark(uid, m.id, { resolved: !m.resolved })}
                          className="bj-btn-ghost h-7 px-2 -my-1 rounded-md flex items-center gap-1" style={{ color: m.resolved ? "var(--bj-sage)" : "var(--bj-ink3)" }}>
                          {m.resolved ? <><Check size={13} /> Settled</> : "Mark settled"}
                        </button>
                      )}
                    </div>
                  </div>
                  <Link href={`/books/${slug}/${m.chapterId}?at=${encodeURIComponent(m.blockId)}&m=${m.id}`}
                    className="self-start font-sans text-[12.5px] whitespace-nowrap" style={{ color: "var(--bj-gold)" }}>Go to page</Link>
                </article>
              ))}
            </section>
          ))}
          <div className="flex lg:hidden gap-2">
            <button type="button" onClick={exportMd} disabled={!shown.length} className="bj-btn-ghost flex-1 h-11 rounded-xl font-sans text-[13px] flex items-center justify-center gap-2" style={{ border: "1px solid var(--bj-line)", color: "var(--bj-ink2)" }}><Download size={14} /> Export</button>
            <button type="button" onClick={sendAll} disabled={!shown.length} className="bj-btn-ghost flex-1 h-11 rounded-xl font-sans text-[13px] flex items-center justify-center gap-2" style={{ border: "1px solid var(--bj-line)", color: "var(--bj-ink2)" }}><NotebookPen size={14} /> To journal</button>
          </div>
        </main>

        <aside className="flex flex-col gap-5 min-w-0">
          {remember && (
            <section aria-label="Remember" className="flex flex-col gap-3">
              <span className="bk-label" style={{ color: "var(--bj-gold)" }}>Remember</span>
              <div className="bj-raised rounded-2xl p-5 flex flex-col gap-4">
                <span className="font-sans text-[12px]" style={{ color: "var(--bj-ink4)" }}>{where(remember).replace(`${book?.title}, `, "")} · {timeAgo(+remember.createdAt)}</span>
                <p className="font-display text-[23px] leading-snug font-medium" style={{ color: "var(--bj-ink)" }}>“{remember.quote}”</p>
                {pool.length > 1 && (
                  <button type="button" onClick={() => setPick((p) => p + 1)} className="bj-btn-ghost self-start h-9 px-3 rounded-lg font-sans text-[13px] flex items-center gap-1.5" style={{ background: "var(--bj-bg-soft)", color: "var(--bj-ink2)" }}>
                    <RotateCcw size={13} /> Another
                  </button>
                )}
              </div>
              <p className="font-sans text-[12.5px] leading-relaxed" style={{ color: "var(--bj-ink4)" }}>A different highlight comes back each day, so what you read stays with you.</p>
            </section>
          )}
          {questions.some((m) => !m.resolved) && (
            <section aria-label="Open questions" className="flex flex-col gap-3">
              <span className="bk-label" style={{ color: "var(--bj-ink4)" }}>Open questions</span>
              {questions.filter((m) => !m.resolved).slice(0, 3).map((m) => (
                <div key={m.id} className="flex flex-col gap-2 pb-3" style={{ borderBottom: "1px solid var(--bj-line-soft)" }}>
                  <p className="text-[14.5px] leading-snug" style={{ fontFamily: "var(--font-literata), Georgia, serif", color: "var(--bj-ink)" }}>{m.note || m.quote}</p>
                  <button type="button" onClick={() => { if (uid) { prayFromBook(uid, { quote: m.quote, note: m.note, where: where(m) }); setToast({ text: "Added to your prayer list", action: { label: "Open", run: () => router.push("/prayer") } }); } }}
                    className="bj-btn-ghost self-start h-8 px-2.5 -mx-1 rounded-lg font-sans text-[12.5px]" style={{ color: "var(--bj-gold)" }}>Take it to prayer</button>
                </div>
              ))}
            </section>
          )}
        </aside>
      </div>
      <Toast toast={toast} onDone={clearToast} />
    </div>
  );
}

function grouped(marks: BookMark[], book: Book) {
  const order = new Map(book.chapters.map((c, i) => [c.id, i]));
  const pos = (m: BookMark) => book.chapters.find((c) => c.id === m.chapterId)?.blocks.findIndex((b) => b.id === m.blockId) ?? 0;
  const sorted = [...marks].sort((a, b) => (order.get(a.chapterId) ?? 99) - (order.get(b.chapterId) ?? 99) || pos(a) - pos(b) || a.start - b.start);
  const out: { id: string; label: string; title: string; items: BookMark[] }[] = [];
  for (const m of sorted) {
    const last = out[out.length - 1];
    if (last?.id === m.chapterId) { last.items.push(m); continue; }
    const c = book.chapters.find((x) => x.id === m.chapterId);
    out.push({ id: m.chapterId, label: c?.n != null ? c.label : c?.title ?? m.chapterId, title: c?.n != null ? c.title : "", items: [m] });
  }
  return out;
}
