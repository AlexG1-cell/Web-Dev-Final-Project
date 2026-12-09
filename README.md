# BookMatch

A web application for discovering books through category rankings, rating scores and
what people are reading right now.

Search for a book and see its author, description, genres, ratings and how it is ranked.
The home page shows what is trending this week alongside the best rated books in each
category. Signed-in users can save books to a personal library, track reading status and
rate what they have read.

## Group members

- Elijah Baloyo
- Kevin Matthew Saji
- Alex Naod Ghebremicael
- Ahmed Yassine Messaoudi
- Phuc Le

## Stack

Next.js (App Router), React, TypeScript, Tailwind CSS, Firebase Authentication and Cloud
Firestore, Recharts. Deployed on Vercel.

## Data sources

| Source | Provides | Key needed |
| --- | --- | --- |
| Google Books | covers, descriptions, genres, ISBNs, preview links | yes |
| BookRank | category rankings, rating scores, awards, series | no |
| Open Library | live trending lists | no |

The project originally planned to use the New York Times Books API for bestseller data.
No member of the group was able to create a developer account, so it was replaced. The
consequence is that nothing in the app measures sales: BookRank ranks by rating and Open
Library by reader activity, so no list here is a bestseller list.

BookRank is licensed CC BY 4.0, so an attribution line is shown wherever its scores appear.

## Running it

```powershell
npm install
```

Copy `.env.local.example` to `.env.local` and fill it in. The example file explains how to
get each value: a Google Books API key, and a Firebase service account plus the client
config for sign-in and the personal library. Then check the data sources are reachable:

```powershell
npm run check-keys
```

Start the development server:

```powershell
npm run dev
```

Open http://localhost:3000.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` | Production build |
| `npm run start` | Serve the production build |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript, no emit |
| `npm run check-keys` | Verify every data source responds |

## Project structure

```
src/
  app/api/        route handlers (search, trending, books, library, ratings, dashboard)
  lib/            API clients, matching between sources, scoring, auth, Firestore access
  types/          shared types used by the whole app
firestore.rules   Firestore security rules, deployed to Firebase
docs/backend.md   backend reference and the frontend contract
```

## Documentation

[docs/backend.md](docs/backend.md) covers the API routes, the response format, the scoring
weights, and the things the frontend needs to know before building against it.
