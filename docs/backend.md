# BookMatch backend

What exists, how to run it, and what the frontend can rely on.

## Setup

```powershell
npm install
```

Copy `.env.local.example` to `.env.local` and fill it in. The example file has step-by-step
instructions for each key. Then check the keys actually work:

```powershell
npm run check-keys
```

That makes one real request per service and tells you exactly what is wrong if either key
fails — rejected, API not enabled, blocked by restrictions, or out of quota. It never prints
a key. Once both pass:

```powershell
npm run dev
```

Search works with no keys at all. Trending needs the NYT key. The user routes will need
Firebase, which is not built yet.

Checks:

```powershell
npm run typecheck
npm run lint
npm run build
```

## Layout

| Path | What it does |
| --- | --- |
| `src/types/book.ts` | Every shared type. The contract between backend, frontend and UI. |
| `src/lib/env.ts` | Reads environment variables. The only file touching `process.env`. |
| `src/lib/api.ts` | Response envelope and error handling. Every route returns through here. |
| `src/lib/http.ts` | `fetch` wrapper with a timeout and clear upstream errors. |
| `src/lib/google-books.ts` | Google Books client. Converts their shape into our `Book`. |
| `src/lib/nyt-books.ts` | New York Times client. Bestseller lists and rank details. |
| `src/lib/match.ts` | Joins an NYT entry to a Google Books record. |
| `src/lib/trend-score.ts` | The trend score and its factors. |
| `src/app/api/**` | The route handlers. |

## Response shape

Every route returns one of two things, so the frontend writes one handler.

Success:

```json
{
  "ok": true,
  "data": {},
  "meta": { "total": 120, "offset": 0, "limit": 20, "hasMore": true }
}
```

Failure:

```json
{
  "ok": false,
  "error": {
    "code": "bad-request",
    "message": "Some of those values are not valid.",
    "fields": { "q": "Enter something to search for." }
  }
}
```

Error codes: `bad-request`, `unauthorized`, `forbidden`, `not-found`, `rate-limited`,
`upstream-error`, `config-error`, `internal-error`.

`message` is always safe to show a user. `fields` only appears on validation failures and
maps the request field name to what was wrong with it.

## Routes built so far

### `GET /api/search`

| Parameter | Values | Default |
| --- | --- | --- |
| `q` | the search text, required | — |
| `field` | `all`, `title`, `author`, `subject`, `isbn` | `all` |
| `limit` | 1 to 40 | 20 |
| `offset` | 0 to 1000 | 0 |
| `sort` | `relevance`, `newest`, `rating`, `date` | `relevance` |
| `genre` | category contains this text | — |
| `author` | author name contains this text | — |
| `minRating` | 0 to 5 | — |
| `from` / `to` | publication year range | — |

Returns `Book[]`.

```
/api/search?q=project+hail+mary
/api/search?q=tana+french&field=author&sort=rating
/api/search?q=mystery&field=subject&minRating=4&from=2020
```

### `GET /api/trending`

| Parameter | Values | Default |
| --- | --- | --- |
| `category` | `hardcover-fiction`, `hardcover-nonfiction`, `young-adult-hardcover`, `business-books` | all four |
| `limit` | 1 to 15 per category | 10 |

Returns `{ listName, display, books }[]`, each book carrying `bestseller` and `trendScore`,
ordered by score rather than raw NYT rank.

### `GET /api/books/[id]`

The `id` is a Google Books volume id. Returns one `Book` with `trendScore`, and with
`bestseller` attached when the book is currently on one of the four featured lists.

Books the NYT knows about but Google does not get a made-up id starting `nyt:`. Those have
no detail page, and this route rejects them with `bad-request`. The frontend should not link
to a detail page for an id starting `nyt:`.

## Things the frontend needs to know

- **Almost every field on `Book` is optional.** Covers, descriptions, categories and ratings
  are missing constantly. Every component needs a defined look for the missing case.
- **`authors` and `categories` are always arrays**, empty rather than absent, so `.map` and
  `.join` are always safe.
- **`publishedDate` is not a parseable date.** It can be `2024`, `2024-05` or `2024-05-14`.
  Do not hand it to `new Date()`.
- **`sort=rating` and `sort=date` sort the current page, not the whole result set.** Google
  only orders by relevance or newest, so our sorting runs on the 20 results we were handed.
  This is a real limitation, not a bug to fix in the frontend.
- **`trendScore.factors` is already sorted biggest first**, so the UI can take the top two or
  three without sorting.
- **Rate limits.** The NYT allows roughly 5 requests a minute and 500 a day per key, shared
  across the group. `/api/trending` is cached for six hours and the lists only change weekly,
  so do not add cache-busting query parameters to it during development.

## Not built yet

- Recommendations engine and `/api/recommendations`
- Firebase Admin setup, auth verification, Firestore access
- `/api/library`, `/api/ratings`, `/api/dashboard`
- Firestore security rules
- Tests on the trend score

## Tuning the trend score

All the weights are in one object at the top of `src/lib/trend-score.ts`. They total more
than 100 on purpose, because almost no book scores well on everything, and the final value is
clamped to 0 to 100. Change the numbers there, not the scoring functions.

Current weights: bestseller rank 40, weeks on list 15, new to list 15, ratings count 15,
average rating 10, publication recency 10, similar to popular 10, list category 5.
