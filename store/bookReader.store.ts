import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { ReadFont } from "@/lib/typeface";

/**
 * How a book looks on this device. Kept per device on purpose: a phone in
 * bed wants different type than a laptop at a desk. Where you are in the
 * book and what you marked sync; this does not.
 */

export type PageTheme = "app" | "paper" | "sepia" | "night";
export type Measure = "narrow" | "normal" | "wide";
/** How you move through a chapter: page by page, or scrolling it as one column. */
export type TurnStyle = "pages" | "scroll";

interface BookReaderPrefs {
  theme: PageTheme;
  font: ReadFont;
  size: number;
  leading: "snug" | "normal" | "airy";
  measure: Measure;
  turn: TurnStyle;
  /** The notes panel: open or not, docked beside the page or floating over it (and where). */
  notesOpen: boolean;
  notesMode: "docked" | "floating";
  notesPos: { x: number; y: number } | null;
  set: (patch: Partial<Omit<BookReaderPrefs, "set">>) => void;
}

export const useBookReaderStore = create<BookReaderPrefs>()(
  persist(
    (set) => ({
      theme: "app",
      font: "literata",
      size: 20,
      leading: "normal",
      measure: "normal",
      turn: "pages",
      notesOpen: false,
      notesMode: "docked",
      notesPos: null,
      set: (patch) => set(patch),
    }),
    {
      name: "bj-book-reader",
      version: 1,
      // v0 had curl / slide page turns; both are plain pages now.
      migrate: (old) => {
        const s = old as Partial<BookReaderPrefs> & { turn?: string };
        return { ...s, turn: s.turn === "scroll" ? "scroll" : "pages" } as BookReaderPrefs;
      },
    },
  ),
);

export const LEADING = { snug: 1.55, normal: 1.72, airy: 1.9 } as const;
export const MEASURE = { narrow: 560, normal: 640, wide: 740 } as const;

/**
 * A page theme repaints the reader by overriding the app's colour tokens on
 * the reader's root, so every piece inside (marks, menus, captions) follows.
 */
export const PAGE_THEMES: Record<Exclude<PageTheme, "app">, { label: string; vars: Record<string, string>; dark: boolean }> = {
  paper: {
    label: "Paper", dark: false,
    vars: {
      "--bj-bg": "#f6f2ea", "--bj-bg-soft": "#ede7dc", "--bj-bg-panel": "#efe9de",
      "--bj-ink": "#25211b", "--bj-ink2": "#3d372e", "--bj-ink3": "#5f574b", "--bj-ink4": "#6e6555",
      "--bj-line": "#ddd4c4", "--bj-line-soft": "#e6dfd2",
      "--bj-gold": "#8a6420", "--bj-gold-deep": "#6f4f16", "--bj-gold-soft": "#b8955a", "--bj-gold-tint": "#efe3c9",
    },
  },
  sepia: {
    label: "Sepia", dark: false,
    vars: {
      "--bj-bg": "#ecdfc8", "--bj-bg-soft": "#e3d4ba", "--bj-bg-panel": "#e6d8bf",
      "--bj-ink": "#3a2c1a", "--bj-ink2": "#4c3b25", "--bj-ink3": "#665238", "--bj-ink4": "#715c41",
      "--bj-line": "#d3c2a3", "--bj-line-soft": "#dccdb2",
      "--bj-gold": "#87581c", "--bj-gold-deep": "#6c4513", "--bj-gold-soft": "#b08650", "--bj-gold-tint": "#e6d2ae",
    },
  },
  night: {
    label: "Night", dark: true,
    vars: {
      "--bj-bg": "#000000", "--bj-bg-soft": "#111111", "--bj-bg-panel": "#0a0a0a",
      "--bj-ink": "#c9c2b6", "--bj-ink2": "#b3ab9e", "--bj-ink3": "#958d80", "--bj-ink4": "#7d766b",
      "--bj-line": "#222222", "--bj-line-soft": "#181818",
      "--bj-gold": "#b8955a", "--bj-gold-deep": "#c9a66a", "--bj-gold-soft": "#6b5634", "--bj-gold-tint": "#1c160c",
    },
  },
};
