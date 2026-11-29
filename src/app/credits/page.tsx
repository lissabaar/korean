/**
 * "/credits" — where the app's data comes from and under which licences.
 *
 * Next.js page (server component), public like /privacy (no nav bar, no
 * anonymous session). The footer of every app page and the landing page link
 * here. Required in spirit by the licences: KRDict (CC BY-SA 2.0 KR) asks for
 * attribution and that adapted dictionary text stays under the same
 * licence; Unihan (Unicode License v3) asks for its notice.
 */

import type { Metadata } from "next";
import Link from "next/link";
import Logo from "@/components/Logo";
import { SITE_NAME } from "@/lib/site";

export const metadata: Metadata = { title: "Credits and licences" };

/** Shared look of the text blocks on this page. */
const h2 = "mt-8 text-lg font-semibold";
const p = "mt-2 text-sm leading-relaxed text-muted";
const a = "text-celadon-deep underline underline-offset-2";

/** The page. */
export default function CreditsPage() {
  return (
    <main className="mx-auto max-w-2xl px-5 py-10">
      <Link href="/" aria-label="Home">
        <Logo />
      </Link>
      <h1 className="mt-4 text-2xl font-bold tracking-tight">Credits and licences</h1>

      <h2 className={h2}>Korean dictionary</h2>
      <p className={p}>
        Headwords, definitions, English and Russian equivalents, levels, word origins (hanja) and
        example sentences come from{" "}
        <a href="https://krdict.korean.go.kr/" className={a} target="_blank" rel="noreferrer">
          한국어기초사전 (Basic Korean Dictionary)
        </a>{" "}
        by the National Institute of Korean Language (국립국어원), used under the{" "}
        <a href="https://creativecommons.org/licenses/by-sa/2.0/kr/" className={a} target="_blank" rel="noreferrer">
          Creative Commons Attribution-ShareAlike 2.0 Korea licence (CC BY-SA 2.0 KR)
        </a>{" "}
        — see the dictionary&apos;s{" "}
        <a href="https://krdict.korean.go.kr/kor/kboardPolicy/copyRightTermsInfo" className={a} target="_blank" rel="noreferrer">
          copyright policy
        </a>
        . {SITE_NAME} reformats this material (shortened definitions, selected examples); that
        adapted dictionary text is shared under the same licence, CC BY-SA 2.0 KR. The dictionary&apos;s
        audio and images are not used.
      </p>

      <h2 className={h2}>Hanja</h2>
      <p className={p}>
        Readings and meanings of Chinese characters come from the{" "}
        <a href="https://www.unicode.org/charts/unihan.html" className={a} target="_blank" rel="noreferrer">
          Unicode Unihan database
        </a>
        , © Unicode, Inc., used under the{" "}
        <a href="https://www.unicode.org/license.txt" className={a} target="_blank" rel="noreferrer">
          Unicode License v3
        </a>
        .
      </p>

      <h2 className={h2}>AI and pronunciation</h2>
      <p className={p}>
        Finding words in your text, meanings the dictionary lacks, some example sentences and their
        translations, and pronunciation audio are made by an AI model and are marked as such in the
        app. They can contain mistakes; the dictionary is preferred wherever it has an entry.
      </p>

      <h2 className={h2}>Icons</h2>
      <p className={p}>
        <a href="https://icons.getbootstrap.com/" className={a} target="_blank" rel="noreferrer">
          Bootstrap Icons
        </a>
        , MIT License.
      </p>

      <p className="mt-10 text-sm">
        <Link href="/privacy" className={a}>
          Privacy
        </Link>
      </p>
    </main>
  );
}
