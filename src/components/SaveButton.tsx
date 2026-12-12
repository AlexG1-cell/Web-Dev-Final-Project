"use client";

import { useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { useLibrary } from "@/context/LibraryContext";
import { ApiClientError } from "@/lib/api-client";
import { type Book } from "@/types/book";

export function SaveButton({ book }: { book: Book }) {
    const { user } = useAuth();
    const { entries, saveBook, removeBook } = useLibrary();
    const router = useRouter();
    const pathname = usePathname();
    const [busy, setBusy] = useState(false);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);

    if (book.id.startsWith("bookrank:") || book.id.startsWith("openlibrary:")) {
        return null;
    }

    const isSaved = Boolean(entries[book.id]);

    async function handleClick() {
        if (!user) {
            router.push(`/login?next=${encodeURIComponent(pathname)}`);
            return;
        }
        setBusy(true);
        setErrorMessage(null);
        try {
            if (isSaved) {
                await removeBook(book.id);
            } else {
                await saveBook(book);
            }
        } catch (err) {
            setErrorMessage(err instanceof ApiClientError ? err.message : "Something went wrong.");
        } finally {
            setBusy(false);
        }
    }

    return (
        <div>
            <button onClick={handleClick} disabled={busy}>
                {isSaved ? "Saved ✓ (remove)" : "Save"}
            </button>
            {errorMessage && <p>{errorMessage}</p>}
        </div>
    );
}