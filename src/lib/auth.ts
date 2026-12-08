// Works out who is making a request.
//
// How signing in works end to end:
//   1. the browser signs the user in with the Firebase client SDK
//   2. the browser asks Firebase for an ID token, a short lived signed string
//   3. the browser sends that token on every request, as "Authorization: Bearer <token>"
//   4. this module verifies the token with the Admin SDK and pulls out the user id
//
// The important part is step 4. The token is signed by Google, so a user cannot edit
// it to claim a different id, and verifying it is what makes that guarantee hold. We
// never trust a user id sent in the body or the query string, because anybody could
// put anybody else's id there and read their library.

import { ApiError } from "@/lib/api";
import { adminAuth, isFirebaseConfigured } from "@/lib/firebase-admin";

// Who the caller is, once we have checked.
export interface AuthenticatedUser {
  // The Firebase user id. This is the key everything in Firestore hangs off.
  uid: string;
  // Their email, when the sign-in method provided one.
  email?: string;
  // Their display name, when set.
  name?: string;
}

// Verifies the caller and returns who they are, or throws.
//
// Every route handling user data calls this first. It throws rather than returning
// null so a route cannot accidentally carry on with no user: forgetting to check a
// return value is easy, forgetting to catch an exception is not.
export async function requireUser(request: Request): Promise<AuthenticatedUser> {
  // Refuse clearly when the server has no Firebase set up, rather than failing
  // somewhere confusing inside the SDK.
  if (!isFirebaseConfigured()) {
    throw ApiError.config(
      "Accounts are not available because Firebase is not configured on the server."
    );
  }

  // Pull the token out of the Authorization header.
  const token = bearerToken(request);
  if (!token) {
    throw ApiError.unauthorized("You need to sign in to do that.");
  }

  try {
    // Verify the signature, the expiry and the issuer.
    //
    // The second argument asks Firebase to also check whether the token has been
    // revoked, which covers the case where someone signs out everywhere or an
    // account is disabled. It costs an extra lookup and is worth it for anything
    // that writes.
    const decoded = await adminAuth().verifyIdToken(token, true);

    return {
      uid: decoded.uid,
      email: decoded.email,
      name: decoded.name as string | undefined,
    };
  } catch (error) {
    // Log the real reason for us, tell the caller only that it did not work.
    // The detail can say things like which project the token was issued for, which
    // is not information to hand to whoever sent the bad token.
    console.error("[auth] token verification failed:", error);

    // An expired token is worth its own message, because the browser can fix it by
    // asking Firebase for a fresh one and retrying, rather than making the user
    // sign in again.
    if (error instanceof Error && error.message.includes("expired")) {
      throw new ApiError(
        "unauthorized",
        "Your session expired. Refresh the page and try again.",
        401
      );
    }

    throw ApiError.unauthorized("We could not verify who you are. Try signing in again.");
  }
}

// Verifies the caller but allows them to be signed out.
//
// Used by routes that work either way, where being signed in just makes the result
// better. Recommendations are the example: anyone can have them, but a signed-in
// user gets ones based on their own library.
export async function optionalUser(request: Request): Promise<AuthenticatedUser | null> {
  // No Firebase, or no token, means no user, and that is fine here.
  if (!isFirebaseConfigured()) return null;
  if (!bearerToken(request)) return null;

  try {
    return await requireUser(request);
  } catch {
    // A bad token on an optional route is treated as signed out rather than an
    // error, so one stale token does not break a page that works without it.
    return null;
  }
}

// Pulls the token out of the Authorization header.
function bearerToken(request: Request): string | null {
  // Read the header. It is absent for a signed out visitor, which is normal.
  const header = request.headers.get("authorization");
  if (!header) return null;

  // Expect "Bearer <token>". Match the scheme case-insensitively, since clients
  // differ on whether they capitalise it.
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;

  // Guard against an empty or whitespace-only token.
  const token = match[1].trim();
  return token === "" ? null : token;
}
