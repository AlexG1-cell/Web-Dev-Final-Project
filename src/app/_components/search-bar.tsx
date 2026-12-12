"use client";

import { useState } from "react";

// A GET form: submitting it loads /search?q=..., so it needs no router.
export default function SearchBar() {
  const [query, setQuery] = useState("");

  return (
    <form
      action="/search"
      method="get"
      className="flex w-full items-center gap-3 rounded-full border border-border-strong bg-surface py-1.5 pr-1.5 pl-5 shadow-md"
    >
      <svg width="20" height="20" viewBox="0 0 16 16" fill="none" className="shrink-0 text-ink-muted" aria-hidden="true">
        <path
          d="M12 7.33333C12 9.91066 9.91066 12 7.33333 12C4.756 12 2.66667 9.91066 2.66667 7.33333C2.66667 4.756 4.756 2.66667 7.33333 2.66667C9.91066 2.66667 12 4.756 12 7.33333Z"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path d="M13.3333 13.3333L11 11" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <input
        type="search"
        name="q"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        required
        placeholder="Search by title, author, subject or ISBN"
        aria-label="Search books"
        className="min-w-0 flex-1 bg-transparent text-base placeholder:text-ink-muted focus:outline-none"
      />
      <button
        type="submit"
        className="rounded-full bg-primary px-6 py-3 text-sm font-medium text-white hover:bg-primary-hover"
      >
        Search
      </button>
    </form>
  );
}
