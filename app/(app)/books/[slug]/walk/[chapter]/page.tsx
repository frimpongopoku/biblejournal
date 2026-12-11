"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, ArrowRight, Check, NotebookPen, X } from "lucide-react";
import { useAuthStore } from "@/store/auth.store";
import { useBook, useBookWalks } from "@/hooks/useBooks";
import type { ItemBlock } from "@/lib/books/types";
import { createEntry } from "@/services/journal.service";
import { createBookWalk, updateBookWalk, walkKey, type BookWalk } from "@/services/books.service";
import { RichText } from "@/components/books/RichText";
import { Toast } from "@/components/books/ReaderPopovers";

/**
 * Work a real decision through a book's numbered questions (the Seven
 * Questions). Every keystroke is saved to Firestore, so you can start on the
 * laptop and finish on the phone.
 */
export default function WalkPage() {
  return <Suspense fallback={null}><Walk /></Suspense>;
}

function Walk() {
  const { slug, chapter: chapterId } = useParams<{ slug: string; chapter: string }>();
  const params = useSearchParams();
  const router = useRouter();
  const uid = useAuthStore((s) => s.user?.uid);
  const { book } = useBook(slug);
  const walks = useBookWalks(slug);
  const walkId = params.get("w");
  const walk = walks?.find((w) => w.id === walkId) ?? null;
  const chapter = book?.chapters.find((c) => c.id === chapterId);
  const items = (chapter?.blocks.filter((b) => b.t === "item") ?? []) as ItemBlock[];
  const intro = chapter?.blocks.find((b) => b.t === "p");
  const [title, setTitle] = useState("");
  const [toast, setToast] = useState<{ text: string; action?: { label: string; run: () => void } } | null>(null);
  const clearToast = useCallback(() => setToast(null), []);

  if (!book || !chapter || walks === null) return <div className="h-full flex items-center justify-center" aria-busy="true"><div className="bj-well w-[min(520px,90vw)] h-64 rounded-2xl" style={{ border: 0 }} /></div>;

  if (!items.length) return <div className="h-full flex flex-col items-center justify-center gap-4 font-sans" style={{ color: "var(--bj-ink3)" }}>This chapter has no questions to work through.<Link href={`/books/${slug}`} style={{ color: "var(--bj-gold)" }}>Back to the book</Link></div>;

  const close = (
    <Link href={`/books/${slug}`} aria-label="Close" className="bj-btn-icon w-11 h-11 -ml-2 rounded-xl flex items-center justify-center" style={{ color: "var(--bj-ink3)" }}><X size={19} /></Link>
  );

  // Start: name the decision.
  if (!walkId || !walk) {
    const mine = walks.filter((w) => w.chapterId === chapterId);
    const start = () => {
      if (!uid) return;
      const id = createBookWalk(uid, slug, chapterId, title.trim());
      router.replace(`/books/${slug}/walk/${chapterId}?w=${id}`);
    };
    return (
      <div className="bj-page min-h-full max-w-[560px] mx-auto px-5 pt-[calc(12px+env(safe-area-inset-top))] pb-16 flex flex-col gap-6">
        <div className="flex items-center justify-between">{close}<span className="font-sans text-[12px]" style={{ color: "var(--bj-ink4)" }}>From <i style={{ fontFamily: "var(--font-literata), Georgia, serif" }}>{book.title}</i></span><span className="w-9" /></div>
        <div className="flex flex-col gap-3">
          <span className="bk-label" style={{ color: "var(--bj-gold)" }}>{chapter.title}</span>
          <h1 className="font-display text-[38px] font-semibold leading-[1.05]" style={{ color: "var(--bj-ink)" }}>What are you deciding?</h1>
          {intro && "text" in intro && <p className="text-[16px] leading-relaxed" style={{ fontFamily: "var(--font-literata), Georgia, serif", color: "var(--bj-ink2)" }}>{intro.text}</p>}
        </div>
        <form onSubmit={(e) => { e.preventDefault(); start(); }} className="flex flex-col gap-3">
          <label className="flex flex-col gap-1.5">
            <span className="font-sans text-[12px]" style={{ color: "var(--bj-ink4)" }}>Name it in a few words</span>
            <input value={title} onChange={(e) => setTitle(e.target.value)} autoFocus placeholder="Take the job in Kumasi?"
              className="bj-well h-12 px-4 rounded-xl font-sans text-[16px] outline-none" style={{ color: "var(--bj-ink)" }} />
          </label>
          <button type="submit" disabled={!title.trim()} className="bj-gold h-12 rounded-full font-sans text-[15px] font-semibold disabled:opacity-50">Begin · {items.length} questions</button>
        </form>
        {mine.length > 0 && (
          <section className="flex flex-col gap-1 mt-2">
            <h2 className="bk-label mb-1" style={{ color: "var(--bj-ink4)" }}>Earlier</h2>
            {mine.map((w) => (
              <Link key={w.id} href={`/books/${slug}/walk/${chapterId}?w=${w.id}`} className="bj-list-row flex items-center justify-between gap-3 h-12 px-3 -mx-3 rounded-xl font-sans text-[14px]" style={{ color: "var(--bj-ink)" }}>
                <span className="truncate">{w.title || "Untitled"}</span>
                <span className="text-[12px] shrink-0" style={{ color: w.done ? "var(--bj-sage)" : "var(--bj-ink4)" }}>{w.done ? "Done" : `${Object.values(w.answers).filter(Boolean).length} of ${items.length}`}</span>
              </Link>
            ))}
          </section>
        )}
      </div>
    );
  }

  return <Steps walk={walk} items={items} slug={slug} bookTitle={book.title} close={close} onToast={setToast} toast={toast} clearToast={clearToast} />;
}

