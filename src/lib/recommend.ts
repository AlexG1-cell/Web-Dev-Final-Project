// Works out which books to recommend alongside a book the user is looking at.
//
// The engine runs in three stages:
//
//   1. generate   gather candidates from several different angles
//   2. rank       merge duplicates, add up their reasons, sort by confidence
//   3. enrich     fetch Google Books metadata for the survivors only
//
// Enriching last matters. Each candidate costs a Google Books request, so gathering
// fifty candidates and enriching all of them would be fifty requests to show ten books.
// We rank first and enrich only what we are actually going to return.
//
// Every candidate carries the reasons it was picked, which the UI shows on the card.
// A book turning up for several reasons at once is a stronger match than one turning
// up for a single reason, and the scoring reflects that.

import {
  getAuthorBooks,
  getBookDetail,
  getRanking,
  getSeries,
  resolveToBookRank,
  slugify,
  type BookRankDetail,
} from "@/lib/bookrank";
import { searchBooks } from "@/lib/google-books";
import { enrichRankedBook } from "@/lib/match";
import { computeTrendScore } from "@/lib/trend-score";
import type { Book, Recommendation, RecommendationReason } from "@/types/book";

// How much each kind of connection is worth, from 0 to 1.
//
// These are the knobs to turn when recommendations feel wrong. A candidate's final
// score is the strongest single reason plus a smaller bonus for each additional one,
// so a book that is both by the same author and in the same series beats a book that
// is only one of those.
const REASON_WEIGHTS: Record<RecommendationReason["type"], number> = {
  // The next book in a series the user is already reading. The single most useful
  // recommendation we can make, so it outranks everything else.
  "same-series": 1.0,
  // BookRank's own "readers also rated highly" list. Built from real reading
  // behaviour rather than anything we inferred, so it is trusted heavily.
  "similar-on-bookrank": 0.85,
  // Another book by the same author.
  "same-author": 0.7,
  // A highly ranked book in the same category.
  "popular-in-genre": 0.55,
  // Shares a genre label with the seed book.
  "shared-genre": 0.45,
  // Shares a subject label.
  "shared-subject": 0.4,
  // Currently being read a lot.
  "trending-now": 0.35,
  // The weakest signal: words in common between titles or descriptions.
  "keyword-match": 0.25,
};

// How much each extra reason adds beyond the strongest one.
const EXTRA_REASON_BONUS = 0.08;

// How many candidates we enrich and return at most.
const DEFAULT_LIMIT = 10;

// A candidate before enrichment: just enough to rank it.
interface Candidate {
  // The BookRank slug, when this came from BookRank.
  slug?: string;
  // The Google Books volume id, when this came from Google.
  googleId?: string;
  // The title, used for display and for removing duplicates.
  title: string;
  // Every reason this book was put forward.
  reasons: RecommendationReason[];
  // The rating score out of 10, when we know it. Used to break ties.
  score?: number;
}

// Builds recommendations for one book.
export async function recommendFor(
  seed: Book,
  limit = DEFAULT_LIMIT
): Promise<{ recommendations: Recommendation[]; usedBookRank: boolean }> {
  // Find the seed book in BookRank. Everything good comes from this: the similar
  // list, the series and the author's other work all need a BookRank record.
  const detail = await resolveToBookRank(seed.title, seed.authors, seed.isbn13);

  // Gather candidates from every angle we have available.
  const candidates = new Map<string, Candidate>();

  // These do not depend on each other, so run them together.
  await Promise.all([
    addSimilar(candidates, detail),
    addSeries(candidates, detail),
    addSameAuthor(candidates, detail, seed),
    addGenrePeers(candidates, detail, seed),
    addGoogleSubjectMatches(candidates, seed),
  ]);

  // Never recommend the book the user is already looking at.
  removeSeed(candidates, seed, detail);

  // Rank what we found.
  const ranked = [...candidates.values()]
    .map((candidate) => ({ candidate, score: scoreCandidate(candidate) }))
    .sort((a, b) => {
      // Highest confidence first.
      if (b.score !== a.score) return b.score - a.score;
      // Break ties on the rating score, so the better book wins.
      return (b.candidate.score ?? 0) - (a.candidate.score ?? 0);
    })
    .slice(0, limit);

  // Fetch full metadata for the survivors only.
  const recommendations = await enrichCandidates(ranked);

  return { recommendations, usedBookRank: detail !== null };
}

