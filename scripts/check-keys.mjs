// Checks whether the API keys in .env.local actually work.
//
// Run it with:  npm run check-keys
//
// It makes one small real request per service and reports what happened in plain words,
// so a wrong or unactivated key shows up here instead of as a confusing error in the app.
//
// Nothing in this script prints a key. It only ever reports the length and the last
// four characters, which is enough to tell two keys apart without exposing either.

// Pull the keys out of the environment. The npm script loads .env.local for us.
const nytKey = process.env.NYT_BOOKS_API_KEY?.trim();
const googleKey = process.env.GOOGLE_BOOKS_API_KEY?.trim();

// Terminal colour codes, so the pass and fail lines are easy to pick out.
const GREEN = "\x1b[32m";
const RED = "\x1b[31m";
const YELLOW = "\x1b[33m";
const DIM = "\x1b[2m";
const RESET = "\x1b[0m";

// Track whether anything failed, so we can exit with the right code at the end.
let anyFailure = false;

// Prints a key safely: how long it is and its last four characters only.
function describeKey(key) {
  if (!key) return "not set";
  if (key.length <= 4) return `${key.length} characters`;
  return `${key.length} characters, ending ${key.slice(-4)}`;
}

// Prints a passing line.
function pass(service, detail) {
  console.log(`${GREEN}working${RESET}  ${service}  ${DIM}${detail}${RESET}`);
}

// Prints a failing line plus what to do about it.
function problem(service, detail, advice) {
  anyFailure = true;
  console.log(`${RED}problem${RESET}  ${service}  ${detail}`);
  if (advice) console.log(`         ${YELLOW}${advice}${RESET}`);
}

// Prints a line for a key that has not been filled in yet.
function missing(service, advice) {
  anyFailure = true;
  console.log(`${YELLOW}not set${RESET}  ${service}`);
  console.log(`         ${YELLOW}${advice}${RESET}`);
}

// Fetches a URL with a timeout, so a hanging request does not stall the whole check.
async function get(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch(url, { signal: controller.signal });
    // Read the body as text first, so we can show it even when it is not valid JSON.
    const text = await response.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      // Not JSON, which usually means an error page. The text is still useful.
    }
    return { status: response.status, json, text };
  } finally {
    clearTimeout(timer);
  }
}

// Tests the New York Times key by fetching one bestseller list.
async function checkNyt() {
  const service = "New York Times Books";

  // Nothing to test.
  if (!nytKey) {
    missing(
      service,
      "Set NYT_BOOKS_API_KEY in .env.local. Get a key at developer.nytimes.com: " +
        "sign in, open the user menu > Apps > + New App, switch the Books API toggle on, save."
    );
    return;
  }

  // Ask for the current hardcover fiction list, the smallest useful request.
  const url =
    "https://api.nytimes.com/svc/books/v3/lists/current/hardcover-fiction.json" +
    `?api-key=${encodeURIComponent(nytKey)}`;

  let result;
  try {
    result = await get(url);
  } catch (error) {
    problem(service, `could not reach the API (${error.message})`, "Check your internet connection.");
    return;
  }

  // 401 means the key itself was rejected.
  if (result.status === 401) {
    problem(
      service,
      `key rejected (${describeKey(nytKey)})`,
      "Copy the key again from developer.nytimes.com. Watch for a missing character or a trailing space."
    );
    return;
  }

  // 403 usually means the key is valid but the Books API was never switched on for the app.
  if (result.status === 403) {
    problem(
      service,
      "key accepted but the Books API is not enabled for it",
      "On developer.nytimes.com open your app and switch the Books API toggle on, then save."
    );
    return;
  }

  // 429 means the key works, we are just over the limit. Worth reporting as a pass with a note.
  if (result.status === 429) {
    pass(service, "key is valid, but the rate limit is currently hit (5 a minute, 500 a day)");
    return;
  }

  // Anything else in the error range is unexpected.
  if (result.status !== 200) {
    problem(service, `unexpected response ${result.status}`, result.text.slice(0, 200));
    return;
  }

  // Count the books so the pass line says something concrete.
  const books = result.json?.results?.books;
  if (!Array.isArray(books) || books.length === 0) {
    problem(service, "the API answered but returned no books", "Possibly a temporary problem at the NYT.");
    return;
  }

  // Report the list date too, which tells you how fresh the data is.
  const published = result.json?.results?.published_date ?? "unknown date";
  pass(service, `${books.length} books on the current hardcover fiction list, published ${published}`);
}

// Tests the Google Books key by searching for one book.
async function checkGoogle() {
  const service = "Google Books       ";

  if (!googleKey) {
    missing(
      service,
      "Set GOOGLE_BOOKS_API_KEY in .env.local. Create one at console.cloud.google.com: " +
        "new project > APIs & Services > Library > enable Books API > Credentials > Create credentials > API key."
    );
    return;
  }

  // Search for a single well known book.
  const url =
    "https://www.googleapis.com/books/v1/volumes?q=dune&maxResults=1" +
    `&key=${encodeURIComponent(googleKey)}`;

  let result;
  try {
    result = await get(url);
  } catch (error) {
    problem(service, `could not reach the API (${error.message})`, "Check your internet connection.");
    return;
  }

  // Google reports most key problems as a 400 with a reason in the body.
  if (result.status === 400) {
    const reason = result.json?.error?.message ?? result.text.slice(0, 200);
    problem(service, `request rejected: ${reason}`, "Usually a malformed or mistyped key.");
    return;
  }

  // 403 covers several different causes, so read the message to say which.
  if (result.status === 403) {
    const reason = result.json?.error?.message ?? "";
    // The Books API was never enabled on the project.
    if (/not been used|disabled|not enabled/i.test(reason)) {
      problem(
        service,
        "key is valid but the Books API is not enabled on that project",
        "In Google Cloud Console open APIs & Services > Library, search Books API, and click Enable. " +
          "It can take a minute to take effect."
      );
      return;
    }
    // The key has restrictions that block this call.
    if (/restrict/i.test(reason)) {
      problem(
        service,
        "key is blocked by its own restrictions",
        "In Credentials open the key and either remove the API restriction or allow the Books API."
      );
      return;
    }
    // Out of quota.
    if (/quota/i.test(reason)) {
      problem(
        service,
        "quota exceeded",
        "If the key is brand new this usually means it is not attached to the project you think it is."
      );
      return;
    }
    problem(service, `rejected: ${reason || result.status}`, null);
    return;
  }

  // Being rate limited still proves the key is real.
  if (result.status === 429) {
    pass(service, "key is valid, but the rate limit is currently hit");
    return;
  }

  if (result.status !== 200) {
    problem(service, `unexpected response ${result.status}`, result.text.slice(0, 200));
    return;
  }

  // Confirm we actually got a book back.
  const title = result.json?.items?.[0]?.volumeInfo?.title;
  if (!title) {
    problem(service, "the API answered but returned no books", null);
    return;
  }

  pass(service, `search works, first result "${title}"`);
}

// Run both checks and summarise.
console.log("\nChecking the API keys in .env.local\n");

await checkNyt();
await checkGoogle();

console.log("");

if (anyFailure) {
  console.log(`${YELLOW}Some keys still need attention. See the notes above.${RESET}\n`);
  // Set the exit code rather than calling process.exit, which would tear the process
  // down while fetch still has sockets closing and trips a libuv assertion on Windows.
  // Letting the script end on its own gives those handles time to close cleanly.
  process.exitCode = 1;
} else {
  console.log(`${GREEN}Both keys work. Run npm run dev and the app has live data.${RESET}\n`);
}
