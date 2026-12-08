// Talks to BookRank, which is where our rankings and rating scores come from.
//
// BookRank replaced the New York Times Books API in this project. The NYT closed
// developer registration to us, so we could not get a key at all. What we get instead:
//
//   - category rankings across 50 categories, rather than 4 bestseller lists
//   - a rating score out of 10, built as a Bayesian weighted average across
//     Open Library, Google Books and Hardcover
//   - a ratings count and a confidence value per book
//   - a ready made "similar books" list, which seeds the recommendations engine
//   - cross identifiers, including the Google Books volume id
//
// What we lost, and have to design around:
//
//   - there is no time dimension at all. No weeks on a list, no rank movement,
//     no "new this week". The data is a monthly snapshot. The live "right now"
//     signal comes from Open Library instead, in open-library.ts.
//   - the catalogue is about 15,900 books and only a third carry a rank, so most
//     books a user searches for will have no ranking. That is expected, not a bug.
//
// The API is static JSON on a CDN: no key, no account, no rate limit. That is the
// main reason we picked it, given we were blocked twice on registration elsewhere.
//
// Licence: CC-BY-4.0. Attribution is required wherever we show their score.

import { fetchJson } from "@/lib/http";
import type { RankingInfo, SeriesInfo } from "@/types/book";

// Where the API lives.
const BASE_URL = "https://openbookrank.com/api/v1";

// The attribution line the UI must show next to any BookRank score.
export const BOOKRANK_ATTRIBUTION = {
  text: "Rankings and scores by BookRank, CC BY 4.0",
  url: "https://openbookrank.com",
  licenceUrl: "https://creativecommons.org/licenses/by/4.0/",
} as const;

// How long we reuse a ranking, in seconds. The data only changes monthly, so a day
// is conservative and still saves almost every request.
const RANKING_CACHE_SECONDS = 86400;

// How long we reuse a single book record. Same reasoning.
const BOOK_CACHE_SECONDS = 86400;

// The categories we feature on the home page.
//
// BookRank publishes 50. These are the ones closest to the four the project proposal
// originally named for the NYT lists, so the home page keeps the same shape, plus a
// couple that are simply popular. Add or remove freely, the routes read this list.
export const FEATURED_CATEGORIES = [
  { category: "fantasy", display: "Fantasy" },
  { category: "science-fiction", display: "Science Fiction" },
  { category: "crime", display: "Crime" },
  { category: "literary-fiction", display: "Literary Fiction" },
  { category: "young-adult", display: "Young Adult" },
  { category: "business", display: "Business" },
] as const;

// The category names our routes accept.
export type FeaturedCategory = (typeof FEATURED_CATEGORIES)[number]["category"];

// One entry in a category ranking, as BookRank returns it.
interface BookRankListItem {
  // Position in the category. 1 is the best rated.
  rank?: number;
  // BookRank's internal id. We use the slug instead.
  id?: string;
  // The url-safe name we look the book up by.
  slug?: string;
  // The book title.
  title?: string;
  // The author, as one plain string here, unlike the single book endpoint.
  author?: string;
  // Publication year.
  year?: number;
  // The rating score out of 10.
  score?: number;
  // How many ratings the score rests on.
  ratings?: number;
  // How much to trust the score, 0 to 1.
  confidence?: number;
  // The book's page on BookRank, for the attribution link.
  url?: string;
}

// A whole category ranking.
interface BookRankListResponse {
  // The machine readable category name, e.g. "fantasy".
  category?: string;
  // The display name, e.g. "Fantasy".
  name?: string;
  // How many books are ranked in this category in total.
  count?: number;
  // The date of the data snapshot. Refreshed monthly.
  snapshot?: string;
  // The ranked books themselves, already in rank order.
  items?: BookRankListItem[];
}

