// GET /api/trending
//
// Returns the books to show on the home page. There are two different things here,
// and the UI should present them differently because they mean different things:
//
//   "trending"  what people are reading right now, from Open Library. Live, weekly.
//   "ranked"    the best rated books per category, from BookRank. A monthly snapshot.
//
// The old version of this route returned New York Times bestseller lists. That API
// became unavailable to us, so this is the replacement. The important difference is
// that neither source measures sales, so nothing here should be labelled a bestseller.
//
// Query parameters:
//   view       trending | ranked | both                  (default both)
//   category   one of the featured categories, for the ranked view
//   period     daily | weekly, for the trending view     (default weekly)
//   limit      how many books per list                   (default 10, max 20)

import { z } from "zod";
import { fail, ok } from "@/lib/api";
import {
  BOOKRANK_ATTRIBUTION,
  FEATURED_CATEGORIES,
  getRanking,
  getRankings,
} from "@/lib/bookrank";
import { enrichRankedBooks, enrichTrendingBooks } from "@/lib/match";
import { getTrending } from "@/lib/open-library";
import { buildPopularCategories, computeTrendScore } from "@/lib/trend-score";
import type { Book, BookSource } from "@/types/book";

// The valid category names, taken from the definition so adding one is a one line change.
const CATEGORY_NAMES = FEATURED_CATEGORIES.map((entry) => entry.category);

// What a valid request looks like.
const querySchema = z.object({
  // Which of the two lists to return.
  view: z.enum(["trending", "ranked", "both"]).default("both"),
  // Which category to rank. Omit for all the featured ones.
  category: z.enum(CATEGORY_NAMES as [string, ...string[]]).optional(),
  // Which trending window to use.
  period: z.enum(["daily", "weekly"]).default("weekly"),
  // How many books per list.
  limit: z.coerce.number().int().min(1).max(20).default(10),
});

// One category of ranked books, as the response returns it.
interface RankedCategory {
  category: string;
  display: string;
  books: Book[];
}

// The whole response body.
interface TrendingResponse {
  // What is being read right now. Empty when the caller asked for the ranked view only.
  trending: Book[];
  // The best rated books per category. Empty when the caller asked for trending only.
  ranked: RankedCategory[];
  // Where this data came from, which the UI is required to display for BookRank.
  attribution: {
    bookrank: typeof BOOKRANK_ATTRIBUTION;
    openLibrary: { text: string; url: string };
  };
}

export async function GET(request: Request) {
  try {
    // Validate the query string.
    const params = Object.fromEntries(new URL(request.url).searchParams);
    const input = querySchema.parse(params);

    // Work out which halves we need.
    const wantTrending = input.view === "trending" || input.view === "both";
    const wantRanked = input.view === "ranked" || input.view === "both";

    // Fetch the raw lists. The two sources are independent, so run them together.
    const [trendingRaw, rankedRaw] = await Promise.all([
      wantTrending ? getTrending(input.period, input.limit) : Promise.resolve([]),
      wantRanked
        ? input.category
          ? getRanking(input.category, input.limit).then((books) => [
              {
                category: input.category as string,
                display:
                  FEATURED_CATEGORIES.find((entry) => entry.category === input.category)
                    ?.display ?? (input.category as string),
                books,
              },
            ])
          : getRankings(FEATURED_CATEGORIES, input.limit)
        : Promise.resolve([]),
    ]);

    // Fill both out with Google Books metadata.
    const trending = await enrichTrendingBooks(trendingRaw);

    const ranked: RankedCategory[] = [];
    for (const list of rankedRaw) {
      ranked.push({
        category: list.category,
        display: list.display,
        books: await enrichRankedBooks(list.books),
      });
    }

    // Work out which genres are common across everything we fetched. This feeds the
    // "in a genre that is popular now" factor, so it has to be computed from the whole
    // set before any individual book is scored.
    const everyBook = [...trending, ...ranked.flatMap((list) => list.books)];
    const popularCategories = buildPopularCategories(everyBook);

    // Score everything.
    //
    // Note what is deliberately not happening here: the ranked lists keep BookRank's own
    // order rather than being re-sorted by our score. BookRank already ranked them, and
    // re-ordering a ranking labelled "3rd in Fantasy" would show the user a list whose
    // numbers jump around. The trending list keeps Open Library's order for the same reason.
    const score = (book: Book): Book => ({
      ...book,
      trendScore: computeTrendScore(book, { popularCategories }),
    });

    const body: TrendingResponse = {
      trending: trending.map(score),
      ranked: ranked.map((list) => ({ ...list, books: list.books.map(score) })),
      attribution: {
        bookrank: BOOKRANK_ATTRIBUTION,
        openLibrary: {
          text: "Trending data from Open Library",
          url: "https://openlibrary.org",
        },
      },
    };

    // Work out which sources actually contributed, for the meta block.
    const sources: BookSource[] = ["google-books"];
    if (wantRanked) sources.push("bookrank");
    if (wantTrending) sources.push("open-library");

    // Cache for three hours. The trending list is the faster moving half and it only
    // shifts daily, while this response costs a lot of upstream requests to build.
    return ok(body, { sources }, 10800);
  } catch (error) {
    return fail(error);
  }
}
