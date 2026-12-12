"use client";

import { type ReactNode, createContext, useContext, useEffect, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { apiFetch, ApiClientError } from "@/lib/api-client";
import { type LibraryEntry, type UserRating } from "@/types/book";

interface LibraryContextValue {
    entries: Record<string, LibraryEntry>;
    ratings: Record<string, number>;
    libraryLoading: boolean;
    error: string | null;
}

const LibraryContext = createContext<LibraryContextValue | null>(null);

export function LibraryProvider({ children }: { children: ReactNode }) {
    const { user } = useAuth();

    const [entries, setEntries] = useState<Record<string, LibraryEntry>>({});
    const [ratings, setRatings] = useState<Record<string, number>>({});
    const [error, setError] = useState<string | null>(null);
    // The uid of the user this data belongs to. null means nothing loaded yet.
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

    // Only show data that belongs to whoever is logged in right now.
    const ready = user !== null && loadedFor === user.uid;

    return (
        <LibraryContext.Provider
            value={{
                entries: ready ? entries : {},
                ratings: ready ? ratings : {},
                libraryLoading: user !== null && !ready,
                error: ready ? error : null,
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