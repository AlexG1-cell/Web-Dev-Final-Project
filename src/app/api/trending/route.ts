// GET /api/trending
//
// Returns the books currently trending, grouped by bestseller category.
// This is the route behind the home page.
//
// Query parameters:
//   category   one of the featured list names, to fetch a single category
//   limit      how many books per category               (default 10, max 15)
//
// With no category it returns every featured list, which is what the home page wants.

import { z } from "zod";
import { fail, ok } from "@/lib/api";
import { enrichBestsellers } from "@/lib/match";
import { FEATURED_LISTS, getBestsellerList, getBestsellerLists } from "@/lib/nyt-books";
import { buildPopularCategories, computeTrendScore } from "@/lib/trend-score";
import type { Book } from "@/types/book";

// The valid featured list names, pulled straight from the list definition
// so adding a category in one place is enough.
const LIST_NAMES = FEATURED_LISTS.map((list) => list.name);

// What a valid request looks like.
const querySchema = z.object({
  // Which category to fetch. Omit for all of them.
  category: z.enum(LIST_NAMES as [string, ...string[]]).optional(),
  // How many books per category. NYT lists run to 15, so that is the ceiling.
  limit: z.coerce.number().int().min(1).max(15).default(10),
});

// One category of trending books, as the response returns it.
interface TrendingCategory {
  // The machine readable list name, for linking to the category.
  listName: string;
  // The name to show the user.
  display: string;
  // The books, already scored and ordered.
  books: Book[];
}

export async function GET(request: Request) {
  try {
    // Validate the query string.
    const params = Object.fromEntries(new URL(request.url).searchParams);
    const input = querySchema.parse(params);

    // Fetch the raw bestseller entries, either one list or all the featured ones.
    const rawLists = input.category
      ? [
          {
            listName: input.category,
            display:
              FEATURED_LISTS.find((list) => list.name === input.category)?.display ??
              input.category,
            books: await getBestsellerList(input.category),
          },
        ]
      : await getBestsellerLists(LIST_NAMES);

    // Pair each bestseller with its Google Books record, so we have covers and genres.
    // Trim to the requested limit first, so we are not making Google calls for books
    // we are about to throw away.
    const enriched: TrendingCategory[] = [];
    for (const list of rawLists) {
      const books = await enrichBestsellers(list.books.slice(0, input.limit));
      enriched.push({ listName: list.listName, display: list.display, books });
    }

    // Work out which genres are common across everything trending right now.
    // This feeds the "in a genre that is popular now" factor, so it has to be computed
    // from the whole set before we score any individual book.
    const everyBook = enriched.flatMap((list) => list.books);
    const popularCategories = buildPopularCategories(everyBook);

    // Score every book, then order each category by score rather than by raw NYT rank.
    // The scores are what the home page is actually sorting on, so a book that is number 4
    // but surging can sit above a number 2 that has been there for a year.
    const scored = enriched.map((list) => ({
      ...list,
      books: list.books
        .map((book) => ({ ...book, trendScore: computeTrendScore(book, { popularCategories }) }))
        .sort((a, b) => (b.trendScore?.value ?? 0) - (a.trendScore?.value ?? 0)),
    }));

    // Cache for six hours. The NYT lists only change weekly, and this response costs
    // one NYT call plus a Google call per book, so it is the most expensive thing we serve.
    return ok(scored, { sources: ["nyt", "google-books"] }, 21600);
  } catch (error) {
    return fail(error);
  }
}
