"use client";

import { useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { useLibrary } from "@/context/LibraryContext";
import { ApiClientError } from "@/lib/api-client";

export function RatingStars({ bookId }: { bookId: string }) {
    const { user } = useAuth();
    const { ratings, rateBook } = useLibrary();
    const router = useRouter();
    const pathname = usePathname();
    const [busy, setBusy] = useState(false);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);

    const current = ratings[bookId] ?? 0;

    async function handleClick(star: number) {
        if (!user) {
            router.push(`/login?next=${encodeURIComponent(pathname)}`);
            return;
        }
        setBusy(true);
        setErrorMessage(null);
        try {
            await rateBook(bookId, star);
        } catch (err) {
            setErrorMessage(err instanceof ApiClientError ? err.message : "Something went wrong.");
        } finally {
            setBusy(false);
        }
    }

    return (
        <div>
            {[1, 2, 3, 4, 5].map((star) => (
                <button
                    key={star}
                    onClick={() => handleClick(star)}
                    disabled={busy}
                    aria-label={`Rate ${star} out of 5`}
                >
                    {star <= current ? "★" : "☆"}
                </button>
            ))}
            {errorMessage && <p>{errorMessage}</p>}
        </div>
    );
}