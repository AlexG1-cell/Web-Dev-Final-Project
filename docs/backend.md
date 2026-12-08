# BookMatch backend

What exists, how to run it, and what the frontend can rely on.

## Data sources

The project proposal planned to use the **New York Times Books API** for bestseller data.
Nobody in the group could create a developer account — registration returned "your email has
not been allowlisted" for every one of us — so it was replaced. Three sources now:

| Source | Gives us | Key needed |
| --- | --- | --- |
| [Google Books](https://developers.google.com/books) | covers, descriptions, genres, ISBNs, preview links | yes |
| [BookRank](https://openbookrank.com) | category rankings, rating scores, awards, series, similar books | **no** |
| [Open Library](https://openlibrary.org) | what people are reading right now | **no** |

Two of the three need no key or account at all. That was deliberate after being blocked twice.

### What changed because of the swap

- **No sales data anywhere.** Nothing in the app should be labelled a bestseller. BookRank
  ranks by *rating*, Open Library by *reader activity*. Neither measures copies sold.
- **No week-to-week movement.** The old score used bestseller rank, weeks on list and rank
  change. None of that exists now. BookRank is a monthly snapshot; the only live signal in
  the whole system is the Open Library trending position.
- **Rankings are sparse.** BookRank covers about 15,900 books and ranks roughly a third of
  them. Most books a user searches for will have no ranking. This is expected, not a bug.
- **BookRank is CC BY 4.0.** Attribution is required wherever a score or rank is displayed.
  `/api/trending` and `/api/books/[id]` both return the exact wording to show.

## Setup

```powershell
npm install
```

Copy `.env.local.example` to `.env.local` and add a Google Books key. Then:

```powershell
npm run check-keys
```

That makes one real request to each of the three sources and says what is wrong if any
fails. It never prints a key. Once it passes:

```powershell
npm run dev
```

Checks: `npm run typecheck`, `npm run lint`, `npm run build`.

## Layout

| Path | What it does |
| --- | --- |
| `src/types/book.ts` | Every shared type. The contract between backend, frontend and UI. |
| `src/lib/env.ts` | Reads environment variables. The only file touching `process.env`. |
| `src/lib/api.ts` | Response envelope and error handling. Every route returns through here. |
| `src/lib/http.ts` | `fetch` wrapper with a timeout and clear upstream errors. |
| `src/lib/google-books.ts` | Google Books client, normalized to our `Book` shape. |
| `src/lib/bookrank.ts` | BookRank client. Rankings, scores, awards, series, similar. |
| `src/lib/open-library.ts` | Open Library client. The live trending lists. |
| `src/lib/match.ts` | Joins all three sources into one `Book`. |
| `src/lib/trend-score.ts` | The BookMatch score and its factors. |
| `src/app/api/**` | The route handlers. |

## Response shape

Success: `{ "ok": true, "data": ..., "meta": { ... } }`
Failure: `{ "ok": false, "error": { "code": ..., "message": ..., "fields": { ... } } }`

Error codes: `bad-request`, `unauthorized`, `forbidden`, `not-found`, `rate-limited`,
`upstream-error`, `config-error`, `internal-error`.

`message` is always safe to show a user. `fields` only appears on validation failures.

## Routes

### `GET /api/search`

| Parameter | Values | Default |
| --- | --- | --- |
| `q` | the search text, required | — |
| `field` | `all`, `title`, `author`, `subject`, `isbn` | `all` |
| `limit` | 1 to 40 | 20 |
| `offset` | 0 to 1000 | 0 |
| `sort` | `relevance`, `newest`, `rating`, `date` | `relevance` |
| `genre`, `author` | substring match | — |
| `minRating` | 0 to 5 | — |
| `from` / `to` | publication year range | — |

Returns `Book[]`.

### `GET /api/trending`

| Parameter | Values | Default |
| --- | --- | --- |
| `view` | `trending`, `ranked`, `both` | `both` |
| `category` | `fantasy`, `science-fiction`, `crime`, `literary-fiction`, `young-adult`, `business` | all |
| `period` | `daily`, `weekly` | `weekly` |
| `limit` | 1 to 20 | 10 |

Returns `{ trending: Book[], ranked: { category, display, books }[], attribution }`.

**These two lists mean different things and the UI must say so.** `trending` is what people
are reading this week. `ranked` is what is best rated in a category, from a monthly snapshot.
Presenting them identically would be misleading.

Neither list is re-sorted by our own score — BookRank and Open Library already ordered them,
and re-ordering a list whose badges say "3rd in Fantasy" would make the numbers jump around.

### `GET /api/recommendations`

| Parameter | Values | Default |
| --- | --- | --- |
| `bookId` | a Google Books volume id, required | — |
| `limit` | 1 to 20 | 10 |

Returns `{ recommendations: Recommendation[], attribution }`, strongest match first.
Each recommendation carries `book`, `score` (0 to 1) and `reasons`.

Candidates come from five angles, merged: BookRank's own "readers also rated highly"
list, other books in the same series, other books by the author, highly ranked books in
the same category, and a Google Books genre search. A book found by several angles at
once scores higher than one found by a single angle, so the strongest reason sets the
floor and each extra reason adds a little.

The reason weights sit in `REASON_WEIGHTS` at the top of `src/lib/recommend.ts`. Series
is weighted highest, because "next in the series you are reading" is the most useful
recommendation there is.

Only the books that survive ranking are enriched with Google Books metadata, so asking
for 10 does not cost 50 upstream requests.

**`reasons` is an array and often has more than one entry.** The card should show the
strongest one or two, not all of them.

### `GET /api/books/[id]`

The `id` is a Google Books volume id. Returns `{ book, attribution }`, the book carrying
`trendScore`, plus `ranking`, `trending`, `series`, `awards` and `popularityPercentile`
where they exist.

Books our sources know but Google does not get a made-up id starting `bookrank:` or
`openlibrary:`. Those have no detail page and this route rejects them. **The frontend must
not link to a detail page for an id with either prefix.**

## Things the frontend needs to know

- **Almost every field on `Book` is optional**, `ranking` and `trending` especially. Most
  books have neither. Every component needs a defined look for the missing case.
- **`authors` and `categories` are always arrays**, empty rather than absent.
- **`publishedDate` is not parseable.** It can be `2024`, `2024-05` or `2024-05-14`. Do not
  hand it to `new Date()`.
- **Two different rating scales.** `ranking.score` is out of 10 (BookRank, pooled across
  sites). `averageRating` is out of 5 (Google Books). Do not mix them in one component.
- **`ranking.outOf` is 0 on the detail route** — the single-book endpoint does not report
  category size. Hide the "of N" when it is 0.
- **`ranking.confidence` matters.** Below 0.8 the score rests on few ratings; the trend score
  already penalises this, and the UI should probably show a quieter badge too.
- **`sort=rating` and `sort=date` sort the current page, not the whole result set.** Google
  only orders by relevance or newest. A real limitation, not a frontend bug.
- **`trendScore.factors` is already sorted biggest first.** Take the top two or three.
- **A book's score on the detail page can be a few points below its score on the home page.**
  The "popular genre" factor needs the full trending set, which the detail route does not
  fetch. Expected.

## Not built yet

- `/api/recommendations/personal`, built from a signed-in user's library and ratings.
  Needs Firebase first.
- Firebase Admin, auth verification, Firestore access
- `/api/library`, `/api/ratings`, `/api/dashboard`
- Firestore security rules
- Tests on the trend score

## Tuning the score

All weights sit in one object at the top of `src/lib/trend-score.ts`. They total more than
100 on purpose; the final value is clamped to 0–100.

Category rank 30, rating score 20, trending now 20, ratings count 12, popularity 8,
publication recency 8, similar-to-popular 8, award 6, and a low-confidence **penalty** of up
to 12. That last one is the only factor that subtracts: without it a book with 51 ratings
could outrank one with 4,000 because its small sample happened to average higher.
