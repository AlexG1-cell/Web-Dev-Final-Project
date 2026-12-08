// /api/ratings
//
// A signed-in user's own ratings of books.
//
//   GET     list every rating they have given
//   POST    rate a book, or change an existing rating
//   DELETE  remove a rating
//
// These are personal ratings, separate from the public averages that come from
// Google Books and BookRank. A user rating a book 2 stars does not change what
// anyone else sees.
//
// Every request must carry: Authorization: Bearer <firebase id token>

import { z } from "zod";
import { ApiError, fail, ok } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { getRatings, removeRating, saveRating } from "@/lib/user-data";

// Submitting a rating.
const rateSchema = z.object({
  // Which book is being rated.
  bookId: z.string({ error: "A book id is required." }).trim().min(1),
  // The rating, 1 to 5 whole stars. Half stars are not supported: the UI is a
  // five star control, and allowing 3.5 here would let the API and the UI disagree.
  rating: z.coerce
    .number({ error: "A rating is required." })
    .int("Ratings are whole stars, 1 to 5.")
    .min(1, "The lowest rating is 1.")
    .max(5, "The highest rating is 5."),
});

// Removing a rating.
const removeSchema = z.object({
  bookId: z.string({ error: "A book id is required." }).trim().min(1),
});

// GET /api/ratings
export async function GET(request: Request) {
  try {
    const user = await requireUser(request);

    const ratings = await getRatings(user.uid);

    // Personal data, so never cached.
    return ok(ratings, { total: ratings.length });
  } catch (error) {
    return fail(error);
  }
}

// POST /api/ratings
export async function POST(request: Request) {
  try {
    const user = await requireUser(request);
    const input = rateSchema.parse(await readJson(request));

    // Save it. Rating the same book twice replaces the old rating, since the book
    // id is the document id, so there is no separate update route.
    const rating = await saveRating(user.uid, input.bookId, input.rating);

    return ok(rating);
  } catch (error) {
    return fail(error);
  }
}

// DELETE /api/ratings
export async function DELETE(request: Request) {
  try {
    const user = await requireUser(request);

    // Accept the book id from the query string or the body.
    const fromQuery = new URL(request.url).searchParams.get("bookId");
    const input = removeSchema.parse(
      fromQuery ? { bookId: fromQuery } : await readJson(request)
    );

    const removed = await removeRating(user.uid, input.bookId);
    if (!removed) {
      throw ApiError.notFound("You have not rated that book.");
    }

    return ok({ bookId: input.bookId, removed: true });
  } catch (error) {
    return fail(error);
  }
}

// Reads a JSON body, turning a malformed one into a clear error.
async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw ApiError.badRequest("Send a JSON body with this request.");
  }
}
