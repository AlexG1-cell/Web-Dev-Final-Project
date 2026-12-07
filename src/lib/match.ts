// Joins our three sources into the single Book shape the frontend sees.
//
// Each source knows something the others do not:
//   - BookRank      rankings, rating scores, awards, series, similar books
//   - Open Library  what is being read right now
//   - Google Books  covers, descriptions, genres, preview links
//
// The joins are much more reliable than the old New York Times version, because
// BookRank publishes the Google Books volume id directly. Where that id exists there
// is no guessing at all. Only the Open Library path still needs fuzzy matching.

import {
  findBookByIsbn,
  findBookByTitleAndAuthor,
  getBookById,
  titlesLookLikeTheSameBook,
} from "@/lib/google-books";
import { findByOpenLibraryKey, getBookDetail, type BookRankEntry } from "@/lib/bookrank";
import type { TrendingBook } from "@/lib/open-library";
import type { Book } from "@/types/book";

// Takes a book from a BookRank ranking and fills it out with Google Books metadata.
// Always returns something: when Google has nothing, we build a thin book from what
// BookRank gave us, so a ranking never has a hole in it.
export async function enrichRankedBook(entry: BookRankEntry): Promise<Book> {
  // Fetch the full BookRank record, which is where the Google Books id lives.
  const detail = await getBookDetail(entry.slug);

  // Try the Google Books id first. This is exact, so when it works there is no doubt
  // we have the right book.
  let google: Book | null = null;
  if (detail?.googleBooksId) {
    google = await getBookById(detail.googleBooksId).catch(() => null);
  }

  // No id, or the id did not resolve, so try the ISBNs BookRank knows.
  if (!google && detail?.isbns.length) {
    // Try a few, stopping at the first hit. Trying all of them would mean a dozen
    // requests for one book.
    for (const isbn of detail.isbns.slice(0, 3)) {
      google = await findBookByIsbn(isbn).catch(() => null);
      if (google) break;
    }
  }

  // Still nothing, so fall back to searching by title and author.
  if (!google) {
    google = await findBookByTitleAndAuthor(entry.title, entry.author).catch(() => null);
  }

  // Build the thin version from BookRank alone when Google has no record at all.
  if (!google) {
    return fallbackFromRanking(entry, detail);
  }

  // Merge. Google wins on metadata, BookRank wins on everything it is authoritative for.
  return {
    ...google,
    ranking: entry.ranking,
    popularityPercentile: detail?.popularityPercentile,
    awards: detail?.awards?.length ? detail.awards : undefined,
    series: detail?.series,
    // Carry over an ISBN when Google did not list one, so later lookups still work.
    isbn13: google.isbn13 ?? detail?.isbns[0],
  };
}

// Enriches a whole ranking, in small batches.
//
// Each book costs at least one BookRank request and one Google Books request, so a
// list of ten is twenty requests. Batching keeps us from firing them all at once and
// getting throttled by Google. Next.js caches each one, so repeat views are free.
export async function enrichRankedBooks(
  entries: BookRankEntry[],
  batchSize = 4
): Promise<Book[]> {
  const books: Book[] = [];

  // Walk the list in chunks.
  for (let index = 0; index < entries.length; index += batchSize) {
    const batch = entries.slice(index, index + batchSize);

    // Enrich this chunk together, tolerating individual failures.
    const settled = await Promise.allSettled(batch.map(enrichRankedBook));

    for (let position = 0; position < settled.length; position += 1) {
      const outcome = settled[position];
      if (outcome.status === "fulfilled") {
        books.push(outcome.value);
      } else {
        // One book failing should not empty a category, so log it and fall back.
        console.error("[match] ranked book enrichment failed:", outcome.reason);
        books.push(fallbackFromRanking(batch[position], null));
      }
    }
  }

  return books;
}

