import type { TrendScore } from "@/types/book";

export default function TrendBadge({ trendScore }: { trendScore: TrendScore }) {
  const value = Math.round(trendScore.value);

  return (
    <span
      title={`BookMatch score ${value} of 100`}
      className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2 py-1 text-xs font-semibold tracking-wider text-accent"
    >
      <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
        <path
          d="M7 1.45833C7.46667 3.325 9.625 4.49167 9.625 7.29167C9.625 7.98786 9.34844 8.65554 8.85615 9.14782C8.36387 9.6401 7.69619 9.91667 7 9.91667C6.30381 9.91667 5.63613 9.6401 5.14384 9.14782C4.65156 8.65554 4.375 7.98786 4.375 7.29167C4.375 6.18333 4.78333 5.36667 5.36667 4.725C5.48333 5.6 5.95 6.125 6.53333 6.125C6.35833 4.25833 6.59167 2.85833 7 1.45833Z"
          fill="currentColor"
        />
      </svg>
      {value}
    </span>
  );
}
