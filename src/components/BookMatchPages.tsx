'use client';
import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import type { Book, ApiResponse, Recommendation } from '@/types/book';
import type { DashboardData } from '@/lib/user-data';
import { readingSeries, ratingSeries } from '@/lib/chart-data';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer } from 'recharts';
import { RatingStars } from '@/components/RatingStars';
import { ReadingStatusSelector } from '@/components/ReadingStatusSelector';
import { RequireAuth } from '@/components/RequireAuth';
import { SaveButton } from '@/components/SaveButton';
import { useLibrary } from '@/context/LibraryContext';
import { useAuth } from '@/context/AuthContext';
import { apiFetch } from '@/lib/api-client';


async function readPublic<T>(url: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(url, { signal });
  const body: ApiResponse<T> = await response.json();
  if (!body.ok) throw new Error(body.error.message);
  if (!response.ok) throw new Error('Request failed');
  return body.data;
}


function ReadData<T>({ url, authed = false, children }: { url: string; authed?: boolean; children: (data: T) => ReactNode }) {
  const [result, setResult] = useState<{ key: string; data?: T; error?: string }>();

  const key = url + ':' + (authed ? 'authed' : 'public');
  useEffect(() => {
    
    const controller = new AbortController();
    let cancelled = false;
    async function load() {
      try {
        
        const data = authed ? await apiFetch<T>(url) : await readPublic<T>(url, controller.signal);
        if (!cancelled) setResult({ key, data });
      } catch (error) {
        
        if (!cancelled) setResult({ key, error: error instanceof Error ? error.message : String(error) });
      }
    }
    load();
    return () => { cancelled = true; controller.abort(); };
  }, [url, authed, key]);
  if (result?.key !== key) return <p role="status">Loading…</p>;
  if (result.error) return <p role="alert">{result.error}</p>;
  return result.data === undefined ? null : children(result.data);
}

function AuthNavLink() {
  const { user, loading, logout } = useAuth();
  if (loading) return null;
  if (!user) return <Link href="/login" className="ml-auto font-medium underline">Log in</Link>;
  return <span className="ml-auto flex gap-3"><span className="opacity-70">{user.email}</span><button type="button" onClick={logout} className="underline">Log out</button></span>;
}
export function Page({ title, children }: { title: string; children: ReactNode }) {
  return <main className="mx-auto max-w-6xl space-y-6 p-6"><nav aria-label="Main navigation" className="flex flex-wrap gap-4 border-b pb-4">{[['/','BookMatch'],['/search','Search'],['/trending','Trending'],['/recommendations','Recommendations'],['/library','Library'],['/dashboard','Dashboard']].map(([href,label]) => <Link key={href} href={href}>{label}</Link>)}<AuthNavLink/></nav><h1 className="text-3xl font-bold">{title}</h1>{children}</main>;
}
function BookList({ books }: { books: Book[] }) {
  if (!books.length) return <p>No books found.</p>;
  return <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{books.map(book => <li key={book.id} className="rounded border p-4"><h3 className="font-semibold">{/^(bookrank|openlibrary):/.test(book.id) ? book.title : <Link href={`/books/${encodeURIComponent(book.id)}`}>{book.title}</Link>}</h3><p>{book.authors.join(', ') || 'Unknown author'}</p>{book.averageRating != null && <p>Google Books: {book.averageRating}/5</p>}{book.ranking && <p>BookRank: {book.ranking.score}/10 · <a href={book.ranking.sourceUrl}>Source (CC BY 4.0)</a></p>}{book.trendScore && <p>Trend score: {book.trendScore.value}/100</p>}</li>)}</ul>;
}
type Trending = { trending: Book[]; ranked: { category: string; display: string; books: Book[] }[] };
export function TrendingPage({ home = false }: { home?: boolean }) {
  return <Page title={home ? 'Discover your next book' : 'Trending and rankings'}><ReadData<Trending> url="/api/trending">{data => <><h2 className="text-xl font-semibold">Trending this week</h2><BookList books={data.trending}/>{data.ranked.map(group => <section key={group.category}><h2 className="text-xl font-semibold">Best rated: {group.display}</h2><BookList books={group.books}/></section>)}</>}</ReadData></Page>;
}
export function SearchPage({ query }: { query: string }) {
  return <Page title="Search books"><form action="/search" className="flex gap-2"><input name="q" aria-label="Search books" defaultValue={query} required className="rounded border p-2"/><button className="rounded border px-4">Search</button></form>{query && <ReadData<Book[]> url={`/api/search?q=${encodeURIComponent(query)}`}>{books => <BookList books={books}/>}</ReadData>}</Page>;
}
export function DetailPage({ id }: { id: string }) {
  return (
    <Page title="Book details">
      <ReadData<{book: Book}> url={`/api/books/${encodeURIComponent(id)}`}>
        {({book}) => (
          <>
            <BookList books={[book]}/>
            {/* Saving, shelving and rating this book. Each control sends a signed-out
                visitor to the login page instead of failing, and the shelf selector
                hides itself until the book is actually saved. The id comes from the
                book the API returned, not the one in the URL, so an alias still works. */}
            <div className="flex flex-wrap items-center gap-4">
              <SaveButton book={book}/>
              <ReadingStatusSelector bookId={book.id}/>
              <RatingStars bookId={book.id}/>
            </div>
            <p>{book.description}</p>
            <Link href={`/recommendations?bookId=${encodeURIComponent(id)}`}>Find similar books</Link>
          </>
        )}
      </ReadData>
    </Page>
  );
}

