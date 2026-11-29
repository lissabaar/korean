"use client";

/**
 * Top navigation bar shown on every app page: links (Home, Learn, Review,
 * Add, Categories, Settings) and the account / sign-in link.
 *
 * React client component ("use client"): runs in the browser, so it can hold
 * state, react to clicks and call the API with fetch(). It cannot touch the
 * database or secret keys. (it highlights the current page, which needs the
 * browser's URL).
 */

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { useOnline } from "@/lib/offline/online";
import Logo, { LogoMark } from "./Logo";

/** Fired on window when a nav link to the current page is clicked; detail = href. */
export const SAME_PAGE_EVENT = "hangugo:same-page";

interface NavItem {
  href: string;
  label: string;
  /** Bootstrap Icons class — or `glyph`, a character shown as the icon. */
  icon?: string;
  glyph?: string;
  /** Works offline (kept pages + the offline card pack); the rest is hidden then. */
  offline?: boolean;
}

/** Left to right: home and how it works first (owner's order), then the rest. */
const LINKS: NavItem[] = [
  { href: "/", label: "Home", icon: "bi-house", offline: true },
  { href: "/how-it-works", label: "How it works", icon: "bi-info-circle", offline: true },
  { href: "/learn", label: "Learn", icon: "bi-stars", offline: true },
  { href: "/review", label: "Review", icon: "bi-arrow-repeat", offline: true },
  { href: "/add", label: "Add", icon: "bi-plus-lg" },
  { href: "/categories", label: "Categories", icon: "bi-grid" },
  { href: "/stats", label: "Statistics", icon: "bi-bar-chart" },
  // 字 — the "ja" of 한자 (漢字): "written character".
  { href: "/hanja", label: "Hanja", glyph: "字" },
];

/** Settings sits apart at the right edge (where the theme button was). */
const SETTINGS: NavItem = { href: "/settings", label: "Settings", icon: "bi-gear" };

/** `email` is null for a visitor without an account. */
export default function Nav({ email }: { email: string | null }) {
  const pathname = usePathname();
  // Offline, pages that need the server (Add, Categories, Statistics, Hanja,
  // Settings) are hidden instead of failing to open; a cloud mark says why.
  const online = useOnline();
  // The link just tapped, until its page shows: its icon turns into a spinner
  // at once, so a slow page (offline, weak signal) does not look frozen.
  const [pending, setPending] = useState<string | null>(null);
  // A new page is on screen: the wait is over. (Reset during render when the
  // path changes — React's pattern for state derived from a prop.)
  const [shownPath, setShownPath] = useState(pathname);
  if (shownPath !== pathname) {
    setShownPath(pathname);
    setPending(null);
  }
  // Safety net: a navigation that never finishes does not spin forever.
  useEffect(() => {
    if (!pending) return;
    const timer = setTimeout(() => setPending(null), 15000);
    return () => clearTimeout(timer);
  }, [pending]);
  const go = (href: string) => {
    if (href !== pathname) setPending(href);
  };
  return (
    <header className="sticky top-[env(safe-area-inset-top,0px)] z-10 border-b border-line bg-paper/90 backdrop-blur">
      <nav className="mx-auto flex min-w-0 max-w-6xl items-center gap-0.5 px-3 py-2 sm:gap-1 sm:px-6">
        {/* Full wordmark from sm up; on phones the short mark, or the bar
            (logo + nine icons) is wider than the screen and the page scrolls
            sideways. */}
        <Link href="/" className="mr-1.5 shrink-0 sm:mr-2" aria-label="Home">
          <span className="sm:hidden">
            <LogoMark />
          </span>
          <span className="hidden sm:inline">
            <Logo />
          </span>
        </Link>
        {LINKS.filter((link) => online || link.offline).map((link) => (
          <NavLink key={link.href} link={link} pathname={pathname} online={online} pending={pending === link.href} onGo={go} />
        ))}
        {!online && (
          <span className="ml-1 flex items-center gap-1.5 rounded-md px-2 py-1.5 text-xs text-muted" title="No connection: Learn and Review work from the cards kept on this device">
            <i className="bi bi-cloud-slash" aria-hidden />
            <span className="hidden sm:inline">Offline</span>
          </span>
        )}
        <div className="ml-auto flex items-center">
          {email === null ? (
            // No account yet. Sign-in links to sign-up, and either way the words
            // added so far come along.
            <Link
              href="/sign-in"
              className="rounded-md px-2 py-1.5 text-sm font-medium text-celadon-deep"
            >
              <i className="bi bi-person-circle sm:mr-1.5" aria-hidden />
              <span className="hidden sm:inline">Sign in</span>
            </Link>
          ) : null}
          {online && <NavLink link={SETTINGS} pathname={pathname} online pending={pending === SETTINGS.href} onGo={go} />}
        </div>
      </nav>
    </header>
  );
}

/**
 * One nav entry: icon (or glyph), with its label on wide screens. Offline it
 * is a plain link: a full page load the service worker answers from the kept
 * copy at once, instead of Next.js first asking the server for the page's
 * data (which hung without a connection). `pending` shows a spinner in place
 * of the icon while the page loads.
 */
function NavLink({
  link,
  pathname,
  online,
  pending,
  onGo,
}: {
  link: NavItem;
  pathname: string;
  online: boolean;
  pending: boolean;
  onGo: (href: string) => void;
}) {
  const active = link.href === "/" ? pathname === "/" : pathname.startsWith(link.href);
  const className = `rounded-md px-1.5 py-1.5 text-sm sm:px-2 ${
    active ? "bg-celadon-soft font-medium text-celadon-deep" : "text-muted hover:text-ink"
  }`;
  const icon = pending ? (
    <span className="inline-block size-3.5 animate-spin rounded-full border-2 border-celadon border-t-transparent align-[-0.15em] lg:mr-1.5" aria-hidden />
  ) : link.glyph ? (
    <span className="korean font-semibold leading-none lg:mr-1.5" aria-hidden>
      {link.glyph}
    </span>
  ) : (
    <i className={`bi ${link.icon} lg:mr-1.5`} aria-hidden />
  );
  if (!online) {
    return (
      <a href={link.href} aria-current={active ? "page" : undefined} aria-label={link.label} onClick={() => onGo(link.href)} className={className}>
        {icon}
        <span className="hidden lg:inline">{link.label}</span>
      </a>
    );
  }
  return (
    <Link
      href={link.href}
      aria-current={active ? "page" : undefined}
      aria-label={link.label}
      // Clicking the page you are on does not remount it in Next.js, so
      // the page would stay as it is (the + on a finished import did
      // nothing). Tell the page instead; /add starts over (AddWords).
      onClick={() => {
        if (active) window.dispatchEvent(new CustomEvent(SAME_PAGE_EVENT, { detail: link.href }));
        else onGo(link.href);
      }}
      className={className}
    >
      {icon}
      {/* Icons only below lg: nine labels do not fit on a phone or tablet. */}
      <span className="hidden lg:inline">{link.label}</span>
    </Link>
  );
}
