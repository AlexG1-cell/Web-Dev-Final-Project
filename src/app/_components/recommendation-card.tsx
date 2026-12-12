import Link from "next/link";
import type { Recommendation } from "@/types/book";
import BookCover from "./book-cover";
import Chip from "./chip";
import RatingStars from "./rating-stars";

// No trend badge here on purpose: a recommendation explains the match instead of showing popularity.
export default function RecommendationCard({
  recommendation,
  onSave,
  isSaved = false,
}: {
  recommendation: Recommendation;
  onSave?: (bookId: string) => void;
  isSaved?: boolean;
}) {
  const { book, reasons } = recommendation;
  // Books only BookRank or Open Library know have no Google id, so no details page and no saving.
  const hasDetails = !book.id.startsWith("bookrank:") && !book.id.startsWith("openlibrary:");
  // reasons can be long, and the first two are the strongest.
  const why = reasons
    .slice(0, 2)
    .map((reason) => reason.label)
    .join(" · ");

  return (
    <div className="flex gap-4 rounded-2xl border border-border bg-surface p-4 shadow-sm">
      {hasDetails ? (
        <Link href={`/books/${book.id}`}>
          <BookCover book={book} size="md" />
        </Link>
      ) : (
        <BookCover book={book} size="md" />
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex flex-col gap-0.5">
          {hasDetails ? (
            <Link href={`/books/${book.id}`} className="text-xl font-semibold hover:underline">
              {book.title}
            </Link>
          ) : (
            <p className="text-xl font-semibold">{book.title}</p>
          )}
          {book.authors.length > 0 && (
            <p className="text-sm text-ink-muted">{book.authors.join(", ")}</p>
          )}
        </div>
        {why !== "" && (
          <div className="flex gap-2 rounded-lg bg-primary-soft px-3 py-2 text-sm text-primary">
            <svg width="16" height="16" viewBox="0 0 16 16" className="mt-0.5 shrink-0" aria-hidden="true">
              <path
                d="M8 2L9.2 5.73333L13 6.66667L9.2 7.73333L8 11.3333L6.8 7.73333L3 6.66667L6.8 5.73333L8 2Z"
                fill="currentColor"
              />
            </svg>
            <p>{why}</p>
          </div>
        )}
        {book.categories.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {book.categories.slice(0, 3).map((category) => (
              <Chip key={category} label={category} />
            ))}
          </div>
        )}
        <div className="mt-auto flex items-center justify-between">
          {book.averageRating !== undefined ? (
            <RatingStars rating={book.averageRating} count={book.ratingsCount} />
          ) : (
            <span />
          )}
          {!hasDetails && <Chip label="Details not available" />}
          {hasDetails && isSaved && <span className="px-6 py-3 text-sm font-medium text-success">Saved ✓</span>}
          {hasDetails && onSave && !isSaved && (
            <button
              type="button"
              onClick={() => onSave(book.id)}
              className="inline-flex items-center gap-2 rounded-lg px-6 py-3 text-sm font-medium text-primary hover:bg-primary-soft"
            >
              Save to library
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
