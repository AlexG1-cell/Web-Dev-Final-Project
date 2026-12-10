import { SearchPage } from '@/components/BookMatchPages';
export default async function Page({searchParams}: {searchParams: Promise<{q?: string}>}) { const {q} = await searchParams; return <SearchPage query={typeof q === 'string' ? q : ''}/>; }
