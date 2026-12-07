// Works out the BookMatch score: a 0 to 100 number saying how worth reading a book
// looks right now.
//
// The score is not a measurement of anything real. It is an opinion assembled from the
// data our sources give us. What matters is that it is consistent, explainable and easy
// to tune. Every factor returns points plus a sentence explaining itself, so the UI can
// show the user why a book scored what it did instead of printing a bare number.
//
// This was rebuilt when the New York Times API became unavailable to us. The old version
// leaned on sales data: bestseller rank, weeks on the list, movement since last week.
// None of that exists in our sources any more, so the score now weighs two things:
//
//   quality  - how well rated a book is, and how much to trust that rating
//   currency - whether people are reading it right now, and how recent it is
//
// The honest consequence: this is much better at "is this book good" and weaker at
// "is this book hot". Only the Open Library trending position carries live information.

import type { Book, TrendFactor, TrendScore } from "@/types/book";

// How much each factor can contribute at most.
//
// These are the knobs to turn when the scores feel wrong. They add up to more than 100
// on purpose, because almost no book scores well on everything, and the total is clamped.
const WEIGHTS = {
  // Being near the top of a category ranking is the strongest quality signal we have.
  categoryRank: 30,
  // The rating score itself, out of 10.
  ratingScore: 20,
  // Being on a trending list right now. This is our only live signal, so it is
  // weighted heavily despite measuring activity on one site rather than sales.
  trendingNow: 20,
  // How many ratings the score rests on. A lot of ratings means a lot of readers.
  ratingsCount: 12,
  // Overall popularity percentile across everything BookRank tracks.
  popularity: 8,
  // Winning a notable prize or making a notable list.
  award: 6,
  // Recently published books are more likely to be what people are talking about.
  publicationRecency: 8,
  // Resembling other books that are doing well right now.
  similarToPopular: 8,
  // How much we trust the score. This one is a penalty, not a bonus: a score built on
  // very few ratings gets pulled back down rather than pushed up.
  lowConfidencePenalty: 12,
} as const;

// Extra information the scorer can use but that does not live on the book itself.
export interface TrendScoreContext {
  // Genre names common among the books currently doing well.
  // Used for the "similar to what is popular" factor.
  popularCategories?: Set<string>;
}

// Computes the score for one book.
export function computeTrendScore(book: Book, context: TrendScoreContext = {}): TrendScore {
  // Collect every factor that applies.
  const factors: TrendFactor[] = [];

  // Run each scorer. Each either pushes a factor or stays quiet when it has no data.
  scoreCategoryRank(book, factors);
  scoreRatingScore(book, factors);
  scoreTrendingNow(book, factors);
  scoreRatingsCount(book, factors);
  scorePopularity(book, factors);
  scoreAwards(book, factors);
  scorePublicationRecency(book, factors);
  scoreSimilarToPopular(book, context, factors);
  scoreConfidence(book, factors);

  // Add up and clamp to 0 to 100.
  const raw = factors.reduce((total, factor) => total + factor.points, 0);
  const value = Math.round(clamp(raw, 0, 100));

  // Biggest contributors first, which is the order the UI wants.
  factors.sort((a, b) => b.points - a.points);

  return { value, label: labelFor(value), factors };
}

// Scores a book's position in its category ranking.
// Rank 1 earns the full weight and the points fall away from there.
function scoreCategoryRank(book: Book, factors: TrendFactor[]): void {
  const ranking = book.ranking;
  // Most books are not ranked at all, which is normal and not worth a factor.
  if (!ranking || ranking.rank <= 0) return;

  // Treat the top 50 of a category as the meaningful range. Below that the difference
  // between rank 200 and rank 400 is not something a reader cares about.
  const fraction = clamp((51 - ranking.rank) / 50, 0, 1);

  // Say "of N" only when we know N. The single book endpoint does not return it.
  const position =
    ranking.outOf > 0
      ? `${ordinal(ranking.rank)} of ${ranking.outOf} in ${ranking.categoryDisplay}`
      : `${ordinal(ranking.rank)} in ${ranking.categoryDisplay}`;

  factors.push({
    key: "category-rank",
    label: `Ranked ${position}`,
    points: round(WEIGHTS.categoryRank * fraction),
  });
}

