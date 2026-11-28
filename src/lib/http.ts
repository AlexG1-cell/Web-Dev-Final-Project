// A small wrapper around fetch for talking to Google Books and the New York Times.
// Both of those can be slow or flaky, and neither should be able to hang one of our routes forever.

import { ApiError } from "@/lib/api";

// How long we wait before giving up on an external API.
const DEFAULT_TIMEOUT_MS = 8000;

// Options for one outbound request.
interface FetchJsonOptions {
  // How long to wait before aborting, in milliseconds.
  timeoutMs?: number;
  // How long Next.js may reuse this response, in seconds. Leave undefined to skip caching.
  revalidateSeconds?: number;
  // A short name for the service, used in log lines and error messages.
  label: string;
}

// Fetches a URL and parses the JSON, with a timeout and clear errors.
// The generic is the shape we expect back; nothing validates it here, so the
// calling client is responsible for treating the result as untrusted.
export async function fetchJson<T>(url: string, options: FetchJsonOptions): Promise<T> {
  // Pick the timeout, falling back to the default.
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  // An abort controller is how we actually cancel a fetch that is taking too long.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    // Make the request.
    // The `next.revalidate` option is what makes Next.js cache the response on the server,
    // which is how we avoid burning through the NYT rate limit on every page view.
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: "application/json" },
      ...(options.revalidateSeconds !== undefined
        ? { next: { revalidate: options.revalidateSeconds } }
        : { cache: "no-store" }),
    });

    // A 429 means we are being throttled, which is worth its own message
    // because the fix is to wait or cache harder, not to retry immediately.
    if (response.status === 429) {
      console.error(`[${options.label}] rate limited`);
      throw new ApiError(
        "rate-limited",
        "We are requesting book data too quickly. Give it a minute and try again.",
        429
      );
    }

    // A 404 from upstream usually means the specific book does not exist.
    if (response.status === 404) {
      throw ApiError.notFound("We could not find that book.");
    }

    // Anything else in the error range is an upstream failure.
    if (!response.ok) {
      // Read a little of the body for the log, since these services explain themselves in the body.
      const detail = await response.text().catch(() => "");
      console.error(
        `[${options.label}] HTTP ${response.status}:`,
        detail.slice(0, 400)
      );
      throw ApiError.upstream();
    }

    // Parse the body. A parse failure here means the service returned HTML, usually an error page.
    return (await response.json()) as T;
  } catch (error) {
    // Our own deliberate errors pass straight through.
    if (error instanceof ApiError) throw error;

    // The abort controller fired, so we timed out.
    if (error instanceof Error && error.name === "AbortError") {
      console.error(`[${options.label}] timed out after ${timeoutMs}ms`);
      throw ApiError.upstream("The book data service took too long to respond.");
    }

    // A network level failure, like DNS or no internet.
    console.error(`[${options.label}] request failed:`, error);
    throw ApiError.upstream();
  } finally {
    // Always clear the timer, otherwise the process holds a handle open for every request made.
    clearTimeout(timer);
  }
}
