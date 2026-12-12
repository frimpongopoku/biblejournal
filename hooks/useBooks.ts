"use client";

import { useEffect, useState } from "react";
import { useAuthStore } from "@/store/auth.store";
import { cachedBook, loadBook, loadCatalog } from "@/lib/books/client";
import type { Book, CatalogEntry } from "@/lib/books/types";
import {
  subscribeBookMarks, subscribeBookStates, subscribeBookWalks, subscribeChapterNotes,
  type BookMark, type BookState, type BookWalk, type ChapterNote,
} from "@/services/books.service";

export function useCatalog() {
  const [books, setBooks] = useState<CatalogEntry[] | null>(null);
  useEffect(() => { let live = true; loadCatalog().then((c) => live && setBooks(c)); return () => { live = false; }; }, []);
  return books;
}

export function useBook(slug: string) {
  const [book, setBook] = useState<Book | null>(() => cachedBook(slug) ?? null);
  const [failed, setFailed] = useState<{ slug: string; message: string } | null>(null);
  useEffect(() => {
    let live = true;
    loadBook(slug).then((b) => live && setBook(b)).catch((e) => live && setFailed({ slug, message: e.message }));
    return () => { live = false; };
  }, [slug]);
  return { book: book?.slug === slug ? book : null, error: failed?.slug === slug ? failed.message : null };
}

/** Reading state for every book, live from Firestore (and its offline cache). */
export function useBookStates() {
  const uid = useAuthStore((s) => s.user?.uid);
  const [states, setStates] = useState<Record<string, BookState> | null>(null);
  useEffect(() => {
    if (!uid) return;
    return subscribeBookStates(uid, setStates);
  }, [uid]);
  return states;
}

export function useBookMarks(slug: string | null) {
  const uid = useAuthStore((s) => s.user?.uid);
  const [marks, setMarks] = useState<BookMark[] | null>(null);
  useEffect(() => {
    if (!uid) return;
    return subscribeBookMarks(uid, slug, setMarks);
  }, [uid, slug]);
  return marks;
}

export function useBookWalks(slug: string) {
  const uid = useAuthStore((s) => s.user?.uid);
  const [walks, setWalks] = useState<BookWalk[] | null>(null);
  useEffect(() => {
    if (!uid) return;
    return subscribeBookWalks(uid, slug, setWalks);
  }, [uid, slug]);
  return walks;
}

/** Your chapter notes for one book, keyed by chapter id (live, every device). */
export function useChapterNotes(slug: string) {
  const uid = useAuthStore((s) => s.user?.uid);
  const [notes, setNotes] = useState<Record<string, ChapterNote> | null>(null);
  useEffect(() => {
    if (!uid) return;
    return subscribeChapterNotes(uid, slug, setNotes);
  }, [uid, slug]);
  return notes;
}
