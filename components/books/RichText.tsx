"use client";

import { Fragment, type ReactNode } from "react";
import { studyColorHex } from "@/lib/study-colors";
import type { Format, RefSpan } from "@/lib/books/types";
import type { BookMark } from "@/services/books.service";

/**
 * Draws a block's plain text with three layers on top: the book's own
 * italics, Bible references you can tap, and your highlights. Every layer is
 * a [from, to) range over the same string, so the text nodes inside a block
 * always add up to exactly `text` — which is what lets a browser selection
 * be turned back into offsets (see offsetsIn).
 */

export interface RichProps {
  text: string;
  f?: Format[];
  refs?: RefSpan[];
  marks?: BookMark[];
  onRef?: (label: string, el: HTMLElement) => void;
  onMark?: (mark: BookMark, el: HTMLElement) => void;
  /** Mark id to pulse (just jumped to it). */
  flash?: string | null;
}

export function markBg(color: string, alpha = 30) {
  return `color-mix(in oklch, ${studyColorHex(color)} ${alpha}%, transparent)`;
}

export function RichText({ text, f, refs, marks, onRef, onMark, flash }: RichProps) {
  const visible = (marks ?? []).filter((m) => m.kind !== "bookmark" && m.kind !== "verse" && m.end > m.start);
  const cuts = new Set<number>([0, text.length]);
  for (const [a, b] of f ?? []) { cuts.add(a); cuts.add(b); }
  for (const [a, b] of refs ?? []) { cuts.add(a); cuts.add(b); }
  for (const m of visible) { cuts.add(clamp(m.start, text)); cuts.add(clamp(m.end, text)); }
  const points = [...cuts].filter((n) => n >= 0 && n <= text.length).sort((a, b) => a - b);

  const out: ReactNode[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i], b = points[i + 1];
    if (b <= a) continue;
    let node: ReactNode = text.slice(a, b);
    const italic = f?.some(([x, y, k]) => k === "i" && x <= a && y >= b);
    const bold = f?.some(([x, y, k]) => k === "b" && x <= a && y >= b);
    if (italic) node = <em>{node}</em>;
    if (bold) node = <strong>{node}</strong>;
    const ref = refs?.find(([x, y]) => x <= a && y >= b);
    if (ref && onRef) {
      node = (
        <span role="button" tabIndex={0} className="bk-ref" data-ref={ref[2]}
          onClick={(e) => { e.stopPropagation(); onRef(ref[2], e.currentTarget); }}
          onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onRef(ref[2], e.currentTarget); } }}>
          {node}
        </span>
      );
    }
    // Overlapping highlights: the newest one wins the colour.
    const over = visible.filter((m) => m.start <= a && m.end >= b);
    if (over.length) {
      const m = over.reduce((x, y) => (+y.createdAt > +x.createdAt ? y : x));
      const endsHere = m.end === b;
      node = (
        <mark className="bk-mark" data-mark={m.id} data-kind={m.kind} data-flash={flash === m.id || undefined}
          style={{ ["--mk" as string]: studyColorHex(m.color), background: markBg(m.color, m.kind === "question" ? 0 : 30) }}
          onClick={(e) => { if (!window.getSelection()?.toString()) { e.stopPropagation(); onMark?.(m, e.currentTarget); } }}>
          {node}
          {endsHere && (m.note || m.kind === "question") && (
            <svg data-skip className="bk-mark-dot" width="11" height="11" viewBox="0 0 24 24" aria-hidden="true">
              {m.kind === "question"
                ? <path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
                : <path d="M4 5h16v11H8l-4 4z" fill="currentColor" />}
            </svg>
          )}
        </mark>
      );
    }
    out.push(<Fragment key={a}>{node}</Fragment>);
  }
  return <>{out}</>;
}

const clamp = (n: number, t: string) => Math.max(0, Math.min(t.length, n));

function textLen(node: Node): number {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent?.length ?? 0;
  if ((node as Element).hasAttribute?.("data-skip")) return 0;
  return Array.from(node.childNodes).reduce((n, k) => n + textLen(k), 0);
}

/**
 * Character offset of a selection point (node + offset, as the Selection
 * API gives it) inside a block element. Counts only the block's own text:
 * icons marked data-skip don't count.
 */
export function pointOffset(root: Element, node: Node, offset: number): number {
  // Text of everything in root that comes before `node`.
  let before = 0;
  const walk = (n: Node): boolean => {
    if (n === node) return true;
    if (n.nodeType === Node.TEXT_NODE) { before += n.textContent?.length ?? 0; return false; }
    if ((n as Element).hasAttribute?.("data-skip")) return false;
    for (const k of Array.from(n.childNodes)) if (walk(k)) return true;
    return false;
  };
  for (const k of Array.from(root.childNodes)) if (walk(k)) break;
  if (node === root) before = 0;
  if (node.nodeType === Node.TEXT_NODE) return before + offset;
  // An element point: count its children before the offset.
  return before + Array.from(node.childNodes).slice(0, offset).reduce((n, k) => n + textLen(k), 0);
}
