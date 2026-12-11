"use client";

import { useEffect, useState } from "react";
import { createEntry } from "@/services/journal.service";
import { createPrayer } from "@/services/prayer.service";
import { textToDoc } from "@/lib/prayer";

/** Passages from a book, turned into the journal's TipTap document. */
export interface Passage { quote: string; note?: string; where: string }

export function passagesToDoc(items: Passage[]): string {
  const content: unknown[] = [];
  for (const p of items) {
    content.push({ type: "blockquote", content: [{ type: "paragraph", content: [{ type: "text", text: p.quote }] }] });
    content.push({ type: "paragraph", content: [{ type: "text", text: `— ${p.where}`, marks: [{ type: "italic" }] }] });
    if (p.note) content.push({ type: "paragraph", content: [{ type: "text", text: p.note }] });
    content.push({ type: "paragraph" });
  }
  return JSON.stringify({ type: "doc", content: content.length ? content : [{ type: "paragraph" }] });
}

/** A journal entry holding passages from a book. Returns the entry id. */
export function journalFromBook(uid: string, bookTitle: string, items: Passage[], title?: string): Promise<string> {
  return createEntry(uid, { title: title ?? `From ${bookTitle}`, content: passagesToDoc(items) });
}

export function prayFromBook(uid: string, p: Passage): string {
  const title = p.note ? p.note.split("\n")[0].slice(0, 90) : `“${p.quote.length > 70 ? p.quote.slice(0, 68).trimEnd() + "…" : p.quote}”`;
  return createPrayer(uid, title, textToDoc(`“${p.quote}”\n— ${p.where}${p.note ? `\n\n${p.note}` : ""}`));
}

export function copyText(p: Passage) {
  return navigator.clipboard?.writeText(`“${p.quote}”\n— ${p.where}${p.note ? `\n\n${p.note}` : ""}`).catch(() => {});
}

export function useMedia(query: string) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const set = () => setOn(mq.matches);
    set();
    mq.addEventListener("change", set);
    return () => mq.removeEventListener("change", set);
  }, [query]);
  return on;
}
