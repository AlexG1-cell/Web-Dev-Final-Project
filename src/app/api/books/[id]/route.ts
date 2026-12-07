// GET /api/books/[id]
//
// Returns everything we know about one book: the Google Books metadata, its BookRank
// ranking and rating score when it has one, whether it is trending right now, and its
// BookMatch score with the reasons behind it.
//
// This is the route behind the book details page.

import { ApiError, fail, ok } from "@/lib/api";
import { BOOKRANK_ATTRIBUTION, findBySearchIsbn } from "@/lib/bookrank";
import { getBookById } from "@/lib/google-books";
import { getTrending } from "@/lib/open-library";
import { computeTrendScore } from "@/lib/trend-score";
import type { Book, BookSource } from "@/types/book";

export async function GET(
  request: Request,
  // In the App Router params arrives as a promise, so it has to be awaited.
  context: { params: Promise<{ id: string }> }
) {
  try {
    // Read the book id out of the URL.
    const { id } = await context.params;

    // Ids we made up for books Google Books has never heard of cannot be looked up
    // here. Reject them with a clear message rather than a confusing 404 from Google.
    if (id.startsWith("bookrank:") || id.startsWith("openlibrary:")) {
      throw ApiError.badRequest(
        "That book has no Google Books record, so there is no detail page for it."
      );
    }

    // Fetch the book. A missing id comes back as a not-found error.
    const book = await getBookById(id);

    // Look for a ranking and for trending status. Both are optional extras: a failure
    // in either should still leave us with a usable details page, so neither is allowed
    // to throw. Run them together since they hit different services.
    const [ranked, trending] = await Promise.all([
      attachRanking(book).catch((error) => {
        console.error("[books] ranking lookup failed:", error);
        return null;
      }),
      findTrendingPosition(book).catch((error) => {
        console.error("[books] trending lookup failed:", error);
        return null;
      }),
    ]);

    // Merge whatever we found onto the book.
    const merged: Book = {
      ...book,
      ...(ranked ?? {}),
      ...(trending ? { trending } : {}),
    };

    // Score it.
    //
    // We do not pass popular categories here. Working those out means fetching every
    // ranked category, which is a lot of upstream requests to slightly adjust one book's
    // score. The consequence is that the "in a popular genre" factor never fires on this
    // route, so a book's score here can sit a few points below its score on the home page.
    const scored: Book = { ...merged, trendScore: computeTrendScore(merged) };

    // Say which sources actually contributed.
    const sources: BookSource[] = ["google-books"];
    if (ranked) sources.push("bookrank");
    if (trending) sources.push("open-library");

    // Cache for an hour. The metadata is static and the ranking only moves monthly.
    return ok(
      { book: scored, attribution: ranked ? BOOKRANK_ATTRIBUTION : null },
      { sources },
      3600
    );
  } catch (error) {
    return fail(error);
  }
}

// Looks the book up in BookRank by ISBN and returns the extras it knows about.
//
// Worth knowing: BookRank's ISBN index carries only about two editions per work, so this
// misses far more often than it hits. A null result is the normal case, not a problem.
async function attachRanking(book: Book): Promise<Partial<Book> | null> {
  // We match on ISBN, so without one there is nothing to try.
  if (!book.isbn13) return null;

  const detail = await findBySearchIsbn(book.isbn13);
  if (!detail) return null;

  return {
    ranking: detail.ranking,
    popularityPercentile: detail.popularityPercentile,
    awards: detail.awards.length ? detail.awards : undefined,
    series: detail.series,
  };
}

// Checks whether this book is on the current trending list.
//
// This works backwards compared to the trending route: there we start from Open Library
// and look books up in Google, here we start from a Google book and scan the list. The
// list is small and already cached, so scanning it is cheaper than it sounds.
async function findTrendingPosition(book: Book) {
  // Match on ISBN, so without one we cannot say.
  if (!book.isbn13 && !book.isbn10) return null;

  // Fetch a generous slice of the weekly list, since a book at position 40 is still
  // worth a badge.
  const trending = await getTrending("weekly", 50);

  // Look for a work carrying either of our ISBNs.
  const hit = trending.find(
    (entry) =>
      (book.isbn13 && entry.isbns.includes(book.isbn13)) ||
      (book.isbn10 && entry.isbns.includes(book.isbn10))
  );

  return hit?.trending ?? null;
}
