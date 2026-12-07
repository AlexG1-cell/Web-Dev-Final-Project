// Helpers every API route uses to build its response.
// Routing all responses through here is what guarantees the frontend only ever
// has to handle two shapes: { ok: true, data } or { ok: false, error }.

import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { MissingEnvError } from "@/lib/env";
import type { ApiErrorCode, ApiFailure, ApiMeta, ApiSuccess } from "@/types/book";

// An error a route raises on purpose, carrying the code and status it wants returned.
// Anything else that gets thrown is treated as an unexpected bug and reported as internal-error.
export class ApiError extends Error {
  // The machine readable code the frontend branches on.
  readonly code: ApiErrorCode;
  // The HTTP status to send.
  readonly status: number;
  // Which request fields were wrong, for validation failures.
  readonly fields?: Record<string, string>;

  constructor(code: ApiErrorCode, message: string, status: number, fields?: Record<string, string>) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
    this.fields = fields;
  }

  // The caller sent something wrong.
  static badRequest(message: string, fields?: Record<string, string>) {
    return new ApiError("bad-request", message, 400, fields);
  }

  // The caller is not signed in.
  static unauthorized(message = "You need to sign in to do that.") {
    return new ApiError("unauthorized", message, 401);
  }

  // The caller is signed in but this is not theirs to touch.
  static forbidden(message = "You do not have access to that.") {
    return new ApiError("forbidden", message, 403);
  }

  // Nothing matched.
  static notFound(message = "We could not find that.") {
    return new ApiError("not-found", message, 404);
  }

  // An external API failed on us.
  static upstream(message = "A book data service is not responding. Try again in a moment.") {
    return new ApiError("upstream-error", message, 502);
  }

  // The server is missing a key or setting.
  static config(message: string) {
    return new ApiError("config-error", message, 500);
  }
}

// Builds a success response.
// Routes return this rather than NextResponse.json directly so the envelope is never forgotten.
export function ok<T>(data: T, meta?: ApiMeta, cacheSeconds?: number) {
  // Assemble the body in the agreed shape.
  const body: ApiSuccess<T> = { ok: true, data, ...(meta ? { meta } : {}) };

  // Build the response.
  const response = NextResponse.json(body, { status: 200 });

  // When the caller says this data is safe to cache, tell the CDN how long for.
  // stale-while-revalidate lets Vercel serve the old copy instantly while fetching a new one,
  // which matters most for the trending and ranking routes, since each one costs many
  // upstream requests to rebuild.
  if (cacheSeconds && cacheSeconds > 0) {
    response.headers.set(
      "Cache-Control",
      `public, s-maxage=${cacheSeconds}, stale-while-revalidate=${cacheSeconds * 2}`
    );
  }

  return response;
}

// Turns anything that went wrong into the standard failure response.
// Every route wraps its body in a try/catch and hands the error to this function.
export function fail(error: unknown) {
  // A route raised a deliberate error, so use the code and status it asked for.
  if (error instanceof ApiError) {
    return respond(error.code, error.message, error.status, error.fields);
  }

  // A required environment variable is not set.
  // We log the full message for the developer but keep the response generic,
  // because the hint text mentions internal setup details.
  if (error instanceof MissingEnvError) {
    console.error("[api] configuration problem:", error.message);
    return respond(
      "config-error",
      "The server is missing some configuration. Check the server logs.",
      500
    );
  }

  // Input failed validation, so report exactly which fields were wrong.
  if (error instanceof ZodError) {
    // Flatten zod's nested issues into a simple field name to message map.
    const fields: Record<string, string> = {};
    for (const issue of error.issues) {
      // Join the path segments so nested fields read as "filters.genre".
      const name = issue.path.join(".") || "request";
      // Keep the first problem per field; listing several for one field just clutters the UI.
      if (!fields[name]) fields[name] = issue.message;
    }
    return respond("bad-request", "Some of those values are not valid.", 400, fields);
  }

  // Anything else is a bug. Log the real thing, tell the user nothing specific.
  console.error("[api] unhandled error:", error);
  return respond("internal-error", "Something went wrong on our end.", 500);
}

// Does the actual work of writing a failure body.
function respond(
  code: ApiErrorCode,
  message: string,
  status: number,
  fields?: Record<string, string>
) {
  const body: ApiFailure = {
    ok: false,
    error: { code, message, ...(fields ? { fields } : {}) },
  };
  return NextResponse.json(body, { status });
}
