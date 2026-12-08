// Talks to the Google Books API and converts what comes back into our own Book shape.
// This is the only file in the project that knows what a Google Books response looks like.

import { ApiError } from "@/lib/api";
import { googleBooksApiKey, hasGoogleBooksApiKey } from "@/lib/env";
import { fetchJson } from "@/lib/http";
import type { Book } from "@/types/book";

// Where the Books API lives.
const BASE_URL = "https://www.googleapis.com/books/v1";

// How long we let Next.js reuse a search result, in seconds.
// Book metadata barely changes, so an hour is generous and saves a lot of requests.
const SEARCH_CACHE_SECONDS = 3600;

// How long we cache a single volume. A day is fine, this data is basically static.
const VOLUME_CACHE_SECONDS = 86400;

// The bits of a Google Books volume we actually read.
// Everything is optional because Google leaves fields out constantly.
interface GoogleVolume {
  // Google's own id for this edition. This becomes our Book.id.
  id?: string;
  // Everything about the book itself lives in this nested block.
  volumeInfo?: {
    // The book title.
    title?: string;
    // The subtitle, often where "A Novel" ends up.
    subtitle?: string;
    // Every credited author.
    authors?: string[];
    // The publisher blurb. Can contain HTML, so do not inject it as markup.
    description?: string;
    // Genre labels, e.g. "Fiction", "Biography & Autobiography".
    categories?: string[];
    // Inconsistent format: "2024", "2024-05" or "2024-05-14".
    publishedDate?: string;
    // Page count of this edition.
    pageCount?: number;
    // Average star rating out of 5.
    averageRating?: number;
    // How many people rated it. Often tiny, so the average can be meaningless.
    ratingsCount?: number;
    // The ISBNs, as a list of typed pairs rather than named fields.
    industryIdentifiers?: { type?: string; identifier?: string }[];
    // Cover images at various sizes. Frequently absent entirely.
    imageLinks?: {
      thumbnail?: string;
      smallThumbnail?: string;
      medium?: string;
      large?: string;
      extraLarge?: string;
    };
    // Link to Google's preview reader.
    previewLink?: string;
    // Link to Google's info page for the book.
    infoLink?: string;
  };
}

// The envelope a search returns.
interface GoogleSearchResponse {
  totalItems?: number;
  items?: GoogleVolume[];
}

// Which fields a search can be narrowed to.
export type SearchField = "all" | "title" | "author" | "subject" | "isbn";

// Everything a search call can specify.
export interface SearchOptions {
  // What the user typed.
  query: string;
  // Which field to search, matching the dropdown next to the search box.
  field?: SearchField;
  // How many results to return. Google caps this at 40.
  limit?: number;
  // How many results to skip, for paging.
  offset?: number;
  // Whether to sort by newest instead of by relevance.
  orderBy?: "relevance" | "newest";
  // Restrict results to one language, as a two letter code such as "en".
  //
  // This matters more than it looks. A popular book has editions in dozens of
  // languages sharing the same work, and without this we regularly matched the
  // Portuguese or Chinese edition and showed the user a title they cannot read.
  langRestrict?: string;
}

// Searches Google Books and returns our Book shape.
export async function searchBooks(
  options: SearchOptions
): Promise<{ books: Book[]; total: number }> {
  // Refuse an empty search rather than asking Google for everything.
  const query = options.query.trim();
  if (query === "") {
    throw ApiError.badRequest("Enter something to search for.", { q: "Cannot be empty." });
  }

  // Google caps results per request at 40, so clamp whatever the caller asked for.
  const limit = Math.min(Math.max(options.limit ?? 20, 1), 40);
  const offset = Math.max(options.offset ?? 0, 0);

  // Build the query string. Google uses prefixes like `intitle:` to scope a search.
  const scoped = applySearchField(query, options.field ?? "all");

  // Assemble the URL with URLSearchParams so everything is escaped properly.
  const params = new URLSearchParams({
    q: scoped,
    maxResults: String(limit),
    startIndex: String(offset),
    orderBy: options.orderBy ?? "relevance",
    // Ask only for the fields we use. This makes responses much smaller and faster.
    fields:
      "totalItems,items(id,volumeInfo(title,subtitle,authors,description,categories," +
      "publishedDate,pageCount,averageRating,ratingsCount,industryIdentifiers,imageLinks," +
      "previewLink,infoLink))",
  });

  // Narrow to one language when asked.
  if (options.langRestrict) {
    params.set("langRestrict", options.langRestrict);
  }

  // Add the key when we have one. Without it Google still answers but rate limits by IP.
  if (hasGoogleBooksApiKey()) {
    params.set("key", googleBooksApiKey());
  }

  // Make the call.
  const response = await fetchJson<GoogleSearchResponse>(
    `${BASE_URL}/volumes?${params.toString()}`,
    { label: "google-books", revalidateSeconds: SEARCH_CACHE_SECONDS }
  );

  // Convert each volume, dropping any that are too broken to use.
  const books = (response.items ?? [])
    .map(toBook)
    .filter((book): book is Book => book !== null);

  // Google's totalItems is an estimate and jumps around between pages, but it is all we have.
  return { books, total: response.totalItems ?? books.length };
}

// Fetches one book by its Google Books volume id.
export async function getBookById(id: string): Promise<Book> {
  // Guard against an empty id, which would otherwise hit the wrong endpoint entirely.
  const trimmed = id.trim();
  if (trimmed === "") {
    throw ApiError.badRequest("A book id is required.");
  }

  // Build the URL, adding the key when available.
  const params = new URLSearchParams();
  if (hasGoogleBooksApiKey()) {
    params.set("key", googleBooksApiKey());
  }
  const suffix = params.toString() ? `?${params.toString()}` : "";

  // Ask for the volume. A missing book comes back as a 404, which fetchJson turns into not-found.
  const volume = await fetchJson<GoogleVolume>(
    `${BASE_URL}/volumes/${encodeURIComponent(trimmed)}${suffix}`,
    { label: "google-books", revalidateSeconds: VOLUME_CACHE_SECONDS }
  );

  // Convert it, and treat an unconvertible volume as missing.
  const book = toBook(volume);
  if (!book) {
    throw ApiError.notFound("We could not find that book.");
  }
  return book;
}

