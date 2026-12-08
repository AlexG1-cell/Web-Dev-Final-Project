// Talks to Open Library, which is our only live "what are people reading right now" signal.
//
// BookRank gives us quality rankings, but its data is a monthly snapshot with no sense of
// time. Open Library publishes daily and weekly trending lists based on what its users are
// actually marking as read, which is the closest replacement we have for the week-to-week
// movement the New York Times lists would have given us.
//
// Be honest about what this measures: reader activity on one website, not sales. It is a
// weaker signal than a sales chart. It is also the only live one in the system.
//
// No key and no account, which is why it survived our source selection.

import { fetchJson } from "@/lib/http";
import type { TrendingInfo } from "@/types/book";

// Where the API lives.
const BASE_URL = "https://openlibrary.org";

// How long we reuse a trending list, in seconds.
// The weekly list barely moves day to day, so three hours is plenty and keeps us
// well clear of being rude to a free service.
const TRENDING_CACHE_SECONDS = 10800;

// The fields we ask for. Open Library returns a huge record by default, most of it
// useless to us, so naming the fields keeps responses small and fast.
//
// `isbn` matters most: it comes back with dozens or hundreds of editions per work,
// which is what makes matching against Google Books reliable.
const FIELDS = [
  "key",
  "title",
  "author_name",
  "first_publish_year",
  "cover_i",
  "isbn",
  "ratings_average",
  "ratings_count",
  "edition_count",
].join(",");

// One work as Open Library returns it.
//
// Note this is a *work*, not an edition: one record covers every printing and
// translation of the same book, which is why the isbn list runs so long.
interface OpenLibraryWork {
  // The work key, arriving as "/works/OL17930368W" with the prefix attached.
  key?: string;
  // The book title, in whichever language the work is catalogued under.
  title?: string;
  // Every credited author.
  author_name?: string[];
  // Year of the earliest edition, which can be much older than the copy being read.
  first_publish_year?: number;
  // Open Library's cover id, which we turn into an image URL.
  cover_i?: number;
  // Every ISBN across every edition, in no useful order. Often over a hundred,
  // and frequently with translations first, which is why the matching layer
  // checks each candidate's title instead of trusting the first hit.
  isbn?: string[];
  // Open Library's own average rating, out of 5.
  ratings_average?: number;
  // How many ratings that average rests on.
  ratings_count?: number;
  // How many editions exist, a rough proxy for how widely published the book is.
  edition_count?: number;
}

// The trending endpoint's envelope.
interface TrendingResponse {
  // The trending works, already in trending order.
  works?: OpenLibraryWork[];
}

// A trending book, with enough detail to find it in the other two sources.
export interface TrendingBook {
  // The Open Library work key, bare, e.g. "OL17930368W".
  workKey: string;
  // The title.
  title: string;
  // Every credited author.
  authors: string[];
  // Publication year of the earliest edition.
  year?: number;
  // A cover image URL built from Open Library's cover id.
  coverUrl?: string;
  // Up to a few ISBNs, for matching against Google Books. We keep a handful rather
  // than all of them, because a work can carry two hundred and we only need a few tries.
  isbns: string[];
  // Open Library's own average rating, out of 5.
  ratingsAverage?: number;
  // How many ratings that average is based on.
  ratingsCount?: number;
  // Where this book sits on the trending list.
  trending: TrendingInfo;
}

// Fetches the current trending books.
export async function getTrending(
  period: "daily" | "weekly" = "weekly",
  limit = 20
): Promise<TrendingBook[]> {
  // Clamp the limit. Open Library will happily return a lot, and we do not need it.
  const safeLimit = Math.min(Math.max(limit, 1), 50);

  // Build the URL.
  const params = new URLSearchParams({
    limit: String(safeLimit),
    fields: FIELDS,
  });

  // Ask for the list.
  const response = await fetchJson<TrendingResponse>(
    `${BASE_URL}/trending/${period}.json?${params.toString()}`,
    { label: "open-library", revalidateSeconds: TRENDING_CACHE_SECONDS }
  );

  // Convert each work, numbering them as we go since position is the trending signal.
  return (response.works ?? [])
    .map((work, index) => toTrendingBook(work, index + 1, period))
    .filter((book): book is TrendingBook => book !== null);
}

// Builds a cover image URL from an Open Library cover id.
// Sizes are S, M and L. We take L for detail pages and M for cards.
export function coverUrl(coverId: number, size: "S" | "M" | "L" = "M"): string {
  return `https://covers.openlibrary.org/b/id/${coverId}-${size}.jpg`;
}

// Converts one work into our shape.
function toTrendingBook(
  work: OpenLibraryWork,
  position: number,
  period: "daily" | "weekly"
): TrendingBook | null {
  // Without a key or a title there is nothing we can do with this entry.
  if (!work.key || !work.title) return null;

  // Strip the "/works/" prefix so the key is usable in a URL path of our own.
  const workKey = work.key.replace(/^\/works\//, "");

  return {
    workKey,
    title: work.title,
    authors: work.author_name ?? [],
    year: work.first_publish_year,
    coverUrl: work.cover_i ? coverUrl(work.cover_i, "L") : undefined,
    // Keep the first few ISBNs only. Matching tries them in order and stops on the
    // first hit, so carrying two hundred would just waste memory and request time.
    isbns: (work.isbn ?? []).slice(0, 8),
    ratingsAverage: work.ratings_average,
    ratingsCount: work.ratings_count,
    trending: { position, period, workKey },
  };
}
