---
name: import-book
description: Turn a PDF book into a BibJournal book in Books (chapters, paragraphs, scripture refs, quotes, art, figures, numbered questions) so it can be read, highlighted and annotated. Use when the user brings a new book or PDF to add to Books, or a book's text, captions or layout came out wrong and needs re-importing.
---

# Import a book

Books are not shown as PDFs. Each one is rebuilt as structured data (`public/books/<slug>/book.json` plus pictures) and laid out by the reader in the user's own type. This is the playbook for every new book. The first book, `not-my-will`, is the worked example: read `books/not-my-will/profile.json`.

Needs poppler (`brew install poppler`) for `pdftohtml` and `pdftoppm`. `sips` (macOS) shrinks images.

## 1. Pick a slug and inspect

Slug: short, kebab-case, from the title (`not-my-will`). It is the URL (`/books/<slug>`) and the folder name. Never change a slug after people have marks in it: marks, reading places and walk-throughs are keyed by it.

```
npm run book:inspect -- <slug> "/path/to/Book.pdf"
```

This writes a first `books/<slug>/profile.json` and prints every font the PDF uses, as `size|family|colour` keys, with how often each is used and sample lines.

## 2. Map each font to a role

Edit `profile.json`:

- `meta`: title, subtitle, author, series. Check them against the cover.
- `coverPage`: the page to render as the cover (usually 1).
- `contentPages: [from, to]`: the first chapter (or introduction) to the last page of real content. Outside this range only `description` text is read (the back-cover blurb). This keeps the title page and contents page from turning into fake chapters.
- `fonts`: one key per font, with a role:

| Role | What it is |
|---|---|
| `body` | Paragraph text. Also map **link-coloured body text** (cross-references in another colour) here, or those words go missing. |
| `dropcap` | Big first letter of a chapter; it is joined back onto the first word. |
| `heading` | Section heading inside a chapter (shows in Contents). |
| `chapterLabel` | "CHAPTER 7". The number is taken from it. Without a number, the label becomes the title (Introduction, Conclusion). |
| `chapterTitle` | The chapter's title. |
| `partLabel` / `partTitle` | "PART TWO" / its title. |
| `quote` / `quoteRef` | Scripture or block quote, and its reference ("PHILIPPIANS 4:6"). |
| `pull` | Pull quote. |
| `calloutLabel` / `calloutBody` | A boxed aside ("REFLECT") and its text. |
| `caption` | Caption under an inset picture. |
| `itemNumber` / `itemTitle` / `itemBody` | Numbered tools (the Seven Questions). A chapter containing items gets a "Work through it" walk-through automatically. |
| `description` | Back-cover blurb (outside `contentPages`). |
| `skip` | Running heads, page numbers, footers, decoration. |

Anything left `unknown` is reported at build time. Map it.

## 3. Build and read the report

```
npm run book:build -- <slug>
```

The build writes `public/books/<slug>/` (book.json, cover.jpg, `*-art.jpg`, `*-fig-*.jpg`) and adds or updates the entry in `public/books/catalog.json`. It then prints one line per chapter (blocks, words, minutes, art, figures, quotes with refs) plus warnings:

- **Empty chapter or duplicate id**: a font is mapped wrong (often a chapter title mapped as a heading). Fix the mapping.
- **Quote without a ref**: check the `quoteRef` font.
- **Odd caption words**: captions in designed PDFs often have broken letter-spacing ("THEE XIL ES"). The builder repairs most of these with a dictionary. Fix the rest in `captionFixes` (`{"THEE XIL ES": "THE EXILES"}`); these apply only to captions, so body text is never touched. A real word the dictionary doesn't know (GILGAL) is a false alarm.
- **`fixes`**: global find/replace for a typo in the PDF itself. Use it sparingly.

Rebuild until the report is clean.

## 4. Check it in the app

Run `node node_modules/next/dist/bin/next dev -p 3000` (the `.bin` shims in this repo are broken). Then open `/books/<slug>` and read at least:

- the first chapter: opener art, drop cap, first paragraph joined correctly;
- a chapter with quotes and figures: refs are tappable, captions read well;
- the last chapter;
- any chapter with items, then try its walk-through.

Look for paragraphs split mid-sentence or two paragraphs run together. Those usually mean a font is mapped to the wrong role.

## 5. Ship

Commit `books/<slug>/profile.json` and `public/books/<slug>/` together with `public/books/catalog.json`, then deploy. The book appears on the shelf on every device.

Keep pictures reasonable: the builder shrinks art to 1400px and figures to 1200px at JPEG quality 72. A book should land under about 10 MB.

**Note:** files in `public/books/` are public, so anyone with the URL can fetch the text. Only import books the user has the right to put there. If one must stay private, it needs a different home (Firebase Storage behind auth), which this pipeline doesn't do yet.

## Re-importing

Rebuilding replaces `book.json`. Block ids come from chapter id plus position, so marks survive a rebuild as long as paragraphs aren't added or removed before them. If a rebuild changes paragraph structure, tell the user that some highlights in those chapters may shift.