// Builds recommendations from several books at once, for a signed-in user.
//
// The approach: take a few books the user has shown they like, get recommendations
// for each, then merge. A book suggested by more than one of their books is a better
// bet than one suggested by a single book, so those rise to the top.
//
// Anything already in their library is removed, because recommending a book someone
// has already saved is the fastest way to look useless.
export async function recommendFromLibrary(
  seeds: Book[],
  alreadySavedIds: Set<string>,
  limit = DEFAULT_LIMIT
): Promise<Recommendation[]> {
  // Nothing to work from.
  if (seeds.length === 0) return [];

  // Get recommendations for each seed. Ask for more than we need from each, since
  // merging and filtering will remove a lot.
  const perSeed = Math.max(Math.ceil((limit * 2) / seeds.length), 4);

  const results = await Promise.allSettled(
    seeds.map((seed) => recommendFor(seed, perSeed))
  );

  // Merge everything into one list, keyed by book id.
  const merged = new Map<string, { recommendation: Recommendation; seedCount: number }>();

  for (let index = 0; index < results.length; index += 1) {
    const outcome = results[index];
    if (outcome.status !== "fulfilled") {
      // One seed failing should not empty the whole panel.
      console.error("[recommend] seed failed:", outcome.reason);
      continue;
    }

    for (const recommendation of outcome.value.recommendations) {
      const id = recommendation.book.id;

      // Drop anything already on a shelf.
      if (alreadySavedIds.has(id)) continue;

      const existing = merged.get(id);
      if (!existing) {
        merged.set(id, { recommendation, seedCount: 1 });
        continue;
      }

      // Seen from another seed too. Count it and keep any reason we do not have,
      // so the card can say it was suggested by two different books.
      existing.seedCount += 1;
      for (const reason of recommendation.reasons) {
        if (!existing.recommendation.reasons.some((other) => other.type === reason.type)) {
          existing.recommendation.reasons.push(reason);
        }
      }
      // Keep the better score of the two.
      existing.recommendation.score = Math.max(
        existing.recommendation.score,
        recommendation.score
      );
    }
  }

  // Score and sort. Being suggested by several of the user's books is a strong
  // signal, so it gets a real boost rather than just breaking ties.
  return [...merged.values()]
    .map(({ recommendation, seedCount }) => ({
      ...recommendation,
      score: Math.min(recommendation.score + (seedCount - 1) * 0.15, 1),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

// Adds BookRank's own "readers also rated highly" list.
async function addSimilar(
  candidates: Map<string, Candidate>,
  detail: BookRankDetail | null
): Promise<void> {
  if (!detail) return;

  for (const entry of detail.similar) {
    add(candidates, {
      slug: entry.slug,
      title: entry.title,
      score: entry.score,
      reasons: [
        {
          type: "similar-on-bookrank",
          value: detail.title,
          label: `Readers of ${detail.title} rate this highly`,
        },
      ],
    });
  }
}

// Adds the other books in the same series.
async function addSeries(
  candidates: Map<string, Candidate>,
  detail: BookRankDetail | null
): Promise<void> {
  // Only worth doing when the seed is part of a series.
  if (!detail?.series?.title) return;

  // The series endpoint is keyed by slug, which we derive from the title.
  const series = await getSeries(slugify(detail.series.title));
  if (!series) return;

  // Where the seed sits in the series, so we can tell "next" from "earlier".
  const seedPosition = detail.series.position;

  for (const volume of series.volumes) {
    // Skip the seed itself.
    if (volume.slug === detail.slug) continue;

    // Work out how to describe this volume relative to where the reader is.
    // "Next in the series" is a much stronger call to action than "also in the
    // series", so it is worth getting the wording right.
    let label: string;
    if (seedPosition !== undefined && volume.position !== undefined) {
      if (volume.position === seedPosition + 1) {
        label = `Next in ${series.title}`;
      } else if (volume.position < seedPosition) {
        label = `Earlier in ${series.title}, book ${volume.position}`;
      } else {
        label = `Book ${volume.position} of ${series.title}`;
      }
    } else {
      label = `Part of ${series.title}`;
    }

    add(candidates, {
      slug: volume.slug,
      title: volume.title,
      score: volume.score,
      reasons: [{ type: "same-series", value: series.title, label }],
    });
  }
}

// Adds other books by the same author.
async function addSameAuthor(
  candidates: Map<string, Candidate>,
  detail: BookRankDetail | null,
  seed: Book
): Promise<void> {
  // Prefer BookRank's author list, which comes with scores so we can rank it.
  if (detail?.author) {
    const books = await getAuthorBooks(slugify(detail.author));
    for (const book of books) {
      // Skip the seed.
      if (book.slug === detail.slug) continue;
      add(candidates, {
        slug: book.slug,
        title: book.title,
        score: book.score,
        reasons: [
          { type: "same-author", value: detail.author, label: `Also by ${detail.author}` },
        ],
      });
    }
    return;
  }

  // The seed is not in BookRank, so fall back to searching Google Books by author.
  const author = seed.authors[0];
  if (!author) return;

  const { books } = await searchBooks({
    query: author,
    field: "author",
    limit: 8,
    langRestrict: "en",
  }).catch(() => ({ books: [], total: 0 }));

  for (const book of books) {
    if (book.id === seed.id) continue;
    add(candidates, {
      googleId: book.id,
      title: book.title,
      reasons: [{ type: "same-author", value: author, label: `Also by ${author}` }],
    });
  }
}

// Adds highly ranked books from the same category.
async function addGenrePeers(
  candidates: Map<string, Candidate>,
  detail: BookRankDetail | null,
  seed: Book
): Promise<void> {
  // Use the seed's own ranked category when it has one, otherwise guess from its
  // Google Books genres.
  const category = detail?.ranking?.category ?? guessCategory(seed);
  if (!category) return;

  // Take a slice of the top of that category.
  const ranked = await getRanking(category, 12).catch(() => []);
  const display = ranked[0]?.ranking.categoryDisplay ?? category;

  for (const entry of ranked) {
    if (entry.slug === detail?.slug) continue;
    add(candidates, {
      slug: entry.slug,
      title: entry.title,
      score: entry.ranking.score,
      reasons: [
        {
          type: "popular-in-genre",
          value: display,
          label: `Highly rated in ${display}`,
        },
      ],
    });
  }
}

// Adds books sharing a genre label, straight from Google Books.
//
// This is the only generator that works when the seed is in neither BookRank nor a
// series, which is the common case for an ordinary search result. Without it, most
// books would have no recommendations at all.
async function addGoogleSubjectMatches(
  candidates: Map<string, Candidate>,
  seed: Book
): Promise<void> {
  // Use the first genre label, which is usually the broadest and most useful.
  const genre = seed.categories[0];
  if (!genre) return;

  // Google writes genres as a full path, e.g.
  // "FICTION / Science Fiction / Action & Adventure". Printing that on a card looks
  // terrible, so keep the most specific segment for display while still searching
  // on the full label, which gives better results.
  const genreLabel = tidyGenre(genre);

  const { books } = await searchBooks({
    query: genre,
    field: "subject",
    limit: 10,
    langRestrict: "en",
  }).catch(() => ({ books: [], total: 0 }));

  for (const book of books) {
    // Skip the seed and anything with no rating, since a subject search returns a
    // lot of obscure material and the rating is our only quality filter here.
    if (book.id === seed.id) continue;
    if (book.averageRating === undefined) continue;

    add(candidates, {
      googleId: book.id,
      title: book.title,
      reasons: [{ type: "shared-genre", value: genreLabel, label: `Also in ${genreLabel}` }],
    });
  }
}

// Turns Google's full genre path into something worth showing a reader.
//
// "FICTION / Science Fiction / Action & Adventure" becomes "Action & Adventure",
// which is both shorter and more specific than the part before it.
function tidyGenre(genre: string): string {
  const segments = genre.split("/").map((part) => part.trim()).filter(Boolean);
  const last = segments[segments.length - 1] ?? genre;

  // Google shouts the top level label, so "FICTION" would come through in capitals
  // when there is only one segment. Convert that to ordinary case.
  if (last === last.toUpperCase() && last.length > 1) {
    return last.charAt(0) + last.slice(1).toLowerCase();
  }
  return last;
}

// Adds a candidate, merging its reasons when we have seen the book before.
function add(candidates: Map<string, Candidate>, candidate: Candidate): void {
  // Key on the slug or Google id when we have one, falling back to the title.
  const key = candidate.slug ?? candidate.googleId ?? normalize(candidate.title);

  // Look for the same book already in the list.
  //
  // Checking the key alone is not enough. Google Books issues a separate volume id
  // to every edition, so one book comes back under several ids and the user ends up
  // seeing the same title twice in one panel. So we also compare normalised titles,
  // which is what actually catches it.
  let existing = candidates.get(key);
  if (!existing) {
    const title = normalize(candidate.title);
    for (const other of candidates.values()) {
      if (normalize(other.title) === title) {
        existing = other;
        break;
      }
    }
  }

  if (!existing) {
    candidates.set(key, candidate);
    return;
  }

  // Already seen, so merge. Keep any reason type we do not already have: two
  // "same-author" reasons add nothing, but author plus series is real information.
  for (const reason of candidate.reasons) {
    if (!existing.reasons.some((other) => other.type === reason.type)) {
      existing.reasons.push(reason);
    }
  }

  // Fill in anything the earlier version was missing.
  existing.slug ??= candidate.slug;
  existing.googleId ??= candidate.googleId;
  existing.score ??= candidate.score;
}

// Removes the seed book from the candidates, in case it came back from a generator.
//
// Worth being thorough here: recommending the book the user is already reading looks
// broken, and the seed can arrive under its slug, its Google id or just its title.
function removeSeed(
  candidates: Map<string, Candidate>,
  seed: Book,
  detail: BookRankDetail | null
): void {
  const seedTitle = normalize(seed.title);

  for (const [key, candidate] of candidates) {
    const sameSlug = detail?.slug && candidate.slug === detail.slug;
    const sameGoogleId = candidate.googleId === seed.id;
    const sameTitle = normalize(candidate.title) === seedTitle;

    if (sameSlug || sameGoogleId || sameTitle) {
      candidates.delete(key);
    }
  }
}

// Turns a candidate's reasons into a single confidence from 0 to 1.
//
// The strongest reason sets the floor and each additional one adds a little. We do
// not simply add the weights up, because three weak reasons should not beat one
// strong one: being in the same series matters more than sharing three genre labels.
function scoreCandidate(candidate: Candidate): number {
  if (candidate.reasons.length === 0) return 0;

  // The strongest reason.
  const weights = candidate.reasons.map((reason) => REASON_WEIGHTS[reason.type] ?? 0.2);
  const strongest = Math.max(...weights);

  // A small bonus per additional reason.
  const bonus = (candidate.reasons.length - 1) * EXTRA_REASON_BONUS;

  // Never let the bonus push a weak match above a strong one on its own.
  return Math.min(strongest + bonus, 1);
}

// Fetches full metadata for the candidates that survived ranking.
async function enrichCandidates(
  ranked: { candidate: Candidate; score: number }[]
): Promise<Recommendation[]> {
  const recommendations: Recommendation[] = [];

  // In small batches, so we are not firing a dozen Google Books requests at once.
  const batchSize = 4;
  for (let index = 0; index < ranked.length; index += batchSize) {
    const batch = ranked.slice(index, index + batchSize);

    const settled = await Promise.allSettled(
      batch.map(async ({ candidate, score }) => {
        const book = await toBook(candidate);
        if (!book) return null;
        return {
          book: { ...book, trendScore: computeTrendScore(book) },
          reasons: candidate.reasons,
          score: Math.round(score * 100) / 100,
        } satisfies Recommendation;
      })
    );

    for (const outcome of settled) {
      if (outcome.status === "fulfilled" && outcome.value) {
        recommendations.push(outcome.value);
      } else if (outcome.status === "rejected") {
        // One candidate failing should not empty the whole panel.
        console.error("[recommend] candidate enrichment failed:", outcome.reason);
      }
    }
  }

  return recommendations;
}

// Turns one candidate into a full Book.
async function toBook(candidate: Candidate): Promise<Book | null> {
  // A BookRank candidate goes through the usual join, which gives us the ranking
  // badge as well as the Google Books metadata.
  if (candidate.slug) {
    const detail = await getBookDetail(candidate.slug);
    if (detail?.ranking) {
      return enrichRankedBook({
        slug: detail.slug,
        title: detail.title,
        author: detail.author,
        year: detail.year,
        ranking: detail.ranking,
      });
    }

    // In BookRank but not ranked, so there is no ranking to attach. Go straight to
    // Google Books using the volume id BookRank gave us.
    if (detail?.googleBooksId) {
      const { books } = await searchBooks({
        query: detail.title,
        field: "title",
        limit: 1,
        langRestrict: "en",
      }).catch(() => ({ books: [], total: 0 }));
      return books[0] ?? null;
    }
  }

  // A Google candidate is already most of the way there, but we only kept its id
  // and title, so search for it properly.
  if (candidate.googleId) {
    const { books } = await searchBooks({
      query: candidate.title,
      field: "title",
      limit: 1,
      langRestrict: "en",
    }).catch(() => ({ books: [], total: 0 }));
    return books[0] ?? null;
  }

  return null;
}

// Guesses a BookRank category from a book's Google Books genre labels.
//
// Google's labels are broad ("Fiction", "Juvenile Fiction") and BookRank's are
// specific ("fantasy", "young-adult"), so this is a rough mapping of the overlaps
// that actually come up. Anything unmatched returns null and the genre-peer
// generator simply does not run.
function guessCategory(seed: Book): string | null {
  // Everything the book is labelled with, lowercased, as one string to search.
  const labels = seed.categories.join(" ").toLowerCase();

  // Ordered most specific first, so "juvenile fiction" is caught before "fiction".
  const mappings: [string, string][] = [
    ["fantasy", "fantasy"],
    ["science fiction", "science-fiction"],
    ["mystery", "crime"],
    ["detective", "crime"],
    ["true crime", "true-crime"],
    ["thriller", "thriller"],
    ["horror", "horror"],
    ["romance", "romance"],
    ["young adult", "young-adult"],
    ["juvenile fiction", "middle-grade"],
    ["biography", "biography"],
    ["history", "history"],
    ["business", "business"],
    ["economics", "economics"],
    ["self-help", "self-help"],
    ["psychology", "psychology"],
    ["philosophy", "philosophy"],
    ["science", "popular-science"],
    ["poetry", "poetry"],
    ["comics", "comics"],
    ["graphic novel", "graphic-novels"],
    ["literary", "literary-fiction"],
    ["fiction", "literary-fiction"],
  ];

  for (const [needle, category] of mappings) {
    if (labels.includes(needle)) return category;
  }

  return null;
}

// Lowercases and strips punctuation, so title comparisons survive a stray colon.
function normalize(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}
