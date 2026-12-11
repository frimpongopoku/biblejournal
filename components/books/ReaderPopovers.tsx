"use client";

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import { BookOpen, Bookmark, Check, Copy, HandHeart, HelpCircle, MessageCircleQuestion, NotebookPen, PenLine, Trash2, X } from "lucide-react";
import { STUDY_COLORS, studyColorHex } from "@/lib/study-colors";
import { parseRef } from "@/lib/bible-ref-parser";
import { fetchPassage, type ClientVerse } from "@/lib/bible-client";
import type { BookMark, MarkKind } from "@/services/books.service";

// ── Floating anchor ────────────────────────────────────────────

/** Places a fixed popover above (or below) a rectangle, kept inside the window. */
function anchorFor(rect: DOMRect | null, size: { w: number; h: number }, prefer: "above" | "below" = "above") {
  if (!rect || typeof window === "undefined") return null;
  const vw = window.innerWidth, vh = window.innerHeight, gap = 10;
  const left = Math.max(8, Math.min(vw - size.w - 8, rect.left + rect.width / 2 - size.w / 2));
  const roomAbove = rect.top - gap - size.h > 64;
  const above = prefer === "above" ? roomAbove : !(rect.bottom + gap + size.h < vh - 8) && roomAbove;
  const top = above ? rect.top - gap - size.h : Math.min(vh - size.h - 8, rect.bottom + gap);
  const originX = Math.max(12, Math.min(size.w - 12, rect.left + rect.width / 2 - left));
  return { left, top, origin: `${originX}px ${above ? "100%" : "0%"}` };
}

const noop = () => () => {};
/** Renders into <body> once on the client (nothing on the server, so hydration matches). */
function Portal({ children }: { children: React.ReactNode }) {
  const client = useSyncExternalStore(noop, () => true, () => false);
  return client ? createPortal(children, document.body) : null;
}

const pop = { initial: { opacity: 0, scale: 0.96 }, animate: { opacity: 1, scale: 1 }, exit: { opacity: 0, scale: 0.98, transition: { duration: 0.1 } }, transition: { duration: 0.16, ease: [0.23, 1, 0.32, 1] as const } };

// ── Selection / mark toolbar ───────────────────────────────────

export interface BarProps {
  rect: DOMRect | null;
  /** On touch screens the bar sits at the bottom, out of the way of the system's own selection menu. */
  docked: boolean;
  mark?: BookMark | null;
  onColor: (color: string) => void;
  onNote: () => void;
  onQuestion: () => void;
  onAsk: () => void;
  onJournal: () => void;
  onCopy: () => void;
  onDelete?: () => void;
}

