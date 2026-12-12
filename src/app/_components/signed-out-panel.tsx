import Link from "next/link";
import StatePanel from "./state-panel";

export default function SignedOutPanel({ title = "Sign in to see your library" }: { title?: string }) {
  return (
    <StatePanel title={title} message="Your saved books, ratings and picks live in your account.">
      <Link
        href="/login"
        className="rounded-lg bg-primary px-6 py-3 text-sm font-medium text-white hover:bg-primary-hover"
      >
        Log in
      </Link>
      <Link
        href="/register"
        className="rounded-lg border border-border-strong bg-surface px-6 py-3 text-sm font-medium hover:bg-surface-muted"
      >
        Create account
      </Link>
    </StatePanel>
  );
}
