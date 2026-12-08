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

Copy `.env.local.example` to `.env.local` and fill it in. Two separate things go in there:

- `GOOGLE_BOOKS_API_KEY` — needed by search, trending and the detail route.
- `FIREBASE_SERVICE_ACCOUNT_JSON` — needed by anything tied to a signed-in user.
  The whole service account JSON on one line. See "Accounts and data" below.

Neither one stops the other from working. With no Firebase credentials the public
routes behave normally and the account routes return `config-error`. With no Google
Books key it is the other way round. Then:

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
| `src/lib/recommend.ts` | Builds recommendations from a seed book or a whole library. |
| `src/lib/firebase-admin.ts` | Starts the Admin SDK once and names every Firestore path. |
| `src/lib/auth.ts` | Turns an `Authorization` header into a verified user id. |
| `src/lib/user-data.ts` | Every Firestore read and write. Routes never query directly. |
| `src/app/api/**` | The route handlers. |
| `firestore.rules` | Security rules. Deployed to Firebase, not used by Next.js. |
| `firestore.indexes.json` | The one composite index the library query needs. |

## Response shape

Success: `{ "ok": true, "data": ..., "meta": { ... } }`
Failure: `{ "ok": false, "error": { "code": ..., "message": ..., "fields": { ... } } }`

Error codes: `bad-request`, `unauthorized`, `forbidden`, `not-found`, `rate-limited`,
`upstream-error`, `config-error`, `internal-error`.

`message` is always safe to show a user. `fields` only appears on validation failures.

## Accounts and data

Firebase does two jobs here, and they are worth keeping apart in your head.

**Auth** proves who the caller is. The frontend signs the user in with the Firebase
client SDK, gets an ID token, and sends it on every request to a route that needs one:

```
Authorization: Bearer <firebase id token>
```

The backend verifies that token with the Admin SDK and gets a user id out of it. That
is the only way a request gets a user id. **A uid in the body, the query string or any
other header is ignored.** Sending one is not an error, it simply does nothing — the
route reads the verified token and nothing else. There is no way to ask for another
user's shelf.

ID tokens expire after an hour. `getIdToken()` from the client SDK refreshes
automatically, so call it before each request rather than holding one in a variable.
An expired token comes back as `unauthorized` with a message that says to sign in
again; treat that as "refresh and retry once", not as "signed out".

**Firestore** stores the data, under one document per user:

```
users/{uid}/library/{bookId}                  a saved book and its shelf
users/{uid}/ratings/{bookId}                  one to five stars
users/{uid}/recommendationHistory/{autoId}    what we have already suggested
```

The document id inside `library` and `ratings` is the Google Books volume id, so a
book cannot be saved or rated twice. Saving again updates the existing entry.

Routes never touch Firestore directly. Every read and write goes through
`src/lib/user-data.ts`, and the paths are named once in `src/lib/firebase-admin.ts`
rather than written as strings in a dozen places.

### Server credentials

The server needs a service account, which is a different thing from the
`NEXT_PUBLIC_FIREBASE_*` values the browser needs. Firebase console → project
settings → service accounts → generate new private key. That downloads a JSON file.
Its whole contents go in `.env.local` as `FIREBASE_SERVICE_ACCOUNT_JSON`, on one line.

That file is a credential. It does not go in the repository, it does not go in a
chat message, and it is not the same as an API key — it can read and write every
user's data and it bypasses the security rules.

Without it, the four account routes return `config-error` and say accounts are
unavailable. They do not pretend to work and they do not return empty data, which
would look to the UI like a user with nothing saved.

### Security rules

`firestore.rules` is enforced by Firebase, not by this codebase, so editing the file
changes nothing until it is deployed:

```powershell
npx firebase deploy --only firestore:rules,firestore:indexes
```

The rules say a user can read and write only documents under their own `users/{uid}`,
ratings must be whole numbers 1 to 5, statuses must be one of the three real shelves,
and `recommendationHistory` is not writable by anyone — only the Admin SDK, which the
rules do not apply to, writes it. Everything else is denied by a catch-all at the
bottom.

Our own routes go through the Admin SDK and so are not limited by these rules. The
rules exist for the case where the frontend talks to Firestore directly, and as a
second line if a route ever gets the uid wrong.

`firestore.indexes.json` holds one composite index, on `status` and `savedAt`, which
`GET /api/library?status=...` needs. Firestore will refuse that query with a link to
create it if the index is missing.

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

### `GET /api/recommendations/personal`

Needs a token. Built from everything the user has saved and rated, rather than from
one book.

| Parameter | Values | Default |
| --- | --- | --- |
| `limit` | 1 to 20 | 10 |

