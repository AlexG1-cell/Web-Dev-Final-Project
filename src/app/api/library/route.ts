// /api/library
//
// A signed-in user's saved books. Every method here needs a valid token, and the
// user id always comes from that token, never from the request, so one user can
// never read or change another's library.
//
//   GET     list the library, optionally filtered by shelf
//   POST    save a book
//   PATCH   change a book's reading status or progress
//   DELETE  remove a book
//
// Every request must carry: Authorization: Bearer <firebase id token>

import { z } from "zod";
import { ApiError, fail, ok } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { getBookById } from "@/lib/google-books";
import {
  getLibrary,
  removeFromLibrary,
  saveToLibrary,
  updateLibraryStatus,
} from "@/lib/user-data";
import { READING_STATUSES, type ReadingStatus } from "@/types/book";

// The reading statuses, in the shape zod wants for an enum.
const statusValues = READING_STATUSES as [ReadingStatus, ...ReadingStatus[]];

// Listing the library.
const listSchema = z.object({
  // Limit to one shelf. Omit for everything.
  status: z.enum(statusValues).optional(),
});

// Saving a book.
const saveSchema = z.object({
  // The Google Books volume id to save.
  bookId: z.string({ error: "A book id is required." }).trim().min(1),
  // Which shelf to put it on.
  status: z.enum(statusValues).default("want-to-read"),
});

// Updating a saved book.
const updateSchema = z.object({
  // Which saved book to change.
  bookId: z.string({ error: "A book id is required." }).trim().min(1),
  // The new shelf.
  status: z.enum(statusValues),
  // How far through, as a percentage. Optional.
  progress: z.coerce.number().int().min(0).max(100).optional(),
});

// Removing a book.
const removeSchema = z.object({
  bookId: z.string({ error: "A book id is required." }).trim().min(1),
});

// GET /api/library
export async function GET(request: Request) {
  try {
    // Work out who is asking. Throws when they are not signed in.
    const user = await requireUser(request);

    // Validate the query string.
    const params = Object.fromEntries(new URL(request.url).searchParams);
    const input = listSchema.parse(params);

    // Read their library.
    const entries = await getLibrary(user.uid, input.status);

    // Never cache this. It is personal and it changes as soon as they save a book,
    // and a shared cache could serve one user's library to another.
    return ok(entries, { total: entries.length });
  } catch (error) {
    return fail(error);
  }
}

// POST /api/library
export async function POST(request: Request) {
  try {
    const user = await requireUser(request);

    // Read and validate the body.
    const input = saveSchema.parse(await readJson(request));

    // Ids we invented for books Google does not have cannot be saved, because we
    // would have nothing to show on the library page later.
    if (input.bookId.startsWith("bookrank:") || input.bookId.startsWith("openlibrary:")) {
      throw ApiError.badRequest("That book cannot be saved yet.");
    }

    // Fetch the book so we can store a copy of its details alongside the entry.
    // This is what lets the library page render without calling Google Books once
    // per saved book. A bad id throws not-found here, which is the right answer.
    const book = await getBookById(input.bookId);

    // Save it.
    const entry = await saveToLibrary(user.uid, book, input.status);

    return ok(entry);
  } catch (error) {
    return fail(error);
  }
}

// PATCH /api/library
export async function PATCH(request: Request) {
  try {
    const user = await requireUser(request);
    const input = updateSchema.parse(await readJson(request));

    // Update it. Null back means the book was not in their library.
    const entry = await updateLibraryStatus(
      user.uid,
      input.bookId,
      input.status,
      input.progress
    );

    if (!entry) {
      throw ApiError.notFound("That book is not in your library.");
    }

    return ok(entry);
  } catch (error) {
    return fail(error);
  }
}

// DELETE /api/library
export async function DELETE(request: Request) {
  try {
    const user = await requireUser(request);

    // Accept the book id from either the query string or the body, since callers
    // differ on whether they send a body with DELETE.
    const fromQuery = new URL(request.url).searchParams.get("bookId");
    const input = removeSchema.parse(
      fromQuery ? { bookId: fromQuery } : await readJson(request)
    );

    const removed = await removeFromLibrary(user.uid, input.bookId);
    if (!removed) {
      throw ApiError.notFound("That book is not in your library.");
    }

    return ok({ bookId: input.bookId, removed: true });
  } catch (error) {
    return fail(error);
  }
}

// Reads a JSON body, turning a malformed one into a clear error.
//
// Without this a request with no body or broken JSON throws a raw SyntaxError,
// which would be reported to the caller as an internal server error rather than
// as the bad request it actually is.
async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw ApiError.badRequest("Send a JSON body with this request.");
  }
}
