// Reads and writes everything that belongs to a signed-in user: their library,
// their ratings and their recommendation history.
//
// Every function here takes a uid that came from a verified token, never from the
// request body. That is the single rule keeping one user out of another's data.
//
// A note on the shape of the library: each entry stores a copy of the book rather
// than just its id. It means the library page renders without calling Google Books
// once per saved book, which would be slow and would break entirely if a book were
// ever removed from Google's catalogue. The cost is that a saved book's cover or
// description can go stale, which is a fair trade for a reading list.

import { FieldValue } from "firebase-admin/firestore";
import { adminDb, paths } from "@/lib/firebase-admin";
import type { Book, LibraryEntry, ReadingStatus, UserRating } from "@/types/book";

// What we keep about each book in a library entry.
//
// Deliberately not the whole Book: descriptions run to several kilobytes and the
// library page never shows them, so storing them would bloat every read for nothing.
function trimForStorage(book: Book) {
  return {
    id: book.id,
    title: book.title,
    authors: book.authors,
    categories: book.categories,
    coverUrl: book.coverUrl ?? null,
    publishedDate: book.publishedDate ?? null,
    averageRating: book.averageRating ?? null,
    isbn13: book.isbn13 ?? null,
  };
}

// Turns a stored book back into our Book shape.
//
// Firestore has no undefined, so we wrote nulls going in and have to convert them
// back on the way out, otherwise every optional field arrives as null and breaks
// the `field ?? fallback` checks the rest of the code relies on.
function bookFromStorage(stored: Record<string, unknown>): Book {
  return {
    id: String(stored.id ?? ""),
    title: String(stored.title ?? ""),
    authors: Array.isArray(stored.authors) ? (stored.authors as string[]) : [],
    categories: Array.isArray(stored.categories) ? (stored.categories as string[]) : [],
    coverUrl: (stored.coverUrl as string) ?? undefined,
    coverUrlLarge: (stored.coverUrl as string) ?? undefined,
    publishedDate: (stored.publishedDate as string) ?? undefined,
    averageRating: (stored.averageRating as number) ?? undefined,
    isbn13: (stored.isbn13 as string) ?? undefined,
  };
}

// Saves a book to a user's library, or updates it if it is already there.
export async function saveToLibrary(
  uid: string,
  book: Book,
  status: ReadingStatus
): Promise<LibraryEntry> {
  // The book id is the document id, which makes saving the same book twice an
  // update rather than a duplicate. That is why there is no "already saved" check.
  const reference = adminDb().doc(paths.libraryEntry(uid, book.id));

  // Look first, so we can keep the original savedAt when this is an update.
  const existing = await reference.get();
  const now = new Date().toISOString();
  const savedAt = existing.exists ? (existing.data()?.savedAt as string) ?? now : now;

  const entry = {
    bookId: book.id,
    book: trimForStorage(book),
    status,
    savedAt,
    updatedAt: now,
  };

  // Merge rather than overwrite, so a reading progress value set elsewhere survives.
  await reference.set(entry, { merge: true });

  return { ...entry, book: bookFromStorage(entry.book) };
}

// Changes the reading status of a book already in the library.
export async function updateLibraryStatus(
  uid: string,
  bookId: string,
  status: ReadingStatus,
  progress?: number
): Promise<LibraryEntry | null> {
  const reference = adminDb().doc(paths.libraryEntry(uid, bookId));

  // Make sure it is actually there. Firestore's update throws on a missing document,
  // and we would rather return a clean not-found than surface that error.
  const existing = await reference.get();
  if (!existing.exists) return null;

  // Build the patch. Only touch progress when the caller sent one, so changing
  // status does not silently wipe how far through the book they are.
  const patch: Record<string, unknown> = {
    status,
    updatedAt: new Date().toISOString(),
  };
  if (progress !== undefined) patch.progress = progress;

  // Finishing a book implies completing it, so fill progress in rather than
  // leaving a book marked finished at 40%.
  if (status === "finished" && progress === undefined) patch.progress = 100;

  await reference.update(patch);

  const updated = await reference.get();
  return toLibraryEntry(updated.data() as Record<string, unknown>);
}

