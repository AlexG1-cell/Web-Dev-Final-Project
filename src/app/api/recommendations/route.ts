// GET /api/recommendations
//
// Returns books related to one the user is looking at, each with the reasons it was
// picked. This is the route behind the recommendations panel on the book details page
// and the recommendations page itself.
//
// Query parameters:
//   bookId   a Google Books volume id, required
//   limit    how many recommendations, 1 to 20   (default 10)
//
// Personalised recommendations, built from a signed-in user's library and ratings,
// are a separate route and need Firebase, which is not wired up yet.

import { z } from "zod";
import { ApiError, fail, ok } from "@/lib/api";
import { BOOKRANK_ATTRIBUTION } from "@/lib/bookrank";
import { getBookById } from "@/lib/google-books";
import { recommendFor } from "@/lib/recommend";
import type { BookSource, Recommendation } from "@/types/book";

// What a valid request looks like.
const querySchema = z.object({
  // The book to find recommendations for.
  bookId: z
    .string({ error: "A book id is required." })
    .trim()
    .min(1, "A book id is required."),
  // How many to return. Each one costs upstream requests, so the ceiling is low.
  limit: z.coerce.number().int().min(1).max(20).default(10),
});

// The response body.
interface RecommendationsResponse {
  // The recommendations, strongest match first.
  recommendations: Recommendation[];
  // Attribution, present only when BookRank actually contributed. Required by their
  // licence wherever their data is shown.
  attribution: typeof BOOKRANK_ATTRIBUTION | null;
}

export async function GET(request: Request) {
  try {
    // Validate the query string.
    const params = Object.fromEntries(new URL(request.url).searchParams);
    const input = querySchema.parse(params);

    // Ids we made up for books Google Books does not have cannot seed a lookup.
    if (input.bookId.startsWith("bookrank:") || input.bookId.startsWith("openlibrary:")) {
      throw ApiError.badRequest(
        "That book has no Google Books record, so we cannot build recommendations from it."
      );
    }

    // Fetch the seed book. A bad id comes back as a not-found error, which is the
    // right answer: we cannot recommend against a book that does not exist.
    const seed = await getBookById(input.bookId);

    // Build the recommendations.
    const { recommendations, usedBookRank } = await recommendFor(seed, input.limit);

    // Say which sources contributed, which is useful when debugging a thin result.
    const sources: BookSource[] = ["google-books"];
    if (usedBookRank) sources.push("bookrank");

    const body: RecommendationsResponse = {
      recommendations,
      attribution: usedBookRank ? BOOKRANK_ATTRIBUTION : null,
    };

    // Cache for an hour. The inputs barely change, and this is the most expensive
    // route we have: one seed lookup plus a lookup per candidate returned.
    return ok(body, { sources, total: recommendations.length }, 3600);
  } catch (error) {
    return fail(error);
  }
}