Returns `{ recommendations, seededFrom, reason, attribution }`.

Up to three seed books are picked, in this order of preference: books rated 4 or 5,
then finished books, then books being read now, then anything saved at all. A book
suggested by more than one seed is boosted, so the middle of the user's taste comes
out ahead of the edges. Anything already on a shelf is filtered out.

`seededFrom` is `{ id, title }[]` — the books the suggestions came from, so the UI can
say "because you read X".

**An empty library is not an error.** It returns `recommendations: []` with `reason`
set to a sentence to show the user. Everywhere else `reason` is `null`. Check
`reason` before rendering an empty state, otherwise a new user sees a blank panel
that looks broken.

### `GET /api/library`

Needs a token. Returns `LibraryEntry[]`, most recently saved first.

| Parameter | Values | Default |
| --- | --- | --- |
| `status` | `want-to-read`, `currently-reading`, `finished` | all shelves |

Each entry carries the whole `book`, not just an id, so a shelf renders without
calling Google Books again.

### `POST /api/library`

Needs a token. Body:

| Field | Values | Default |
| --- | --- | --- |
| `bookId` | a Google Books volume id, required | — |
| `status` | the three shelves | `want-to-read` |

Fetches the book from Google Books, stores a trimmed copy and returns the new
`LibraryEntry`. Saving a book already saved moves it and keeps `savedAt`.

### `PATCH /api/library`

Needs a token. Body:

| Field | Values |
| --- | --- |
| `bookId` | required |
| `status` | required, one of the three shelves |
| `progress` | optional, whole number 0 to 100 |

Moves a book between shelves. `not-found` if it was never saved.

### `DELETE /api/library`

Needs a token. `bookId` in the query string or the body. Returns
`{ bookId, removed: true }`.

### `GET /api/ratings`

Needs a token. Returns `UserRating[]`.

### `POST /api/ratings`

Needs a token. Body `{ bookId, rating }`, the rating a whole number 1 to 5.
**Half stars are rejected** — the control is five stars and allowing 3.5 here would
let the API and the UI disagree. Rating again overwrites.

A rating does not save the book, and saving does not rate it. They are separate.

### `DELETE /api/ratings`

Needs a token. `bookId` in the query string or the body.

### `GET /api/dashboard`

Needs a token. One request for the whole dashboard:

| Field | What it is |
| --- | --- |
| `counts` | books per shelf, all three keys always present |
| `totalSaved` / `totalRated` | totals |
| `averageRating` | out of 5, one decimal place, **`null` with nothing rated** |
| `ratingDistribution` | keys `1` to `5`, counts, zeroes included |
| `recentlySaved` | the five most recent `LibraryEntry` |
| `recommendationsSeen` | how many recommendations we have shown them |

`averageRating` is `null`, not `0`, when nothing is rated. Rendering `null` as a
number gives a new user a 0.0 average, which reads as "rated everything one star".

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
- **Get a fresh ID token for every request to an account route.** `getIdToken()` is cheap
  and handles refreshing. A token held in a variable stops working after an hour.
- **`unauthorized` from an account route means refresh and retry once**, not sign out. Only
  sign the user out if it happens again with a fresh token.
- **`config-error` from an account route is a setup problem, not the user's fault.** It means
  the server has no Firebase credentials. Say something has gone wrong on our side; do not
  show it as an empty library.
- **The four account routes are the only ones that need a token.** Search, trending, book
  details and `/api/recommendations` work signed out and should stay usable that way.
- **A rating and a saved book are separate.** Rating a book does not put it on a shelf, and
  a shelf entry has no rating on it. Join them by `bookId` if a view needs both.
- **`averageRating` on the dashboard is `null` with nothing rated.** Rendering it as a
  number shows a new user 0.0, which reads as "rated everything one star".

## Not built yet

- Tests on the trend score and the recommendation scoring
- Account deletion. `deleteAllUserData` in `src/lib/user-data.ts` is written and
  works; no route calls it yet.
- Nothing reads `recommendationHistory` except the dashboard counter. The data is
  being collected for "you have seen this before" filtering that does not exist yet.

## Tuning the score

All weights sit in one object at the top of `src/lib/trend-score.ts`. They total more than
100 on purpose; the final value is clamped to 0–100.

Category rank 30, rating score 20, trending now 20, ratings count 12, popularity 8,
publication recency 8, similar-to-popular 8, award 6, and a low-confidence **penalty** of up
to 12. That last one is the only factor that subtracts: without it a book with 51 ratings
could outrank one with 4,000 because its small sample happened to average higher.
