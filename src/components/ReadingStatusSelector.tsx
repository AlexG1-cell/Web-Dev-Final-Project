"use client";

import { useState } from "react";
import { useLibrary } from "@/context/LibraryContext";
import { ApiClientError } from "@/lib/api-client";
import { READING_STATUSES, type ReadingStatus } from "@/types/book";

const LABELS: Record<ReadingStatus, string> = {
    "want-to-read": "Want to Read",
    "currently-reading": "Currently Reading",
    "finished": "Finished",
};

export function ReadingStatusSelector({ bookId }: { bookId: string }) {
    const { entries, setStatus } = useLibrary();
    const [busy, setBusy] = useState(false);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);

    const entry = entries[bookId];
    
    if (!entry) {
        return null;
    }

    async function handleChange(event: React.ChangeEvent<HTMLSelectElement>) {
        setBusy(true);
        setErrorMessage(null);
        try {
            await setStatus(bookId, event.target.value as ReadingStatus);
        } catch (err) {
            setErrorMessage(err instanceof ApiClientError ? err.message : "Something went wrong.");
        } finally {
            setBusy(false);
        }
    }

    return (
        <div>
            <select value={entry.status} onChange={handleChange} disabled={busy}>
                {READING_STATUSES.map((status) => (
                    <option key={status} value={status}>{LABELS[status]}</option>
                ))}
            </select>
            {errorMessage && <p>{errorMessage}</p>}
        </div>
    );
}