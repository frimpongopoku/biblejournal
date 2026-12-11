"use client";

import { useState } from "react";
import Link from "next/link";
import { BookPlus, Smartphone, Laptop } from "lucide-react";
import { useCatalog, useBook, useBookMarks, useBookStates } from "@/hooks/useBooks";
import { assetUrl, type CatalogEntry } from "@/lib/books/types";
import { minutesLeft } from "@/lib/books/client";
import { deviceId, timeAgo, yourDevice } from "@/lib/books/device";
import { studyColorHex } from "@/lib/study-colors";
import type { BookState } from "@/services/books.service";
import { Sheet } from "@/components/books/ReaderPopovers";
import { BooksTabs } from "@/components/books/BooksTabs";
import { Cover } from "@/components/books/Cover";

export default function BooksPage() {
  const catalog = useCatalog();
  const states = useBookStates();
  const marks = useBookMarks(null);
  const [adding, setAdding] = useState(false);

  // The book you touched last, on any device, leads.
  const current = catalog && states
    ? Object.values(states).filter((s) => s.place && catalog.some((c) => c.slug === s.slug)).sort((a, b) => b.at - a.at)[0] ?? null
    : null;

  return (
    <div className="bj-page max-w-[1180px] mx-auto px-4 sm:px-8 pt-6 sm:pt-8 pb-16 flex flex-col gap-8">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <h1 className="font-display text-[38px] sm:text-[42px] font-semibold leading-none" style={{ color: "var(--bj-ink)" }}>Books</h1>
        <BooksTabs active="library" />
        <button type="button" onClick={() => setAdding(true)}
          className="bj-gold ml-auto h-10 px-4 rounded-xl font-sans text-[13.5px] font-semibold flex items-center gap-2">
          <BookPlus size={16} /> Add a book
        </button>
      </header>

      {catalog === null || states === null ? <HeroSkeleton /> : current ? (
        <ContinueCard state={current} entry={catalog.find((c) => c.slug === current.slug)!} />
      ) : catalog[0] ? <StartCard entry={catalog[0]} /> : null}

      <div className="grid gap-10 lg:grid-cols-[1.2fr_1fr]">
        <section aria-labelledby="shelf" className="flex flex-col gap-4 min-w-0">
          <div className="flex items-baseline justify-between">
            <h2 id="shelf" className="font-sans text-[15px] font-semibold" style={{ color: "var(--bj-ink)" }}>Your shelf</h2>
            {catalog && <span className="font-sans text-[12.5px]" style={{ color: "var(--bj-ink4)" }}>{catalog.length} book{catalog.length === 1 ? "" : "s"}</span>}
          </div>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(118px,1fr))] gap-x-5 gap-y-6">
            {catalog?.map((b) => {
              const st = states?.[b.slug];
              const n = marks?.filter((m) => m.slug === b.slug && m.kind !== "bookmark").length ?? 0;
              return (
                <Link key={b.slug} href={`/books/${b.slug}`} className="group flex flex-col gap-2 min-w-0">
                  <Cover entry={b} className="w-full transition-transform duration-200 group-active:scale-[0.97]" />
                  <span className="font-sans text-[13.5px] font-medium leading-snug line-clamp-2" style={{ color: "var(--bj-ink)" }}>{b.title}</span>
                  <span className="font-sans text-[12px] -mt-1" style={{ color: "var(--bj-ink4)" }}>
                    {st ? `${Math.round(st.percent * 100)}%` : "New"}{n ? ` · ${n} mark${n === 1 ? "" : "s"}` : ""}
                  </span>
                </Link>
              );
            })}
            <button type="button" onClick={() => setAdding(true)}
              className="bj-btn-ghost aspect-[9/16] rounded-lg flex flex-col items-center justify-center gap-2 px-3 text-center font-sans text-[12.5px]"
              style={{ border: "1.5px dashed var(--bj-line)", color: "var(--bj-ink3)" }}>
              <BookPlus size={20} />Add a book
            </button>
          </div>
        </section>

        <section aria-labelledby="recent" className="flex flex-col gap-4 min-w-0">
          <div className="flex items-baseline justify-between">
            <h2 id="recent" className="font-sans text-[15px] font-semibold" style={{ color: "var(--bj-ink)" }}>Recently marked</h2>
            <Link href="/books/notebook" className="font-sans text-[12.5px]" style={{ color: "var(--bj-gold)" }}>Open Notebook</Link>
          </div>
          {marks === null ? <div className="bj-well h-24 rounded-xl" style={{ border: 0 }} /> : marks.filter((m) => m.kind !== "bookmark").length === 0 ? (
            <p className="font-sans text-[13.5px] leading-relaxed" style={{ color: "var(--bj-ink4)" }}>
              Select any words while you read to highlight them, write a note or save a question. They gather here, on every device.
            </p>
          ) : (
            <div className="flex flex-col gap-2.5">
              {marks.filter((m) => m.kind !== "bookmark").slice(0, 4).map((m) => (
                <Link key={m.id} href={`/books/${m.slug}/${m.chapterId}?at=${encodeURIComponent(m.blockId)}&m=${m.id}`}
                  className="bj-raised bj-lift rounded-xl px-4 py-3 flex gap-3">
                  <span className="w-[3px] self-stretch rounded-full shrink-0" style={{ background: studyColorHex(m.color) }} />
                  <span className="flex flex-col gap-1.5 min-w-0">
                    <span className="text-[14.5px] leading-snug line-clamp-3" style={{ fontFamily: "var(--font-literata), Georgia, serif", color: "var(--bj-ink)" }}>{m.kind === "verse" ? m.ref : m.quote}</span>
                    {m.note && <span className="font-sans text-[12.5px] line-clamp-2" style={{ color: "var(--bj-gold-deep)" }}>{m.note}</span>}
                    <span className="font-sans text-[11.5px]" style={{ color: "var(--bj-ink4)" }}>{timeAgo(+m.createdAt)}</span>
                  </span>
                </Link>
              ))}
            </div>
          )}
        </section>
      </div>

      <AddBookSheet open={adding} onClose={() => setAdding(false)} />
    </div>
  );
}

