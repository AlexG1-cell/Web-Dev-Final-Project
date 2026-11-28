// Works out the BookMatch trend score: a 0 to 100 number saying how popular a book is right now.
//
// The score is not a measurement of anything real. It is an opinion we assembled from the
// data the two APIs give us, which is exactly what the project proposal describes. What
// matters is that it is consistent, explainable, and easy to tune.
//
// Every factor returns points plus a sentence explaining itself, so the UI can show the
// user why a book scored what it did instead of printing a bare number.

import type { Book, TrendFactor, TrendScore } from "@/types/book";

// How much each factor can contribute at most.
// These are the knobs to turn when the scores feel wrong. They add up to more than 100
// on purpose, because almost no book scores well on everything, and the total is clamped.
const WEIGHTS = {
  // Being high on a bestseller list is the strongest signal we have.
  bestsellerRank: 40,
  // Some lists are broader than others, so a fiction bestseller means more reach.
  listCategory: 5,
  // Staying on the list for a long time shows durable popularity.
  weeksOnList: 15,
  // Arriving on the list this week is the clearest sign of something surging.
  newToList: 15,
  // A lot of ratings means a lot of readers, even if the book is old.
  ratingsCount: 15,
  // A high average rating, but only trusted when enough people voted.
  averageRating: 10,
  // Recently published books are more likely to be what people are talking about.
  publicationRecency: 10,
  // Resembling other currently popular books.
  similarToPopular: 10,
} as const;

// Extra information the scorer can use but that does not live on the book itself.
export interface TrendScoreContext {
  // Genre names that are common among the books currently on the bestseller lists.
  // Used for the "similar to what is popular" factor.
  popularCategories?: Set<string>;
}

// Computes the trend score for one book.
export function computeTrendScore(book: Book, context: TrendScoreContext = {}): TrendScore {
  // Collect every factor that applies to this book.
  const factors: TrendFactor[] = [];

  // Run each scorer. Each one either pushes a factor or stays quiet when it has no data.
  scoreBestsellerRank(book, factors);
  scoreListCategory(book, factors);
  scoreWeeksOnList(book, factors);
  scoreNewToList(book, factors);
  scoreRatingsCount(book, factors);
  scoreAverageRating(book, factors);
  scorePublicationRecency(book, factors);
  scoreSimilarToPopular(book, context, factors);

  // Add up the points and keep the result inside 0 to 100.
  const raw = factors.reduce((total, factor) => total + factor.points, 0);
  const value = Math.round(clamp(raw, 0, 100));

  // Sort the factors so the biggest contributors come first, which is the order the UI wants.
  factors.sort((a, b) => b.points - a.points);

  return { value, label: labelFor(value), factors };
}

// Scores a book's position on its bestseller list.
// Rank 1 earns the full weight and the points fall away smoothly from there.
function scoreBestsellerRank(book: Book, factors: TrendFactor[]): void {
  const bestseller = book.bestseller;
  // Not on a list, so this factor does not apply.
  if (!bestseller || bestseller.rank <= 0) return;

  // Treat rank 1 as 1 and rank 15 as near 0. Most NYT lists run to 15.
  const fraction = clamp((16 - bestseller.rank) / 15, 0, 1);

  factors.push({
    key: "bestseller-rank",
    label: `Number ${bestseller.rank} on ${bestseller.listNameDisplay}`,
    points: round(WEIGHTS.bestsellerRank * fraction),
  });
}

// Gives a small bonus for being on one of the broad, high profile lists.
function scoreListCategory(book: Book, factors: TrendFactor[]): void {
  const bestseller = book.bestseller;
  if (!bestseller) return;

  // The two hardcover lists are the ones most people mean by "the bestseller list".
  const headline =
    bestseller.listName === "hardcover-fiction" ||
    bestseller.listName === "hardcover-nonfiction" ||
    bestseller.listName === "combined-print-and-e-book-fiction" ||
    bestseller.listName === "combined-print-and-e-book-nonfiction";

  factors.push({
    key: "list-category",
    label: headline
      ? `On a headline list: ${bestseller.listNameDisplay}`
      : `On the ${bestseller.listNameDisplay} list`,
    points: headline ? WEIGHTS.listCategory : round(WEIGHTS.listCategory * 0.5),
  });
}

// Scores how long the book has held its place.
// This tops out deliberately: 30 weeks and 80 weeks both mean "a long time".
function scoreWeeksOnList(book: Book, factors: TrendFactor[]): void {
  const weeks = book.bestseller?.weeksOnList ?? 0;
  if (weeks <= 1) return;

  // Treat 26 weeks, half a year, as the point where this factor is maxed out.
  const fraction = clamp(weeks / 26, 0, 1);

  factors.push({
    key: "weeks-on-list",
    label: `${weeks} weeks on the list`,
    points: round(WEIGHTS.weeksOnList * fraction),
  });
}

