// Checks whether everything the project depends on actually works.
//
// Run it with:  npm run check-keys
//
// Google Books is the only data source needing a key. BookRank and Open Library need
// none, but we check them anyway, because "the home page is empty" is otherwise a
// mystery. Firebase is checked last, because it is the fiddliest to set up.
//
// Nothing in this script prints a key or any part of a private key. It only ever
// reports a length and the last four characters, which is enough to tell two keys
// apart without exposing either.

// Pull the key out of the environment. The npm script loads .env.local for us.
const googleKey = process.env.GOOGLE_BOOKS_API_KEY?.trim();

// The server side Firebase credential, as one line of JSON.
const firebaseServiceAccount = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();

// The browser side Firebase settings. These are not secret, they just identify the
// project, but the app cannot sign anyone in if any of them is missing.
const firebaseClientVars = [
  "NEXT_PUBLIC_FIREBASE_API_KEY",
  "NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN",
  "NEXT_PUBLIC_FIREBASE_PROJECT_ID",
  "NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET",
  "NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID",
  "NEXT_PUBLIC_FIREBASE_APP_ID",
];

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
  const service = "Google Books      ";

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


// Tests the Firebase service account by using it for real.
//
// Checking that the variable is set proves very little: the usual failures are a
// credential that parses but belongs to a different project, or a project whose
// Firestore database was never created. Both only show up when you make a call, so
// this makes two.
async function checkFirebaseServer() {
  // Padded so every service name lines up in the output.
  const service = "Firebase server   ";

  // Nothing to test when the credential has not been filled in yet.
  if (!firebaseServiceAccount) {
    missing(
      service,
      "Set FIREBASE_SERVICE_ACCOUNT_JSON in .env.local. Firebase console > Project settings > " +
        "Service accounts > Generate new private key, then paste the whole downloaded file on one line."
    );
    return null;
  }

  // Turn the text back into an object. A stray quote or a half pasted file lands here.
  let parsed;
  try {
    parsed = JSON.parse(firebaseServiceAccount);
  } catch (error) {
    problem(
      service,
      `the value is not valid JSON (${error.message})`,
      "Paste the whole downloaded file, including the outer braces, as a single line. " +
        "Wrap it in single quotes so the double quotes inside survive."
    );
    return null;
  }

  // Check the three fields the Admin SDK actually needs before trying to use them,
  // so a missing one reads as "this field is missing" rather than an SDK stack trace.
  for (const field of ["project_id", "client_email", "private_key"]) {
    if (typeof parsed[field] !== "string" || parsed[field].trim() === "") {
      problem(
        service,
        `the JSON is missing ${field}`,
        "This does not look like a service account file. Make sure you used Service accounts > " +
          "Generate new private key, not the web app config from the General tab."
      );
      return null;
    }
  }

  // A real private key is a PEM block. Catching this here is worth it because the
  // most common mistake is pasting the file with its line breaks turned into \n
  // and then losing them again somewhere along the way.
  if (!parsed.private_key.includes("BEGIN PRIVATE KEY")) {
    problem(
      service,
      "private_key does not look like a key",
      "It should start with -----BEGIN PRIVATE KEY-----. Copy it straight from the downloaded file."
    );
    return null;
  }

  // Load the Admin SDK only now, so a missing credential does not pay for the import.
  let cert, initializeApp, getAuth, getFirestore;
  try {
    ({ cert, initializeApp } = await import("firebase-admin/app"));
    ({ getAuth } = await import("firebase-admin/auth"));
    ({ getFirestore } = await import("firebase-admin/firestore"));
  } catch (error) {
    problem(service, `could not load firebase-admin (${error.message})`, "Run npm install.");
    return null;
  }

  // Start a throwaway app under its own name, so this never collides with anything.
  let app;
  try {
    app = initializeApp(
      {
        credential: cert({
          projectId: parsed.project_id,
          clientEmail: parsed.client_email,
          // Newlines sometimes survive as the two characters backslash and n.
          // The app does the same conversion, so do it here too.
          privateKey: parsed.private_key.replace(/\\n/g, "\n"),
        }),
      },
      "check-keys"
    );
  } catch (error) {
    problem(service, `the credential was rejected (${error.message})`, "Generate a new private key and paste it again.");
    return null;
  }

  // Call Auth. Asking for one user proves Google accepted the credential, and it
  // works on a brand new project with no users at all.
  try {
    await getAuth(app).listUsers(1);
  } catch (error) {
    const reason = error.message ?? String(error);
    // The Identity Toolkit API is off, which happens when no sign-in method was ever enabled.
    if (/identitytoolkit|has not been used|disabled|not enabled/i.test(reason)) {
      problem(
        service,
        "the credential works but Authentication is not set up on that project",
        "Firebase console > Build > Authentication > Get started, then enable a sign-in provider."
      );
      return parsed;
    }
    problem(service, `Auth rejected the credential: ${reason.slice(0, 180)}`, null);
    return parsed;
  }

  // Call Firestore. A project can exist with no database, and then every save fails
  // at runtime with an error that does not mention the real cause.
  try {
    await getFirestore(app).collection("check-keys").limit(1).get();
  } catch (error) {
    const reason = error.message ?? String(error);
    // This is what Firestore says when the database was never created.
    if (/NOT_FOUND|does not exist|5 NOT_FOUND/i.test(reason)) {
      problem(
        service,
        "Auth works but there is no Firestore database on that project",
        "Firebase console > Build > Firestore Database > Create database. Pick production mode; " +
          "our own rules replace the defaults."
      );
      return parsed;
    }
    problem(service, `Firestore rejected the call: ${reason.slice(0, 180)}`, null);
    return parsed;
  }

  pass(service, `Auth and Firestore both answered, project ${parsed.project_id}`);
  return parsed;
}

