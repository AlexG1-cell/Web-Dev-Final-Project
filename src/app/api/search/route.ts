// GET /api/search
//
// Searches Google Books and returns our own Book shape, with optional filtering and sorting.
// This is the route behind the search bar and the search results page.
//
// Query parameters:
//   q        what to search for                        (required)
//   field    all | title | author | subject | isbn     (default all)
//   limit    how many results, 1 to 40                 (default 20)
//   offset   how many to skip, for paging              (default 0)
//   sort     relevance | newest | rating | date        (default relevance)
//   genre    only keep books in this category
//   author   only keep books by this author
//   minRating  only keep books rated at least this     (0 to 5)
//   from     only keep books published in or after this year
//   to       only keep books published in or before this year

import { z } from "zod";
import { fail, ok } from "@/lib/api";
import { searchBooks } from "@/lib/google-books";
import type { Book } from "@/types/book";

// What a valid request looks like. Anything that fails this becomes a 400 listing the bad fields.
const querySchema = z.object({
  // The search text. Trimmed, and must not be empty once trimmed.
  // The message is set on the string itself as well as the length check, so a
  // completely missing `q` reads the same as a blank one instead of leaking zod's wording.
  q: z
    .string({ error: "Enter something to search for." })
    .trim()
    .min(1, "Enter something to search for."),
  // Which field to search in.
  field: z.enum(["all", "title", "author", "subject", "isbn"]).default("all"),
  // Page size, capped at Google's own limit of 40.
  limit: z.coerce.number().int().min(1).max(40).default(20),
  // How many results to skip.
  offset: z.coerce.number().int().min(0).max(1000).default(0),
  // How to order the results.
  sort: z.enum(["relevance", "newest", "rating", "date"]).default("relevance"),
  // Optional filters.
  genre: z.string().trim().optional(),
  author: z.string().trim().optional(),
  minRating: z.coerce.number().min(0).max(5).optional(),
  from: z.coerce.number().int().min(1400).max(2200).optional(),
  to: z.coerce.number().int().min(1400).max(2200).optional(),
});

export async function GET(request: Request) {
  try {
    // Pull the query string off the URL and turn it into a plain object for zod.
    const params = Object.fromEntries(new URL(request.url).searchParams);

    // Validate. A ZodError thrown here is caught below and reported field by field.
    const input = querySchema.parse(params);

    // Ask Google Books.
    //
    // Note that `relevance` and `newest` are the only orderings Google itself supports,
    // so rating and date sorting happen on our side, on whatever page we were handed.
    // That is a real limitation: sorting by rating sorts this page, not the whole result set.
    const { books, total } = await searchBooks({
      query: input.q,
      field: input.field,
      limit: input.limit,
      offset: input.offset,
      orderBy: input.sort === "newest" ? "newest" : "relevance",
    });

    // Apply our own filters to what came back.
    const filtered = applyFilters(books, input);

    // Apply our own sorting when the caller asked for something Google cannot do.
    const sorted = applySort(filtered, input.sort);

    // Report paging based on what Google claims the total is.
    return ok(
      sorted,
      {
        total,
        offset: input.offset,
        limit: input.limit,
        hasMore: input.offset + input.limit < total,
        sources: ["google-books"],
      },
      // Safe to cache for an hour: the same search returns the same books.
      3600
    );
  } catch (error) {
    // One place turns every failure into the standard error envelope.
    return fail(error);
  }
}

// Narrows the results to the ones matching the caller's filters.
// Filtering here rather than in the query is a compromise: Google's query language cannot
// express "rated above 4", so we filter the page we were given.
function applyFilters(books: Book[], input: z.infer<typeof querySchema>): Book[] {
  return books.filter((book) => {
    // Genre filter: keep the book when any of its categories contains the requested text.
    if (input.genre) {
      const wanted = input.genre.toLowerCase();
      const hit = book.categories.some((category) =>
        category.toLowerCase().includes(wanted)
      );
      if (!hit) return false;
    }

    // Author filter: keep the book when any credited author contains the requested text.
    if (input.author) {
      const wanted = input.author.toLowerCase();
      const hit = book.authors.some((author) => author.toLowerCase().includes(wanted));
      if (!hit) return false;
    }

    // Rating filter. A book with no rating is dropped, because we cannot say it clears the bar.
    if (input.minRating !== undefined) {
      if (book.averageRating === undefined) return false;
      if (book.averageRating < input.minRating) return false;
    }

    // Year range filters. Again, unknown dates are dropped rather than guessed at.
    if (input.from !== undefined || input.to !== undefined) {
      const year = parseYear(book.publishedDate);
      if (year === null) return false;
      if (input.from !== undefined && year < input.from) return false;
      if (input.to !== undefined && year > input.to) return false;
    }

    return true;
  });
}

// Sorts the results for the orderings Google does not handle itself.
function applySort(books: Book[], sort: z.infer<typeof querySchema>["sort"]): Book[] {
  // Copy first, so we are not mutating the array we were handed.
  const sorted = [...books];

  switch (sort) {
    // Highest rated first. Books with no rating go to the end.
    case "rating":
      return sorted.sort((a, b) => (b.averageRating ?? -1) - (a.averageRating ?? -1));
    // Newest first, by publication year. Unknown dates go to the end.
    case "date":
      return sorted.sort((a, b) => (parseYear(b.publishedDate) ?? -1) - (parseYear(a.publishedDate) ?? -1));
    // Google already ordered these, so leave them alone.
    default:
      return sorted;
  }
}

// Pulls a four digit year out of the inconsistent date formats Google returns.
function parseYear(date: string | undefined): number | null {
  if (!date) return null;
  const match = date.match(/\d{4}/);
  return match ? Number(match[0]) : null;
}
