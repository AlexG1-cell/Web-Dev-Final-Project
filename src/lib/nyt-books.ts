// Talks to the New York Times Books API, which is where all our bestseller and trend data comes from.
// This is the only file that knows what an NYT response looks like.
//
// Two things to know about this API:
//  1. The lists only change once a week, so caching for hours costs us nothing.
//  2. The rate limit is strict: roughly 5 requests a minute and 500 a day, shared
//     across everyone using the key. That is why every call here is cached hard.

import { MissingEnvError, nytApiKey } from "@/lib/env";
import { fetchJson } from "@/lib/http";
import type { BestsellerInfo } from "@/types/book";

// Where the Books API lives.
const BASE_URL = "https://api.nytimes.com/svc/books/v3";

// How long we reuse a bestseller list, in seconds. Six hours, because the lists update weekly.
const LIST_CACHE_SECONDS = 21600;

// How long we reuse the names of the available lists. A week, since new lists appear rarely.
const LIST_NAMES_CACHE_SECONDS = 604800;

// The lists we show as categories on the home page.
// The NYT publishes dozens; these are the four the project proposal named, plus their display names.
export const FEATURED_LISTS = [
  { name: "hardcover-fiction", display: "Fiction" },
  { name: "hardcover-nonfiction", display: "Nonfiction" },
  { name: "young-adult-hardcover", display: "Young Adult" },
  { name: "business-books", display: "Business" },
] as const;

// The category names our own routes accept, derived from the list above.
export type FeaturedListName = (typeof FEATURED_LISTS)[number]["name"];

// One book as the NYT describes it.
interface NytBook {
  rank?: number;
  rank_last_week?: number;
  weeks_on_list?: number;
  primary_isbn13?: string;
  primary_isbn10?: string;
  title?: string;
  author?: string;
  description?: string;
  publisher?: string;
  book_image?: string;
  amazon_product_url?: string;
}

// The envelope a single list request returns.
interface NytListResponse {
  status?: string;
  results?: {
    list_name?: string;
    list_name_encoded?: string;
    display_name?: string;
    published_date?: string;
    books?: NytBook[];
  };
}

// The envelope the list-of-lists request returns.
interface NytListNamesResponse {
  results?: {
    list_name?: string;
    list_name_encoded?: string;
    display_name?: string;
    updated?: string;
  }[];
}

// A book on a bestseller list, as this module hands it over.
// It carries the NYT's own fields plus the bestseller details, but no cover or description
// worth showing, which is why the matching step pairs it with a Google Books record.
export interface NytBestseller {
  // The title as the NYT spells it.
  title: string;
  // The author as one string, which can read "Author One and Author Two".
  author: string;
  // The NYT's one line summary. Short, but better than nothing when Google has no description.
  description?: string;
  // The 13 digit ISBN, which is our main handle for finding the book in Google Books.
  isbn13?: string;
  // The 10 digit ISBN, kept as a fallback.
  isbn10?: string;
  // The NYT's own cover image, used when Google Books has none.
  coverUrl?: string;
  // Everything about this book's position on the list.
  bestseller: BestsellerInfo;
}

// Fetches one bestseller list, newest published edition.
export async function getBestsellerList(listName: string): Promise<NytBestseller[]> {
  // Build the URL. "current" means the most recently published edition of the list.
  const params = new URLSearchParams({ "api-key": nytApiKey() });
  const url = `${BASE_URL}/lists/current/${encodeURIComponent(listName)}.json?${params.toString()}`;

  // Make the call, cached hard because of the rate limit.
  const response = await fetchJson<NytListResponse>(url, {
    label: "nyt-books",
    revalidateSeconds: LIST_CACHE_SECONDS,
  });

  // Pull out the results block.
  const results = response.results;
  if (!results?.books) return [];

  // The display name and published date are the same for every book on the list.
  const listDisplay = results.display_name ?? listName;
  const listEncoded = results.list_name_encoded ?? listName;
  const publishedDate = results.published_date ?? "";

  // Convert each entry, dropping any without a title.
  return results.books
    .map((entry) => toBestseller(entry, listEncoded, listDisplay, publishedDate))
    .filter((entry): entry is NytBestseller => entry !== null);
}