// Removes a book from a user's library.
// Returns false when it was not there, so the route can answer not-found.
export async function removeFromLibrary(uid: string, bookId: string): Promise<boolean> {
  const reference = adminDb().doc(paths.libraryEntry(uid, bookId));

  const existing = await reference.get();
  if (!existing.exists) return false;

  await reference.delete();
  return true;
}

// Reads a user's whole library, optionally filtered to one shelf.
export async function getLibrary(
  uid: string,
  status?: ReadingStatus
): Promise<LibraryEntry[]> {
  // Start from the collection, newest save first.
  let query = adminDb().collection(paths.library(uid)).orderBy("savedAt", "desc");

  // Narrow to one shelf when asked.
  //
  // Firestore needs a composite index for a filter plus a sort on different fields.
  // It is defined in firestore.indexes.json, and without it this query fails with a
  // link to create it.
  if (status) query = query.where("status", "==", status);

  const snapshot = await query.get();

  return snapshot.docs.map((doc) => toLibraryEntry(doc.data()));
}

// Reads one library entry, or null when the book is not saved.
export async function getLibraryEntry(
  uid: string,
  bookId: string
): Promise<LibraryEntry | null> {
  const doc = await adminDb().doc(paths.libraryEntry(uid, bookId)).get();
  if (!doc.exists) return null;
  return toLibraryEntry(doc.data() as Record<string, unknown>);
}

// Records a user's rating of a book.
export async function saveRating(
  uid: string,
  bookId: string,
  rating: number
): Promise<UserRating> {
  const entry: UserRating = {
    bookId,
    rating,
    ratedAt: new Date().toISOString(),
  };

  // The book id is the document id, so rating the same book twice replaces the
  // old rating rather than adding a second one.
  await adminDb().doc(paths.rating(uid, bookId)).set(entry);

  return entry;
}

// Removes a rating.
export async function removeRating(uid: string, bookId: string): Promise<boolean> {
  const reference = adminDb().doc(paths.rating(uid, bookId));

  const existing = await reference.get();
  if (!existing.exists) return false;

  await reference.delete();
  return true;
}

// Reads every rating a user has given.
export async function getRatings(uid: string): Promise<UserRating[]> {
  const snapshot = await adminDb()
    .collection(paths.ratings(uid))
    .orderBy("ratedAt", "desc")
    .get();

  return snapshot.docs.map((doc) => {
    const data = doc.data();
    return {
      bookId: String(data.bookId ?? doc.id),
      rating: Number(data.rating ?? 0),
      ratedAt: String(data.ratedAt ?? ""),
    };
  });
}

// Records that we showed a user a recommendation, for the dashboard history.
//
// Writes are batched because a single recommendation request produces ten of these,
// and ten separate writes would be ten round trips to Firestore.
export async function recordRecommendations(
  uid: string,
  sourceBookId: string,
  recommendedBookIds: string[]
): Promise<void> {
  // Nothing to record.
  if (recommendedBookIds.length === 0) return;

  const db = adminDb();
  const batch = db.batch();
  const now = new Date().toISOString();

  for (const bookId of recommendedBookIds) {
    // One document per book recommended, keyed so that recommending the same book
    // again updates the timestamp rather than piling up duplicates.
    const reference = db.doc(`${paths.history(uid)}/${sourceBookId}__${bookId}`);
    batch.set(reference, { bookId, sourceBookId, seenAt: now }, { merge: true });
  }

  await batch.commit();
}

