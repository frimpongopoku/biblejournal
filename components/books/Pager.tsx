"use client";

import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

/**
 * Paged reading. The chapter flows into CSS columns exactly one page wide
 * (two on a wide screen: a spread), and a page is a horizontal offset into
 * them. Turning is a transform on that one element, so it's cheap, and the
 * move between pages is a short fade with a small sideways shift.
 *
 * Where you are is still a paragraph (block id + how far into it), never a
 * page number, so a phone and a laptop with different page sizes agree.
 */

export interface PagerPlace { blockId: string; within: number }
export interface PagerHandle {
  /** The first block that starts or continues on the page you're looking at. */
  measure(): (PagerPlace & { page: number; pages: number }) | null;
  /** Show the page holding this place. A jump, so no animation. */
  goTo(p: PagerPlace | "start" | "end"): boolean;
}

interface Props {
  articleRef: React.RefObject<HTMLElement | null>;
  articleClass: string;
  articleStyle: React.CSSProperties;
  /** Widest a column of text may be (px). */
  measure: number;
  /** Changes whenever type settings change, so pages are laid out again. */
  layoutKey: string;
  /** Keys, wheel and gestures are live (off while a sheet or popover is open). */
  enabled: boolean;
  children: React.ReactNode;
  onPage: (page: number, pages: number, byYou: boolean) => void;
  /** Turned past the first or last page: the previous or next chapter. */
  onEdge: (dir: 1 | -1) => void;
  onTapCenter: () => void;
  onReady: () => void;
}

interface Geo { W: number; H: number; B: number; C: number; G: number; cols: 1 | 2 }


/** A page lifts gently, travels, and settles: slow at both ends, like paper. */
const EASE_OUT = "cubic-bezier(0.23, 1, 0.32, 1)";
/** How far a page slips sideways as it fades (px). */
const SHIFT = 18;
const OUT_MS = 130;
const IN_MS = 260;

function geometry(W: number, H: number, measure: number): Geo {
  if (W >= 960 && W > H * 1.25) {
    // Keep 56px clear on each side for the page arrows.
    const G = 76;
    const C = Math.floor(Math.min(measure, (W - 112) / 2 - G));
    return { W, H, B: 2 * (C + G), C, G, cols: 2 };
  }
  const m = W < 420 ? 24 : W < 700 ? 36 : 56;
  const C = Math.floor(Math.min(measure, W - 2 * m));
  return { W, H, B: C + 2 * m, C, G: 2 * m, cols: 1 };
}