function RecommendationList({ recommendations }: { recommendations: Recommendation[] }) {
  if (!recommendations.length) return <p>No recommendations found.</p>;
  return <>{recommendations.map(item => <section key={item.book.id}><BookList books={[item.book]}/><p>{item.reasons.slice(0,2).map(reason => reason.label).join(' · ')}</p></section>)}</>;
}
type PersonalRecommendations = { recommendations: Recommendation[]; seededFrom: { id: string; title: string }[]; reason: string | null };

function PersonalRecommendationsSection() {
  const { user, loading } = useAuth();
  if (loading) return <p role="status">Loading…</p>;
  if (!user) return <p>Choose a book from <Link href="/search">Search</Link> to discover similar books, or <Link href="/login?next=%2Frecommendations" className="underline">log in</Link> to get recommendations based on your library.</p>;
  return <ReadData<PersonalRecommendations> url="/api/recommendations/personal" authed>{data =>
    // An empty library is not an error: the route sends a sentence to show instead.
    data.reason ? <p>{data.reason} Start with <Link href="/search" className="underline">Search</Link>.</p> : <>
      {data.seededFrom.length > 0 && <p>Because you saved {data.seededFrom.map(seed => seed.title).join(', ')}</p>}
      <RecommendationList recommendations={data.recommendations}/>
    </>
  }</ReadData>;
}
export function RecommendationsPage({ bookId }: { bookId: string }) {
  return <Page title="Recommendations">{bookId ? <ReadData<{recommendations: Recommendation[]}> url={`/api/recommendations?bookId=${encodeURIComponent(bookId)}`}>{data => <RecommendationList recommendations={data.recommendations}/>}</ReadData> : <PersonalRecommendationsSection/>}</Page>;
}


export function LibraryPage() {
  return (
    <Page title="My library">
      <RequireAuth>
        <LibraryList/>
      </RequireAuth>
    </Page>
  );
}


function LibraryList() {
  const { entries, libraryLoading, error } = useLibrary();

  
  const saved = Object.values(entries).sort((a, b) => b.savedAt.localeCompare(a.savedAt));

  if (libraryLoading) return <p role="status">Loading…</p>;
  if (error) return <p role="alert">{error}</p>;
  if (!saved.length) return <p>Your library is empty.</p>;

  return (
    <>
      {saved.map(entry => (
        <section key={entry.bookId}>
          <BookList books={[entry.book]}/>
          {/* Move the book between shelves, rate it, or take it off the shelf. */}
          <div className="flex flex-wrap items-center gap-4">
            <ReadingStatusSelector bookId={entry.bookId}/>
            <RatingStars bookId={entry.bookId}/>
            <SaveButton book={entry.book}/>
          </div>
        </section>
      ))}
    </>
  );
}

export function DashboardPage() {
  return (
    <Page title="Reading dashboard">
      <RequireAuth>
        <ReadData<DashboardData> url="/api/dashboard" authed>
          {data => (
            <>
              <p>Saved: {data.totalSaved} · Rated: {data.totalRated} · Average: {data.averageRating ?? 'Not rated yet'}</p>
              <h2>Reading status</h2>
              {/* How many books sit on each shelf. */}
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={readingSeries(data)}>
                    <XAxis dataKey="name"/>
                    <YAxis allowDecimals={false}/>
                    <Tooltip/>
                    <Bar dataKey="count" fill="#2563eb"/>
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <h2>Rating distribution</h2>
              {/* How many books the user gave each star rating. */}
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={ratingSeries(data)}>
                    <XAxis dataKey="rating"/>
                    <YAxis allowDecimals={false}/>
                    <Tooltip/>
                    <Bar dataKey="count" fill="#2563eb"/>
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <h2>Recently saved</h2>
              <BookList books={data.recentlySaved.map(entry => entry.book)}/>
            </>
          )}
        </ReadData>
      </RequireAuth>
    </Page>
  );
}
