'use client';
import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import type { Book, ApiResponse, LibraryEntry, Recommendation } from '@/types/book';
import type { DashboardData } from '@/lib/user-data';
import { readingSeries, ratingSeries } from '@/lib/chart-data';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer } from 'recharts';

function ReadData<T>({ url, token, children }: { url: string; token?: string; children: (data: T) => ReactNode }) {
  const [result, setResult] = useState<{ key: string; data?: T; error?: string }>();
  const key = url + ':' + (token ?? '');
  useEffect(() => {
    const controller = new AbortController();
    fetch(url, { signal: controller.signal, headers: token ? { Authorization: `Bearer ${token}` } : {} })
      .then(async response => {
        const body: ApiResponse<T> = await response.json();
        if (!body.ok) throw new Error(body.error.message);
        if (!response.ok) throw new Error('Request failed');
        if (!controller.signal.aborted) setResult({ key, data: body.data });
      }).catch(error => { if (!controller.signal.aborted) setResult({ key, error: String(error.message ?? error) }); });
    return () => controller.abort();
  }, [url, token, key]);
  if (result?.key !== key) return <p role="status">Loading…</p>;
  if (result.error) return <p role="alert">{result.error}</p>;
  return result.data === undefined ? null : children(result.data);
}
export function Page({ title, children }: { title: string; children: ReactNode }) {
  return <main className="mx-auto max-w-6xl space-y-6 p-6"><nav aria-label="Main navigation" className="flex flex-wrap gap-4 border-b pb-4">{[['/','BookMatch'],['/search','Search'],['/trending','Trending'],['/recommendations','Recommendations'],['/library','Library'],['/dashboard','Dashboard']].map(([href,label]) => <Link key={href} href={href}>{label}</Link>)}</nav><h1 className="text-3xl font-bold">{title}</h1>{children}</main>;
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
  return <Page title="Book details"><ReadData<{book: Book}> url={`/api/books/${encodeURIComponent(id)}`}>{({book}) => <><BookList books={[book]}/><p>{book.description}</p><Link href={`/recommendations?bookId=${encodeURIComponent(id)}`}>Find similar books</Link></>}</ReadData></Page>;
}
export function RecommendationsPage({ bookId }: { bookId: string }) {
  return <Page title="Recommendations">{bookId ? <ReadData<{recommendations: Recommendation[]}> url={`/api/recommendations?bookId=${encodeURIComponent(bookId)}`}>{data => data.recommendations.length ? data.recommendations.map(item => <section key={item.book.id}><BookList books={[item.book]}/><p>{item.reasons.slice(0,2).map(reason => reason.label).join(' · ')}</p></section>) : <p>No recommendations found.</p>}</ReadData> : <p>Choose a book from <Link href="/search">Search</Link> to discover similar books.</p>}</Page>;
}

export function LibraryPage({ token }: { token?: string }) {
  return <Page title="My library">{token ? <ReadData<LibraryEntry[]> url="/api/library" token={token}>{entries => entries.length ? entries.map(entry => <section key={entry.bookId}><BookList books={[entry.book]}/><p>{entry.status}</p></section>) : <p>Your library is empty.</p>}</ReadData> : <p>Sign-in integration is pending.</p>}</Page>;
}
export function DashboardPage({ token }: { token?: string }) {
  return <Page title="Reading dashboard">{token ? <ReadData<DashboardData> url="/api/dashboard" token={token}>{data => <><p>Saved: {data.totalSaved} · Rated: {data.totalRated} · Average: {data.averageRating ?? 'Not rated yet'}</p><h2>Reading status</h2><div className="h-64"><ResponsiveContainer width="100%" height="100%"><BarChart data={readingSeries(data)}><XAxis dataKey="name"/><YAxis allowDecimals={false}/><Tooltip/><Bar dataKey="count" fill="#2563eb"/></BarChart></ResponsiveContainer></div><h2>Rating distribution</h2><div className="h-64"><ResponsiveContainer width="100%" height="100%"><BarChart data={ratingSeries(data)}><XAxis dataKey="rating"/><YAxis allowDecimals={false}/><Tooltip/><Bar dataKey="count" fill="#2563eb"/></BarChart></ResponsiveContainer></div><h2>Recently saved</h2><BookList books={data.recentlySaved.map(entry => entry.book)}/></>}</ReadData> : <p>Sign-in integration is pending.</p>}</Page>;
}
