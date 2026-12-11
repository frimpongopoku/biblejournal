/**
 * The shape of an imported book. A PDF is never shown as-is: the importer
 * (scripts/books/import.ts) pulls it apart into these blocks and the reader
 * lays them out in our own type. Marks (highlights, notes) point at a block
 * id plus character offsets into that block's plain `text`.
 */

export const BOOK_SCHEMA = 1;

/** [from, to, kind] — formatting over a block's plain text. */
export type Format = [number, number, "i" | "b"];
/** [from, to, reference label] — a Bible reference found in the text, e.g. "John 7:6". */
export type RefSpan = [number, number, string];

interface BlockBase { id: string }

export interface ParagraphBlock extends BlockBase {
  t: "p";
  text: string;
  f?: Format[];
  refs?: RefSpan[];
  /** Opens with a drop cap (first paragraph of a chapter). */
  drop?: boolean;
}
export interface HeadingBlock extends BlockBase { t: "h"; text: string }
/** Quoted passage, usually scripture, with its reference when the book gives one. */
export interface QuoteBlock extends BlockBase { t: "quote"; text: string; f?: Format[]; ref?: string }
/** A key line the book sets apart. */
export interface PullBlock extends BlockBase { t: "pull"; text: string; f?: Format[] }
/** A labelled aside, e.g. "What you'll hear". */
export interface CalloutBlock extends BlockBase { t: "callout"; label: string; text: string; f?: Format[] }
export interface FigureBlock extends BlockBase { t: "figure"; src: string; caption?: string; w: number; h: number }
/** A numbered item, e.g. one of the Seven Questions. */
export interface ItemBlock extends BlockBase { t: "item"; n: string; title: string; text: string; f?: Format[] }

export type Block = ParagraphBlock | HeadingBlock | QuoteBlock | PullBlock | CalloutBlock | FigureBlock | ItemBlock;
export type TextBlock = ParagraphBlock | QuoteBlock | PullBlock | CalloutBlock | ItemBlock | HeadingBlock;

export interface Section { id: string; title: string }

export interface Chapter {
  /** URL-safe: "7", "introduction", "the-seven-questions". */
  id: string;
  /** Chapter number, null for Introduction, Conclusion and the like. */
  n: number | null;
  label: string;
  title: string;
  subtitle?: string;
  partId?: string;
  /** Full-page opening picture. */
  art?: string;
  words: number;
  minutes: number;
  sections: Section[];
  blocks: Block[];
}

export interface Part { id: string; label: string; title: string; art?: string }

export interface Book {
  v: number;
  slug: string;
  title: string;
  subtitle?: string;
  author?: string;
  series?: string;
  description: string[];
  cover: string;
  importedAt: string;
  parts: Part[];
  chapters: Chapter[];
}

/** One row of public/books/catalog.json — enough to draw a shelf without loading the book. */
export interface CatalogEntry {
  slug: string;
  title: string;
  subtitle?: string;
  author?: string;
  series?: string;
  cover: string;
  chapters: number;
  words: number;
  minutes: number;
  importedAt: string;
}

export const assetUrl = (slug: string, file: string) => `/books/${slug}/${file}`;
