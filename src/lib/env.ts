// Reads the server's environment variables in one place.
// Nothing else in the backend should touch process.env directly, so there is a single
// spot to look when a key is missing and a single place that controls the error message.

// Thrown when a key the route needed is not set. The route turns this into a "config-error" response.
export class MissingEnvError extends Error {
  // The name of the variable that was missing, so the message can name it.
  readonly variable: string;

  constructor(variable: string, hint: string) {
    // Build a message that tells whoever is running the app exactly what to do next.
    super(
      `Missing environment variable ${variable}. ${hint} ` +
        `Copy .env.local.example to .env.local and fill it in, then restart the dev server.`
    );
    this.name = "MissingEnvError";
    this.variable = variable;
  }
}

// Pulls one required variable out of the environment or throws.
// We call this lazily inside route handlers, not at module load, so a missing NYT key
// does not stop the search route from working.
function required(variable: string, hint: string): string {
  // Read the raw value.
  const value = process.env[variable];
  // Treat an empty string the same as not set at all, because a blank line in .env.local is a common mistake.
  if (!value || value.trim() === "") {
    throw new MissingEnvError(variable, hint);
  }
  // Trim it, since copy and paste from a web page often drags in a trailing space.
  return value.trim();
}

// Pulls one optional variable, returning undefined when it is not set.
function optional(variable: string): string | undefined {
  const value = process.env[variable];
  if (!value || value.trim() === "") return undefined;
  return value.trim();
}

// The New York Times Books API key.
// Required for anything bestseller or trend related.
export function nytApiKey(): string {
  return required(
    "NYT_BOOKS_API_KEY",
    "Get one free at https://developer.nytimes.com by registering an app with the Books API enabled."
  );
}

// The Google Books API key.
// Basic search works without a key but is rate limited by IP, which gets painful fast
// when several group members are developing at once, so we treat it as required.
export function googleBooksApiKey(): string {
  return required(
    "GOOGLE_BOOKS_API_KEY",
    "Create one in Google Cloud Console under APIs & Services > Credentials, with the Books API enabled."
  );
}

// True when a Google Books key is configured.
// Lets the client fall back to unauthenticated requests during early development.
export function hasGoogleBooksApiKey(): boolean {
  return optional("GOOGLE_BOOKS_API_KEY") !== undefined;
}

// True when an NYT key is configured, so routes can give a clearer message than a crash.
export function hasNytApiKey(): boolean {
  return optional("NYT_BOOKS_API_KEY") !== undefined;
}

// The Firebase Admin service account, read from a single JSON blob.
// Storing it as one variable rather than three keeps Vercel's env settings tidy and
// avoids the usual mess of newlines in the private key.
export function firebaseAdminCredentials(): {
  projectId: string;
  clientEmail: string;
  privateKey: string;
} {
  // Read the whole service account JSON as a string.
  const raw = required(
    "FIREBASE_SERVICE_ACCOUNT_JSON",
    "In the Firebase console open Project settings > Service accounts > Generate new private key, " +
      "then paste the whole JSON file contents as one line."
  );

  // Parse it, and give a useful error if the paste went wrong rather than a bare JSON error.
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    throw new Error(
      "FIREBASE_SERVICE_ACCOUNT_JSON is not valid JSON. It must be the entire service account " +
        "file on one line, wrapped in single quotes."
    );
  }

  // Pull out the three fields the Admin SDK actually needs.
  const projectId = parsed.project_id;
  const clientEmail = parsed.client_email;
  const privateKey = parsed.private_key;

  // Check each one, because a half filled service account fails much later with a confusing message.
  if (typeof projectId !== "string" || typeof clientEmail !== "string" || typeof privateKey !== "string") {
    throw new Error(
      "FIREBASE_SERVICE_ACCOUNT_JSON is missing project_id, client_email or private_key."
    );
  }

  // Replace escaped newlines with real ones, since the private key arrives as a single line.
  return { projectId, clientEmail, privateKey: privateKey.replace(/\\n/g, "\n") };
}

// True when the Firebase Admin credentials are present, so user routes can refuse politely.
export function hasFirebaseAdminCredentials(): boolean {
  return optional("FIREBASE_SERVICE_ACCOUNT_JSON") !== undefined;
}
