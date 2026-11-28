// GET /api/books/[id]
//
// Returns everything we know about one book: the Google Books metadata, its bestseller
// position when it has one, and its trend score with the reasons behind it.
// This is the route behind the book details page.

import { fail, ok, ApiError } from "@/lib/api";
import { getBookById } from "@/lib/google-books";
import { hasNytApiKey } from "@/lib/env";
import { FEATURED_LISTS, getBestsellerLists } from "@/lib/nyt-books";
import { computeTrendScore } from "@/lib/trend-score";
import type { Book } from "@/types/book";

export async function GET(
  request: Request,
  // In the App Router params arrives as a promise, so it has to be awaited.
  context: { params: Promise<{ id: string }> }
) {
  try {
    // Read the book id out of the URL.
    const { id } = await context.params;

    // Ids we made up for NYT-only books cannot be looked up in Google Books,
    // so reject them with a clear message rather than a confusing 404 from Google.
    if (id.startsWith("nyt:")) {
      throw ApiError.badRequest(
        "That book has no Google Books record, so there is no detail page for it."
      );
    }

    // Fetch the book. A missing id comes back as a not-found error.
    const book = await getBookById(id);

    // See whether this book is currently on a bestseller list, which the Google
    // record knows nothing about. Skipped entirely when there is no NYT key configured,
    // so the details page still works during early development.
    const withBestseller = hasNytApiKey() ? await attachBestseller(book) : book;

    // Score it. We do not pass popular categories here: that would mean fetching every
    // bestseller list to score a single book, which is not worth the rate limit.
    const scored: Book = {
      ...withBestseller,
      trendScore: computeTrendScore(withBestseller),
    };

    // Cache for an hour. The metadata is static; only the bestseller part moves, weekly.
    return ok(scored, { sources: hasNytApiKey() ? ["google-books", "nyt"] : ["google-books"] }, 3600);
  } catch (error) {
    return fail(error);
  }
}

// Checks the featured bestseller lists for this book and attaches its position if it is on one.
//
// This works backwards compared to the trending route: there we start from the NYT and look
// books up in Google, here we start from a Google book and search the lists. The lists are
// small and already cached, so scanning them is cheaper than it sounds.
async function attachBestseller(book: Book): Promise<Book> {
  // We match on ISBN, so without one there is nothing to match against.
  if (!book.isbn13 && !book.isbn10) return book;

  // Fetch the featured lists. These are cached for six hours, so this is usually free.
  const lists = await getBestsellerLists(FEATURED_LISTS.map((list) => list.name));

  // Walk the lists looking for a matching ISBN.
  for (const list of lists) {
    const hit = list.books.find(
      (entry) =>
        (book.isbn13 && entry.isbn13 === book.isbn13) ||
        (book.isbn10 && entry.isbn10 === book.isbn10)
    );
    // Found it, so attach the bestseller details and stop looking.
    if (hit) {
      return { ...book, bestseller: hit.bestseller };
    }
  }

  // Not on any featured list, which is true of almost every book.
  return book;
}