export function SelectionBar(p: BarProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(420);
  useLayoutEffect(() => { if (ref.current) setW(ref.current.offsetWidth); }, [p.rect, p.mark]);
  const at = anchorFor(p.rect, { w, h: 46 });
  const [copied, setCopied] = useState(false);
  const active = p.mark?.color;

  const body = (
    <>
      <div className="flex items-center gap-0.5 pr-1">
        {STUDY_COLORS.slice(0, 4).map((c) => (
          <button key={c.id} type="button" aria-label={`${c.label} highlight`} aria-pressed={active === c.id}
            onMouseDown={(e) => e.preventDefault()} onClick={() => p.onColor(c.id)}
            className="bj-swatch w-9 h-9 rounded-full flex items-center justify-center">
            <span className="block w-[17px] h-[17px] rounded-full" style={{
              background: c.hex,
              boxShadow: active === c.id ? `0 0 0 2px var(--m-raised-top, #222), 0 0 0 3.5px ${c.hex}` : "inset 0 0 0 1px rgba(0,0,0,.12)",
            }} />
          </button>
        ))}
      </div>
      <span className="w-px h-5 mx-1 shrink-0" style={{ background: "var(--bj-line)" }} />
      <BarBtn label={p.mark?.note ? "Edit note" : "Note"} onClick={p.onNote} icon={<PenLine size={15} />} />
      <BarBtn label="Question" onClick={p.onQuestion} icon={<HelpCircle size={15} />} active={p.mark?.kind === "question"} />
      <BarBtn label="Ask" onClick={p.onAsk} icon={<MessageCircleQuestion size={15} />} hideLabelOnPhone />
      <BarBtn label="To journal" onClick={p.onJournal} icon={<NotebookPen size={15} />} hideLabelOnPhone />
      <BarBtn label={copied ? "Copied" : "Copy"} hideLabelOnPhone
        icon={copied ? <Check size={15} /> : <Copy size={15} />}
        onClick={() => { p.onCopy(); setCopied(true); setTimeout(() => setCopied(false), 1200); }} />
      {p.onDelete && <BarBtn label="Remove" onClick={p.onDelete} icon={<Trash2 size={15} />} danger hideLabelOnPhone />}
    </>
  );

  return (
    <Portal>
      <AnimatePresence>
        {p.rect && (
          p.docked ? (
            <motion.div key="docked" role="toolbar" aria-label="Mark this passage"
              className="bj-pop fixed z-[70] left-2 right-2 rounded-2xl flex items-center overflow-x-auto px-1.5 py-1.5"
              style={{ bottom: "calc(10px + env(safe-area-inset-bottom))", scrollbarWidth: "none" }}
              initial={{ opacity: 0, transform: "translateY(12px)" }} animate={{ opacity: 1, transform: "translateY(0px)" }}
              exit={{ opacity: 0, transform: "translateY(12px)", transition: { duration: 0.12 } }}
              transition={{ duration: 0.2, ease: [0.23, 1, 0.32, 1] }}>
              {body}
            </motion.div>
          ) : at && (
            <motion.div key="float" ref={ref} role="toolbar" aria-label="Mark this passage"
              className="bj-pop fixed z-[70] rounded-xl flex items-center px-1 py-1"
              style={{ left: at.left, top: at.top, transformOrigin: at.origin }} {...pop}>
              {body}
            </motion.div>
          )
        )}
      </AnimatePresence>
    </Portal>
  );
}

function BarBtn({ label, icon, onClick, active, danger, hideLabelOnPhone }: { label: string; icon: React.ReactNode; onClick: () => void; active?: boolean; danger?: boolean; hideLabelOnPhone?: boolean }) {
  return (
    <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={onClick} aria-label={label}
      className="bj-btn-action h-9 px-2.5 rounded-lg flex items-center gap-1.5 font-sans text-[13px] shrink-0"
      data-danger={danger || undefined}
      style={{ color: active ? "var(--bj-gold)" : danger ? "var(--bj-ink3)" : "var(--bj-ink2)" }}>
      {icon}<span className={hideLabelOnPhone ? "hidden sm:inline" : ""}>{label}</span>
    </button>
  );
}

// ── Sheet (bottom on phones, centred card on larger screens) ───

export function Sheet({ open, onClose, label, children, wide }: { open: boolean; onClose: () => void; label: string; children: React.ReactNode; wide?: boolean }) {
  const reduce = useReducedMotion();
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, onClose]);
  return (
    <Portal>
      <AnimatePresence>
        {open && (
          <div key="sheet" className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center">
            <motion.div className="bj-scrim absolute inset-0" onClick={onClose}
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }} />
            <motion.div role="dialog" aria-modal="true" aria-label={label}
              className={`bj-pop relative w-full ${wide ? "sm:max-w-[560px]" : "sm:max-w-[460px]"} rounded-t-[22px] sm:rounded-2xl max-h-[88vh] overflow-y-auto`}
              style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
              initial={reduce ? { opacity: 0 } : { opacity: 0, transform: "translateY(24px)" }}
              animate={{ opacity: 1, transform: "translateY(0px)" }}
              exit={reduce ? { opacity: 0 } : { opacity: 0, transform: "translateY(24px)", transition: { duration: 0.15 } }}
              transition={{ duration: 0.28, ease: [0.32, 0.72, 0, 1] }}>
              <div className="sm:hidden mx-auto mt-2 w-9 h-[5px] rounded-full" style={{ background: "var(--bj-line)" }} aria-hidden="true" />
              {children}
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </Portal>
  );
}