// Looks up a book by ISBN. This is how we attach Google's cover and description to a
// book that BookRank or Open Library told us about, since neither carries good metadata.
export async function findBookByIsbn(isbn: string): Promise<Book | null> {
  // Strip anything that is not a digit or an X, since ISBNs arrive with dashes and spaces.
  const cleaned = isbn.replace(/[^0-9Xx]/g, "");
  if (cleaned.length !== 10 && cleaned.length !== 13) return null;

  // Search with the isbn prefix, asking for a single result.
  // No language restriction here: an ISBN identifies one specific edition, so
  // filtering by language would just turn a correct match into no match at all.
  const { books } = await searchBooks({ query: cleaned, field: "isbn", limit: 1 });

  // Return the one match, or null when Google has never heard of it.
  return books[0] ?? null;
}

// Decides whether two titles are plausibly the same book.
//
// Deliberately strict, because a wrong match shows the user the wrong cover and
// description. Exported because the matching layer needs the same test when checking
// that an ISBN hit is really the book it was looking for.
export function titlesLookLikeTheSameBook(a: string, b: string): boolean {
  const left = normalize(a);
  const right = normalize(b);

  // Identical after normalising is an easy yes.
  if (left === right) return true;

  // One containing the other is usually just a subtitle difference, such as
  // "Atomic Habits" against "Atomic Habits: How to Build Good Habits". Require a
  // reasonable length so a one word title does not match everything in the catalogue.
  if (left.length >= 8 && right.includes(left)) return true;
  if (right.length >= 8 && left.includes(right)) return true;

  return false;
}

// Looks up a book by title and author, used when an ISBN match fails.
// This is deliberately fuzzy, so the caller should sanity check the result.
export async function findBookByTitleAndAuthor(
  title: string,
  author: string,
  langRestrict = "en"
): Promise<Book | null> {
  // Build a scoped query hitting both fields at once.
  const query = `intitle:${quote(title)}${author ? ` inauthor:${quote(author)}` : ""}`;

  // Ask for a few results rather than one, so we can pick the best title match.
  // English by default, since searching a title in English and getting back the
  // Spanish edition is the usual failure here.
  const { books } = await searchBooks({ query, limit: 5, langRestrict });
  if (books.length === 0) return null;

  // Prefer an exact title match when one exists, since Google often returns study guides first.
  const wanted = normalize(title);
  const exact = books.find((book) => normalize(book.title) === wanted);
  return exact ?? books[0];
}

// Wraps the user's words in the right Google prefix for the field they picked.
function applySearchField(query: string, field: SearchField): string {
  switch (field) {
    // Scope to the title.
    case "title":
      return `intitle:${quote(query)}`;
    // Scope to the author.
    case "author":
      return `inauthor:${quote(query)}`;
    // Scope to the subject or genre.
    case "subject":
      return `subject:${quote(query)}`;
    // Scope to the ISBN, stripping anything that is not part of one.
    case "isbn":
      return `isbn:${query.replace(/[^0-9Xx]/g, "")}`;
    // Search everything.
    default:
      return query;
  }
}

// Wraps a phrase in quotes so Google treats it as one unit, escaping any quotes already inside it.
function quote(value: string): string {
  return `"${value.replace(/"/g, "")}"`;
}

// Lowercases and strips punctuation, so title comparisons are not defeated by a colon.
function normalize(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

// Converts one Google volume into our Book shape.
// Returns null when the volume has no id or no title, since there is nothing useful to show.
function toBook(volume: GoogleVolume): Book | null {
  // Without an id we cannot link to the book, so it is no use to us.
  const id = volume.id;
  if (!id) return null;

  // Pull out the info block, which is where everything interesting lives.
  const info = volume.volumeInfo;
  if (!info?.title) return null;

  // Find the two ISBN formats among the identifiers, if either is present.
  const identifiers = info.industryIdentifiers ?? [];
  const isbn13 = identifiers.find((entry) => entry.type === "ISBN_13")?.identifier;
  const isbn10 = identifiers.find((entry) => entry.type === "ISBN_10")?.identifier;

  // Pick the best cover we were offered, biggest first.
  const images = info.imageLinks;
  const cover = images?.thumbnail ?? images?.smallThumbnail;
  const coverLarge =
    images?.extraLarge ?? images?.large ?? images?.medium ?? images?.thumbnail;

  return {
    id,
    title: info.title,
    subtitle: info.subtitle,
    // Default to an empty array so the UI can always call .join on it.
    authors: info.authors ?? [],
    description: info.description,
    categories: info.categories ?? [],
    isbn13,
    isbn10,
    publishedDate: info.publishedDate,
    pageCount: info.pageCount,
    averageRating: info.averageRating,
    ratingsCount: info.ratingsCount,
    // Google serves cover images over http in some responses, which browsers block
    // on an https page, so force https on both URLs.
    coverUrl: cover ? toHttps(cover) : undefined,
    coverUrlLarge: coverLarge ? toHttps(coverLarge) : undefined,
    previewLink: info.previewLink,
    infoLink: info.infoLink,
  };
}

// Rewrites an http URL as https, leaving anything else alone.
function toHttps(url: string): string {
  return url.startsWith("http://") ? `https://${url.slice("http://".length)}` : url;
}