// Scores the rating itself.
//
// BookRank scores run 0 to 10 but in practice almost everything sits between 6 and 9.5,
// because a book nobody likes does not accumulate enough ratings to be scored at all.
// Mapping 6 to zero points spreads the real range across the whole weight instead of
// wasting most of it on scores that never occur.
function scoreRatingScore(book: Book, factors: TrendFactor[]): void {
  const ranking = book.ranking;

  // Use the BookRank score when we have it, since it blends several sites.
  if (ranking && ranking.score > 0) {
    const fraction = clamp((ranking.score - 6) / 3.5, 0, 1);
    factors.push({
      key: "rating-score",
      label: `Rated ${ranking.score.toFixed(2)} out of 10`,
      points: round(WEIGHTS.ratingScore * fraction),
    });
    return;
  }

  // Otherwise fall back to Google Books, which rates out of 5.
  // Only trust it when enough people voted: a single 5 star rating means nothing.
  const rating = book.averageRating;
  const count = book.ratingsCount ?? 0;
  if (rating === undefined || count < 10) return;

  // Map 3 stars to zero and 5 stars to full, for the same reason as above.
  const fraction = clamp((rating - 3) / 2, 0, 1);
  factors.push({
    key: "rating-score",
    label: `Rated ${rating.toFixed(1)} out of 5`,
    points: round(WEIGHTS.ratingScore * fraction),
  });
}

// Scores being on a trending list right now.
// This is the only factor carrying live information, so it matters more than its
// weight alone suggests: it is what separates this week's score from last month's.
function scoreTrendingNow(book: Book, factors: TrendFactor[]): void {
  const trending = book.trending;
  if (!trending || trending.position <= 0) return;

  // Treat the top 20 as the meaningful range.
  const fraction = clamp((21 - trending.position) / 20, 0, 1);

  // Say which window the list covers, because "trending today" and "trending this
  // week" mean noticeably different things to a reader.
  const window = trending.period === "daily" ? "today" : "this week";

  factors.push({
    key: "trending-now",
    label: `Number ${trending.position} most read ${window}`,
    points: round(WEIGHTS.trendingNow * fraction),
  });
}

// Scores how many people have rated the book.
//
// Rating counts span a huge range, from a handful to hundreds of thousands, so we use
// a logarithm. Without it one blockbuster would flatten every other book to zero.
function scoreRatingsCount(book: Book, factors: TrendFactor[]): void {
  // Prefer BookRank's count, which is pooled across several sites.
  const count = book.ranking?.ratings ?? book.ratingsCount ?? 0;
  if (count <= 0) return;

  // Treat 50,000 ratings as the top of the scale.
  const fraction = clamp(Math.log10(count + 1) / Math.log10(50000), 0, 1);

  factors.push({
    key: "ratings-count",
    label: `${formatCount(count)} ratings`,
    points: round(WEIGHTS.ratingsCount * fraction),
  });
}

// Scores overall popularity, as a percentile across everything BookRank tracks.
function scorePopularity(book: Book, factors: TrendFactor[]): void {
  const percentile = book.popularityPercentile;
  if (percentile === undefined || percentile <= 0) return;

  // Only mention it when it is actually notable. Telling a user a book is in the
  // 40th percentile is noise.
  if (percentile < 75) return;

  const fraction = clamp((percentile - 75) / 25, 0, 1);

  factors.push({
    key: "popularity",
    label: `More widely rated than ${percentile}% of books`,
    points: round(WEIGHTS.popularity * fraction),
  });
}

// Gives a bonus for prizes and notable lists.
function scoreAwards(book: Book, factors: TrendFactor[]): void {
  const awards = book.awards ?? [];
  if (awards.length === 0) return;

  // Two or more awards is as strong as this gets.
  const fraction = clamp(awards.length / 2, 0, 1);

  factors.push({
    key: "award",
    // Name the first one, since the detail page can list the rest.
    label: awards.length === 1 ? awards[0] : `${awards[0]} and ${awards.length - 1} more`,
    points: round(WEIGHTS.award * fraction),
  });
}

// Scores how recently the book was published.
function scorePublicationRecency(book: Book, factors: TrendFactor[]): void {
  // Pull the year out of whatever format the date arrived in.
  const year = parseYear(book.publishedDate);
  if (year === null) return;

  // How old the book is, in years.
  const age = new Date().getFullYear() - year;

  // Ignore anything that looks like bad data, such as a future date.
  if (age < 0) return;

  // Published this year or last gets the full bonus; gone by five years old.
  const fraction = clamp((5 - age) / 5, 0, 1);
  if (fraction === 0) return;

  factors.push({
    key: "publication-recency",
    label: age <= 0 ? "Published this year" : `Published ${year}`,
    points: round(WEIGHTS.publicationRecency * fraction),
  });
}