// Takes a trending book from Open Library and fills it out from the other two sources.
//
// This is the fuzzier path. Open Library gives us a work key and a pile of ISBNs but no
// Google id, so we try the ISBNs and fall back to title and author.
export async function enrichTrendingBook(entry: TrendingBook): Promise<Book> {
  // Look for a Google Books record using the ISBNs.
  //
  // Open Library lists every edition of a work and in no useful order, so the first
  // ISBN is frequently a translation. Taking the first hit gave us Portuguese and
  // Chinese titles on an English language home page. So we check each hit's title
  // against the title Open Library gave us, and keep looking when it does not match.
  let google: Book | null = null;
  for (const isbn of entry.isbns.slice(0, 4)) {
    const candidate = await findBookByIsbn(isbn).catch(() => null);
    if (candidate && titlesLookLikeTheSameBook(entry.title, candidate.title)) {
      google = candidate;
      break;
    }
  }

  // No ISBN produced a convincing match, so search by title and author instead.
  // That path restricts to English, which is the real fix for the translation problem.
  if (!google) {
    const author = entry.authors[0] ?? "";
    google = await findBookByTitleAndAuthor(entry.title, author).catch(() => null);
  }

  // Ask BookRank whether it ranks this book, using the Open Library work key.
  // This is why a trending book can also show a ranking badge.
  const detail = await findByOpenLibraryKey(entry.workKey);

  // Build the thin version when Google has nothing.
  if (!google) {
    return fallbackFromTrending(entry, detail?.ranking ? detail : null);
  }

  // Merge all three.
  return {
    ...google,
    trending: entry.trending,
    ranking: detail?.ranking,
    popularityPercentile: detail?.popularityPercentile,
    awards: detail?.awards?.length ? detail.awards : undefined,
    series: detail?.series,
    // Open Library's cover is a decent fallback when Google has none.
    coverUrl: google.coverUrl ?? entry.coverUrl,
    coverUrlLarge: google.coverUrlLarge ?? entry.coverUrl,
    // Prefer Google's rating, but use Open Library's when Google has none.
    // Both are out of 5, so no conversion is needed.
    averageRating: google.averageRating ?? entry.ratingsAverage,
    ratingsCount: google.ratingsCount ?? entry.ratingsCount,
  };
}

// Enriches a whole trending list, in batches, for the same reason as above.
export async function enrichTrendingBooks(
  entries: TrendingBook[],
  batchSize = 4
): Promise<Book[]> {
  const books: Book[] = [];

  for (let index = 0; index < entries.length; index += batchSize) {
    const batch = entries.slice(index, index + batchSize);
    const settled = await Promise.allSettled(batch.map(enrichTrendingBook));

    for (let position = 0; position < settled.length; position += 1) {
      const outcome = settled[position];
      if (outcome.status === "fulfilled") {
        books.push(outcome.value);
      } else {
        console.error("[match] trending book enrichment failed:", outcome.reason);
        books.push(fallbackFromTrending(batch[position], null));
      }
    }
  }

  return books;
}

// Builds a usable Book from BookRank data alone, for when Google Books has no record.
//
// The id is prefixed so the frontend can tell it is not a real Google volume id and
// that a details page lookup will not work for it.
function fallbackFromRanking(
  entry: BookRankEntry,
  detail: Awaited<ReturnType<typeof getBookDetail>>
): Book {
  return {
    id: `bookrank:${entry.slug}`,
    title: entry.title,
    // BookRank gives one author string, so split it into names.
    authors: entry.author ? splitAuthors(entry.author) : [],
    // We have no genre list, so use the category the book was ranked in.
    categories: [entry.ranking.categoryDisplay],
    isbn13: detail?.isbns[0],
    publishedDate: entry.year ? String(entry.year) : undefined,
    ranking: entry.ranking,
    popularityPercentile: detail?.popularityPercentile,
    awards: detail?.awards?.length ? detail.awards : undefined,
    series: detail?.series,
  };
}

// Builds a usable Book from Open Library data alone.
function fallbackFromTrending(
  entry: TrendingBook,
  detail: Awaited<ReturnType<typeof findByOpenLibraryKey>>
): Book {
  return {
    id: `openlibrary:${entry.workKey}`,
    title: entry.title,
    authors: entry.authors,
    // Open Library's trending response carries no subjects, and the ranking category
    // is the only genre-like label we have, so use it when there is one.
    categories: detail?.ranking ? [detail.ranking.categoryDisplay] : [],
    isbn13: entry.isbns[0],
    publishedDate: entry.year ? String(entry.year) : undefined,
    coverUrl: entry.coverUrl,
    coverUrlLarge: entry.coverUrl,
    averageRating: entry.ratingsAverage,
    ratingsCount: entry.ratingsCount,
    trending: entry.trending,
    ranking: detail?.ranking,
    popularityPercentile: detail?.popularityPercentile,
    awards: detail?.awards?.length ? detail.awards : undefined,
    series: detail?.series,
  };
}

// Splits one author string into separate names.
function splitAuthors(value: string): string[] {
  return value
    .split(/\s+and\s+|,/)
    .map((name) => name.trim())
    .filter(Boolean);
}
