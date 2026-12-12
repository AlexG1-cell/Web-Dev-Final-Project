"use client";

import { useState } from "react";
import Link from "next/link";
// The navbar sits in the shared layout, so no page can tell it which link is current.
import { usePathname } from "next/navigation";
import { useUserAuth } from "../_utils/auth-context";

const links = [
  { href: "/", label: "Home" },
  { href: "/search", label: "Discover" },
  { href: "/recommendations", label: "Recommendations" },
  { href: "/library", label: "My Library" },
];

export default function Navbar() {
  const { user, loading, logOut } = useUserAuth();
  const pathname = usePathname();
  const [query, setQuery] = useState("");

  // "Kevin Matthew Saji" becomes "KS". Google accounts nearly always have a display name,
  // but fall back to the email so the avatar is never blank.
  const nameParts = (user?.displayName ?? user?.email ?? "?").trim().split(/\s+/);
  const first = nameParts[0][0];
  const last = nameParts.length > 1 ? nameParts[nameParts.length - 1][0] : "";
  const initials = (first + last).toUpperCase();

  return (
    <nav className="flex items-center justify-between border-b border-border bg-surface px-16 py-4">
      <div className="flex items-center gap-12">
        <Link href="/" className="flex items-center gap-2.5">
          <span className="flex size-9 items-center justify-center rounded-lg bg-primary">
            <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
              <path
                d="M2.08333 4.16667H7.5C8.16304 4.16667 8.79893 4.43006 9.26777 4.8989C9.73661 5.36774 10 6.00363 10 6.66667V16.6667C10 16.2246 9.8244 15.8007 9.51184 15.4882C9.19928 15.1756 8.77536 15 8.33333 15H2.08333V4.16667Z"
                stroke="white"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d="M17.9167 4.16667H12.5C11.837 4.16667 11.2011 4.43006 10.7322 4.8989C10.2634 5.36774 10 6.00363 10 6.66667V16.6667C10 16.2246 10.1756 15.8007 10.4882 15.4882C10.8007 15.1756 11.2246 15 11.6667 15H17.9167V4.16667Z"
                stroke="white"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
          <span className="font-serif text-2xl font-semibold tracking-tight">BookMatch</span>
        </Link>
        <ul className="flex items-center gap-1">
          {links.map((link) => {
            // Home only matches exactly; the others also cover their sub-pages.
            // A book's page counts as Discover, since that is where books are found.
            const isActive =
              link.href === "/"
                ? pathname === "/"
                : pathname.startsWith(link.href) ||
                  (link.href === "/search" && pathname.startsWith("/books/"));
            return (
              <li key={link.href}>
                <Link
                  href={link.href}
                  aria-current={isActive ? "page" : undefined}
                  className={`rounded-lg px-3 py-2 text-sm font-medium ${
                    isActive
                      ? "bg-primary-soft text-primary"
                      : "text-ink-muted hover:bg-primary-soft hover:text-primary"
                  }`}
                >
                  {link.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </div>

      <div className="flex items-center gap-3">
        <form action="/search" method="get" className="flex h-10 w-65 items-center gap-2 rounded-full bg-surface-muted px-3.5">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" className="shrink-0 text-ink-muted" aria-hidden="true">
            <path
              d="M12 7.33333C12 9.91066 9.91066 12 7.33333 12C4.756 12 2.66667 9.91066 2.66667 7.33333C2.66667 4.756 4.756 2.66667 7.33333 2.66667C9.91066 2.66667 12 4.756 12 7.33333Z"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path d="M13.3333 13.3333L11 11" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <input
            type="search"
            name="q"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            required
            placeholder="Search books…"
            aria-label="Search books"
            className="w-full bg-transparent text-sm placeholder:text-ink-muted focus:outline-none"
          />
        </form>

        {loading ? (
          // Same size as the signed-in avatar, so nothing jumps when Firebase answers.
          <div className="size-10 rounded-full bg-surface-muted" />
        ) : user ? (
          <div className="flex items-center gap-2">
            <Link
              href="/dashboard"
              title="Your dashboard"
              aria-current={pathname === "/dashboard" ? "page" : undefined}
              className={`flex size-10 items-center justify-center rounded-full bg-primary-soft text-xs font-semibold tracking-wider text-primary ${
                pathname === "/dashboard" ? "border-2 border-primary" : ""
              }`}
            >
              {initials}
            </Link>
            <button
              type="button"
              onClick={logOut}
              className="rounded-lg px-3 py-2 text-sm font-medium text-ink-muted hover:text-ink"
            >
              Log out
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <Link href="/login" className="rounded-lg px-6 py-3 text-sm font-medium text-primary hover:bg-primary-soft">
              Log in
            </Link>
            <Link href="/register" className="rounded-lg bg-primary px-6 py-3 text-sm font-medium text-white hover:bg-primary-hover">
              Sign up
            </Link>
          </div>
        )}
      </div>
    </nav>
  );
}
