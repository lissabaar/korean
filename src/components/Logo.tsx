/**
 * The HANIWORD wordmark: the name in caps, "HANI" underlined by the same light
 * highlighter stroke as the app icon (lib/app-icon.tsx) — a word marked in a
 * text. Shown in the nav, on the sign-in / sign-up form and the privacy page.
 *
 * React component without state or browser APIs, so both server pages and
 * client components (Nav) can render it. `size` picks the text size.
 */

import { SITE_NAME } from "@/lib/site";

export default function Logo({ size = "md" }: { size?: "md" | "lg" }) {
  return (
    <span
      className={`inline-flex items-baseline font-bold tracking-tight text-celadon-deep ${
        size === "lg" ? "text-4xl" : "text-lg"
      }`}
      aria-label={SITE_NAME}
    >
      {/* The highlighter: a light band across the lower part of "HANI". */}
      <span className="bg-[linear-gradient(transparent_62%,var(--color-celadon-soft)_62%)] px-px" aria-hidden>
        HANI
      </span>
      <span aria-hidden>WORD</span>
    </span>
  );
}

/**
 * The short mark for narrow screens: the app icon in small (white "h" over a
 * light highlighter stroke on the celadon square, same drawing as
 * lib/app-icon.tsx). The nav shows it on phones, where the full HANIWORD
 * wordmark pushed the bar wider than the screen.
 */
export function LogoMark() {
  return (
    <span
      className="inline-flex size-7 items-center justify-center rounded-lg bg-[linear-gradient(140deg,#6a9a85_0%,#3c5f52_55%,#2a4239_100%)]"
      aria-label={SITE_NAME}
    >
      <svg width="16" height="18" viewBox="0 0 52 62" aria-hidden>
        <path d="M12 6 V44" stroke="#f6f8f6" strokeWidth="11" strokeLinecap="round" fill="none" />
        <path d="M12 32 A14 14 0 0 1 40 32 V44" stroke="#f6f8f6" strokeWidth="11" strokeLinecap="round" fill="none" />
        <rect x="1" y="53" width="50" height="7" rx="3.5" fill="#c7e3d4" />
      </svg>
    </span>
  );
}
