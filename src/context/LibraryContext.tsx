"use client";

import { type ReactNode, createContext, useContext, useEffect, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { apiFetch, ApiClientError } from "@/lib/api-client";
import { type Book, type LibraryEntry, type ReadingStatus, type UserRating } from "@/types/book";

interface LibraryContextValue {
    entries: Record<string, LibraryEntry>;
    ratings: Record<string, number>;
    libraryLoading: boolean;
    error: string | null;
    saveBook: (book: Book, status?: ReadingStatus) => Promise<void>;
    setStatus: (bookId: string, status: ReadingStatus) => Promise<void>;
    removeBook: (bookId: string) => Promise<void>;
    rateBook: (bookId: string, rating: number) => Promise<void>;
}

const LibraryContext = createContext<LibraryContextValue | null>(null);

export function LibraryProvider({ children }: { children: ReactNode }) {
    const { user } = useAuth();

    const [entries, setEntries] = useState<Record<string, LibraryEntry>>({});
    const [ratings, setRatings] = useState<Record<string, number>>({});
    const [error, setError] = useState<string | null>(null);
    const [loadedFor, setLoadedFor] = useState<string | null>(null);

    useEffect(() => {
        if (!user) {
            return;
        }

        const uid = user.uid;
        let cancelled = false;

        async function load() {
            try {
                const [libraryList, ratingList] = await Promise.all([
                    apiFetch<LibraryEntry[]>("/api/library"),
                    apiFetch<UserRating[]>("/api/ratings"),
                ]);
                if (cancelled) {
                    return;
                }
                setEntries(Object.fromEntries(libraryList.map((entry) => [entry.bookId, entry])));
                setRatings(Object.fromEntries(ratingList.map((r) => [r.bookId, r.rating])));
                setError(null);
                setLoadedFor(uid);
            }
            catch (err) {
                if (!cancelled) {
                    setEntries({});
                    setRatings({});
                    setError(err instanceof ApiClientError ? err.message : "Couldn't load your library.");
                    setLoadedFor(uid);
                }
            }
        }

        load();
        return () => { cancelled = true; };
    }, [user]);

    async function saveBook(book: Book, status: ReadingStatus = "want-to-read") {
        const previous = entries[book.id];
        const now = new Date().toISOString();
        const optimistic: LibraryEntry = {
            bookId: book.id,
            book,
            status,
            savedAt: previous?.savedAt ?? now,
            updatedAt: now,
        };
        setEntries((current) => ({ ...current, [book.id]: optimistic }));

        try {
            const saved = await apiFetch<LibraryEntry>("/api/library", {
                method: "POST",
                body: JSON.stringify({ bookId: book.id, status }),
            });
            setEntries((current) => ({ ...current, [book.id]: saved }));
        }
        catch (err) {
            setEntries((current) => {
                const copy = { ...current };
                if (previous) {
                    copy[book.id] = previous;
                } else {
                    delete copy[book.id];
                }
                return copy;
            });
            throw err;
        }
    }

    async function setStatus(bookId: string, status: ReadingStatus) {
        const previous = entries[bookId];
        if (!previous) {
            return;
        }
        setEntries((current) => ({
            ...current,
            [bookId]: { ...previous, status, updatedAt: new Date().toISOString() },
        }));

        try {
            const updated = await apiFetch<LibraryEntry>("/api/library", {
                method: "PATCH",
                body: JSON.stringify({ bookId, status }),
            });
            setEntries((current) => ({ ...current, [bookId]: updated }));
        }
        catch (err) {
            setEntries((current) => ({ ...current, [bookId]: previous }));
            throw err;
        }
    }

    async function removeBook(bookId: string) {
        const previous = entries[bookId];
        if (!previous) {
            return;
        }
        setEntries((current) => {
            const copy = { ...current };
            delete copy[bookId];
            return copy;
        });

        try {
            await apiFetch(`/api/library?bookId=${encodeURIComponent(bookId)}`, {
                method: "DELETE",
            });
        }
        catch (err) {
            setEntries((current) => ({ ...current, [bookId]: previous }));
            throw err;
        }
    }

    async function rateBook(bookId: string, rating: number) {
        const previous = ratings[bookId];
        setRatings((current) => ({ ...current, [bookId]: rating }));

        try {
            await apiFetch("/api/ratings", {
                method: "POST",
                body: JSON.stringify({ bookId, rating }),
            });
        }
        catch (err) {
            setRatings((current) => {
                const copy = { ...current };
                if (previous !== undefined) {
                    copy[bookId] = previous;
                } else {
                    delete copy[bookId];
                }
                return copy;
            });
            throw err;
        }
    }

    const ready = user !== null && loadedFor === user.uid;

    return (
        <LibraryContext.Provider
            value={{
                entries: ready ? entries : {},
                ratings: ready ? ratings : {},
                libraryLoading: user !== null && !ready,
                error: ready ? error : null,
                saveBook,
                setStatus,
                removeBook,
                rateBook,
            }}
        >
            {children}
        </LibraryContext.Provider>
    );
}

export function useLibrary() {
    const context = useContext(LibraryContext);
    if (!context) {
        throw new Error("useLibrary must be used inside LibraryProvider.");
    }
    return context;
}