const reduced = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export const Pager = forwardRef<PagerHandle, Props>(function Pager(props, ref) {
  const { articleRef, articleClass, articleStyle, measure, layoutKey, enabled, children } = props;
  const rootRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const [geo, setGeo] = useState<Geo | null>(null);
  const [info, setInfo] = useState({ page: 0, pages: 1 });

  const g = useRef<Geo | null>(null);
  const page = useRef(0);
  const pages = useRef(1);
  const anchor = useRef<PagerPlace | null>(null);
  const busy = useRef<(() => void) | null>(null);
  const ready = useRef(false);
  const cb = useRef(props);
  useEffect(() => { cb.current = props; });

  // ── Geometry ────────────────────────────────────────────────

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      const { width, height } = e.contentRect;
      if (width < 50 || height < 50) return;
      const next = geometry(Math.floor(width), Math.floor(height), measure);
      const cur = g.current;
      if (cur && cur.W === next.W && cur.H === next.H && cur.C === next.C) return;
      g.current = next;
      setGeo(next);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [measure]);

  const setX = useCallback((x: number) => {
    const art = articleRef.current;
    if (art) art.style.transform = `translate3d(${x}px,0,0)`;
  }, [articleRef]);

  const count = useCallback(() => {
    const art = articleRef.current, end = endRef.current, geo = g.current;
    if (!art || !end || !geo) return 1;
    const rel = end.getBoundingClientRect().left - art.getBoundingClientRect().left;
    const col = Math.max(0, Math.round((rel - geo.G / 2) / (geo.C + geo.G)));
    return Math.floor(col / geo.cols) + 1;
  }, [articleRef]);

  const placeAt = useCallback((p: number): PagerPlace | null => {
    const art = articleRef.current, geo = g.current;
    if (!art || !geo) return null;
    const aL = art.getBoundingClientRect().left;
    const x0 = p * geo.B - 2, x1 = (p + 1) * geo.B - 2;
    let last: HTMLElement | null = null;
    for (const el of Array.from(art.querySelectorAll<HTMLElement>("[data-block]"))) {
      const rects = Array.from(el.getClientRects()).filter((r) => r.height > 0);
      const total = rects.reduce((s, r) => s + r.height, 0) || 1;
      let acc = 0;
      for (const r of rects) {
        const rel = r.left - aL;
        if (rel >= x0 && rel < x1) return { blockId: el.dataset.block!, within: Math.min(0.999, acc / total) };
        // Nothing starts on this page (the chapter opener): count it as the first paragraph.
        if (rel >= x1) return last ? { blockId: last.dataset.block!, within: 0.999 } : { blockId: el.dataset.block!, within: 0 };
        acc += r.height;
      }
      last = el;
    }
    return last ? { blockId: last.dataset.block!, within: 0.999 } : null;
  }, [articleRef]);

  const pageOf = useCallback((p: PagerPlace): number | null => {
    const art = articleRef.current, geo = g.current;
    const el = art?.querySelector<HTMLElement>(`[data-block="${CSS.escape(p.blockId)}"]`);
    if (!art || !geo || !el) return null;
    const aL = art.getBoundingClientRect().left;
    const rects = Array.from(el.getClientRects()).filter((r) => r.height > 0);
    if (!rects.length) return null;
    const total = rects.reduce((s, r) => s + r.height, 0);
    const target = p.within * total;
    let acc = 0;
    for (const r of rects) {
      if (acc + r.height > target) return Math.floor((r.left - aL + 2) / geo.B);
      acc += r.height;
    }
    return Math.floor((rects[rects.length - 1].left - aL + 2) / geo.B);
  }, [articleRef]);

  const settle = useCallback((n: number, byYou: boolean, keepAnchor = false) => {
    const geo = g.current;
    if (!geo) return;
    n = Math.max(0, Math.min(pages.current - 1, n));
    page.current = n;
    setX(-n * geo.B);
    if (!keepAnchor) anchor.current = placeAt(n);
    setInfo({ page: n, pages: pages.current });
    cb.current.onPage(n, pages.current, byYou);
  }, [setX, placeAt]);

  // Lay pages out again after a resize or a type change, keeping the paragraph you were on.
  const relayout = useCallback(() => {
    if (!g.current) return;
    if (busy.current) busy.current();
    pages.current = count();
    const a = anchor.current;
    const p = a ? pageOf(a) : null;
    settle(p ?? page.current, false, true);
    if (!ready.current) { ready.current = true; cb.current.onReady(); }
  }, [count, pageOf, settle]);

  useEffect(() => {
    if (!geo) return;
    let live = true;
    let id = 0;
    (document.fonts?.ready ?? Promise.resolve()).then(() => { if (live) id = requestAnimationFrame(relayout); });
    return () => { live = false; cancelAnimationFrame(id); };
  }, [geo, layoutKey, relayout]);

  // Text changes (a highlight's note icon, a picture arriving) can move the page count.
  useEffect(() => {
    const art = articleRef.current;
    if (!art) return;
    let id = 0;
    const recount = () => {
      cancelAnimationFrame(id);
      id = requestAnimationFrame(() => {
        const n = count();
        if (n !== pages.current) { pages.current = n; setInfo({ page: Math.min(page.current, n - 1), pages: n }); }
      });
    };
    const mo = new MutationObserver(recount);
    mo.observe(art, { childList: true, subtree: true, characterData: true });
    art.addEventListener("load", recount, true);
    return () => { mo.disconnect(); art.removeEventListener("load", recount, true); cancelAnimationFrame(id); };
  }, [articleRef, count, geo]);

  useImperativeHandle(ref, () => ({
    measure: () => {
      const p = placeAt(page.current);
      return p ? { ...p, page: page.current, pages: pages.current } : null;
    },
    goTo: (p) => {
      if (!g.current) return false;
      if (busy.current) busy.current();
      pages.current = count();
      if (p === "start") { anchor.current = null; settle(0, false); return true; }
      if (p === "end") { settle(pages.current - 1, false); return true; }
      const n = pageOf(p);
      if (n == null) return false;
      anchor.current = p;
      settle(n, false, true);
      return true;
    },
  }), [placeAt, pageOf, settle, count]);

  // ── Turning ─────────────────────────────────────────────────
  // A turn is a short fade: the page slips a little the way you're going as it
  // fades, and the next one settles in from the other side. Nothing flips.

  const tx = (x: number) => `translate3d(${x}px,0,0)`;

  const fadeTurn = (dir: 1 | -1, to: number, byYou: boolean, from = { x: 0, o: 1 }) => {
    const box = boxRef.current;
    if (!box) { settle(to, byYou); return; }
    const shift = reduced() ? 0 : SHIFT;
    box.style.transform = ""; box.style.opacity = "";
    let stage: "out" | "in" | "done" = "out";
    let anim = box.animate(
      [{ transform: tx(from.x), opacity: from.o }, { transform: tx(-dir * shift), opacity: 0 }],
      { duration: Math.round(OUT_MS * from.o), easing: EASE_OUT, fill: "forwards" },
    );
    const done = () => {
      if (stage === "done") return;
      if (stage === "out") settle(to, byYou);
      stage = "done";
      anim.cancel();
      busy.current = null;
    };
    anim.onfinish = () => {
      if (stage !== "out") return;
      settle(to, byYou);
      stage = "in";
      const was = anim;
      anim = box.animate([{ transform: tx(dir * shift), opacity: 0 }, { transform: tx(0), opacity: 1 }], { duration: IN_MS, easing: EASE_OUT });
      was.cancel();
      anim.onfinish = done;
    };
    busy.current = done;
  };

  /** A drag that didn't go far enough: the page eases back to rest. */
  const restore = (from: { x: number; o: number }) => {
    const box = boxRef.current;
    if (!box) return;
    box.style.transform = ""; box.style.opacity = "";
    const a = box.animate([{ transform: tx(from.x), opacity: from.o }, { transform: tx(0), opacity: 1 }], { duration: 220, easing: EASE_OUT });
    const done = () => { a.cancel(); busy.current = null; };
    a.onfinish = done;
    busy.current = done;
  };

  const go = useCallback((dir: 1 | -1) => {
    if (busy.current) busy.current();
    const to = page.current + dir;
    if (to < 0 || to >= pages.current) { cb.current.onEdge(dir); return; }
    window.getSelection()?.removeAllRanges();
    fadeTurn(dir, to, true);
  }, [settle]); // eslint-disable-line react-hooks/exhaustive-deps -- fadeTurn reads only refs

  // ── Keys and wheel ──────────────────────────────────────────

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!cb.current.enabled || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest?.("input, textarea, select, [contenteditable='true'], [role='dialog']")) return;
      const onControl = !!t?.closest?.("button, a");
      let dir: 1 | -1 | 0 = 0;
      if (e.key === "ArrowRight" || e.key === "PageDown" || e.key === "ArrowDown") dir = 1;
      else if (e.key === "ArrowLeft" || e.key === "PageUp" || e.key === "ArrowUp") dir = -1;
      else if (e.key === " " && !onControl) dir = e.shiftKey ? -1 : 1;
      if (!dir) return;
      e.preventDefault();
      go(dir);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    let acc = 0, last = 0, lockUntil = 0;
    const onWheel = (e: WheelEvent) => {
      if (!cb.current.enabled || e.ctrlKey) return;
      e.preventDefault();
      const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      const now = e.timeStamp;
      // A trackpad keeps sending events after the fingers lift: one swipe, one page.
      if (now < lockUntil) { lockUntil = Math.max(lockUntil, now + 140); return; }
      if (now - last > 250) acc = 0;
      last = now;
      acc += d;
      if (Math.abs(acc) > 46) { go(acc > 0 ? 1 : -1); acc = 0; lockUntil = now + 380; }
    };
    root.addEventListener("wheel", onWheel, { passive: false });
    return () => root.removeEventListener("wheel", onWheel);
  }, [go]);

  // ── Touch: drag the page ────────────────────────────────────
  // The page follows your finger a little (and dims), then fades on to the next one.

  const drag = useRef<{
    id: number; x: number; y: number; type: string; hadSel: boolean;
    on: boolean; dir: 1 | -1; edge: boolean; lastX: number; lastT: number; v: number; pose: { x: number; o: number };
  } | null>(null);
  const swallowClick = useRef(false);

  const pose = (dx: number, edge: boolean) => {
    const geo = g.current!;
    const k = edge ? 0.12 : 0.3;
    const x = Math.max(-60, Math.min(60, dx * k));
    const o = edge ? 1 : 1 - Math.min(0.55, (Math.abs(dx) / geo.B) * 0.9);
    return { x, o };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (!enabled || !e.isPrimary) return;
    const sel = window.getSelection();
    drag.current = {
      id: e.pointerId, x: e.clientX, y: e.clientY, type: e.pointerType, hadSel: !!sel && !sel.isCollapsed,
      on: false, dir: 1, edge: false, lastX: e.clientX, lastT: e.timeStamp, v: 0, pose: { x: 0, o: 1 },
    };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current, box = boxRef.current;
    if (!d || d.id !== e.pointerId || d.type === "mouse" || d.hadSel || !box || !g.current) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (!d.on) {
      if (Math.abs(dx) < 10 || Math.abs(dx) < Math.abs(dy) * 1.2) return;
      const sel = window.getSelection();
      if (sel && !sel.isCollapsed) { drag.current = null; return; }
      if (busy.current) busy.current();
      d.on = true;
      d.dir = dx < 0 ? 1 : -1;
      try { rootRef.current?.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ }
      const to = page.current + d.dir;
      d.edge = to < 0 || to >= pages.current;
    }
    const dt = Math.max(1, e.timeStamp - d.lastT);
    d.v = d.v * 0.4 + ((e.clientX - d.lastX) / dt) * 0.6;
    d.lastX = e.clientX; d.lastT = e.timeStamp;
    d.pose = pose(dx, d.edge);
    box.style.transform = tx(d.pose.x);
    box.style.opacity = String(d.pose.o);
  };

  const onPointerEnd = (e: React.PointerEvent) => {
    const d = drag.current, geo = g.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    if (!d.on || !geo) return;
    swallowClick.current = true;
    setTimeout(() => { swallowClick.current = false; }, 0);
    const dx = e.clientX - d.x;
    const travel = (-dx * d.dir) / (geo.B * 0.5);
    const fling = Math.abs(d.v) > 0.35 && Math.sign(-d.v) === d.dir;
    const commit = e.type !== "pointercancel" && (travel > 0.3 || fling);
    if (d.edge || !commit) {
      restore(d.pose);
      if (d.edge && commit && Math.abs(dx) > 70) cb.current.onEdge(d.dir);
      return;
    }
    window.getSelection()?.removeAllRanges();
    fadeTurn(d.dir, page.current + d.dir, true, d.pose);
  };

  // Touch: tap the edges to turn, the middle to show or hide the bars. A mouse uses the arrows.
  const onClick = (e: React.MouseEvent) => {
    if (swallowClick.current || !enabled) return;
    const t = e.target as HTMLElement;
    if (t.closest("a, button, [role='button'], input, textarea, .bk-mark, .bk-ref")) return;
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed) return;
    const type = (e.nativeEvent as PointerEvent).pointerType;
    if (type === "mouse") return;
    const r = rootRef.current!.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width;
    if (x < 0.28) go(-1);
    else if (x > 0.72) go(1);
    else cb.current.onTapCenter();
  };

  // ── Render ──────────────────────────────────────────────────

  const left = info.pages - info.page - 1;
  return (
    <div ref={rootRef} className="absolute inset-0 flex flex-col"
      style={{ paddingTop: "calc(env(safe-area-inset-top) + 64px)", paddingBottom: "calc(env(safe-area-inset-bottom) + 40px)", touchAction: "none", overscrollBehavior: "none" }}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerEnd} onPointerCancel={onPointerEnd} onClick={onClick}>
      <div ref={stageRef} className="relative flex-1 min-h-0">
        {geo && (
          <div ref={boxRef} className="absolute top-0"
            style={{ left: Math.round((geo.W - geo.B) / 2), width: geo.B, height: geo.H, overflow: "hidden" }}>
            <article ref={articleRef} className={`${articleClass} bk-paged`} data-justify={geo.C >= 460 || undefined}
              style={{
                ...articleStyle,
                width: geo.B, height: geo.H, padding: `0 ${geo.G / 2}px`, boxSizing: "border-box",
                columnCount: geo.cols, columnGap: geo.G, columnFill: "auto",
                ["--page-h" as string]: `${geo.H}px`, ["--gap" as string]: `${geo.G}px`, ["--fig-h" as string]: `${Math.round(geo.H * 0.6)}px`,
              }}>
              {children}
              <div ref={endRef} aria-hidden="true" style={{ height: 1 }} />
            </article>
          </div>
        )}
      </div>

      {/* Laptop: round arrows in the side margins. Phone: arrows beside the page count. */}
      <button type="button" aria-label="Previous page" onClick={() => go(-1)} disabled={!enabled}
        className="bk-turn bk-turn-side absolute left-1.5 sm:left-3 top-1/2 w-11 h-11 -mt-2 rounded-full flex items-center justify-center">
        <ChevronLeft size={20} />
      </button>
      <button type="button" aria-label="Next page" onClick={() => go(1)} disabled={!enabled}
        className="bk-turn bk-turn-side absolute right-1.5 sm:right-3 top-1/2 w-11 h-11 -mt-2 rounded-full flex items-center justify-center">
        <ChevronRight size={20} />
      </button>

      <div className="absolute left-0 right-0 flex items-center justify-center gap-1 font-sans text-[11.5px] tabular-nums"
        style={{ bottom: "calc(env(safe-area-inset-bottom) + 2px)", height: 36, color: "var(--bj-ink4)" }}>
        <button type="button" aria-label="Previous page" onClick={() => go(-1)} disabled={!enabled}
          className="bk-turn bk-turn-foot w-9 h-9 rounded-full items-center justify-center"><ChevronLeft size={17} /></button>
        <span className="px-1.5" aria-live="polite">
          {info.page + 1} of {info.pages}
          <span className="mx-2" aria-hidden="true">·</span>
          {left === 0 ? "Last page" : `${left} page${left === 1 ? "" : "s"} left`}
        </span>
        <button type="button" aria-label="Next page" onClick={() => go(1)} disabled={!enabled}
          className="bk-turn bk-turn-foot w-9 h-9 rounded-full items-center justify-center"><ChevronRight size={17} /></button>
      </div>
    </div>
  );
});