function Steps({ walk, items, slug, bookTitle, close, onToast, toast, clearToast }: {
  walk: BookWalk; items: ItemBlock[]; slug: string; bookTitle: string; close: React.ReactNode;
  onToast: (t: { text: string; action?: { label: string; run: () => void } }) => void;
  toast: { text: string; action?: { label: string; run: () => void } } | null; clearToast: () => void;
}) {
  const uid = useAuthStore((s) => s.user?.uid);
  const router = useRouter();
  const [step, setStep] = useState(() => Math.min(walk.step, items.length));
  const summary = step >= items.length;
  const item = items[Math.min(step, items.length - 1)];
  const saved = walk.answers[walkKey(item.id)] ?? "";
  const [text, setText] = useState(saved);
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // New step, or an answer typed on another device: show what's saved (unless you're mid-sentence here).
  useEffect(() => { if (!dirty.current) setText(walk.answers[walkKey(item.id)] ?? ""); }, [item.id, walk.answers]);

  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    if (uid && dirty.current) void updateBookWalk(uid, walk.id, { answer: [item.id, text] });
    dirty.current = false;
  }, [uid, walk.id, item.id, text]);

  const go = (n: number) => {
    flush();
    setStep(n);
    if (uid) void updateBookWalk(uid, walk.id, { step: n, ...(n >= items.length ? { done: true } : {}) });
  };

  const toJournal = async () => {
    if (!uid) return;
    const content = [
      { type: "paragraph", content: [{ type: "text", text: `Worked through the Seven Questions from ${bookTitle}.`, marks: [{ type: "italic" }] }] },
      ...items.flatMap((it) => {
        const a = walk.answers[walkKey(it.id)]?.trim();
        return [
          { type: "heading", attrs: { level: 3 }, content: [{ type: "text", text: `${it.n}. ${it.title}` }] },
          a ? { type: "paragraph", content: [{ type: "text", text: a }] } : { type: "paragraph", content: [{ type: "text", text: "(no answer)", marks: [{ type: "italic" }] }] },
        ];
      }),
    ];
    const id = await createEntry(uid, { title: walk.title || "The Seven Questions", content: JSON.stringify({ type: "doc", content }) });
    onToast({ text: "Saved to your journal", action: { label: "Open", run: () => router.push(`/journal?entry=${id}`) } });
  };

  return (
    <div className="bj-page min-h-full max-w-[560px] mx-auto px-5 pt-[calc(12px+env(safe-area-inset-top))] pb-[calc(110px+env(safe-area-inset-bottom))] flex flex-col gap-5">
      <div className="flex items-center justify-between">{close}<span className="font-sans text-[12px]" style={{ color: "var(--bj-ink4)" }}>Saved on every device</span><span className="w-9" /></div>
      <div>
        <span className="bk-label" style={{ color: "var(--bj-gold)" }}>The Seven Questions</span>
        <h1 className="font-display text-[30px] font-semibold leading-tight mt-1" style={{ color: "var(--bj-ink)" }}>{walk.title || "Untitled"}</h1>
      </div>
      <div className="flex gap-1" role="progressbar" aria-label={`Question ${Math.min(step + 1, items.length)} of ${items.length}`} aria-valuenow={step} aria-valuemax={items.length}>
        {items.map((it, i) => (
          <button key={it.id} type="button" aria-label={`Question ${it.n}`} onClick={() => go(i)} className="flex-1 h-4 flex items-center">
            <span className="w-full h-1 rounded-full" style={{ background: i < step || (summary && i < items.length) ? (walk.answers[walkKey(it.id)] ? "var(--bj-sage)" : "var(--bj-ink4)") : i === step ? "var(--bj-gold)" : "var(--bj-line)" }} />
          </button>
        ))}
      </div>

      {summary ? (
        <section className="flex flex-col gap-4">
          <h2 className="font-display text-[26px] font-semibold" style={{ color: "var(--bj-ink)" }}>Your answers</h2>
          {items.map((it, i) => (
            <button key={it.id} type="button" onClick={() => go(i)} className="bj-raised bj-lift text-left rounded-xl px-4 py-3 flex flex-col gap-1">
              <span className="font-sans text-[13px] font-semibold" style={{ color: "var(--bj-ink)" }}>{it.n}. {it.title}</span>
              <span className="font-sans text-[14px] leading-relaxed" style={{ color: walk.answers[walkKey(it.id)] ? "var(--bj-ink2)" : "var(--bj-ink4)" }}>{walk.answers[walkKey(it.id)] || "No answer yet"}</span>
            </button>
          ))}
          <button type="button" onClick={toJournal} className="bj-gold h-12 rounded-full font-sans text-[15px] font-semibold flex items-center justify-center gap-2 mt-2"><NotebookPen size={16} /> Save to journal</button>
          <Link href={`/books/${slug}`} className="text-center font-sans text-[13.5px] h-10 flex items-center justify-center" style={{ color: "var(--bj-ink3)" }}>Back to the book</Link>
        </section>
      ) : (
        <section key={item.id} className="bj-raised bj-enter rounded-[20px] p-5 flex flex-col gap-3.5">
          <span className="font-display text-[52px] font-semibold leading-[0.8]" style={{ color: "var(--bj-gold)" }} aria-hidden="true">{item.n}</span>
          <h2 className="font-display text-[28px] font-semibold leading-[1.1]" style={{ color: "var(--bj-ink)" }}>{item.title}</h2>
          <p className="text-[15.5px] leading-relaxed" style={{ fontFamily: "var(--font-literata), Georgia, serif", color: "var(--bj-ink2)" }}>
            <RichText text={item.text} f={item.f} />
          </p>
          <label className="flex flex-col gap-1.5 mt-1">
            <span className="font-sans text-[12px]" style={{ color: "var(--bj-ink4)" }}>Your answer</span>
            <textarea value={text} rows={4}
              onChange={(e) => {
                setText(e.target.value); dirty.current = true;
                if (timer.current) clearTimeout(timer.current);
                const v = e.target.value;
                timer.current = setTimeout(() => { if (uid) void updateBookWalk(uid, walk.id, { answer: [item.id, v] }); dirty.current = false; }, 700);
              }}
              onBlur={flush}
              className="bj-well rounded-xl px-3.5 py-3 font-sans text-[16px] leading-relaxed resize-none outline-none" style={{ color: "var(--bj-ink)" }} />
          </label>
        </section>
      )}

      {!summary && (
        <div className="fixed left-0 right-0 bottom-0 z-30 flex justify-center px-5 pt-3" style={{ paddingBottom: "calc(16px + env(safe-area-inset-bottom))", background: "linear-gradient(transparent, var(--bj-bg) 35%)" }}>
          <div className="w-full max-w-[520px] flex gap-2.5">
            <button type="button" onClick={() => go(Math.max(0, step - 1))} disabled={step === 0}
              className="bj-btn-ghost flex-1 h-12 rounded-full font-sans text-[15px] flex items-center justify-center gap-1.5 disabled:opacity-40" style={{ border: "1px solid var(--bj-line)", color: "var(--bj-ink2)" }}>
              <ArrowLeft size={16} /> Back
            </button>
            <button type="button" onClick={() => go(step + 1)}
              className="bj-btn-primary flex-[2] h-12 rounded-full font-sans text-[15px] font-semibold flex items-center justify-center gap-1.5" style={{ background: "var(--bj-ink)", color: "var(--bj-bg)" }}>
              {step === items.length - 1 ? <><Check size={16} /> See my answers</> : <>Next question <ArrowRight size={16} /></>}
            </button>
          </div>
        </div>
      )}
      <Toast toast={toast} onDone={clearToast} />
    </div>
  );
}