// One book's full record.
interface BookRankBookResponse {
  // BookRank's internal id, e.g. "obr:work:the-way-of-kings". We use the slug instead.
  id?: string;
  // The url-safe name we look the book up by.
  slug?: string;
  // The book title.
  title?: string;
  // The book's page on BookRank, needed for the CC-BY attribution link.
  url?: string;
  // Publication year of the original edition.
  year?: number;
  // Page count.
  pages?: number;
  // The author, as a nested object rather than a plain string.
  author?: { name?: string };
  // Cross references to other catalogues. The valuable part of this whole response:
  // googleBooks lets us fetch full metadata with no guessing at all.
  identifiers?: {
    googleBooks?: string;
    openLibrary?: string;
    wikidata?: string;
    isbn13?: string;
    isbns?: string[];
  };
  // The rating, as a Bayesian weighted average pooled across several rating sites.
  score?: {
    // The score out of 10.
    value?: number;
    // How many ratings it rests on.
    ratings?: number;
    // How much to trust it, 0 to 1. Low means a small sample.
    confidence?: number;
    // The plain mean before the Bayesian adjustment, which we do not use.
    rawAverage?: number;
  };
  // Every category this book is ranked in. A book can appear in several.
  ranks?: { category?: string; name?: string; rank?: number }[];
  // How widely known the book is, independent of how well rated it is.
  popularity?: {
    ratingsPercentile?: number;
    wikipediaPageviews?: number;
    editions?: number;
  };
  // The series this book belongs to, when it is part of one.
  series?: { title?: string; position?: number; volumes?: number };
  // Prizes and notable lists, as plain strings.
  awards?: string[];
  // BookRank's own "readers also rated highly" list, which seeds our recommendations.
  similar?: { slug?: string; title?: string; author?: string; score?: number }[];
  // The date of the data snapshot this record came from. Refreshed monthly.
  snapshot?: string;
}

// A book from a BookRank ranking, with everything we need to go and find it elsewhere.
export interface BookRankEntry {
  // BookRank's own slug, which is how we look the book up again.
  slug: string;
  // The title as BookRank spells it.
  title: string;
  // The author name as one string.
  author: string;
  // Publication year.
  year?: number;
  // Where it sits in the category.
  ranking: RankingInfo;
}

// The extra detail a single book record carries, beyond its ranking.
export interface BookRankDetail {
  slug: string;
  title: string;
  author: string;
  year?: number;
  // The Google Books volume id, when BookRank knows it. This is the valuable one:
  // it lets us fetch full metadata with no guessing at all.
  googleBooksId?: string;
  // The Open Library work key, used to match against the trending list.
  openLibraryKey?: string;
  // Every ISBN BookRank knows for this work, for matching when there is no Google id.
  isbns: string[];
  // The ranking, when the book is ranked in at least one category.
  ranking?: RankingInfo;
  // How popular overall, as a percentile.
  popularityPercentile?: number;
  // Prizes and notable lists.
  awards: string[];
  // The series, when part of one.
  series?: SeriesInfo;
  // BookRank's own "similar books" list, which the recommendations engine uses.
  similar: { slug: string; title: string; author?: string; score?: number }[];
}

// Fetches one category ranking.
export async function getRanking(
  category: string,
  limit = 10
): Promise<BookRankEntry[]> {
  // Ask for the category. A category that does not exist comes back as a 404,
  // which fetchJson turns into a not-found error.
  const response = await fetchJson<BookRankListResponse>(
    `${BASE_URL}/rankings/${encodeURIComponent(category)}.json`,
    { label: "bookrank", revalidateSeconds: RANKING_CACHE_SECONDS }
  );

  // The count and snapshot are the same for every entry in the list.
  const outOf = response.count ?? 0;
  const snapshot = response.snapshot ?? "";
  const display = response.name ?? category;

  // Convert the entries we were asked for, dropping any too broken to use.
  return (response.items ?? [])
    .slice(0, limit)
    .map((item) => toEntry(item, category, display, outOf, snapshot))
    .filter((entry): entry is BookRankEntry => entry !== null);
}

