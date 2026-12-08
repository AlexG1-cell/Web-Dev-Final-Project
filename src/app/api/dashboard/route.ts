// GET /api/dashboard
//
// Everything the personal dashboard shows, in one request: shelf counts, rating
// figures, the most recently saved books and how many recommendations the user has
// been shown.
//
// One route rather than several because the dashboard renders all of it at once,
// and four separate requests would mean four round trips before anything appears.
//
// Requires: Authorization: Bearer <firebase id token>

import { fail, ok } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { getDashboard } from "@/lib/user-data";

export async function GET(request: Request) {
  try {
    // Work out who is asking.
    const user = await requireUser(request);

    // Build the whole thing. The reads inside run in parallel.
    const dashboard = await getDashboard(user.uid);

    // Personal data, so never cached. Nothing here is safe to share between users,
    // and it changes the moment they save or rate a book.
    return ok(dashboard);
  } catch (error) {
    return fail(error);
  }
}
