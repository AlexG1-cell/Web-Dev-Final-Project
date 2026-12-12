"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { searchBooks } from "@/lib/client-api";
import type { Book } from "@/types/book";

const PAGE_SIZE = 20;
const BUTTON_STYLES =
  "rounded border px-3 py-2 transition-opacity disabled:cursor-not-allowed disabled:opacity-40";

// One finished search, tagged with the search it belongs to.
//
// The tag is what lets us tell a current result from a stale one. Without it we
// would have to clear the old books by hand every time the search changed, and
// clearing state inside an effect is what React now warns about.
type SearchResult = {
  // Which query and page these books are for. Empty means nothing searched yet.
  key: string;
  books: Book[];
  hasMore: boolean;
  error: string | null;
};

const NO_RESULT: SearchResult = { key: "", books: [], hasMore: false, error: null };

export default function SearchClient() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const query = searchParams.get("q") ?? "";
  const offset = Number(searchParams.get("offset") ?? "0");

  // What the user has typed. Starts from the URL so a shared link fills the box.
  const [input, setInput] = useState(query);

  // The query the box was last synced to, so we can tell when the URL changed
  // underneath us (back button, a shared link) rather than from typing.
  const [syncedQuery, setSyncedQuery] = useState(query);

  // The most recent finished search.
  const [result, setResult] = useState<SearchResult>(NO_RESULT);

  // The search the UI should be showing right now. Empty when the box is empty.
  const key = query === "" ? "" : `${query}:${offset}`;

  // Put the typed text back in step with the URL when the URL changes on its own.
  // Done during render, which React prefers over an effect: it happens before
  // anything is painted, so the box never flashes the old text.
  if (query !== syncedQuery) {
    setSyncedQuery(query);
    setInput(query);
  }

  // Everything below is worked out from the URL and the stored result, so there
  // is nothing to reset when the search changes. A result whose tag does not
  // match the current search is stale and simply not shown.
  const matches = result.key === key && key !== "";
  const books = matches ? result.books : [];
  const hasMore = matches ? result.hasMore : false;
  const error = matches ? result.error : null;

  // We are loading whenever something is searched but its result has not arrived.
  const loading = key !== "" && !matches;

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
    // Nothing in the box, so there is nothing to ask for.
    if (key === "") return;

    // Guards against an older, slower request overwriting a newer one.
    let active = true;

    searchBooks({ q: query, limit: PAGE_SIZE, offset })
      .then((response) => {
        if (!active) return;

        if (!response.ok) {
          setResult({ key, books: [], hasMore: false, error: response.error.message });
          return;
        }

        setResult({
          key,
          books: response.data,
          hasMore: response.meta?.hasMore ?? false,
          error: null,
        });
      })
      .catch((cause: unknown) => {
        if (!active) return;
        setResult({
          key,
          books: [],
          hasMore: false,
          error: cause instanceof Error ? cause.message : "Search failed.",
        });
      });

    return () => {
      active = false;
    };
  }, [key, query, offset]);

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
            <h2 className="font-semibold">
              {/* Books known only to BookRank or Open Library have no detail page. */}
              {/^(bookrank|openlibrary):/.test(book.id) ? (
                book.title
              ) : (
                <Link href={`/books/${encodeURIComponent(book.id)}`} className="hover:underline">
                  {book.title}
                </Link>
              )}
            </h2>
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