function ContinueCard({ state, entry }: { state: BookState; entry: CatalogEntry }) {
  const { book } = useBook(entry.slug);
  const ch = book?.chapters.find((c) => c.id === state.place?.chapterId);
  const chPct = ch ? state.chapters[ch.id]?.pct ?? 0 : 0;
  const elsewhere = state.device.id && state.device.id !== deviceId();
  const DeviceIcon = /iPhone|phone|iPad|tablet/.test(state.device.label) ? Smartphone : Laptop;
  return (
    <section aria-label="Continue reading" className="relative overflow-hidden rounded-[22px] min-h-[300px] sm:min-h-[320px] flex items-end sm:items-center"
      style={{ background: "var(--bj-bg-panel)", border: "1px solid var(--bj-line-soft)" }}>
      {ch?.art && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={assetUrl(entry.slug, ch.art)} alt="" className="bk-art absolute inset-0 sm:left-auto sm:w-[64%] h-full w-full object-cover" style={{ objectPosition: "center 55%" }} />
      )}
      <div className="absolute inset-0" style={{ background: "linear-gradient(0deg, var(--bj-bg-panel) 8%, color-mix(in oklch, var(--bj-bg-panel) 55%, transparent) 55%, transparent)" }} />
      <div className="absolute inset-0 hidden sm:block" style={{ background: "linear-gradient(90deg, var(--bj-bg-panel) 30%, color-mix(in oklch, var(--bj-bg-panel) 70%, transparent) 50%, transparent 85%)" }} />
      <div className="relative flex items-end sm:items-center gap-5 sm:gap-9 p-5 sm:p-9 w-full">
        <Link href={`/books/${entry.slug}`} className="shrink-0" aria-label={`About ${entry.title}`}>
          <Cover entry={entry} className="w-[84px] sm:w-[140px]" />
        </Link>
        <div className="flex flex-col gap-2.5 min-w-0 max-w-[520px]">
          <span className="bk-label" style={{ color: "var(--bj-gold)" }}>Continue reading</span>
          <h2 className="font-display text-[30px] sm:text-[44px] font-semibold leading-none" style={{ color: "var(--bj-ink)" }}>{entry.title}</h2>
          <p className="font-sans text-[13.5px]" style={{ color: "var(--bj-ink2)" }}>
            {ch ? <>{ch.n != null ? `${ch.label} · ` : ""}<span className="italic" style={{ fontFamily: "var(--font-literata), Georgia, serif" }}>{ch.title}</span></> : entry.author}
          </p>
          {elsewhere && (
            <p className="font-sans text-[12.5px] flex items-center gap-1.5" style={{ color: "var(--bj-ink3)" }}>
              <DeviceIcon size={13} /> Last read on {yourDevice(state.device.label)}, {timeAgo(state.at)}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mt-2">
            <Link href={`/books/${entry.slug}/${state.place!.chapterId}`}
              className="bj-btn-primary h-11 px-5 rounded-full font-sans text-[14px] font-semibold flex items-center"
              style={{ background: "var(--bj-ink)", color: "var(--bj-bg)" }}>
              Resume{ch ? ` · ${minutesLeft(ch, chPct)} min left in chapter` : ""}
            </Link>
            <div className="flex flex-col gap-1.5 w-[150px]">
              <div className="h-1 rounded-full overflow-hidden" style={{ background: "var(--bj-line)" }}>
                <div className="h-full rounded-full" style={{ width: `${Math.max(2, state.percent * 100)}%`, background: "var(--bj-gold)" }} />
              </div>
              <span className="font-sans text-[11.5px] tabular-nums" style={{ color: "var(--bj-ink3)" }}>{Math.round(state.percent * 100)}% of the book</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function StartCard({ entry }: { entry: CatalogEntry }) {
  return (
    <section aria-label="Start reading" className="rounded-[22px] p-5 sm:p-9 flex items-end sm:items-center gap-5 sm:gap-9"
      style={{ background: "var(--bj-bg-panel)", border: "1px solid var(--bj-line-soft)" }}>
      <Cover entry={entry} className="w-[84px] sm:w-[140px] shrink-0" />
      <div className="flex flex-col gap-2.5 min-w-0">
        <span className="bk-label" style={{ color: "var(--bj-gold)" }}>On your shelf</span>
        <h2 className="font-display text-[30px] sm:text-[44px] font-semibold leading-none" style={{ color: "var(--bj-ink)" }}>{entry.title}</h2>
        {entry.subtitle && <p className="italic text-[15px]" style={{ fontFamily: "var(--font-literata), Georgia, serif", color: "var(--bj-ink2)" }}>{entry.subtitle}</p>}
        <p className="font-sans text-[13px]" style={{ color: "var(--bj-ink3)" }}>{entry.author} · {entry.chapters} chapters · about {Math.round(entry.minutes / 60 * 2) / 2} h</p>
        <Link href={`/books/${entry.slug}`} className="bj-btn-primary self-start mt-2 h-11 px-5 rounded-full font-sans text-[14px] font-semibold flex items-center"
          style={{ background: "var(--bj-ink)", color: "var(--bj-bg)" }}>Start reading</Link>
      </div>
    </section>
  );
}

function HeroSkeleton() {
  return <div className="bj-well rounded-[22px] h-[300px] sm:h-[320px]" style={{ border: 0 }} aria-busy="true" />;
}

function AddBookSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} label="Add a book">
      <div className="px-6 pt-4 pb-7 flex flex-col gap-4">
        <h2 className="font-display text-[28px] font-semibold" style={{ color: "var(--bj-ink)" }}>Add a book</h2>
        <p className="font-sans text-[14px] leading-relaxed" style={{ color: "var(--bj-ink2)" }}>
          A book isn&apos;t shown as a PDF here. It&apos;s taken apart into chapters, paragraphs, scripture and pictures, then laid out in your reading type, so highlights, notes and verse look-ups all work.
        </p>
        <ol className="flex flex-col gap-3 font-sans text-[13.5px] leading-relaxed list-decimal pl-5" style={{ color: "var(--bj-ink2)" }}>
          <li>Ask Claude in this project to <b style={{ color: "var(--bj-ink)" }}>import a book</b> and give it the PDF.</li>
          <li>It reads the PDF&apos;s fonts, works out what each one is for (body, headings, quotes, captions) and builds the book. You check one chapter.</li>
          <li>Once it&apos;s deployed, the book is on your shelf on every device.</li>
        </ol>
        <pre className="bj-well rounded-xl px-4 py-3 font-mono text-[12px] overflow-x-auto" style={{ color: "var(--bj-ink3)" }}>{`npm run book:inspect -- <slug> book.pdf
npm run book:build -- <slug>`}</pre>
        <button type="button" onClick={onClose} className="bj-gold self-end h-10 px-5 rounded-xl font-sans text-[13.5px] font-semibold">Got it</button>
      </div>
    </Sheet>
  );
}