// ── Note editor ────────────────────────────────────────────────

export interface NoteDraft { quote: string; color: string; note: string; kind: MarkKind; where: string }

export function NoteSheet({ draft, onClose, onSave, onJournal, onPray }: {
  draft: NoteDraft | null;
  onClose: () => void;
  onSave: (d: { color: string; note: string; kind: MarkKind }) => void;
  onJournal: (note: string) => void;
  onPray: (note: string) => void;
}) {
  return (
    <Sheet open={!!draft} onClose={onClose} label={draft?.kind === "question" ? "Question" : "Note"}>
      {draft && <NoteBody draft={draft} onClose={onClose} onSave={onSave} onJournal={onJournal} onPray={onPray} />}
    </Sheet>
  );
}

function NoteBody({ draft, onClose, onSave, onJournal, onPray }: {
  draft: NoteDraft;
  onClose: () => void;
  onSave: (d: { color: string; note: string; kind: MarkKind }) => void;
  onJournal: (note: string) => void;
  onPray: (note: string) => void;
}) {
  const [color, setColor] = useState(draft.color);
  const [note, setNote] = useState(draft.note);
  const [question, setQuestion] = useState(draft.kind === "question");
  const area = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    // Focus after the sheet settles, so the phone keyboard doesn't fight the animation.
    const t = setTimeout(() => area.current?.focus(), 260);
    return () => clearTimeout(t);
  }, []);
  const save = () => onSave({ color, note: note.trim(), kind: question ? "question" : "highlight" });

  return (
    <>
      <div className="px-5 pt-3 pb-5 flex flex-col gap-4">
        <div className="flex items-center justify-between -mx-2">
          <button type="button" onClick={onClose} className="bj-btn-ghost h-10 px-3 rounded-lg font-sans text-[14px]" style={{ color: "var(--bj-ink3)" }}>Cancel</button>
          <h2 className="font-sans text-[15px] font-semibold" style={{ color: "var(--bj-ink)" }}>{question ? "Question" : "Note"}</h2>
          <button type="button" onClick={save} className="bj-btn-ghost h-10 px-3 rounded-lg font-sans text-[14px] font-semibold" style={{ color: "var(--bj-gold)" }}>Save</button>
        </div>
        {(
          <figure className="rounded-xl px-4 py-3 m-0" style={{ background: "var(--bj-bg-soft)", borderLeft: `3px solid ${studyColorHex(color)}` }}>
            <blockquote className="m-0 font-serif text-[14.5px] leading-relaxed line-clamp-4" style={{ color: "var(--bj-ink2)", fontFamily: "var(--font-literata), Georgia, serif" }}>{draft.quote}</blockquote>
            <figcaption className="font-sans text-[11.5px] mt-1.5" style={{ color: "var(--bj-ink4)" }}>{draft.where}</figcaption>
          </figure>
        )}
        <div className="flex items-center gap-2">
          {STUDY_COLORS.slice(0, 4).map((c) => (
            <button key={c.id} type="button" aria-label={c.label} aria-pressed={color === c.id} onClick={() => setColor(c.id)}
              className="bj-swatch w-10 h-10 rounded-full flex items-center justify-center">
              <span className="block w-6 h-6 rounded-full" style={{ background: c.hex, boxShadow: color === c.id ? `0 0 0 2px var(--m-raised-top, #222), 0 0 0 4px ${c.hex}` : "none" }} />
            </button>
          ))}
          <button type="button" role="switch" aria-checked={question} onClick={() => setQuestion((q) => !q)}
            className="ml-auto flex items-center gap-2.5 h-10 font-sans text-[13px] select-none" style={{ color: "var(--bj-ink3)" }}>
            It&apos;s a question
            <span className="bj-switch" aria-hidden="true" aria-checked={question}><i style={{ transform: question ? "translateX(16px)" : "none" }} /></span>
          </button>
        </div>
        <label className="flex flex-col gap-1.5">
          <span className="font-sans text-[12px]" style={{ color: "var(--bj-ink4)" }}>{question ? "What are you asking?" : "Your note"}</span>
          <textarea ref={area} value={note} onChange={(e) => setNote(e.target.value)} rows={4}
            onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) save(); }}
            placeholder={question ? "Write the question so you can come back to it" : "What does this say to you?"}
            className="bj-well w-full rounded-xl px-3.5 py-3 font-sans text-[16px] leading-relaxed resize-none outline-none"
            style={{ color: "var(--bj-ink)" }} />
        </label>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => onJournal(note.trim())} className="bj-chip h-9 px-3 rounded-full font-sans text-[13px] flex items-center gap-1.5"
            style={{ background: "var(--bj-bg-soft)", color: "var(--bj-ink2)", border: "1px solid var(--bj-line-soft)" }}>
            <NotebookPen size={14} /> Add to journal
          </button>
          <button type="button" onClick={() => onPray(note.trim())} className="bj-chip h-9 px-3 rounded-full font-sans text-[13px] flex items-center gap-1.5"
            style={{ background: "var(--bj-bg-soft)", color: "var(--bj-ink2)", border: "1px solid var(--bj-line-soft)" }}>
            <HandHeart size={14} /> Pray about this
          </button>
        </div>
      </div>
    </>
  );
}

