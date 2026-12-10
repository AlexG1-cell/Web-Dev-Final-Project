import { RecommendationsPage } from '@/components/BookMatchPages';
export default async function Page({searchParams}: {searchParams: Promise<{bookId?:string}>}) { const {bookId} = await searchParams; return <RecommendationsPage bookId={typeof bookId === 'string' ? bookId : ''}/>; }
