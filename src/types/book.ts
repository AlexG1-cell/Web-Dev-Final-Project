// The shared data contracts for BookMatch.
// Everything the backend sends to the frontend uses the shapes in this file.
// If a field changes here, it changes everywhere, so this is the file the whole group agrees on first.

// How a book can be saved in a user's personal library.
// These exact strings are what get written to Firestore, so don't rename them casually.
export type ReadingStatus = "want-to-read" | "currently-reading" | "finished";

// Every reading status, as an array, for validating input and building dropdowns.
export const READING_STATUSES: ReadingStatus[] = [
  "want-to-read",
  "currently-reading",
  "finished",
];

// Where a piece of book information originally came from.
export type BookSource = "google-books" | "nyt";

// The one book shape the frontend ever sees.
// Google Books and the New York Times both get converted into this before leaving the backend.
export interface Book {
  // Our own id for the book. Right now this is the Google Books volume id.
  id: string;
  // The book title.
  title: string;
  // The subtitle, when the book has one.
  subtitle?: string;
  // Every author credited on the book. Empty array rather than missing, so the UI can always map over it.
  authors: string[];
  // The publisher's blurb. Often missing from Google Books, so treat it as optional.
  description?: string;
  // Genre and subject labels, e.g. "Fiction", "Biography & Autobiography".
  categories: string[];
  // The 13 digit ISBN, when we could find one. This is what we use to match NYT books to Google books.
  isbn13?: string;
  // The 10 digit ISBN, kept as a fallback for matching.
  isbn10?: string;
  // Publication date as the source gave it. Can be "2024", "2024-05" or "2024-05-14", so never parse it blindly.
  publishedDate?: string;
  // How many pages, when known.
  pageCount?: number;
  // Average star rating out of 5 from Google Books.
  averageRating?: number;
  // How many people rated it on Google Books. Low counts mean the average is not very meaningful.
  ratingsCount?: number;
  // The cover image URL. Missing for a lot of books, so the UI needs a placeholder.
  coverUrl?: string;
  // A bigger version of the cover, for the book details page.
  coverUrlLarge?: string;
  // Link to the Google Books preview page.
  previewLink?: string;
  // Link to the Google Books info page.
  infoLink?: string;
  // Bestseller details, only present when this book is currently on a New York Times list.
  bestseller?: BestsellerInfo;
  // The computed popularity score. Only attached on routes that bother to compute it.
  trendScore?: TrendScore;
}

// What we know about a book's place on a New York Times bestseller list.
export interface BestsellerInfo {
  // The machine readable list name, e.g. "hardcover-fiction".
  listName: string;
  // The human readable list name, e.g. "Hardcover Fiction".
  listNameDisplay: string;
  // Position on the list this week. 1 is the top.
  rank: number;
  // Position on the list last week. 0 means it was not on the list last week.
  rankLastWeek: number;
  // How many weeks it has been on the list. 0 or 1 means it is new.
  weeksOnList: number;
  // The date the list itself was published, so we can tell the user how fresh this is.
  listPublishedDate: string;
  // True when the book was not on last week's list.
  isNewThisWeek: boolean;
  // How the book moved since last week, for showing an up or down arrow.
  rankChange: "up" | "down" | "same" | "new";
}

// The popularity score plus the reasons behind it.
// We return the factors as well as the number so the UI can explain the score instead of just printing it.
export interface TrendScore {
  // The final score, 0 to 100.
  value: number;
  // A plain word version of the score, for a badge.
  label: "surging" | "hot" | "popular" | "steady" | "quiet";
  // Each thing that pushed the score up or down.
  factors: TrendFactor[];
}

// One ingredient of a trend score.
export interface TrendFactor {
  // Which factor this is, for the UI to pick an icon.
  key:
    | "bestseller-rank"
    | "list-category"
    | "weeks-on-list"
    | "new-to-list"
    | "ratings-count"
    | "average-rating"
    | "publication-recency"
    | "similar-to-popular";
  // A short sentence the UI can show as-is, e.g. "Number 3 on Hardcover Fiction".
  label: string;
  // How many points this factor contributed. Can be negative.
  points: number;
}

// Why a book showed up as a recommendation.
// The backend builds these; the UI turns them into a readable line on the recommendation card.
export interface RecommendationReason {
  // What kind of connection this is.
  type:
    | "same-author"
    | "shared-genre"
    | "shared-subject"
    | "keyword-match"
    | "popular-in-genre"
    | "trending-now";
  // The specific thing that matched, e.g. the author name or the genre.
  value: string;
  // A ready to display sentence, e.g. "Also by Tana French".
  label: string;
}

// A recommended book: the book itself, plus why we picked it and how strongly.
export interface Recommendation {
  // The recommended book.
  book: Book;
  // Every reason this book was picked. There can be more than one.
  reasons: RecommendationReason[];
  // How confident we are, 0 to 1. Used for ordering the list.
  score: number;
}

// One book in a user's personal library.
export interface LibraryEntry {
  // The book id, matching Book.id.
  bookId: string;
  // A copy of the key book fields, so the library page can render without calling Google Books again.
  book: Book;
  // Which shelf the book is on.
  status: ReadingStatus;
  // When the user saved it, as an ISO date string.
  savedAt: string;
  // When the status last changed, as an ISO date string.
  updatedAt: string;
  // How far through the book the user is, 0 to 100. Only meaningful while currently reading.
  progress?: number;
}

// A rating the user gave a book.
export interface UserRating {
  // The book being rated.
  bookId: string;
  // The user's rating, 1 to 5.
  rating: number;
  // When they rated it, as an ISO date string.
  ratedAt: string;
}

// The envelope every API route returns on success.
// Wrapping the payload means we can add things like paging without changing the data shape.
export interface ApiSuccess<T> {
  // Always true, so the frontend can check one field to know which branch it is in.
  ok: true;
  // The actual payload.
  data: T;
  // Paging details, only on routes that return a list.
  meta?: ApiMeta;
}

// Extra information about a list response.
export interface ApiMeta {
  // How many results exist in total, when the source tells us.
  total?: number;
  // How many results were skipped to get this page.
  offset?: number;
  // How many results this page holds.
  limit?: number;
  // Whether asking for the next page is worth it.
  hasMore?: boolean;
  // Where the data came from, useful while debugging.
  sources?: BookSource[];
  // True when this response came from our cache rather than a fresh API call.
  cached?: boolean;
}

// The envelope every API route returns on failure.
// One consistent shape means the frontend writes one error handler instead of ten.
export interface ApiFailure {
  // Always false.
  ok: false;
  // The error details.
  error: {
    // A stable machine readable code the frontend can branch on.
    code: ApiErrorCode;
    // A message safe to show the user. Never put API keys or stack traces in here.
    message: string;
    // Which request fields were wrong, for validation errors.
    fields?: Record<string, string>;
  };
}

// Every error code the backend can return.
export type ApiErrorCode =
  // The request was missing something or had a bad value.
  | "bad-request"
  // The caller is not signed in.
  | "unauthorized"
  // The caller is signed in but not allowed to touch this.
  | "forbidden"
  // We looked and there is no such book, user or entry.
  | "not-found"
  // The caller is making requests too fast.
  | "rate-limited"
  // Google Books or the New York Times failed or timed out.
  | "upstream-error"
  // A required API key or config value is missing on the server.
  | "config-error"
  // Something broke that we did not anticipate.
  | "internal-error";

// Either outcome of an API call. The frontend narrows on the `ok` field.
export type ApiResponse<T> = ApiSuccess<T> | ApiFailure;