// ── Verse card ─────────────────────────────────────────────────

export function VersePop({ label, rect, docked, saved, onClose, onSave, onOpen }: {
  label: string | null;
  rect: DOMRect | null;
  docked: boolean;
  saved: boolean;
  onClose: () => void;
  onSave: () => void;
  onOpen: (whole: boolean) => void;
}) {
  const [loaded, setLoaded] = useState<{ label: string; verses: ClientVerse[] | null } | null>(null);
  const at = anchorFor(rect, { w: 360, h: 260 }, "below");
  const parsed = label ? parseRef(label.replace("–", "-")) : null;
  const result = loaded?.label === label ? loaded : null;
  const verses = result?.verses ?? null;
  const failed = !!label && (!parsed || (result !== null && result.verses === null));
  useEffect(() => {
    if (!label) return;
    const r = parseRef(label.replace("–", "-"));
    if (!r) return;
    let live = true;
    fetchPassage("KJV", r).then((p) => live && setLoaded({ label, verses: p.verses })).catch(() => live && setLoaded({ label, verses: null }));
    return () => { live = false; };
  }, [label]);
  useEffect(() => {
    if (!label) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    const onDown = (e: PointerEvent) => { if (!(e.target as Element).closest?.("[data-verse-pop], .bk-ref, [data-skip]")) onClose(); };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("pointerdown", onDown); };
  }, [label, onClose]);

  const card = (
    <div className="flex flex-col gap-3 p-4">
      <div className="flex items-baseline justify-between gap-3">
        <span className="font-sans text-[13.5px] font-semibold" style={{ color: "var(--bj-ink)" }}>{label}</span>
        <span className="font-sans text-[11px]" style={{ color: "var(--bj-ink4)" }}>KJV</span>
        <button type="button" onClick={onClose} aria-label="Close" className="bj-btn-icon ml-auto -mr-2 -mt-1 w-8 h-8 rounded-lg flex items-center justify-center" style={{ color: "var(--bj-ink4)" }}><X size={15} /></button>
      </div>
      <div className="max-h-[38vh] overflow-y-auto pr-1" style={{ fontFamily: "var(--font-literata), Georgia, serif", fontSize: 15, lineHeight: 1.62, color: "var(--bj-ink2)" }}>
        {failed ? <p className="font-sans text-[13px]" style={{ color: "var(--bj-ink4)" }}>Couldn&apos;t load this passage.</p>
          : !verses ? <div className="flex flex-col gap-2" aria-label="Loading">{[90, 100, 70].map((w) => <span key={w} className="bj-well block h-3 rounded" style={{ width: `${w}%`, border: 0 }} />)}</div>
          : verses.map((v) => <p key={v.n} className="m-0"><sup className="font-sans text-[10px] mr-1" style={{ color: "var(--bj-gold)" }}>{v.n}</sup>{v.text}</p>)}
      </div>
      <div className="flex flex-wrap gap-1.5">
        <button type="button" onClick={() => onOpen(false)} className="bj-btn-ghost h-8 px-2.5 rounded-lg font-sans text-[12.5px] flex items-center gap-1.5" style={{ background: "var(--bj-bg-soft)", color: "var(--bj-ink)" }}><BookOpen size={13} /> Read the chapter</button>
        <button type="button" onClick={() => onOpen(true)} className="bj-btn-ghost h-8 px-2.5 rounded-lg font-sans text-[12.5px]" style={{ background: "var(--bj-bg-soft)", color: "var(--bj-ink)" }}>Open in Bible</button>
        <button type="button" onClick={onSave} disabled={saved} className="bj-btn-ghost h-8 px-2.5 rounded-lg font-sans text-[12.5px] flex items-center gap-1.5 ml-auto" style={{ color: "var(--bj-gold)" }}>
          {saved ? <><Check size={13} /> Saved</> : <><Bookmark size={13} /> Save</>}
        </button>
      </div>
    </div>
  );

  return (
    <Portal>
      <AnimatePresence>
        {label && (docked ? (
          <motion.div key="vd" data-verse-pop className="bj-pop fixed z-[75] left-2 right-2 rounded-2xl" style={{ bottom: "calc(10px + env(safe-area-inset-bottom))" }}
            initial={{ opacity: 0, transform: "translateY(16px)" }} animate={{ opacity: 1, transform: "translateY(0px)" }} exit={{ opacity: 0, transform: "translateY(16px)", transition: { duration: 0.12 } }}
            transition={{ duration: 0.22, ease: [0.23, 1, 0.32, 1] }}>{card}</motion.div>
        ) : at && (
          <motion.div key="vf" data-verse-pop className="bj-pop fixed z-[75] rounded-2xl w-[360px]" style={{ left: at.left, top: at.top, transformOrigin: at.origin }} {...pop}>{card}</motion.div>
        ))}
      </AnimatePresence>
    </Portal>
  );
}

