import {
  collection, doc, setDoc, updateDoc, deleteDoc, onSnapshot, query, where,
  serverTimestamp, Timestamp,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { deviceId, deviceLabel } from "@/lib/books/device";

/**
 * Everything personal about reading lives in Firestore, so it follows you
 * between devices: where you are in each book, what you marked, and your
 * answers to a book's questions. Book text itself is static (public/books).
 *
 *   users/{uid}/bookState/{slug}   one per book: place, progress, chapters read
 *   users/{uid}/bookMarks/{id}     highlights, notes, questions, saved verses
 *   users/{uid}/bookWalks/{id}     a worked-through list (the Seven Questions)
 *   users/{uid}/bookNotes/{slug}__{chapterId}   your free notes on a chapter
 */

// ── Reading place ──────────────────────────────────────────────

export interface BookPlace {
  chapterId: string;
  blockId: string;
  /** How far through that block, 0..1 — enough to land on the same line on any screen. */
  within: number;
}

export interface BookState {
  slug: string;
  place: BookPlace | null;
  /** 0..1 through the whole book. */
  percent: number;
  device: { id: string; label: string };
  /** Client time of the last move (ms), used to tell which device read last. */
  at: number;
  /** chapterId → furthest point reached (0..1) and when it was finished. */
  chapters: Record<string, { pct: number; readAt?: number }>;
  startedAt: number;
}

const stateDoc = (uid: string, slug: string) => doc(db, "users", uid, "bookState", slug);

export function subscribeBookStates(uid: string, cb: (s: Record<string, BookState>) => void): () => void {
  return onSnapshot(collection(db, "users", uid, "bookState"), (snap) => {
    const out: Record<string, BookState> = {};
    for (const d of snap.docs) {
      const raw = d.data() as Partial<BookState>;
      out[d.id] = {
        slug: d.id, place: raw.place ?? null, percent: raw.percent ?? 0,
        device: raw.device ?? { id: "", label: "" }, at: raw.at ?? 0,
        chapters: raw.chapters ?? {}, startedAt: raw.startedAt ?? raw.at ?? 0,
      };
    }
    cb(out);
  }, (e) => console.error("bookState", e));
}

/**
 * Save where you are. Called (throttled) while reading and once more when
 * the page is hidden, so the next device always has the latest place.
 */
export function saveBookPlace(
  uid: string, slug: string,
  place: BookPlace, percent: number,
  chapter: { pct: number; read: boolean },
  firstTime: boolean,
): Promise<void> {
  const now = Date.now();
  return setDoc(stateDoc(uid, slug), {
    place, percent, at: now,
    device: { id: deviceId(), label: deviceLabel() },
    chapters: { [place.chapterId]: { pct: chapter.pct, ...(chapter.read ? { readAt: now } : {}) } },
    ...(firstTime ? { startedAt: now } : {}),
    updatedAt: serverTimestamp(),
  }, { merge: true }).catch((e) => console.error("saveBookPlace", e));
}

// ── Marks ──────────────────────────────────────────────────────

export type MarkKind = "highlight" | "question" | "verse" | "bookmark";

export interface BookMark {
  id: string;
  slug: string;
  chapterId: string;
  blockId: string;
  /** Character offsets into the block's text (whole block for a bookmark). */
  start: number;
  end: number;
  /** The words marked — also lets a mark find its place again if a book is re-imported. */
  quote: string;
  kind: MarkKind;
  color: string;
  note: string;
  /** Questions: settled yet? */
  resolved: boolean;
  /** Saved verses: "1 Samuel 13:13". */
  ref: string | null;
  createdAt: Date;
  updatedAt: Date;
}

type RawMark = Omit<BookMark, "id" | "createdAt" | "updatedAt"> & { createdAt?: Timestamp; updatedAt?: Timestamp };
const marksCol = (uid: string) => collection(db, "users", uid, "bookMarks");

function toMark(id: string, raw: RawMark): BookMark {
  return {
    ...raw, id,
    note: raw.note ?? "", color: raw.color ?? "gold", resolved: !!raw.resolved, ref: raw.ref ?? null,
    createdAt: raw.createdAt?.toDate() ?? new Date(), updatedAt: raw.updatedAt?.toDate() ?? new Date(),
  };
}

/** Marks for one book, or for every book when slug is null. Newest first. */
export function subscribeBookMarks(uid: string, slug: string | null, cb: (marks: BookMark[]) => void): () => void {
  const q = slug ? query(marksCol(uid), where("slug", "==", slug)) : marksCol(uid);
  return onSnapshot(q, (snap) => {
    cb(snap.docs.map((d) => toMark(d.id, d.data() as RawMark)).sort((a, b) => +b.createdAt - +a.createdAt));
  }, (e) => console.error("bookMarks", e));
}

export function createBookMark(
  uid: string,
  m: Pick<BookMark, "slug" | "chapterId" | "blockId" | "start" | "end" | "quote" | "kind"> & Partial<Pick<BookMark, "color" | "note" | "ref">>,
): string {
  // Local id + background write: the highlight paints at once, even offline.
  const ref = doc(marksCol(uid));
  void setDoc(ref, {
    ...m, color: m.color ?? "gold", note: m.note ?? "", ref: m.ref ?? null, resolved: false,
    createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  }).catch((e) => console.error("createBookMark", e));
  return ref.id;
}

export function updateBookMark(uid: string, id: string, patch: Partial<Pick<BookMark, "color" | "note" | "kind" | "resolved">>) {
  return updateDoc(doc(db, "users", uid, "bookMarks", id), { ...patch, updatedAt: serverTimestamp() })
    .catch((e) => console.error("updateBookMark", e));
}

export function deleteBookMark(uid: string, id: string) {
  return deleteDoc(doc(db, "users", uid, "bookMarks", id)).catch((e) => console.error("deleteBookMark", e));
}

// ── Walks (working through a book's numbered questions) ────────

export interface BookWalk {
  id: string;
  slug: string;
  chapterId: string;
  /** What it's about: "Take the job in Kumasi?" */
  title: string;
  /** item block id → your answer */
  answers: Record<string, string>;
  step: number;
  done: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const walksCol = (uid: string) => collection(db, "users", uid, "bookWalks");

export function subscribeBookWalks(uid: string, slug: string, cb: (w: BookWalk[]) => void): () => void {
  return onSnapshot(query(walksCol(uid), where("slug", "==", slug)), (snap) => {
    cb(snap.docs.map((d) => {
      const raw = d.data() as Omit<BookWalk, "id" | "createdAt" | "updatedAt"> & { createdAt?: Timestamp; updatedAt?: Timestamp };
      return {
        ...raw, id: d.id, answers: raw.answers ?? {}, step: raw.step ?? 0, done: !!raw.done,
        createdAt: raw.createdAt?.toDate() ?? new Date(), updatedAt: raw.updatedAt?.toDate() ?? new Date(),
      };
    }).sort((a, b) => +b.updatedAt - +a.updatedAt));
  }, (e) => console.error("bookWalks", e));
}

export function createBookWalk(uid: string, slug: string, chapterId: string, title: string): string {
  const ref = doc(walksCol(uid));
  void setDoc(ref, {
    slug, chapterId, title, answers: {}, step: 0, done: false,
    createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  }).catch((e) => console.error("createBookWalk", e));
  return ref.id;
}

export function updateBookWalk(uid: string, id: string, patch: Partial<Pick<BookWalk, "title" | "step" | "done">> & { answer?: [string, string] }) {
  const { answer, ...rest } = patch;
  return updateDoc(doc(db, "users", uid, "bookWalks", id), {
    ...rest, ...(answer ? { [`answers.${answer[0].replace(/\./g, "_")}`]: answer[1] } : {}),
    updatedAt: serverTimestamp(),
  }).catch((e) => console.error("updateBookWalk", e));
}

export function deleteBookWalk(uid: string, id: string) {
  return deleteDoc(doc(db, "users", uid, "bookWalks", id)).catch((e) => console.error("deleteBookWalk", e));
}

/** Answer keys can't hold dots in Firestore field paths. */
export const walkKey = (blockId: string) => blockId.replace(/\./g, "_");

// ── Chapter notes ──────────────────────────────────────────────

/** Free writing about a chapter, kept beside the page while you read. */
export interface ChapterNote {
  slug: string;
  chapterId: string;
  text: string;
  /** Client time (ms) of the last edit, and which device made it. */
  at: number;
  device: string;
}

const noteId = (slug: string, chapterId: string) => `${slug}__${chapterId}`;

export function subscribeChapterNotes(uid: string, slug: string, cb: (n: Record<string, ChapterNote>) => void): () => void {
  const q = query(collection(db, "users", uid, "bookNotes"), where("slug", "==", slug));
  return onSnapshot(q, (snap) => {
    const out: Record<string, ChapterNote> = {};
    for (const d of snap.docs) {
      const raw = d.data() as Partial<ChapterNote>;
      if (!raw.chapterId) continue;
      out[raw.chapterId] = { slug, chapterId: raw.chapterId, text: raw.text ?? "", at: raw.at ?? 0, device: raw.device ?? "" };
    }
    cb(out);
  }, (e) => console.error("bookNotes", e));
}

export function saveChapterNote(uid: string, slug: string, chapterId: string, text: string) {
  return setDoc(doc(db, "users", uid, "bookNotes", noteId(slug, chapterId)),
    { slug, chapterId, text, at: Date.now(), device: deviceId(), updatedAt: serverTimestamp() }, { merge: true });
}
