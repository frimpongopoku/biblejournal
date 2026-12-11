"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { ChevronLeft, ArrowRight } from "lucide-react";
import { useBook, useBookMarks, useBookStates, useBookWalks } from "@/hooks/useBooks";
import { assetUrl } from "@/lib/books/types";
import { bookScripture, chapterName } from "@/lib/books/client";
import { parseRef } from "@/lib/bible-ref-parser";
import { useFloatWindowsStore } from "@/store/floatWindows.store";
import { ContentsList } from "@/components/books/ReaderPanels";
import { Cover } from "@/components/books/Cover";

export default function BookHomePage() {
  const { slug } = useParams<{ slug: string }>();
  const { book, error } = useBook(slug);
  const states = useBookStates();
  const marks = useBookMarks(slug);
  const walks = useBookWalks(slug);
  const openBibleAt = useFloatWindowsStore((s) => s.openBibleAt);

  if (error) return <div className="p-10 text-center font-sans" style={{ color: "var(--bj-ink3)" }}>This book couldn&apos;t be opened. <Link href="/books" style={{ color: "var(--bj-gold)" }}>Back to Books</Link></div>;
  if (!book) return <div className="max-w-[1180px] mx-auto px-6 pt-10"><div className="bj-well h-[340px] rounded-[22px]" style={{ border: 0 }} aria-busy="true" /></div>;

  const state = states?.[slug] ?? null;
  const place = state?.place;
  const current = place ? book.chapters.find((c) => c.id === place.chapterId) : null;
  const n = (k: string) => marks?.filter((m) => (k === "note" ? !!m.note && m.kind === "highlight" : m.kind === k)).length ?? 0;
  const scripture = bookScripture(book);
  const tools = book.chapters.filter((c) => c.blocks.some((b) => b.t === "item"));
  const hero = current?.art ?? book.chapters.find((c) => c.art)?.art;
  const hours = Math.round((book.chapters.reduce((s, c) => s + c.minutes, 0) / 60) * 2) / 2;

  return (
    <div className="bj-page relative">
      {hero && (
        <div className="absolute inset-x-0 top-0 h-[420px] overflow-hidden pointer-events-none" aria-hidden="true">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={assetUrl(slug, hero)} alt="" className="w-full h-full object-cover opacity-30" style={{ filter: "blur(3px)", transform: "scale(1.04)", objectPosition: "center 40%" }} />
          <div className="absolute inset-0" style={{ background: "linear-gradient(180deg, color-mix(in oklch, var(--bj-bg) 40%, transparent), var(--bj-bg))" }} />
        </div>
      )}
      <div className="relative max-w-[1180px] mx-auto px-4 sm:px-8 pt-5 pb-20 flex flex-col gap-10">
        <Link href="/books" className="bj-btn-ghost self-start h-9 pl-1.5 pr-3 -ml-1.5 rounded-lg flex items-center gap-1 font-sans text-[13px]" style={{ color: "var(--bj-ink2)" }}>
          <ChevronLeft size={16} /> Library
        </Link>

        <header className="flex flex-col sm:flex-row gap-6 sm:gap-10 sm:items-end">
          <Cover entry={book} className="w-[132px] sm:w-[190px] shrink-0" />
          <div className="flex flex-col gap-3 min-w-0 flex-1">
            {book.series && <span className="bk-label" style={{ color: "var(--bj-gold)" }}>{book.series}</span>}
            <h1 className="font-display font-semibold leading-[0.95]" style={{ fontSize: "clamp(44px, 7vw, 72px)", letterSpacing: "-0.015em", color: "var(--bj-ink)" }}>{book.title}</h1>
            {book.subtitle && <p className="italic text-[17px] sm:text-[19px] leading-snug" style={{ fontFamily: "var(--font-literata), Georgia, serif", color: "var(--bj-ink2)" }}>{book.subtitle}</p>}
            <p className="font-sans text-[13.5px]" style={{ color: "var(--bj-ink3)" }}>
              {book.author} · {book.chapters.filter((c) => c.n != null).length} chapters{book.parts.length ? ` in ${book.parts.length} parts` : ""} · about {hours} h
            </p>
            <div className="flex flex-wrap items-center gap-2.5 mt-2">
              <Link href={`/books/${slug}/${current?.id ?? book.chapters[0].id}`}
                className="bj-btn-primary h-11 px-5 rounded-full font-sans text-[14px] font-semibold flex items-center gap-2"
                style={{ background: "var(--bj-ink)", color: "var(--bj-bg)" }}>
                {current ? <>Continue · {current.n != null ? current.label : current.title}</> : "Start reading"}
              </Link>
              {current && current.id !== book.chapters[0].id && (
                <Link href={`/books/${slug}/${book.chapters[0].id}`} className="bj-btn-ghost h-11 px-4 rounded-full font-sans text-[14px] flex items-center"
                  style={{ color: "var(--bj-ink2)", border: "1px solid var(--bj-line)" }}>From the beginning</Link>
              )}
            </div>
          </div>
          <div className="sm:w-[280px] flex flex-col gap-2 shrink-0">
            <div className="flex justify-between font-sans text-[12.5px]" style={{ color: "var(--bj-ink2)" }}>
              <span>{state ? `${Math.round(state.percent * 100)}% read` : "Not started"}</span>
            </div>
            <div className="flex gap-[3px]" aria-label="Chapters read">
              {book.chapters.map((c) => {
                const st = state?.chapters[c.id];
                const done = !!st?.readAt || (st?.pct ?? 0) > 0.97;
                return <span key={c.id} title={c.title} className="flex-1 h-1.5 rounded-sm"
                  style={{ background: done ? "var(--bj-gold)" : st?.pct ? "color-mix(in oklch, var(--bj-gold) 45%, var(--bj-line))" : "var(--bj-line)" }} />;
              })}
            </div>
            <span className="font-sans text-[11.5px]" style={{ color: "var(--bj-ink4)" }}>One bar per chapter</span>
          </div>
        </header>

        <div className="grid gap-10 lg:grid-cols-[1fr_340px]">
          <section aria-labelledby="contents" className="min-w-0">
            <h2 id="contents" className="font-display text-[30px] font-semibold mb-1" style={{ color: "var(--bj-ink)" }}>Contents</h2>
            <div className="-mx-2 sm:columns-2 sm:gap-8 [&_nav>*]:break-inside-avoid">
              <ContentsList book={book} state={state} current={current?.id} />
            </div>
          </section>

          <aside className="flex flex-col gap-4">
            {book.description.length > 0 && (
              <details className="bj-raised rounded-2xl px-5 py-4 group">
                <summary className="font-sans text-[14px] font-semibold cursor-pointer list-none flex justify-between items-center" style={{ color: "var(--bj-ink)" }}>
                  About this book <span className="font-normal text-[12.5px] group-open:hidden" style={{ color: "var(--bj-gold)" }}>Read</span>
                </summary>
                <div className="flex flex-col gap-3 mt-3">
                  {book.description.map((p, i) => <p key={i} className="text-[14.5px] leading-relaxed" style={{ fontFamily: "var(--font-literata), Georgia, serif", color: "var(--bj-ink2)" }}>{p}</p>)}
                </div>
              </details>
            )}

            <div className="bj-raised rounded-2xl px-5 py-4 flex flex-col gap-3">
              <h2 className="font-sans text-[14px] font-semibold" style={{ color: "var(--bj-ink)" }}>Your marks in this book</h2>
              <div className="grid grid-cols-3 gap-2">
                {[[n("highlight"), "highlights"], [n("note"), "notes"], [n("question"), "questions"]].map(([v, l]) => (
                  <div key={l as string}>
                    <div className="font-display text-[32px] font-semibold leading-none tabular-nums" style={{ color: "var(--bj-ink)" }}>{marks ? v : "–"}</div>
                    <div className="font-sans text-[12px] mt-1" style={{ color: "var(--bj-ink3)" }}>{l}</div>
                  </div>
                ))}
              </div>
              <Link href={`/books/notebook?book=${slug}`} className="font-sans text-[13px]" style={{ color: "var(--bj-gold)" }}>Open in Notebook</Link>
            </div>

            {tools.map((c) => {
              const mine = walks?.filter((w) => w.chapterId === c.id) ?? [];
              const items = c.blocks.filter((b) => b.t === "item").length;
              return (
                <div key={c.id} className="rounded-2xl px-5 py-4 flex flex-col gap-2"
                  style={{ background: "color-mix(in oklch, var(--bj-gold) 9%, var(--bj-bg-soft))", border: "1px solid color-mix(in oklch, var(--bj-gold) 28%, transparent)" }}>
                  <span className="bk-label" style={{ color: "var(--bj-gold)" }}>Work through it</span>
                  <h2 className="font-display text-[24px] font-semibold leading-tight" style={{ color: "var(--bj-ink)" }}>{c.title}</h2>
                  <p className="font-sans text-[13px] leading-relaxed" style={{ color: "var(--bj-ink2)" }}>
                    {items} questions from the book. Take a real decision through them one at a time; your answers are saved and follow you to every device.
                  </p>
                  <div className="flex flex-col gap-1 mt-1">
                    {mine.slice(0, 3).map((w) => (
                      <Link key={w.id} href={`/books/${slug}/walk/${c.id}?w=${w.id}`} className="bj-list-row flex items-center justify-between gap-2 -mx-2 px-2 h-10 rounded-lg font-sans text-[13px]" style={{ color: "var(--bj-ink)" }}>
                        <span className="truncate">{w.title || "Untitled"}</span>
                        <span className="text-[11.5px] shrink-0" style={{ color: w.done ? "var(--bj-sage)" : "var(--bj-ink4)" }}>{w.done ? "Done" : `${Object.values(w.answers).filter(Boolean).length} of ${items}`}</span>
                      </Link>
                    ))}
                  </div>
                  <Link href={`/books/${slug}/walk/${c.id}`} className="bj-gold self-start h-10 px-4 rounded-xl font-sans text-[13.5px] font-semibold flex items-center gap-1.5 mt-1">
                    {mine.length ? "Start another" : "Start"} <ArrowRight size={15} />
                  </Link>
                </div>
              );
            })}

            {scripture.length > 0 && (
              <div className="bj-raised rounded-2xl px-5 py-4 flex flex-col gap-3">
                <h2 className="font-sans text-[14px] font-semibold" style={{ color: "var(--bj-ink)" }}>Scripture in this book</h2>
                <p className="font-sans text-[12.5px] leading-relaxed -mt-1" style={{ color: "var(--bj-ink3)" }}>{scripture.length} passages. Tap one to read it in the Bible beside you.</p>
                <div className="flex flex-wrap gap-1.5">
                  {scripture.map((r) => (
                    <button key={r} type="button" className="bj-chip h-8 px-2.5 rounded-lg font-sans text-[12px]"
                      style={{ background: "var(--bj-bg-soft)", color: "var(--bj-ink2)" }}
                      onClick={() => { const p = parseRef(r.replace("–", "-")); if (p) openBibleAt({ book: p.book, chapter: p.chapter, verse: p.verse }); }}>
                      {r}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {current && (
              <p className="font-sans text-[12px] px-1" style={{ color: "var(--bj-ink4)" }}>
                You&apos;re in {chapterName(current)}.
              </p>
            )}
          </aside>
        </div>
      </div>
    </div>
  );
}
