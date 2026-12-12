"use client";

import { memo } from "react";
import { assetUrl, type Block } from "@/lib/books/types";
import type { BookMark } from "@/services/books.service";
import { RichText } from "./RichText";

interface Props {
  block: Block;
  slug: string;
  marks: BookMark[];
  /** The paragraph before this one was a paragraph too (book-style first-line indent). */
  indent: boolean;
  onRef: (label: string, el: HTMLElement, blockId: string) => void;
  onMark: (mark: BookMark, el: HTMLElement) => void;
  flash: string | null;
}

/**
 * One block of a book. The element carrying `data-block` holds exactly the
 * block's text (nothing else that counts), which is what selection offsets
 * are measured against.
 */
export const BlockView = memo(function BlockView({ block: b, slug, marks, indent, onRef, onMark, flash }: Props) {
  const ref = (label: string, el: HTMLElement) => onRef(label, el, b.id);
  const rich = { marks, onRef: ref, onMark, flash };
  switch (b.t) {
    case "p":
      return (
        <p data-block={b.id} className={b.drop ? "bk-drop" : undefined}
          style={{ textIndent: indent && !b.drop ? "1.4em" : undefined }}>
          <RichText text={b.text} f={b.f} refs={b.refs} {...rich} />
        </p>
      );
    case "h":
      return (
        <h2 id={`s-${b.id}`} data-block={b.id} className="font-display"
          style={{ fontSize: "1.45em", fontWeight: 600, lineHeight: 1.2, margin: "1.9em 0 0.55em", color: "var(--bj-ink)", scrollMarginTop: 96 }}>
          <RichText text={b.text} {...rich} />
        </h2>
      );
    case "quote":
      return (
        <figure style={{ margin: "1.5em 0", padding: "0 0 0 1.25em", borderLeft: "0" }}>
          <blockquote data-block={b.id} className="bk-quote" style={{ margin: 0, fontSize: "0.94em", lineHeight: 1.66 }}>
            <RichText text={b.text} f={b.f} {...rich} />
          </blockquote>
          {b.ref && (
            <figcaption style={{ marginTop: "0.7em" }}>
              <button type="button" className="bk-label bj-btn-ghost rounded-md" data-skip
                onClick={(e) => onRef(b.ref!, e.currentTarget, b.id)}
                style={{ color: "var(--bj-gold)", padding: "4px 6px", margin: "-4px -6px", fontSize: 11 }}>
                {b.ref} ↗
              </button>
            </figcaption>
          )}
        </figure>
      );
    case "pull":
      return (
        <aside style={{ margin: "1.8em 0", padding: "1.1em 0", borderTop: "1px solid var(--bj-line)", borderBottom: "1px solid var(--bj-line)" }}>
          <p data-block={b.id} className="font-display"
            style={{ fontSize: "1.42em", lineHeight: 1.3, fontWeight: 500, color: "var(--bj-ink)", textIndent: 0, hyphens: "manual" }}>
            <RichText text={b.text} f={b.f} {...rich} />
          </p>
        </aside>
      );
    case "callout":
      return (
        <aside className="rounded-2xl" style={{ margin: "1.6em 0", padding: "1.1em 1.25em", background: "var(--bj-bg-soft)", border: "1px solid var(--bj-line-soft)" }}>
          <div className="bk-label" style={{ color: "var(--bj-gold)", marginBottom: "0.6em" }}>{b.label}</div>
          <p data-block={b.id} className="bk-quote" style={{ fontSize: "0.96em", textIndent: 0 }}>
            <RichText text={b.text} f={b.f} {...rich} />
          </p>
        </aside>
      );
    case "figure":
      return (
        <figure data-block={b.id} style={{ margin: "2em 0" }}>
          <div className="rounded-xl overflow-hidden" style={{ aspectRatio: `${b.w} / ${b.h}`, maxHeight: "var(--fig-h, 78vh)", margin: "0 auto", background: "var(--bj-bg-soft)", width: "min(100%, calc(var(--fig-h, 78vh) * " + b.w / b.h + "))" }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={assetUrl(slug, b.src)} alt={b.caption ? b.caption.toLowerCase() : ""} loading="lazy" decoding="async"
              className="w-full h-full object-cover" />
          </div>
          {b.caption && <figcaption className="bk-caption" style={{ marginTop: 12, textAlign: "center", padding: "0 8px" }} data-skip>{b.caption}</figcaption>}
        </figure>
      );
    case "item":
      return (
        <section style={{ margin: "1.4em 0", display: "grid", gridTemplateColumns: "2.2em 1fr", columnGap: "0.6em" }}>
          <span className="font-display" aria-hidden="true" style={{ fontSize: "2em", lineHeight: 1, color: "var(--bj-gold)", fontWeight: 600 }}>{b.n}</span>
          <div>
            <h3 className="font-sans" style={{ fontSize: "0.92em", fontWeight: 600, lineHeight: 1.35, margin: "0.15em 0 0.45em", color: "var(--bj-ink)" }}>
              <span className="sr-only">{b.n}. </span>{b.title}
            </h3>
            <p data-block={b.id} style={{ fontSize: "0.92em", textIndent: 0, color: "var(--bj-ink2)" }}>
              <RichText text={b.text} f={b.f} {...rich} />
            </p>
          </div>
        </section>
      );
  }
});