// Rewards books that just arrived or climbed, which is the clearest "trending now" signal.
function scoreNewToList(book: Book, factors: TrendFactor[]): void {
  const bestseller = book.bestseller;
  if (!bestseller) return;

  // Brand new to the list gets the full bonus.
  if (bestseller.rankChange === "new") {
    factors.push({
      key: "new-to-list",
      label: "New on the list this week",
      points: WEIGHTS.newToList,
    });
    return;
  }

  // Climbing gets a partial bonus, scaled by how many places it moved.
  if (bestseller.rankChange === "up") {
    const places = bestseller.rankLastWeek - bestseller.rank;
    const fraction = clamp(places / 5, 0.2, 1);
    factors.push({
      key: "new-to-list",
      label: `Up ${places} ${places === 1 ? "place" : "places"} from last week`,
      points: round(WEIGHTS.newToList * 0.6 * fraction),
    });
    return;
  }

  // Falling costs a little, so a book sliding down does not look as hot as one holding steady.
  if (bestseller.rankChange === "down") {
    const places = bestseller.rank - bestseller.rankLastWeek;
    factors.push({
      key: "new-to-list",
      label: `Down ${places} ${places === 1 ? "place" : "places"} from last week`,
      points: round(-Math.min(places, 5)),
    });
  }
}

// Scores how many people have rated the book.
// Rating counts span a huge range, from a handful to hundreds of thousands, so we use a
// logarithm. Without it, one blockbuster would flatten every other book's score to zero.
function scoreRatingsCount(book: Book, factors: TrendFactor[]): void {
  const count = book.ratingsCount ?? 0;
  if (count <= 0) return;

  // Treat 100,000 ratings as the top of the scale.
  const fraction = clamp(Math.log10(count + 1) / Math.log10(100000), 0, 1);

  factors.push({
    key: "ratings-count",
    label: `${formatCount(count)} ratings`,
    points: round(WEIGHTS.ratingsCount * fraction),
  });
}

// Scores the average rating, but only when enough people voted to mean anything.
// A single 5 star rating is not evidence of a good book.
function scoreAverageRating(book: Book, factors: TrendFactor[]): void {
  const rating = book.averageRating;
  const count = book.ratingsCount ?? 0;
  if (rating === undefined || count < 10) return;

  // Map 3 stars to no points and 5 stars to full points, since almost nothing
  // on Google Books averages below 3 and treating 0 as the floor wastes the range.
  const fraction = clamp((rating - 3) / 2, 0, 1);

  factors.push({
    key: "average-rating",
    label: `Rated ${rating.toFixed(1)} out of 5`,
    points: round(WEIGHTS.averageRating * fraction),
  });
}

// Scores how recently the book was published.
function scorePublicationRecency(book: Book, factors: TrendFactor[]): void {
  // Pull the year out of whatever format the date arrived in.
  const year = parseYear(book.publishedDate);
  if (year === null) return;

  // Work out how old the book is in years.
  const age = new Date().getFullYear() - year;

  // Ignore anything that looks like bad data, such as a future date.
  if (age < 0) return;

  // Published this year or last gets the full bonus; the bonus is gone by five years old.
  const fraction = clamp((5 - age) / 5, 0, 1);
  if (fraction === 0) return;

  factors.push({
    key: "publication-recency",
    label: age <= 0 ? "Published this year" : `Published ${year}`,
    points: round(WEIGHTS.publicationRecency * fraction),
  });
}

// Scores how much the book's genres overlap with what is popular right now.
// This is what lets a non-bestseller still score reasonably when it sits in a hot genre.
function scoreSimilarToPopular(
  book: Book,
  context: TrendScoreContext,
  factors: TrendFactor[]
): void {
  const popular = context.popularCategories;
  if (!popular || popular.size === 0 || book.categories.length === 0) return;

  // Count how many of this book's categories are currently popular.
  const matches = book.categories.filter((category) =>
    popular.has(category.toLowerCase())
  );
  if (matches.length === 0) return;

  // Two or more overlapping genres is as strong as this signal gets.
  const fraction = clamp(matches.length / 2, 0, 1);

  factors.push({
    key: "similar-to-popular",
    label: `In a genre that is popular now: ${matches[0]}`,
    points: round(WEIGHTS.similarToPopular * fraction),
  });
}

// Builds the set of categories that are common among currently popular books.
// Call this once with the trending list, then pass it into every computeTrendScore call.
export function buildPopularCategories(trending: Book[], minimumBooks = 2): Set<string> {
  // Count how many trending books fall into each category.
  const counts = new Map<string, number>();
  for (const book of trending) {
    for (const category of book.categories) {
      const key = category.toLowerCase();
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }

  // Keep only the categories that show up on more than one trending book,
  // so a single book's niche genre does not count as a trend.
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

// Pulls a four digit year out of the various date formats Google Books returns.
function parseYear(date: string | undefined): number | null {
  if (!date) return null;
  // Match the first four digit run, which covers "2024", "2024-05" and "2024-05-14".
  const match = date.match(/\d{4}/);
  if (!match) return null;
  const year = Number(match[0]);
  // Sanity check the result, since some records carry nonsense dates.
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
