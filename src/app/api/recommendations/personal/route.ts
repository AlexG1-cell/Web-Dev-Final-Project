// GET /api/recommendations/personal
//
// Recommendations built from the signed-in user's own library and ratings, rather
// than from one book they happen to be looking at.
//
// How the seeds are chosen, best signal first:
//   1. books they rated 4 or 5 stars      they told us directly that they liked these
//   2. books they finished                they read the whole thing
//   3. books they are currently reading   they are interested right now
//
// Everything already on a shelf is filtered out of the results.
//
// Query parameters:
//   limit   how many recommendations, 1 to 20   (default 10)
//
// Requires: Authorization: Bearer <firebase id token>

import { z } from "zod";
import { fail, ok } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { BOOKRANK_ATTRIBUTION } from "@/lib/bookrank";
import { recommendFromLibrary } from "@/lib/recommend";
import { getLibrary, getRatings, recordRecommendations } from "@/lib/user-data";
import type { Book } from "@/types/book";

// How many of the user's books we build recommendations from.
//
// Each seed costs a full round of upstream lookups, so this is the main thing
// controlling how slow this route is. Three gives a reasonable mix without the
// request taking long enough to feel broken.
const MAX_SEEDS = 3;

const querySchema = z.object({
  limit: z.coerce.number().int().min(1).max(20).default(10),
});

export async function GET(request: Request) {
  try {
    // Work out who is asking.
    const user = await requireUser(request);

    const params = Object.fromEntries(new URL(request.url).searchParams);
    const input = querySchema.parse(params);

    // Read their library and ratings together, since neither needs the other.
    const [library, ratings] = await Promise.all([
      getLibrary(user.uid),
      getRatings(user.uid),
    ]);

    // Nothing saved yet, so there is nothing to build from. Say so plainly rather
    // than returning an empty list, so the UI can show a "save a few books first"
    // message instead of an empty panel that looks broken.
    if (library.length === 0) {
      return ok(
        {
          recommendations: [],
          seededFrom: [],
          reason: "Save or rate a few books and we can suggest what to read next.",
          attribution: null,
        },
        { total: 0 }
      );
    }

    // Pick the seeds.
    const seeds = chooseSeeds(library, ratings);

    // Everything already on a shelf, so we do not recommend it back to them.
    const alreadySaved = new Set(library.map((entry) => entry.bookId));

    // Build the recommendations.
    const recommendations = await recommendFromLibrary(seeds, alreadySaved, input.limit);

    // Record what we showed them, for the dashboard history.
    //
    // Deliberately not awaited in a way that can fail the request: the user asked
    // for recommendations, and a history write failing is no reason to show them
    // nothing. We log it and move on.
    if (recommendations.length > 0) {
      await recordRecommendations(
        user.uid,
        seeds[0]?.id ?? "library",
        recommendations.map((entry) => entry.book.id)
      ).catch((error) => {
        console.error("[recommendations] could not record history:", error);
      });
    }

    // Tell the UI which books these came from, so it can say "because you read X".
    const seededFrom = seeds.map((seed) => ({ id: seed.id, title: seed.title }));

    // Attribution is required whenever BookRank data is shown, and it almost always
    // contributes here, so include it whenever there is anything to show.
    return ok(
      {
        recommendations,
        seededFrom,
        reason: null,
        attribution: recommendations.length > 0 ? BOOKRANK_ATTRIBUTION : null,
      },
      { total: recommendations.length }
    );
  } catch (error) {
    return fail(error);
  }
}

// Chooses which of the user's books to build recommendations from.
function chooseSeeds(
  library: Awaited<ReturnType<typeof getLibrary>>,
  ratings: Awaited<ReturnType<typeof getRatings>>
): Book[] {
  // Index the library by book id so we can look entries up from a rating.
  const byId = new Map(library.map((entry) => [entry.bookId, entry]));

  // Collect candidates in priority order, without duplicates.
  const seeds: Book[] = [];
  const used = new Set<string>();

  // Adds a book if we have not already taken it and there is room.
  const take = (bookId: string) => {
    if (seeds.length >= MAX_SEEDS || used.has(bookId)) return;
    const entry = byId.get(bookId);
    if (!entry) return;
    used.add(bookId);
    seeds.push(entry.book);
  };

  // 1. Highly rated books, best rated first, then most recently rated.
  const liked = ratings
    .filter((rating) => rating.rating >= 4)
    .sort((a, b) => b.rating - a.rating || b.ratedAt.localeCompare(a.ratedAt));
  for (const rating of liked) take(rating.bookId);

  // 2. Finished books, most recently updated first.
  const finished = library
    .filter((entry) => entry.status === "finished")
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  for (const entry of finished) take(entry.bookId);

  // 3. Books they are reading right now.
  const reading = library
    .filter((entry) => entry.status === "currently-reading")
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  for (const entry of reading) take(entry.bookId);

  // 4. Anything saved at all, as a last resort. A user whose entire library is
  // "want to read" still deserves recommendations, even though wanting to read
  // something is a weaker signal than having read it.
  const anything = [...library].sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  for (const entry of anything) take(entry.bookId);

  return seeds;
}
