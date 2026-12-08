// Checks whether the project's data sources actually work.
//
// Run it with:  npm run check-keys
//
// Google Books is the only source needing a key. BookRank and Open Library need none,
// but we check them anyway, because "the home page is empty" is otherwise a mystery.
//
// Nothing in this script prints a key. It only ever reports the length and the last
// four characters, which is enough to tell two keys apart without exposing either.

// Pull the key out of the environment. The npm script loads .env.local for us.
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

// Tests BookRank, which supplies the category rankings and rating scores.
// It needs no key, so a failure here means the service is down or unreachable.
async function checkBookRank() {
  // Padded so every service name lines up in the output.
  const service = "BookRank          ";

  // Ask for one category ranking. Fantasy is the biggest, so it is a good canary.
  let result;
  try {
    result = await get("https://openbookrank.com/api/v1/rankings/fantasy.json");
  } catch (error) {
    // We never reached the server at all, which is almost always the network.
    problem(service, `could not reach the API (${error.message})`, "Check your internet connection.");
    return;
  }

  // We reached it but it answered with something other than success.
  if (result.status !== 200) {
    problem(
      service,
      `unexpected response ${result.status}`,
      "No key is needed here, so this usually means the service is down. Try again later."
    );
    return;
  }

  // Confirm we got a real ranking back.
  const items = result.json?.items;
  if (!Array.isArray(items) || items.length === 0) {
    problem(service, "the API answered but returned no ranked books", null);
    return;
  }

  // Report the snapshot date, which tells you how fresh the rankings are.
  const snapshot = result.json?.snapshot ?? "unknown date";
  pass(service, `${items.length} ranked books in Fantasy, snapshot ${snapshot} (no key needed)`);
}

// Tests Open Library, which supplies the live trending list.
// Also needs no key.
async function checkOpenLibrary() {
  // Padded so every service name lines up in the output.
  const service = "Open Library      ";

  // Ask for the top of the weekly trending list. Three entries is enough to prove
  // the endpoint works without pulling data we are going to throw away.
  let result;
  try {
    result = await get("https://openlibrary.org/trending/weekly.json?limit=3");
  } catch (error) {
    // We never reached the server at all, which is almost always the network.
    problem(service, `could not reach the API (${error.message})`, "Check your internet connection.");
    return;
  }

  // We reached it but it answered with something other than success.
  if (result.status !== 200) {
    problem(
      service,
      `unexpected response ${result.status}`,
      "No key is needed here, so this usually means the service is down. Try again later."
    );
    return;
  }

  // Confirm the list actually has books in it, rather than being an empty shell.
  const works = result.json?.works;
  if (!Array.isArray(works) || works.length === 0) {
    problem(service, "the API answered but returned no trending books", null);
    return;
  }

  // Name the top book, so the pass line proves the data is real.
  const top = works[0]?.title ?? "unknown";
  pass(service, `trending works, currently number 1 is "${top}" (no key needed)`);
}

// Tests the Google Books key by searching for one book.
async function checkGoogle() {
  // Padded so every service name lines up in the output.
  const service = "Google Books       ";

  // Nothing to test when the key has not been filled in yet.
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

  // Make the call.
  let result;
  try {
    result = await get(url);
  } catch (error) {
    // We never reached the server at all, which is almost always the network.
    problem(service, `could not reach the API (${error.message})`, "Check your internet connection.");
    return;
  }

  // Google reports most key problems as a 400 with a reason in the body.
  if (result.status === 400) {
    const reason = result.json?.error?.message ?? result.text.slice(0, 200);
    problem(
      service,
      `request rejected: ${reason}`,
      `Usually a malformed or mistyped key. Yours is ${describeKey(googleKey)}; ` +
        "a Google API key normally starts AIza and runs about 39 characters."
    );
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

// Run every check and summarise.
console.log("\nChecking the BookMatch data sources\n");

await checkGoogle();
await checkBookRank();
await checkOpenLibrary();

console.log("");

if (anyFailure) {
  console.log(`${YELLOW}Something still needs attention. See the notes above.${RESET}\n`);
  // Set the exit code rather than calling process.exit, which would tear the process
  // down while fetch still has sockets closing and trips a libuv assertion on Windows.
  // Letting the script end on its own gives those handles time to close cleanly.
  process.exitCode = 1;
} else {
  console.log(`${GREEN}Every source works. Run npm run dev and the app has live data.${RESET}\n`);
}
