// Joins a New York Times bestseller entry to a Google Books record.
//
// We need this because neither source is enough on its own:
//  - the NYT knows what is popular right now, but gives us almost no detail
//  - Google Books has covers, descriptions, genres and ratings, but no idea what is trending
//
// Matching is by ISBN first, because that is exact. When that fails we fall back to
// title and author, which is fuzzy, so we check the result before trusting it.

import { findBookByIsbn, findBookByTitleAndAuthor } from "@/lib/google-books";
import type { NytBestseller } from "@/lib/nyt-books";
import type { Book } from "@/types/book";

// Takes one bestseller and returns a full Book with the bestseller details attached.
// Always returns something: when Google has nothing, we build a thin book from the NYT data alone.
export async function enrichBestseller(entry: NytBestseller): Promise<Book> {
  // Try the ISBNs first. The 13 digit one is the NYT's primary, so try it before the 10.
  const matched =
    (entry.isbn13 ? await findBookByIsbn(entry.isbn13) : null) ??
    (entry.isbn10 ? await findBookByIsbn(entry.isbn10) : null) ??
    (await matchByTitle(entry));

  // No Google record at all, so build what we can from the NYT fields.
  if (!matched) {
    return fallbackBook(entry);
  }

  // Merge the two. Google wins on metadata, the NYT wins on bestseller details,
  // and we fill any gap in Google's data with the NYT's version.
  return {
    ...matched,
    // Google sometimes has no description where the NYT has its one liner.
    description: matched.description ?? entry.description,
    // Google often has no cover, and the NYT's cover images are reliable.
    coverUrl: matched.coverUrl ?? entry.coverUrl,
    coverUrlLarge: matched.coverUrlLarge ?? entry.coverUrl,
    // Carry the ISBNs over when Google did not list them.
    isbn13: matched.isbn13 ?? entry.isbn13,
    isbn10: matched.isbn10 ?? entry.isbn10,
    // The whole point of the join.
    bestseller: entry.bestseller,
  };
}

// Enriches a whole list of bestsellers.
//
// This runs in small batches rather than all at once. A list of 15 books would otherwise
// fire 15 Google Books requests simultaneously, which gets us rate limited, and because
// every one of those requests is cached by Next.js the second page view costs nothing anyway.
export async function enrichBestsellers(
  entries: NytBestseller[],
  batchSize = 5
): Promise<Book[]> {
  const books: Book[] = [];

  // Walk the list in chunks.
  for (let index = 0; index < entries.length; index += batchSize) {
    const batch = entries.slice(index, index + batchSize);

    // Enrich this chunk in parallel, and accept failures rather than losing the whole list.
    const settled = await Promise.allSettled(batch.map(enrichBestseller));

    for (let position = 0; position < settled.length; position += 1) {
      const outcome = settled[position];
      if (outcome.status === "fulfilled") {
        books.push(outcome.value);
      } else {
        // One book failing should not empty the home page, so log it and use the NYT data alone.
        console.error("[match] enrichment failed:", outcome.reason);
        books.push(fallbackBook(batch[position]));
      }
    }
  }

  return books;
}

// The fuzzy fallback: look the book up by title and author, then check the result is plausible.
async function matchByTitle(entry: NytBestseller): Promise<Book | null> {
  // The NYT puts multiple authors in one string, so take the first name for the search.
  const author = entry.author.split(/\s+and\s+|,/)[0]?.trim() ?? "";

  // Ask Google.
  const candidate = await findBookByTitleAndAuthor(entry.title, author);
  if (!candidate) return null;

  // Google happily returns study guides, summaries and unrelated books with similar titles,
  // so only accept the match when the titles genuinely look like the same book.
  return titlesLookLikeTheSameBook(entry.title, candidate.title) ? candidate : null;
}

// Decides whether two titles are the same book.
// Deliberately strict, because a wrong match shows the user the wrong cover and description.
function titlesLookLikeTheSameBook(a: string, b: string): boolean {
  const left = normalize(a);
  const right = normalize(b);

  // Identical after normalising is an easy yes.
  if (left === right) return true;

  // One title containing the other is usually a subtitle difference, e.g.
  // "Demon Copperhead" against "Demon Copperhead: A Novel". Require a reasonable
  // length so a one word title does not match everything.
  if (left.length >= 8 && right.includes(left)) return true;
  if (right.length >= 8 && left.includes(right)) return true;

  return false;
}

// Builds a usable Book from the NYT data alone, for when Google Books has no record.
// The id is prefixed so the frontend can tell it apart from a real Google volume id
// and know that a details page lookup will not work for it.
function fallbackBook(entry: NytBestseller): Book {
  return {
    id: `nyt:${entry.isbn13 ?? entry.isbn10 ?? slug(entry.title)}`,
    title: entry.title,
    // Split the NYT's single author string into separate names.
    authors: entry.author
      ? entry.author.split(/\s+and\s+|,/).map((name) => name.trim()).filter(Boolean)
      : [],
    description: entry.description,
    // We have no genre information from the NYT beyond the list it is on,
    // so use the list's display name as a stand-in category.
    categories: [entry.bestseller.listNameDisplay],
    isbn13: entry.isbn13,
    isbn10: entry.isbn10,
    coverUrl: entry.coverUrl,
    coverUrlLarge: entry.coverUrl,
    bestseller: entry.bestseller,
  };
}

// Lowercases and strips punctuation so title comparisons are not defeated by a colon or a dash.
function normalize(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

// Turns a title into something safe to use inside an id.
function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}