// Everything the dashboard needs, in one read.
export interface DashboardData {
  // How many books are on each shelf.
  counts: Record<ReadingStatus, number>;
  // How many books are saved in total.
  totalSaved: number;
  // How many books the user has rated.
  totalRated: number;
  // Their average rating, or null when they have not rated anything.
  averageRating: number | null;
  // How many of each star rating they have given, for a bar chart.
  ratingDistribution: Record<number, number>;
  // The most recently saved books, for a "continue reading" strip.
  recentlySaved: LibraryEntry[];
  // How many recommendations they have been shown.
  recommendationsSeen: number;
}

// Builds the dashboard.
//
// The three reads run together rather than one after another, because they do not
// depend on each other and the dashboard is the slowest page we have.
export async function getDashboard(uid: string): Promise<DashboardData> {
  const db = adminDb();

  const [librarySnapshot, ratingsSnapshot, historySnapshot] = await Promise.all([
    db.collection(paths.library(uid)).orderBy("savedAt", "desc").get(),
    db.collection(paths.ratings(uid)).get(),
    // We only want the number here, so ask Firestore to count rather than sending
    // us every document. This stays cheap no matter how much history builds up.
    db.collection(paths.history(uid)).count().get(),
  ]);

  // Count the shelves.
  const counts: Record<ReadingStatus, number> = {
    "want-to-read": 0,
    "currently-reading": 0,
    finished: 0,
  };

  const entries = librarySnapshot.docs.map((doc) => toLibraryEntry(doc.data()));
  for (const entry of entries) {
    // Guard against an unexpected status, which would otherwise make this NaN.
    if (entry.status in counts) counts[entry.status] += 1;
  }

  // Work out the rating figures in one pass.
  let ratingTotal = 0;
  const ratingDistribution: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };

  for (const doc of ratingsSnapshot.docs) {
    const rating = Number(doc.data().rating ?? 0);
    // Ignore anything outside 1 to 5, which should not exist but would skew the average.
    if (rating < 1 || rating > 5) continue;
    ratingTotal += rating;
    ratingDistribution[Math.round(rating)] += 1;
  }

  const totalRated = ratingsSnapshot.size;

  return {
    counts,
    totalSaved: entries.length,
    totalRated,
    // Round to one decimal place, which is all the UI shows.
    averageRating: totalRated > 0 ? Math.round((ratingTotal / totalRated) * 10) / 10 : null,
    ratingDistribution,
    // The five most recent, since the library page shows the rest.
    recentlySaved: entries.slice(0, 5),
    recommendationsSeen: historySnapshot.data().count,
  };
}

// Deletes everything belonging to a user.
//
// Worth having even though nothing calls it yet: a user who deletes their account
// should not leave their reading history behind, and writing this later means
// writing it under pressure.
export async function deleteAllUserData(uid: string): Promise<void> {
  const db = adminDb();

  // Firestore does not delete a collection in one call, so each has to be walked.
  for (const path of [paths.library(uid), paths.ratings(uid), paths.history(uid)]) {
    const snapshot = await db.collection(path).get();

    // Batches cap at 500 writes, so chunk rather than assuming it all fits.
    for (let index = 0; index < snapshot.docs.length; index += 500) {
      const batch = db.batch();
      for (const doc of snapshot.docs.slice(index, index + 500)) {
        batch.delete(doc.ref);
      }
      await batch.commit();
    }
  }

  // Finally the user document itself.
  await db.doc(paths.user(uid)).delete();
}

// Converts a stored document back into a LibraryEntry.
function toLibraryEntry(data: Record<string, unknown>): LibraryEntry {
  return {
    bookId: String(data.bookId ?? ""),
    book: bookFromStorage((data.book as Record<string, unknown>) ?? {}),
    status: (data.status as ReadingStatus) ?? "want-to-read",
    savedAt: String(data.savedAt ?? ""),
    updatedAt: String(data.updatedAt ?? ""),
    progress: typeof data.progress === "number" ? data.progress : undefined,
  };
}

// Re-exported so routes can use Firestore's server timestamp without importing the
// SDK themselves, which keeps the Admin SDK confined to this file and firebase-admin.
export { FieldValue };
