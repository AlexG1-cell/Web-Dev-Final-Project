// src/lib/client-api.ts
import type { ApiResponse, Book } from "@/types/book";

export type SearchBooksParams = {
  q: string;
  field?: "all" | "title" | "author" | "subject" | "isbn";
  limit?: number;
  offset?: number;
  sort?: "relevance" | "newest" | "rating" | "date";
  genre?: string;
  author?: string;
  minRating?: number;
  from?: number;
  to?: number;
};

export async function searchBooks(
  search: SearchBooksParams,
): Promise<ApiResponse<Book[]>> {
  const query = new URLSearchParams();

  for (const [key, value] of Object.entries(search)) {
    if (value !== undefined) query.set(key, String(value));
  }

  const response = await fetch(`/api/search?${query.toString()}`, {
    cache: "no-store",
  });

  return (await response.json()) as ApiResponse<Book[]>;
}
