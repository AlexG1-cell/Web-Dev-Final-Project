"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { searchBooks } from "@/lib/client-api";
import type { Book } from "@/types/book";

const PAGE_SIZE = 20;
const BUTTON_STYLES =
  "rounded border px-3 py-2 transition-opacity disabled:cursor-not-allowed disabled:opacity-40";

export default function SearchClient() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const query = searchParams.get("q") ?? "";
  const offset = Number(searchParams.get("offset") ?? "0");

  const [input, setInput] = useState(query);
  const [books, setBooks] = useState<Book[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setInput(query);
  }, [query]);

  // Write search text to the URL after the user pauses typing.
  useEffect(() => {
    const nextQuery = input.trim();
    if (nextQuery === query) return;

    const timer = window.setTimeout(() => {
      const params = new URLSearchParams(searchParams.toString());

      if (nextQuery) {
        params.set("q", nextQuery);
      } else {
        params.delete("q");
      }

      params.delete("offset");
      const queryString = params.toString();
      router.replace(queryString ? `${pathname}?${queryString}` : pathname);
    }, 300);

    return () => window.clearTimeout(timer);
  }, [input, pathname, query, router, searchParams]);

  // Fetch results whenever the URL's query or page offset changes.
  useEffect(() => {
    if (!query) {
      setBooks([]);
      setHasMore(false);
      setError(null);
      setLoading(false);
      return;
    }

    let active = true;
    setLoading(true);
    setError(null);

    searchBooks({ q: query, limit: PAGE_SIZE, offset })
      .then((result) => {
        if (!active) return;

        if (!result.ok) {
          setBooks([]);
          setHasMore(false);
          setError(result.error.message);
          return;
        }

        setBooks(result.data);
        setHasMore(result.meta?.hasMore ?? false);
      })
      .catch((cause: unknown) => {
        if (!active) return;
        setBooks([]);
        setHasMore(false);
        setError(cause instanceof Error ? cause.message : "Search failed.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [query, offset]);

  function changePage(nextOffset: number) {
    const params = new URLSearchParams(searchParams.toString());

    if (nextOffset > 0) {
      params.set("offset", String(nextOffset));
    } else {
      params.delete("offset");
    }

    router.push(`${pathname}?${params.toString()}`);
  }

  return (
    <main className="mx-auto max-w-3xl p-6">
      <h1 className="mb-4 text-2xl font-bold">Search books</h1>

      <label className="mb-6 block">
        <span className="sr-only">Search books</span>
        <input
          className="w-full rounded border p-3"
          type="search"
          value={input}
          onChange={(event) => setInput(event.target.value)}
          placeholder="Title, author, or subject"
        />
      </label>

      {loading && <p>Searching...</p>}
      {error && <p role="alert">{error}</p>}

      <ul className="space-y-4">
        {books.map((book) => (
          <li className="rounded border p-4" key={book.id}>
            <h2 className="font-semibold">{book.title}</h2>
            <p>{book.authors.join(", ")}</p>
          </li>
        ))}
      </ul>

      {query && (
        <nav className="mt-6 flex items-center gap-4" aria-label="Search pages">
          <button
            className={BUTTON_STYLES}
            disabled={offset === 0 || loading}
            onClick={() => changePage(Math.max(0, offset - PAGE_SIZE))}
          >
            Previous
          </button>
          <button
            className={BUTTON_STYLES}
            disabled={!hasMore || loading || Boolean(error)}
            onClick={() => changePage(offset + PAGE_SIZE)}
          >
            Next
          </button>
        </nav>
      )}
    </main>
  );
}