// Fetches several lists at once, for the home page.
// We run them in parallel but accept partial failure, because one list failing
// should not blank out the whole home page.
export async function getBestsellerLists(
  listNames: string[]
): Promise<{ listName: string; display: string; books: NytBestseller[] }[]> {
  // Fire all the requests together and wait for every outcome, success or failure.
  const settled = await Promise.allSettled(
    listNames.map(async (name) => ({ name, books: await getBestsellerList(name) }))
  );

  // Keep the lists that worked; log and skip the ones that did not.
  const lists: { listName: string; display: string; books: NytBestseller[] }[] = [];
  for (let index = 0; index < settled.length; index += 1) {
    const outcome = settled[index];
    if (outcome.status === "fulfilled") {
      // Look up the friendly name from our featured list, falling back to the raw name.
      const featured = FEATURED_LISTS.find((item) => item.name === outcome.value.name);
      lists.push({
        listName: outcome.value.name,
        display: featured?.display ?? outcome.value.name,
        books: outcome.value.books,
      });
    } else if (outcome.reason instanceof MissingEnvError) {
      // A missing API key is not a per-list problem, it affects every list. Swallowing it
      // here would hand the caller an empty array and a 200, which looks like "nothing is
      // trending" rather than "the server is not configured", so let it through.
      throw outcome.reason;
    } else {
      console.error(`[nyt-books] list "${listNames[index]}" failed:`, outcome.reason);
    }
  }

  // Every single list failed, which means the problem is the API or the network rather
  // than one bad list. Returning an empty array here would show the user an empty home
  // page with no explanation, so surface the first failure instead.
  if (lists.length === 0 && listNames.length > 0) {
    const firstFailure = settled.find((outcome) => outcome.status === "rejected");
    throw firstFailure?.status === "rejected"
      ? firstFailure.reason
      : new Error("Every bestseller list request failed.");
  }

  return lists;
}

// Fetches the names of every list the NYT publishes.
// Not needed for the main flow, but handy when deciding which categories to feature.
export async function getListNames(): Promise<
  { name: string; display: string; updated: string }[]
> {
  const params = new URLSearchParams({ "api-key": nytApiKey() });
  const url = `${BASE_URL}/lists/names.json?${params.toString()}`;

  const response = await fetchJson<NytListNamesResponse>(url, {
    label: "nyt-books",
    revalidateSeconds: LIST_NAMES_CACHE_SECONDS,
  });

  // Map each entry down to the three fields we care about.
  return (response.results ?? [])
    .map((entry) => ({
      name: entry.list_name_encoded ?? "",
      display: entry.display_name ?? entry.list_name ?? "",
      updated: entry.updated ?? "",
    }))
    .filter((entry) => entry.name !== "");
}

// Converts one NYT entry into our own shape.
function toBestseller(
  entry: NytBook,
  listName: string,
  listDisplay: string,
  listPublishedDate: string
): NytBestseller | null {
  // Without a title there is nothing to show or match on.
  if (!entry.title) return null;

  // Read the ranks, defaulting to sensible values when the field is missing.
  const rank = entry.rank ?? 0;
  const rankLastWeek = entry.rank_last_week ?? 0;
  const weeksOnList = entry.weeks_on_list ?? 0;

  // The NYT reports 0 for last week's rank when the book was not on the list,
  // so that is how we detect a new entry.
  const isNewThisWeek = rankLastWeek === 0;

  return {
    // The NYT writes titles in all capitals, so convert to title case for display.
    title: toTitleCase(entry.title),
    author: entry.author ?? "",
    description: entry.description?.trim() || undefined,
    isbn13: entry.primary_isbn13 || undefined,
    isbn10: entry.primary_isbn10 || undefined,
    coverUrl: entry.book_image || undefined,
    bestseller: {
      listName,
      listNameDisplay: listDisplay,
      rank,
      rankLastWeek,
      weeksOnList,
      listPublishedDate,
      isNewThisWeek,
      rankChange: describeRankChange(rank, rankLastWeek, isNewThisWeek),
    },
  };
}

// Works out which way a book moved on the list, for the arrow the UI shows.
function describeRankChange(
  rank: number,
  rankLastWeek: number,
  isNewThisWeek: boolean
): BestsellerInfo["rankChange"] {
  // A book with no rank last week is new to the list.
  if (isNewThisWeek) return "new";
  // A lower rank number is a better position, so going from 5 to 2 is moving up.
  if (rank < rankLastWeek) return "up";
  if (rank > rankLastWeek) return "down";
  return "same";
}

// Turns "THE SILENT PATIENT" into "The Silent Patient".
// The NYT returns every title in capitals, which looks shouty next to Google's titles.
function toTitleCase(value: string): string {
  // Words that stay lowercase unless they start the title.
  const small = new Set([
    "a", "an", "and", "as", "at", "but", "by", "for", "from",
    "in", "nor", "of", "on", "or", "the", "to", "with",
  ]);

  return value
    .toLowerCase()
    .split(/\s+/)
    .map((word, index) => {
      // Leave small words lowercase, except as the first word.
      if (index > 0 && small.has(word)) return word;
      // Capitalise after a hyphen too, so "self-help" reads "Self-Help".
      return word
        .split("-")
        .map((part) => (part ? part[0].toUpperCase() + part.slice(1) : part))
        .join("-");
    })
    .join(" ");
}