// Fetches several category rankings at once, for the home page.
// Partial failure is fine here: one missing category should not blank the page.
export async function getRankings(
  categories: readonly { category: string; display: string }[],
  limit = 10
): Promise<{ category: string; display: string; books: BookRankEntry[] }[]> {
  // Fire them all together and wait for every outcome.
  const settled = await Promise.allSettled(
    categories.map(async (entry) => ({
      ...entry,
      books: await getRanking(entry.category, limit),
    }))
  );

  // Keep what worked, log what did not.
  const lists: { category: string; display: string; books: BookRankEntry[] }[] = [];
  for (let index = 0; index < settled.length; index += 1) {
    const outcome = settled[index];
    if (outcome.status === "fulfilled") {
      lists.push(outcome.value);
    } else {
      console.error(
        `[bookrank] category "${categories[index].category}" failed:`,
        outcome.reason
      );
    }
  }

  // Every category failed, so the problem is the service or the network rather than
  // one bad category. Returning an empty array would show an empty home page with no
  // explanation, so surface the first failure instead.
  if (lists.length === 0 && categories.length > 0) {
    const firstFailure = settled.find((outcome) => outcome.status === "rejected");
    throw firstFailure?.status === "rejected"
      ? firstFailure.reason
      : new Error("Every BookRank category request failed.");
  }

  return lists;
}

// One book in a series, as the series endpoint returns it.
interface BookRankSeriesVolume {
  id?: string;
  slug?: string;
  position?: number;
  title?: string;
  year?: number;
  score?: number;
  ratings?: number;
  isbn13?: string;
}

// A whole series.
interface BookRankSeriesResponse {
  slug?: string;
  title?: string;
  // How confident BookRank is in the reading order. "high" means the positions
  // are trustworthy enough to recommend "read this next".
  orderConfidence?: string;
  volumes?: BookRankSeriesVolume[];
}

// One book by an author, as the author endpoint returns it.
interface BookRankAuthorBook {
  // The id carries the slug, e.g. "obr:work:the-way-of-kings". There is no
  // separate slug field here, unlike every other endpoint.
  id?: string;
  title?: string;
  score?: number;
  ratings?: number;
}

// An author and everything they wrote.
interface BookRankAuthorResponse {
  slug?: string;
  name?: string;
  books?: BookRankAuthorBook[];
}

// A book we can recommend, stripped down to what the engine needs.
export interface BookRankCandidate {
  // The slug to look the book up by.
  slug: string;
  // The title, for matching and display.
  title: string;
  // The author, when the endpoint gave us one.
  author?: string;
  // The rating score out of 10, used for ordering candidates.
  score?: number;
  // Where it sits in a series, when this came from a series lookup.
  position?: number;
}

// Fetches a series and its books in reading order.
export async function getSeries(
  slug: string
): Promise<{ title: string; orderConfidence: string; volumes: BookRankCandidate[] } | null> {
  try {
    const response = await fetchJson<BookRankSeriesResponse>(
      `${BASE_URL}/series/${encodeURIComponent(slug)}.json`,
      { label: "bookrank", revalidateSeconds: BOOK_CACHE_SECONDS }
    );

    // Keep only volumes we can actually look up again.
    const volumes = (response.volumes ?? [])
      .filter((volume) => volume.slug && volume.title)
      .map((volume) => ({
        slug: volume.slug as string,
        title: volume.title as string,
        score: volume.score,
        position: volume.position,
      }));

    if (volumes.length === 0) return null;

    return {
      title: response.title ?? slug,
      orderConfidence: response.orderConfidence ?? "unknown",
      volumes,
    };
  } catch (error) {
    console.error(`[bookrank] series "${slug}" lookup failed:`, error);
    return null;
  }
}

// Fetches everything an author wrote, best rated first.
export async function getAuthorBooks(slug: string): Promise<BookRankCandidate[]> {
  try {
    const response = await fetchJson<BookRankAuthorResponse>(
      `${BASE_URL}/authors/${encodeURIComponent(slug)}.json`,
      { label: "bookrank", revalidateSeconds: BOOK_CACHE_SECONDS }
    );

    const name = response.name;

    return (response.books ?? [])
      .map((book): BookRankCandidate | null => {
        // This endpoint has no slug field, so pull it out of the id.
        const bookSlug = book.id?.replace(/^obr:work:/, "");
        if (!bookSlug || !book.title) return null;
        return { slug: bookSlug, title: book.title, author: name, score: book.score };
      })
      .filter((book): book is BookRankCandidate => book !== null);
  } catch (error) {
    console.error(`[bookrank] author "${slug}" lookup failed:`, error);
    return [];
  }
}