// ── Toast ──────────────────────────────────────────────────────

export function Toast({ toast, onDone }: { toast: { text: string; action?: { label: string; run: () => void } } | null; onDone: () => void }) {
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(onDone, toast.action ? 6000 : 2600);
    return () => clearTimeout(t);
  }, [toast, onDone]);
  return (
    <Portal>
      <div className="fixed z-[90] left-0 right-0 flex justify-center pointer-events-none" style={{ bottom: "calc(24px + env(safe-area-inset-bottom))" }} aria-live="polite">
        <AnimatePresence>
          {toast && (
            <motion.div key={toast.text} className="bj-pop pointer-events-auto rounded-full pl-4 pr-1.5 h-11 flex items-center gap-3 font-sans text-[13.5px]"
              style={{ color: "var(--bj-ink)" }}
              initial={{ opacity: 0, transform: "translateY(10px)" }} animate={{ opacity: 1, transform: "translateY(0px)" }} exit={{ opacity: 0, transition: { duration: 0.15 } }}
              transition={{ duration: 0.22, ease: [0.23, 1, 0.32, 1] }}>
              <span className={toast.action ? "" : "pr-2.5"}>{toast.text}</span>
              {toast.action && (
                <button type="button" onClick={() => { toast.action!.run(); onDone(); }} className="bj-btn-ghost h-8 px-3 rounded-full font-semibold text-[13px]" style={{ color: "var(--bj-gold)" }}>
                  {toast.action.label}
                </button>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </Portal>
  );
}