// Scores how much the book's genres overlap with what is doing well right now.
// This is what lets an unranked book still score reasonably in a hot genre.
function scoreSimilarToPopular(
  book: Book,
  context: TrendScoreContext,
  factors: TrendFactor[]
): void {
  const popular = context.popularCategories;
  if (!popular || popular.size === 0 || book.categories.length === 0) return;

  // Count how many of this book's categories are currently popular.
  const matches = book.categories.filter((category) => popular.has(category.toLowerCase()));
  if (matches.length === 0) return;

  // Two or more overlapping genres is as strong as this signal gets.
  const fraction = clamp(matches.length / 2, 0, 1);

  factors.push({
    key: "similar-to-popular",
    label: `In a genre that is popular now: ${matches[0]}`,
    points: round(WEIGHTS.similarToPopular * fraction),
  });
}

// Pulls the score back down when it rests on very few ratings.
//
// This is the one factor that can only subtract. BookRank publishes a confidence value
// alongside every score, and ignoring it would let a book with 51 ratings outrank one
// with 4,000 purely because its small sample happened to average higher.
function scoreConfidence(book: Book, factors: TrendFactor[]): void {
  const ranking = book.ranking;
  // No ranking means no confidence value, and nothing to correct.
  if (!ranking || ranking.score <= 0) return;

  const confidence = ranking.confidence;
  // Above 0.8 the sample is good enough that no correction is warranted.
  if (confidence >= 0.8) return;

  // Scale the penalty by how far below the threshold we are.
  const shortfall = clamp((0.8 - confidence) / 0.8, 0, 1);

  factors.push({
    key: "rating-confidence",
    label: `Based on relatively few ratings`,
    points: round(-WEIGHTS.lowConfidencePenalty * shortfall),
  });
}

// Builds the set of categories common among books that are doing well.
// Call this once with the trending or ranked list, then pass it into every
// computeTrendScore call.
export function buildPopularCategories(books: Book[], minimumBooks = 2): Set<string> {
  // Count how many books fall into each category.
  const counts = new Map<string, number>();
  for (const book of books) {
    for (const category of book.categories) {
      const key = category.toLowerCase();
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }

  // Keep only categories appearing on more than one book, so a single book's niche
  // genre does not count as a trend.
  const popular = new Set<string>();
  for (const [category, count] of counts) {
    if (count >= minimumBooks) popular.add(category);
  }
  return popular;
}

// Turns a score into the word the UI puts on the badge.
function labelFor(value: number): TrendScore["label"] {
  if (value >= 80) return "surging";
  if (value >= 60) return "hot";
  if (value >= 40) return "popular";
  if (value >= 20) return "steady";
  return "quiet";
}

// Turns 1 into "1st", 2 into "2nd" and so on.
function ordinal(value: number): string {
  // The teens are all "th", which the usual last-digit rule gets wrong.
  const lastTwo = value % 100;
  if (lastTwo >= 11 && lastTwo <= 13) return `${value}th`;

  switch (value % 10) {
    case 1:
      return `${value}st`;
    case 2:
      return `${value}nd`;
    case 3:
      return `${value}rd`;
    default:
      return `${value}th`;
  }
}

// Pulls a four digit year out of the various date formats Google Books returns.
function parseYear(date: string | undefined): number | null {
  if (!date) return null;
  // Match the first four digit run, covering "2024", "2024-05" and "2024-05-14".
  const match = date.match(/\d{4}/);
  if (!match) return null;
  const year = Number(match[0]);
  // Sanity check, since some records carry nonsense dates.
  return year >= 1400 && year <= new Date().getFullYear() + 1 ? year : null;
}

// Formats a big number for display, so 128394 reads as "128k".
function formatCount(count: number): string {
  if (count >= 1000000) return `${(count / 1000000).toFixed(1)}m`;
  if (count >= 1000) return `${Math.round(count / 1000)}k`;
  return String(count);
}

// Keeps a number inside a range.
function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

// Rounds to one decimal place, so the factor points stay readable in the response.
function round(value: number): number {
  return Math.round(value * 10) / 10;
}
