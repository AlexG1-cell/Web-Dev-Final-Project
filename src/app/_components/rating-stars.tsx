// Stars out of 5 only: Google's averageRating or the user's own rating.
// BookRank's score is out of 10 and is shown as text, never as stars.
const STARS = [1, 2, 3, 4, 5];

export default function RatingStars({
  rating,
  count,
  onRate,
}: {
  rating: number;
  count?: number;
  onRate?: (rating: number) => void;
}) {
  const filled = Math.round(rating);

  return (
    <div className="flex items-center gap-2">
      <div className="flex gap-0.5">
        {STARS.map((star) => {
          const icon = (
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
              <path
                d="M7 1.63333L8.63333 5.075L12.3667 5.54167L9.625 8.10833L10.325 11.8417L7 9.975L3.675 11.8417L4.375 8.10833L1.63333 5.54167L5.36667 5.075L7 1.63333Z"
                className={star <= filled ? "fill-star" : "fill-border"}
              />
            </svg>
          );

          if (!onRate) return <span key={star}>{icon}</span>;

          return (
            <button
              key={star}
              type="button"
              onClick={() => onRate(star)}
              aria-label={`Rate ${star} out of 5`}
              className="rounded-sm"
            >
              {icon}
            </button>
          );
        })}
      </div>
      {rating > 0 && <span className="text-sm font-medium">{rating.toFixed(1)}</span>}
      {/* A fixed locale, so the server and the browser print the same thing. */}
      {count !== undefined && (
        <span className="text-sm text-ink-muted">({count.toLocaleString("en-US")})</span>
      )}
    </div>
  );
}