// Checks the browser side settings are present and point at the same project.
//
// These cannot be tested by calling anything useful, but the mistake worth catching
// is a service account from one project next to a web app config from another. That
// combination looks fine and then the server rejects every token the browser sends.
function checkFirebaseClient(serviceAccount) {
  // Padded so every service name lines up in the output.
  const service = "Firebase browser  ";

  // Find which of the six are still empty.
  const notSet = firebaseClientVars.filter((name) => !process.env[name]?.trim());

  if (notSet.length === firebaseClientVars.length) {
    missing(
      service,
      "None of the NEXT_PUBLIC_FIREBASE values are set. Firebase console > Project settings > " +
        "General > Your apps > add a Web app, then copy the config values it shows."
    );
    return;
  }

  if (notSet.length > 0) {
    problem(
      service,
      `${notSet.length} of ${firebaseClientVars.length} values are missing`,
      `Still empty: ${notSet.join(", ")}`
    );
    return;
  }

  // Compare the two project ids, if we got far enough to know the server one.
  const clientProject = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID.trim();
  if (serviceAccount && serviceAccount.project_id !== clientProject) {
    problem(
      service,
      `the browser config is for project ${clientProject} but the service account is for ${serviceAccount.project_id}`,
      "These must be the same project, or the server will reject every sign-in. Take both from the same place."
    );
    return;
  }

  pass(service, `all six values set, project ${clientProject}`);
}

// Run every check and summarise.
console.log("\nChecking everything BookMatch depends on\n");

await checkGoogle();
await checkBookRank();
await checkOpenLibrary();

// Firebase last, and the browser check after the server one so it can compare the
// two project ids. Keep the service account it parsed, or null if it could not.
const serviceAccount = await checkFirebaseServer();
checkFirebaseClient(serviceAccount);

console.log("");

if (anyFailure) {
  console.log(`${YELLOW}Something still needs attention. See the notes above.${RESET}\n`);
  // Set the exit code rather than calling process.exit, which would tear the process
  // down while fetch still has sockets closing and trips a libuv assertion on Windows.
  // Letting the script end on its own gives those handles time to close cleanly.
  process.exitCode = 1;
} else {
  console.log(`${GREEN}Everything works. Run npm run dev and the app has live data and working sign-in.${RESET}\n`);
}