// Turns a title or a name into the kind of slug BookRank uses.
//
// Their slugs keep small words, so "A Court of Thorns and Roses" becomes
// "a-court-of-thorns-and-roses" rather than dropping the "of" and "and".
export function slugify(value: string): string {
  return (
    value
      .toLowerCase()
      // Split accented characters apart so the accent can be stripped separately,
      // turning "Fantasía" into "fantasia" rather than dropping the letter.
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      // Anything that is not a letter or digit becomes a separator.
      .replace(/[^a-z0-9]+/g, "-")
      // Tidy up the ends.
      .replace(/^-+|-+$/g, "")
  );
}

// Finds a book in BookRank starting from what Google Books told us.
//
// Two routes, in order of reliability:
//   1. the ISBN index, which is exact but thin, roughly two editions per work
//   2. guessing the slug from the title, which hits far more often than it sounds
//      like it should, because their slugs are plain lowercased titles
//
// The slug guess is verified against the author before it is trusted, since
// "dune" could just as easily be somebody else's book about sand.
export async function resolveToBookRank(
  title: string,
  authors: string[],
  isbn13?: string
): Promise<BookRankDetail | null> {
  // Exact route first.
  if (isbn13) {
    const byIsbn = await findBySearchIsbn(isbn13);
    if (byIsbn) return byIsbn;
  }

  // Guess the slug from the title. Strip a subtitle first, because BookRank slugs
  // almost never include one and Google titles almost always do.
  const mainTitle = title.split(/[:(]/)[0].trim();
  const guess = slugify(mainTitle);
  if (guess === "") return null;

  const bySlug = await getBookDetail(guess);
  if (!bySlug) return null;

  // Verify. With no author to check against we accept it, since the title matched
  // exactly and that is the best we can do.
  if (authors.length === 0) return bySlug;

  // Accept when any credited author's surname appears in BookRank's author string.
  // Comparing surnames handles "J. R. R. Tolkien" against "John Ronald Reuel Tolkien"
  // and the many ways initials get written.
  const theirAuthor = bySlug.author.toLowerCase();
  const matches = authors.some((author) => {
    const surname = author.trim().split(/\s+/).pop()?.toLowerCase();
    return surname && surname.length > 2 && theirAuthor.includes(surname);
  });

  return matches ? bySlug : null;
}

// Fetches one book's full record by its BookRank slug.
export async function getBookDetail(slug: string): Promise<BookRankDetail | null> {
  try {
    const response = await fetchJson<BookRankBookResponse>(
      `${BASE_URL}/books/${encodeURIComponent(slug)}.json`,
      { label: "bookrank", revalidateSeconds: BOOK_CACHE_SECONDS }
    );
    return toDetail(response);
  } catch (error) {
    // A book we cannot find is a normal outcome here, not an error worth failing on.
    // Everything that calls this treats null as "no ranking data for this book".
    console.error(`[bookrank] book "${slug}" lookup failed:`, error);
    return null;
  }
}

// Looks a book up by ISBN.
//
// Worth knowing: BookRank's ISBN index is thin, roughly two editions per work, so this
// misses far more often than it hits. Treat a null result as completely normal.
export async function findBySearchIsbn(isbn: string): Promise<BookRankDetail | null> {
  // Strip anything that is not part of an ISBN.
  const cleaned = isbn.replace(/[^0-9Xx]/g, "");
  if (cleaned.length !== 13) return null;

  try {
    // The ISBN endpoint returns a stub pointing at the real record.
    const stub = await fetchJson<{ slug?: string }>(
      `${BASE_URL}/isbn/${encodeURIComponent(cleaned)}.json`,
      { label: "bookrank", revalidateSeconds: BOOK_CACHE_SECONDS }
    );
    if (!stub.slug) return null;
    // Follow the stub to get the full record.
    return await getBookDetail(stub.slug);
  } catch {
    // A miss is the common case, so this is not worth logging.
    return null;
  }
}

// Looks a book up by its Open Library work key, e.g. "OL17930368W".
// This is how a trending book from Open Library gets its ranking attached.
export async function findByOpenLibraryKey(workKey: string): Promise<BookRankDetail | null> {
  // Accept either "OL123W" or "/works/OL123W" and normalise to the bare key.
  const key = workKey.replace(/^\/works\//, "").trim();
  if (key === "") return null;

  try {
    const stub = await fetchJson<{ slug?: string }>(
      `${BASE_URL}/openlibrary/${encodeURIComponent(key)}.json`,
      { label: "bookrank", revalidateSeconds: BOOK_CACHE_SECONDS }
    );
    if (!stub.slug) return null;
    return await getBookDetail(stub.slug);
  } catch {
    return null;
  }
}

// Converts one ranking entry into our shape.
function toEntry(
  item: BookRankListItem,
  category: string,
  categoryDisplay: string,
  outOf: number,
  snapshot: string
): BookRankEntry | null {
  // Without a slug we cannot look the book up again, and without a title there is
  // nothing to show, so either missing makes the entry useless.
  if (!item.slug || !item.title) return null;

  return {
    slug: item.slug,
    title: item.title,
    author: item.author ?? "",
    year: item.year,
    ranking: {
      category,
      categoryDisplay,
      rank: item.rank ?? 0,
      outOf,
      score: item.score ?? 0,
      ratings: item.ratings ?? 0,
      confidence: item.confidence ?? 0,
      snapshot,
      sourceUrl: item.url ?? `https://openbookrank.com/en/book/${item.slug}`,
    },
  };
}

// Converts one full book record into our shape.
function toDetail(response: BookRankBookResponse): BookRankDetail | null {
  // Same rule as above: no slug or no title means nothing useful.
  if (!response.slug || !response.title) return null;

  const identifiers = response.identifiers ?? {};
  const score = response.score ?? {};

  // Take the best ranking the book has, which is the one with the lowest rank number.
  // A book can be ranked in several categories and we only show one.
  const ranks = response.ranks ?? [];
  const best = ranks.reduce<(typeof ranks)[number] | null>((lowest, current) => {
    if (!current.rank) return lowest;
    if (!lowest?.rank) return current;
    return current.rank < lowest.rank ? current : lowest;
  }, null);

  // Build the ranking, but only when the book actually has one.
  const ranking: RankingInfo | undefined =
    best && best.rank
      ? {
          category: best.category ?? "",
          categoryDisplay: best.name ?? best.category ?? "",
          rank: best.rank,
          // The single book record does not say how many books are in the category,
          // so leave it at 0 and let the UI hide the "of N" part.
          outOf: 0,
          score: score.value ?? 0,
          ratings: score.ratings ?? 0,
          confidence: score.confidence ?? 0,
          snapshot: response.snapshot ?? "",
          sourceUrl: response.url ?? `https://openbookrank.com/en/book/${response.slug}`,
        }
      : undefined;

  // Collect every ISBN, preferring the full list but falling back to the single one.
  const isbns = identifiers.isbns ?? (identifiers.isbn13 ? [identifiers.isbn13] : []);

  return {
    slug: response.slug,
    title: response.title,
    author: response.author?.name ?? "",
    year: response.year,
    googleBooksId: identifiers.googleBooks,
    openLibraryKey: identifiers.openLibrary,
    isbns,
    ranking,
    popularityPercentile: response.popularity?.ratingsPercentile,
    awards: response.awards ?? [],
    series: response.series?.title
      ? {
          title: response.series.title,
          position: response.series.position,
          volumes: response.series.volumes,
        }
      : undefined,
    // Keep only entries we could actually follow up on.
    similar: (response.similar ?? [])
      .filter((entry) => entry.slug && entry.title)
      .map((entry) => ({
        slug: entry.slug as string,
        title: entry.title as string,
        author: entry.author,
        score: entry.score,
      })),
  };
}
