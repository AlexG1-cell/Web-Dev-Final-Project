import Link from "next/link";
import type { Book } from "@/types/book";
import BookCover from "./book-cover";
import Chip from "./chip";
import RatingStars from "./rating-stars";
import TrendBadge from "./trend-badge";

// signal picks which chip goes in the rank slot: the Open Library trending position
// (orange) or the BookRank category rank (neutral). They mean different things, so a
// list shows the one it is about rather than whichever the book happens to have.
export default function BookCard({
  book,
  signal = "trending",
}: {
  book: Book;
  signal?: "trending" | "ranking";
}) {
  // Books only BookRank or Open Library know have no Google id, so no details page.
  const hasDetails = !book.id.startsWith("bookrank:") && !book.id.startsWith("openlibrary:");

  const cover = <BookCover book={book} />;
  const title = <span className="line-clamp-2 text-base font-medium">{book.title}</span>;

  return (
    <div className="flex w-45 flex-col gap-2">
      {hasDetails ? <Link href={`/books/${book.id}`}>{cover}</Link> : cover}
      <div className="flex flex-col gap-1 pt-2">
        <div className="flex h-6 items-center">
          {signal === "trending" && book.trending && (
            <Chip
              label={`#${book.trending.position} ${book.trending.period === "daily" ? "today" : "this week"}`}
              tone="accent"
            />
          )}
          {signal === "ranking" && book.ranking && (
            <Chip
              label={`#${book.ranking.rank} in ${book.ranking.categoryDisplay}`}
              tone={book.ranking.confidence < 0.8 ? "quiet" : "neutral"}
            />
          )}
        </div>
        {hasDetails ? (
          <Link href={`/books/${book.id}`} className="hover:underline">
            {title}
          </Link>
        ) : (
          title
        )}
        {book.authors.length > 0 && (
          <p className="line-clamp-2 text-sm text-ink-muted">{book.authors.join(", ")}</p>
        )}
        <div className="flex items-center gap-2">
          {book.averageRating !== undefined && <RatingStars rating={book.averageRating} />}
          {book.trendScore && <TrendBadge trendScore={book.trendScore} />}
        </div>
        {!hasDetails && (
          <div>
            <Chip label="Details not available" />
          </div>
        )}
      </div>
    </div>
  );
}
