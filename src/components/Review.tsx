"use client";

/**
 * The study screen, shared by /learn and /review.
 *
 * React client component ("use client"): runs in the browser, so it can hold
 * state, react to clicks and call the API with fetch(). It cannot touch the
 * database or secret keys.
 *
 * Loads a session from /api/review/session, shuffles it, and shows one card
 * at a time:
 *   - Intro: a new word not seen yet is first shown whole, with "Start
 *     learning" / "Skip for 3 days" (/api/review/intro).
 *   - Question: pick the right option (CHOICE) or type the answer (TYPING);
 *     the answer goes to /api/review/answer, which grades it.
 *   - Feedback: right/wrong, then the back of the card (Back).
 * A learning card that has not graduated comes back at a random later place
 * (advance). Below: the pieces of a card — Intro, Question, Front, Back.
 */

import Link from "next/link";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import posthog from "posthog-js";
import type { DeckStats, ReviewItem, StudyMode } from "@/lib/review/queue";
import type { AnswerResult } from "@/lib/review/submit";
import { stepsToLearn, typedFromStreak } from "@/lib/review/steps";
import { levelLabel, posLabel } from "@/lib/dictionary/labels";
import type { WordDetails } from "@/lib/words/edit";
import {
  enqueue,
  forgetCard,
  isOfflineError,
  loadPack,
  markIntroduced,
  offlineSession,
  updateLearning,
} from "@/lib/offline/store";
import { gradeOffline } from "@/lib/offline/grade";
import { fetchWithTimeout, isOnline, markOffline, markOnline } from "@/lib/offline/online";
import SpeakButton, { speakKorean } from "./SpeakButton";
import WordEditor from "./WordEditor";

type Load = "loading" | "ready" | "error";

/**
 * A learning card answered but not graduated goes back to a random place in
 * the rest of the session, at least this many cards later (never straight
 * back). A small fixed gap (it used to be 2-5) made ten words cycle in
 * almost the same order every round.
 */
const REQUEUE_MIN = 2;

/** Where a repeated card goes back: a random position from REQUEUE_MIN to the end. */
function requeueGap(restLength: number): number {
  if (restLength <= REQUEUE_MIN) return restLength;
  return REQUEUE_MIN + Math.floor(Math.random() * (restLength - REQUEUE_MIN + 1));
}

/**
 * Order of the cards in a session is shuffled — learning the same words in
 * the same sequence teaches the sequence, not the words. (The exercise type
 * of each card stays a pure function of its state; only order is random.)
 */
function shuffle<T>(items: T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * The study session. `mode`: "learn" (new words), "review" (due reviews) or
 * "all". The queue's head is the card on screen.
 */
/**
 * Text sizes on the card, by the user's "Card text size" setting
 * (User.cardTextSize: 0 normal, 1 large, 2 extra large). Shared through a
 * context so every part of the card reads the same setting.
 */
// input / inputEn: the answer field (Korean / English) and the options of a
// choice question follow the card's text size too — large card text with a
// small field to type in looked off.
const TEXT_SIZES = [
  { meaning: "text-2xl", second: "text-base", example: "text-lg sm:text-base", exampleTranslation: "text-sm", definition: "text-base", input: "text-2xl", inputEn: "text-lg", option: "text-xl", optionEn: "text-base" },
  { meaning: "text-3xl", second: "text-lg", example: "text-xl", exampleTranslation: "text-base", definition: "text-lg", input: "text-3xl", inputEn: "text-xl", option: "text-2xl", optionEn: "text-lg" },
  { meaning: "text-4xl", second: "text-xl", example: "text-2xl", exampleTranslation: "text-lg", definition: "text-xl", input: "text-4xl", inputEn: "text-2xl", option: "text-3xl", optionEn: "text-xl" },
] as const;
type TextSize = (typeof TEXT_SIZES)[number];
const TextSizeContext = createContext<TextSize>(TEXT_SIZES[1]);

/** The meaning a card leads with — the same order as meaningText() on the server. */
function leadMeaning(
  translation: string | null,
  own: string | null,
  definitionKnown: string | null,
  definitionTarget: string | null,
  myMeaningFirst: boolean,
): string {
  return (myMeaningFirst ? own : null) ?? translation ?? definitionKnown ?? own ?? definitionTarget ?? "";
}

/**
 * A card after its word was edited on the spot: the new spelling, meanings,
 * definition, example and categories, also in the options of a choice
 * question (the server grades against the edited word from now on).
 */
function withEdit(item: ReviewItem, word: WordDetails, myMeaningFirst: boolean): ReviewItem {
  const translation = word.translation.trim() || null;
  const own = word.userMeaning.trim() || null;
  const definition = word.definition.trim() || null;
  const recall = item.direction === "RECALL";
  const oldCorrect = recall
    ? item.back.lemma
    : leadMeaning(item.back.translation, item.back.userMeaning, item.back.definitionKnown, item.back.definitionTarget, myMeaningFirst);
  const newCorrect = recall
    ? word.lemma
    : leadMeaning(translation, own, item.back.definitionKnown, definition, myMeaningFirst);
  const main = leadMeaning(translation, own, null, null, myMeaningFirst) || null;
  const second = myMeaningFirst ? translation : own;
  const example = word.example.trim() || null;
  return {
    ...item,
    categories: [...word.categories].sort(),
    choices: item.choices?.map((choice) => (choice === oldCorrect ? newCorrect : choice)) ?? null,
    hint: item.hint && recall ? [...word.lemma][0] : item.hint,
    front: item.front.lemma
      ? { ...item.front, lemma: word.lemma }
      : {
          ...item.front,
          meaning: item.front.meaning === null ? null : main,
          altMeaning: item.front.meaning === null ? null : second && second !== main ? second : null,
          definitionTarget: item.front.definitionTarget === null ? null : definition,
        },
    back: {
      ...item.back,
      lemma: word.lemma,
      // A new spelling no longer matches the hanja looked up for the old one.
      hanja: word.lemma === item.back.lemma ? item.back.hanja : null,
      translation,
      userMeaning: own,
      // Hidden by the setting before the edit (and still has English): stays hidden.
      definitionTarget: item.back.definitionTarget === null && translation ? null : definition,
      example,
      // Saved with the word (translated on save when it was new).
      exampleTranslation: word.exampleEnglish.trim() || null,
    },
  };
}

export default function Review({ mode }: { mode: StudyMode }) {
  const [load, setLoad] = useState<Load>("loading");
  const [queue, setQueue] = useState<ReviewItem[]>([]);
  const [total, setTotal] = useState(0);
  const [done, setDone] = useState(0);
  const [correctCount, setCorrectCount] = useState(0);
  const [stats, setStats] = useState<DeckStats | null>(null);
  const [autoPlay, setAutoPlay] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Words met in this session: the other direction of the same word needs no second intro.
  const [introduced, setIntroduced] = useState<Set<string>>(() => new Set());
  /** The word open in the editor under the card (its Entry id), if any. */
  const [editing, setEditing] = useState<string | null>(null);
  // The editor opens under the card — below the screen on a phone, so Edit
  // looked dead. Bring it into view when it opens.
  const editorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (editing) editorRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [editing]);
  const [myMeaningFirst, setMyMeaningFirst] = useState(false);
  const [categoryNames, setCategoryNames] = useState<string[]>([]);
  const [textSize, setTextSize] = useState(1);
  /**
   * No connection: the session comes from the offline pack and answers are
   * graded on the device and queued (lib/offline); <OfflineSync/> sends them
   * once online again.
   */
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    // Known offline: straight to the kept cards. Otherwise the server gets a
    // few seconds — a hanging request used to keep the screen empty.
    (isOnline() ? fetchWithTimeout(`/api/review/session?mode=${mode}`, {}, 5000) : Promise.reject(new TypeError("offline")))
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error ?? "Could not load reviews.");
        markOnline();
        setQueue(shuffle(data.items));
        setTotal(data.items.length);
        setStats(data.stats);
        setAutoPlay(Boolean(data.autoPlay));
        setMyMeaningFirst(Boolean(data.myMeaningFirst));
        setCategoryNames(data.categoryNames ?? []);
        setTextSize(typeof data.textSize === "number" ? data.textSize : 1);
        setLoad("ready");
      })
      .catch(async (cause) => {
        // No connection: study from the cards kept on this device.
        const kept = isOfflineError(cause) ? await offlineSession(mode) : null;
        if (isOfflineError(cause)) markOffline();
        if (kept) {
          setOffline(true);
          setQueue(shuffle(kept.items));
          setTotal(kept.items.length);
          setAutoPlay(kept.pack.autoPlay);
          setMyMeaningFirst(kept.pack.myMeaningFirst);
          setTextSize(kept.pack.textSize);
          setLoad("ready");
          return;
        }
        setError(
          isOfflineError(cause)
            ? "You are offline, and no cards are saved on this device yet. Open the app once with a connection: it keeps the next days' cards for offline study."
            : cause instanceof Error
              ? cause.message
              : "Could not load reviews.",
        );
        setLoad("error");
      });
  }, [mode]);

  const current = queue[0];
  const showIntro = Boolean(current?.intro && !introduced.has(current.senseId));

  /**
   * The editor under the card closed. After a save, every card of that word
   * in this session takes the edited data; after a delete, they leave it.
   */
  async function finishEdit(entryId: string, changed: boolean, deleted?: boolean, studiedSenseIds?: string[]) {
    setEditing(null);
    if (!changed) return;
    if (deleted) {
      setQueue((items) => items.filter((item) => item.entryId !== entryId));
      return;
    }
    // Meanings unticked in the editor: their cards are gone, so they leave
    // the session. Newly ticked ones start in a later session.
    if (studiedSenseIds) {
      setQueue((items) =>
        items.filter((item) => item.entryId !== entryId || studiedSenseIds.includes(item.senseId)),
      );
    }
    try {
      const response = await fetch(`/api/words/${entryId}`);
      if (!response.ok) return;
      const word: WordDetails = await response.json();
      setQueue((items) => items.map((item) => (item.entryId === entryId ? withEdit(item, word, myMeaningFirst) : item)));
    } catch {
      // Saved anyway; the card shows the old text until the next session.
    }
  }

  /** "Start learning": the word joins the drill a few cards later. */
  async function startWord(item: ReviewItem) {
    setEditing(null);
    try {
      if (offline) throw new TypeError("offline");
      const response = await fetchWithTimeout("/api/review/intro", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cardId: item.cardId, action: "start" }),
      });
      if (!response.ok) throw new Error((await response.json()).error ?? "Could not save that.");
    } catch (cause) {
      // Offline: remembered on the device, sent later.
      if (!isOfflineError(cause)) throw cause;
      enqueue({ kind: "intro", cardId: item.cardId, action: "start" });
      setOffline(true);
      markOffline();
    }
    void markIntroduced(item.senseId);
    setIntroduced((set) => new Set(set).add(item.senseId));
    setQueue(([head, ...rest]) => {
      const at = requeueGap(rest.length);
      return [...rest.slice(0, at), head, ...rest.slice(at)];
    });
  }

  /**
   * "Skip" (the word leaves this session and new ones for a few days) or "I
   * know it" (it goes straight to review, first check in 3 days): either way
   * another word takes its place in the session.
   */
  async function skipWord(item: ReviewItem, action: "skip" | "known" = "skip") {
    setEditing(null);
    let replacement: ReviewItem[] = [];
    try {
      if (offline) throw new TypeError("offline");
      const response = await fetchWithTimeout("/api/review/intro", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cardId: item.cardId,
          action,
          sessionSenseIds: [...new Set(queue.map((q) => q.senseId))],
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Could not save that.");
      replacement = data.replacement ?? [];
    } catch (cause) {
      // Offline: remembered and sent later; no replacement word until then.
      if (!isOfflineError(cause)) throw cause;
      enqueue({ kind: "intro", cardId: item.cardId, action });
      setOffline(true);
      markOffline();
    }
    void forgetCard(item.cardId);
    setQueue((items) => {
      const rest = items.filter((q) => q.senseId !== item.senseId);
      // Spread the newcomers through the rest of the session.
      for (const fresh of shuffle(replacement)) {
        const at = Math.floor(Math.random() * (rest.length + 1));
        rest.splice(at, 0, fresh);
      }
      return rest;
    });
  }

  /** Called once the user has seen the feedback and moves on. */
  function advance(result: AnswerResult) {
    setEditing(null);
    setDone((n) => n + 1);
    if (result.correct) setCorrectCount((n) => n + 1);
    setQueue(([head, ...rest]) => {
      if (!result.requeue) return rest;
      // Mirror pickExercise(): the last learning steps are typed (steps.ts).
      const typed = result.learningStreak >= typedFromStreak(head.learningGoal);
      const answer = head.direction === "RECALL" ? head.back.lemma : (head.back.translation ?? "");
      const again: ReviewItem = {
        ...head,
        learningStreak: result.learningStreak,
        exercise: typed ? "TYPING" : "CHOICE",
        hint: typed && answer ? [...answer][0] : null,
        selfGraded: typed ? head.direction === "RECOGNITION" && !head.back.translation : head.choices === null,
      };
      // Comes back a few cards later — how many varies, so the gap cannot be learned either.
      const at = requeueGap(rest.length);
      return [...rest.slice(0, at), again, ...rest.slice(at)];
    });
  }

  if (load === "loading") {
    return <Shell><p className="text-muted">Loading your cards…</p></Shell>;
  }

  if (load === "error") {
    return (
      <Shell>
        <p role="alert" className="rounded-md bg-clay-soft px-3 py-2.5 text-sm text-clay">
          {error}
        </p>
      </Shell>
    );
  }

  if (total === 0) {
    return (
      <Shell>
        <div className="rounded-2xl border border-line bg-surface p-6">
          <p className="korean text-3xl text-celadon-deep">쉬는 시간</p>
          <p className="mt-2 font-medium">
            {mode === "learn"
              ? "No new words to learn."
              : mode === "mastered"
                ? "No mastered words yet."
                : "Nothing to review right now."}
          </p>
          <p className="mt-1 text-sm text-muted">
            {stats && stats.words === 0
              ? "Add some words first — they show up here to learn."
              : mode === "learn"
                ? "Add words, or switch Learn on for more categories."
                : mode === "mastered"
                  ? "A word is mastered after three right reviews in a row, the last one weeks after the one before — see How learning works."
                  : "Everything is scheduled for later. Come back then, or learn new words."}
          </p>
          {mode !== "learn" && mode !== "mastered" && stats?.nextDue && (
            <NextReview at={new Date(stats.nextDue)} soon={stats.dueSoon} />
          )}
          <Link
            href="/add"
            className="mt-5 inline-block rounded-md bg-celadon-deep px-5 py-2.5 text-sm font-medium text-paper"
          >
            Add words
          </Link>
        </div>
      </Shell>
    );
  }

  if (!current) {
    return (
      <Shell>
        <div className="rounded-2xl border border-line bg-surface p-6">
          <p className="korean text-3xl text-celadon-deep">수고했어요</p>
          <p className="mt-2 font-medium">Session done.</p>
          <p className="mt-1 text-sm text-muted">
            {done} answers, {correctCount} right.
          </p>
          <UpNext />
          <div className="mt-5 flex gap-3">
            <Link
              href="/"
              className="rounded-md bg-celadon-deep px-5 py-2.5 text-sm font-medium text-paper"
            >
              Back home
            </Link>
            <Link href="/add" className="rounded-md border border-line px-5 py-2.5 text-sm">
              Add words
            </Link>
          </div>
        </div>
      </Shell>
    );
  }

  // Requeued learning cards make the session longer than it started.
  const progress = done / (done + queue.length);

  return (
    <Shell>
      <div className="mb-5">
        <div className="mb-1.5 flex justify-between text-xs text-muted">
          <span>
            {showIntro
              ? "New word"
              : current.phase === "MASTERED"
              ? "Mastered word · practice"
              : current.phase === "LEARNING"
              ? `New word · right in a row: ${current.learningStreak}/${stepsToLearn(current.learningGoal)}`
              : "Review"}
          </span>
          <span className="tabular-nums">{queue.length} cards left this session</span>
        </div>
        <div className="h-1 overflow-hidden rounded-full bg-line" aria-hidden>
          <div
            className="h-full bg-celadon transition-[width]"
            style={{ width: `${Math.round(progress * 100)}%` }}
          />
        </div>
        {offline && (
          <p className="mt-2 flex items-center gap-2 rounded-xl bg-celadon-soft px-3 py-2 text-xs text-celadon-deep">
            <i className="bi bi-cloud-slash" aria-hidden />
            Offline. Your answers are kept on this device and sent when you are back online.
          </p>
        )}
      </div>

      <TextSizeContext.Provider value={TEXT_SIZES[textSize] ?? TEXT_SIZES[1]}>
      {showIntro ? (
        <Intro
          key={`intro-${current.cardId}`}
          item={current}
          autoPlay={autoPlay}
          onStart={() => startWord(current)}
          onSkip={() => skipWord(current)}
          onKnown={() => skipWord(current, "known")}
          onEdit={() => setEditing(current.entryId)}
        />
      ) : (
        // Keyed on the card and attempt, so state resets for every question.
        <Question
          key={`${current.cardId}-${done}`}
          item={current}
          onDone={advance}
          autoPlay={autoPlay}
          onEdit={() => setEditing(current.entryId)}
          editing={editing === current.entryId}
          offline={offline}
          onOffline={() => setOffline(true)}
        />
      )}

      {editing && editing === current.entryId && (
        // scroll-mt clears the sticky nav; the bottom margin on phones keeps
        // the editor's Save above the pinned Next bar.
        <div ref={editorRef} className="mt-4 mb-24 scroll-mt-16 overflow-hidden rounded-2xl border border-celadon bg-surface sm:mb-0">
          <WordEditor
            wordId={editing}
            allCategoryNames={categoryNames}
            onDone={(changed, deleted, studiedSenseIds) => finishEdit(editing, changed, deleted, studiedSenseIds)}
          />
        </div>
      )}
      </TextSizeContext.Provider>
    </Shell>
  );
}

/** Page frame (width and padding) shared by every state of the screen. */
/**
 * Countdown to the next review when nothing is due: "next word in 2 h 13
 * min", how many come up within a day, and a button once the time is up.
 */
function NextReview({ at, soon }: { at: Date; soon: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const left = at.getTime() - now;

  if (left <= 0) {
    return (
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="mt-4 rounded-md bg-celadon-deep px-5 py-2.5 text-sm font-medium text-paper"
      >
        <i className="bi bi-arrow-repeat mr-1.5" aria-hidden />
        Words are ready — start review
      </button>
    );
  }

  const seconds = Math.ceil(left / 1000);
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  // Seconds only matter in the last hour; days only beyond one.
  const parts = days > 0 ? [`${days} d`, `${hours} h`] : hours > 0 ? [`${hours} h`, `${minutes} min`] : [`${minutes} min`, `${secs} s`];

  return (
    <div className="mt-4 rounded-md bg-celadon-soft px-4 py-3">
      <p className="text-xs text-muted">Next word to review in</p>
      <p className="mt-0.5 text-2xl font-semibold tabular-nums text-celadon-deep">{parts.join(" ")}</p>
      <p className="mt-1 text-xs text-muted">
        {at.toLocaleString(undefined, { weekday: "short", hour: "2-digit", minute: "2-digit" })}
        {soon > 1 && ` · ${soon} words within the next 24 hours`}
      </p>
    </div>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  // Wider on desktop, so long examples fit on one line.
  return <main className="mx-auto max-w-6xl px-4 pb-24 pt-8 sm:px-6">{children}</main>;
}

// ---------------------------------------------------------------- question

function Question({
  item,
  onDone,
  autoPlay,
  onEdit,
  editing = false,
  offline = false,
  onOffline,
}: {
  item: ReviewItem;
  onDone: (r: AnswerResult) => void;
  autoPlay: boolean;
  /** Open the word editor (offered once the answer is shown). */
  onEdit: () => void;
  /**
   * The word editor is open under the card: Next is hidden until it closes —
   * pressing it instead of Save (the pinned bar is right there) lost the edit.
   */
  editing?: boolean;
  /** Offline session: grade on the device right away (no request to wait for). */
  offline?: boolean;
  /** An answer could not reach the server: the session is offline from now on. */
  onOffline?: () => void;
}) {
  const [result, setResult] = useState<AnswerResult | null>(null);
  // The card text size (Settings) also sizes the answer field and options.
  const size = useContext(TextSizeContext);
  const [picked, setPicked] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const [usedHint, setUsedHint] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  // Page scroll position at the moment the answer field is tapped (see its onFocus).
  const keepScrollY = useRef<number | null>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const frontRef = useRef<HTMLDivElement>(null);

  const submit = useCallback(
    async (body: { answer?: string; knewIt?: boolean }) => {
      setBusy(true);
      setError(null);
      /** Keep the offline pack in step: the card moved on or is done for now. */
      const track = (result: AnswerResult) => {
        if (item.phase === "LEARNING" && !result.graduated) void updateLearning(item, result.learningStreak);
        else void forgetCard(item.cardId);
      };
      const captureAnswer = (answerResult: AnswerResult, submittedOffline: boolean) => {
        posthog.capture("study_answer_submitted", {
          phase: item.phase,
          exercise_type: item.exercise,
          correct: answerResult.correct,
          used_hint: usedHint,
          submitted_offline: submittedOffline,
        });
      };
      try {
        if (offline) throw new TypeError("offline");
        const response = await fetchWithTimeout("/api/review/answer", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ cardId: item.cardId, usedHint, ...body }),
        });
        const data = await response.json();
        // 401/404: the card belongs to a different session than the one now
        // in the browser — signed in or out in another tab since loading.
        if (response.status === 401 || response.status === 404) {
          setStale(true);
          return;
        }
        if (!response.ok) throw new Error(data.error ?? "Could not save that answer.");
        setResult(data);
        track(data);
        captureAnswer(data, false);
        // Hear the word right after answering, while it is on screen.
        if (autoPlay) void speakKorean(item.back.lemma);
      } catch (cause) {
        if (isOfflineError(cause)) {
          // No connection: grade here with the same rules as the server,
          // queue the answer for it, carry on.
          const result = gradeOffline(item, body, usedHint, (await loadPack())?.acceptTypos ?? false);
          enqueue({ kind: "answer", cardId: item.cardId, usedHint, ...body });
          track(result);
          captureAnswer(result, true);
          setResult(result);
          onOffline?.();
          markOffline();
          if (autoPlay) void speakKorean(item.back.lemma);
        } else {
          setError(cause instanceof Error ? cause.message : "Could not save that answer.");
        }
      } finally {
        setBusy(false);
      }
    },
    [item, usedHint, autoPlay, offline, onOffline],
  );

  const choose = useCallback(
    (option: string) => {
      if (result || busy) return;
      setPicked(option);
      submit({ answer: option });
    },
    [result, busy, submit],
  );

  // Keyboard: 1–4 pick an option, Enter moves on after feedback.
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.target instanceof HTMLInputElement) return;
      if (!result && item.choices && /^[1-9]$/.test(event.key)) {
        const option = item.choices[Number(event.key) - 1];
        if (option) choose(option);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [item.choices, result, choose]);

  useEffect(() => {
    // preventScroll: on iPhone a plain focus() scrolled the page to the field
    // (and the old scroll-back made it jump twice) every time a card opened.
    if (result) nextRef.current?.focus({ preventScroll: true });
    else if (item.exercise === "TYPING" && !item.selfGraded) inputRef.current?.focus({ preventScroll: true });
  }, [result, item.exercise, item.selfGraded]);

  const recall = item.direction === "RECALL";

  // Swipe right to left anywhere on the screen = Next, once the answer is
  // shown (phones). Listened to on the whole window — on the card alone it
  // only caught swipes that started inside it. Only a clearly sideways move
  // counts, so scrolling never triggers it; not while the word editor is
  // open (a swipe there is for its fields).
  useEffect(() => {
    if (!result || editing) return;
    let start: { x: number; y: number } | null = null;
    const down = (event: TouchEvent) => {
      const touch = event.touches[0];
      start = touch && event.touches.length === 1 ? { x: touch.clientX, y: touch.clientY } : null;
    };
    const up = (event: TouchEvent) => {
      const touch = event.changedTouches[0];
      if (!start || !touch) return;
      const dx = touch.clientX - start.x;
      const dy = touch.clientY - start.y;
      start = null;
      if (dx < -60 && Math.abs(dx) > 1.5 * Math.abs(dy)) onDone(result);
    };
    window.addEventListener("touchstart", down, { passive: true });
    window.addEventListener("touchend", up);
    return () => {
      window.removeEventListener("touchstart", down);
      window.removeEventListener("touchend", up);
    };
  }, [result, editing, onDone]);

  return (
    <div>
      {/* scroll-mt clears the sticky nav when this is scrolled into view. */}
      <div ref={frontRef} className="scroll-mt-16">
        <Front item={item} />
      </div>

      {error && (
        <p role="alert" className="mt-4 rounded-md bg-clay-soft px-3 py-2 text-sm text-clay">
          {error}
        </p>
      )}

      {stale && (
        <div role="alert" className="mt-4 rounded-md bg-clay-soft px-3 py-3 text-sm text-clay">
          You signed in or out since this page opened, so these cards belong to another
          account.
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="ml-2 font-medium underline underline-offset-4"
          >
            Reload
          </button>
        </div>
      )}

      {/* ---- answering ---- */}
      {!result && item.selfGraded && (
        <div className="mt-6">
          {!revealed ? (
            <button
              type="button"
              onClick={() => setRevealed(true)}
              className="w-full rounded-md bg-celadon-deep px-4 py-3 font-medium text-paper"
            >
              Show answer
            </button>
          ) : (
            <>
              <Back item={item} onEdit={onEdit} />
              <p className="mt-5 text-sm text-muted">Did you know it?</p>
              <div className="mt-2 grid grid-cols-2 gap-3">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => submit({ knewIt: false })}
                  className="rounded-md border border-line bg-surface px-4 py-3 font-medium disabled:opacity-50"
                >
                  Not yet
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => submit({ knewIt: true })}
                  className="rounded-md bg-celadon-deep px-4 py-3 font-medium text-paper disabled:opacity-50"
                >
                  Knew it
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {!item.selfGraded && item.exercise === "CHOICE" && item.choices && (
        // On phones the options make way for the answer card once answered,
        // so it appears where the eye already is instead of below the fold.
        <ul className={`mt-6 flex-col gap-2.5 ${result ? "hidden sm:flex" : "flex"}`}>
          {item.choices.map((option, index) => {
            const isPicked = picked === option;
            const isAnswer = result && option === result.expected;
            const tone = !result
              ? "border-line bg-surface hover:border-celadon"
              : isAnswer
                ? "border-celadon bg-celadon-soft text-celadon-deep"
                : isPicked
                  ? "border-clay bg-clay-soft text-clay"
                  : "border-line bg-surface opacity-60";
            return (
              <li key={option}>
                <button
                  type="button"
                  onClick={() => choose(option)}
                  disabled={Boolean(result) || busy}
                  className={`flex w-full items-baseline gap-3 rounded-md border px-4 py-3 text-left ${tone}`}
                >
                  <span className="text-xs text-muted tabular-nums">{index + 1}</span>
                  <span className={recall ? `korean ${size.option}` : size.optionEn}>{option}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {!item.selfGraded && item.exercise === "TYPING" && (
        <form
          className="mt-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!result && typed.trim()) submit({ answer: typed });
          }}
        >
          {/* No caption line above the field (it is the input's placeholder and
              aria-label instead) and tight spacing: with the keyboard open,
              Safari's floating address pill hovers over the lower part of
              the screen and covered the Check button. A shorter form keeps
              the buttons above it, with nothing scrolling. */}
          <input
            ref={inputRef}
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            // iPhone scrolls the page by itself when a field is tapped (to keep
            // it above the keyboard). The whole form is already in view, so
            // the card should stay where it is: remember the scroll position
            // before the tap and put it back while the keyboard slides up.
            onPointerDown={() => {
              keepScrollY.current = window.scrollY;
            }}
            onFocus={() => {
              const y = keepScrollY.current ?? window.scrollY;
              keepScrollY.current = null;
              for (const delay of [0, 60, 150, 300, 500]) {
                setTimeout(() => {
                  if (window.scrollY !== y) window.scrollTo(0, y);
                }, delay);
              }
            }}
            disabled={Boolean(result) || busy}
            lang={recall ? "ko" : "en"}
            placeholder={recall ? "Type the Korean word" : "Type the meaning in English"}
            aria-label={recall ? "Type the Korean word" : "Type the meaning in English"}
            // Keyboard suggestions would give the answer away. Browsers honour
            // these; a system predictive bar can still need turning off.
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            data-gramm="false"
            className={`w-full rounded-md border border-line bg-surface px-4 py-3 outline-none placeholder:font-sans placeholder:text-base placeholder:text-muted focus:border-celadon ${
              recall ? `korean ${size.input}` : size.inputEn
            }`}
          />
          {!result && (
            <div className="mt-2 flex items-center gap-3">
              <button
                type="submit"
                disabled={busy || !typed.trim()}
                className="flex-1 rounded-md bg-celadon-deep px-4 py-3 font-medium text-paper disabled:opacity-50"
              >
                Check
              </button>
              {item.hint && (
                <button
                  type="button"
                  onClick={() => setUsedHint(true)}
                  disabled={usedHint}
                  className="rounded-md border border-line px-4 py-3 text-sm"
                >
                  {usedHint ? (
                    // Follows the typing: the next letter/syllable still to write.
                    <span>
                      {(() => {
                        const next = nextHint(typed, hintAnswer(item));
                        return next === null ? (
                          "That's all of it"
                        ) : (
                          <>
                            Next: <span className={recall ? "korean" : ""}>{next}</span>
                          </>
                        );
                      })()}
                    </span>
                  ) : (
                    // A right answer after the hint does not count (submit.ts).
                    <span title="A right answer with the hint does not count as progress">Hint</span>
                  )}
                </button>
              )}
            </div>
          )}
          {!recall && !result && (
            <p className="mt-2 text-xs text-muted">Any of the word&apos;s meanings counts.</p>
          )}
        </form>
      )}

      {/* ---- feedback ---- */}
      {result && (
        <div className="mt-6">
          {/* feedback-right / feedback-wrong (globals.css): a short pop or
              shake — motion that answers, off with "reduce motion". */}
          <p
            className={`rounded-xl px-3 py-2.5 text-sm font-medium ${
              result.correct ? "feedback-right bg-celadon-soft text-celadon-deep" : "feedback-wrong bg-clay-soft text-clay"
            }`}
          >
            {feedbackLine(result, item, picked)}
          </p>
          {!item.selfGraded && <Back item={item} onEdit={onEdit} />}
          {/* Phones: Next sits in a bar pinned to the bottom of the screen, so
              it is always in the same place whatever the card's height (it
              used to move with the content and could end up off screen).
              Wider screens: in the flow under the card, as before. The
              spacer keeps the bar from covering the end of the card. */}
          <div className="h-28 sm:hidden" aria-hidden />
          <div
            hidden={editing}
            // Extra room under the button: Safari's bottom toolbar on iPhone
            // overlapped it with only the safe-area inset.
            className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-paper px-4 pt-3 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))] sm:static sm:mt-5 sm:border-0 sm:bg-transparent sm:p-0"
          >
            <button
              ref={nextRef}
              type="button"
              onClick={() => onDone(result)}
              className="w-full rounded-md bg-celadon-deep px-4 py-3 font-medium text-paper"
            >
              Next
            </button>
            <p className="mt-1.5 text-center text-xs text-muted sm:hidden">or swipe left</p>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * The sentence under an answer: right / almost (with a note) / wrong (with the
 * expected answer), and how many right answers are left for a new word.
 */
function feedbackLine(result: AnswerResult, item: ReviewItem, picked: string | null): string {
  if (result.graduated) return "Learned — this word now moves to spaced review.";
  if (result.mastered) return "Mastered — this word leaves review. Practise it any time under Mastered words.";
  if (result.unmastered) return `Not quite — the answer: ${result.expected}. This word goes back to review.`;
  if (result.hintNotCounted) {
    return item.phase === "LEARNING"
      ? "Right — but with the hint it does not count. Once more without it."
      : "Right — but with the hint it counts as not remembered; it will come back soon.";
  }
  if (result.verdict === "almost") return `${result.note ?? "Close."} Expected: ${result.expected}`;
  if (result.correct) {
    if (item.phase !== "LEARNING") return "Right.";
    const left = stepsToLearn(item.learningGoal) - result.learningStreak;
    // The first typed step is next: say so, the exercise changes.
    if (result.learningStreak === typedFromStreak(item.learningGoal)) {
      return `Right — now type it: ${left} more to go.`;
    }
    return left === 1 ? "Right — one more." : `Right — ${left} more to go.`;
  }
  // Self-graded "Not yet" is an honest answer, not a mistake: no "Not quite".
  if (item.selfGraded) return "No problem — it will come back.";
  // The options are hidden on phones after answering, so say what was picked.
  return picked
    ? `Not quite — you picked ${picked}. The answer: ${result.expected}`
    : `Not quite. The answer: ${result.expected}`;
}

// ---------------------------------------------------------------- intro

/**
 * First meeting with a new word: everything about it at once, before any
 * drill asks for it. Nobody can pick the meaning of a word never seen.
 */
function Intro({
  item,
  autoPlay,
  onStart,
  onSkip,
  onKnown,
  onEdit,
}: {
  item: ReviewItem;
  autoPlay: boolean;
  onStart: () => Promise<void>;
  onSkip: () => Promise<void>;
  /** "I know it": straight to review, no drill. */
  onKnown: () => Promise<void>;
  onEdit: () => void;
}) {
  const [busy, setBusy] = useState<"start" | "skip" | "known" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const startRef = useRef<HTMLButtonElement>(null);
  const { back } = item;
  const size = useContext(TextSizeContext);
  const level = levelLabel(back.level);
  const pos = posLabel(back.partOfSpeech);

  useEffect(() => {
    startRef.current?.focus();
    if (autoPlay) void speakKorean(item.back.lemma);
  }, [autoPlay, item.back.lemma]);

  /** Press a button: call the parent's action and show an error if it fails. */
  async function run(action: "start" | "skip" | "known") {
    setBusy(action);
    setError(null);
    try {
      await (action === "start" ? onStart() : action === "known" ? onKnown() : onSkip());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save that.");
      setBusy(null);
    }
  }

  return (
    <div>
      <div className="rounded-2xl border border-line bg-surface p-6">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <HanjaWord lemma={back.lemma} hanja={back.hanja} className="korean text-5xl leading-tight" />
          <SpeakButton text={back.lemma} />
          <EditButton onClick={onEdit} className="ml-auto" />
        </div>
        <CategoryChips names={item.categories} />
        <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
          {back.originalForm && (
            <span className="korean text-lg text-muted" title="Hanja — the Chinese characters behind the word">
              {back.originalForm}
            </span>
          )}
          {level && (
            <span className="rounded-full bg-celadon-soft px-2.5 py-0.5 text-xs text-celadon-deep">{level}</span>
          )}
          {pos && <PosChip label={pos} />}
        </div>
        {back.translation && <p className={`mt-4 font-semibold ${size.meaning}`}>{back.translation}</p>}
        {back.userMeaning && (
          <p className={back.translation ? `mt-1 text-muted ${size.second}` : `mt-4 font-semibold ${size.meaning}`}>
            {back.translation ? `Yours: ${back.userMeaning}` : back.userMeaning}
          </p>
        )}
        {back.definitionTarget && <p className={`korean mt-3 ${size.definition}`}>{back.definitionTarget}</p>}
        {back.definitionKnown && <p className="mt-1 text-sm text-muted">{back.definitionKnown}</p>}
        {back.example && (
          <div className="mt-4 border-l-2 border-celadon pl-3">
            <p className={`korean leading-relaxed ${size.example}`}>{back.example}</p>
            {back.exampleTranslation && <p className={`mt-0.5 text-muted ${size.exampleTranslation}`}>{back.exampleTranslation}</p>}
          </div>
        )}
        {/* The model's note on how the word was used in the user's text — labelled,
            so it is not mistaken for the example's translation. */}
        {back.contextNote && (
          <p className="mt-3 rounded-md bg-paper px-3 py-2 text-sm text-muted">
            <i className="bi bi-info-circle mr-1.5" aria-hidden />
            Note from your text: {back.contextNote}
          </p>
        )}
      </div>

      {error && (
        <p role="alert" className="mt-4 rounded-md bg-clay-soft px-3 py-2 text-sm text-clay">
          {error}
        </p>
      )}

      <div className="mt-5 grid grid-cols-2 gap-3">
        <button
          type="button"
          disabled={busy !== null}
          onClick={() => run("skip")}
          className="rounded-md border border-line bg-surface px-4 py-3 font-medium disabled:opacity-50"
        >
          {busy === "skip" ? "Skipping…" : "Skip for 3 days"}
        </button>
        <button
          ref={startRef}
          type="button"
          disabled={busy !== null}
          onClick={() => run("start")}
          className="rounded-md bg-celadon-deep px-4 py-3 font-medium text-paper disabled:opacity-50"
        >
          {busy === "start" ? "Starting…" : "Start learning"}
        </button>
      </div>
      {/* A word already known (a beginner set has many): no drill. It is
          checked once in review in a few days, so a wrong guess comes back. */}
      <button
        type="button"
        disabled={busy !== null}
        onClick={() => run("known")}
        className="mt-3 w-full rounded-md px-4 py-2 text-sm text-muted underline-offset-4 hover:text-ink hover:underline disabled:opacity-50"
      >
        <i className="bi bi-check2-circle mr-1.5" aria-hidden />
        {busy === "known" ? "Saving…" : "I know it — skip learning, check it in review"}
      </button>
    </div>
  );
}

// ---------------------------------------------------------------- card faces

function Front({ item }: { item: ReviewItem }) {
  const size = useContext(TextSizeContext);
  // With the English meaning showing, the part of speech tells "a ride"
  // (noun) from "to ride" (verb) — English often writes both the same.
  const pos = posLabel(item.back.partOfSpeech);
  if (item.front.lemma) {
    return (
      <div className="grid min-h-40 place-items-center rounded-2xl bg-celadon-soft px-6 py-10">
        <div className="flex flex-col items-center gap-2">
          <p className="korean text-center text-5xl leading-tight">{item.front.lemma}</p>
          <SpeakButton text={item.front.lemma} />
        </div>
      </div>
    );
  }
  return (
    <div className="rounded-2xl border border-line bg-surface px-6 py-8">
      {item.front.meaning && (
        <p className={`font-semibold ${size.meaning}`}>
          {item.front.meaning}
          {pos && <PosChip label={pos} className="ml-2 align-middle" />}
        </p>
      )}
      {item.front.altMeaning && <p className={`mt-1 text-muted ${size.second}`}>{item.front.altMeaning}</p>}
      {item.front.definitionTarget && (
        <p className={`korean text-muted ${item.front.meaning ? "mt-3" : "text-lg text-ink"}`}>
          {item.front.definitionTarget}
        </p>
      )}
    </div>
  );
}

/**
 * The answer the hint leads to: the Korean word, or for an English answer the
 * first meaning of the translation ("wide; broad" → "wide").
 */
function hintAnswer(item: ReviewItem): string {
  if (item.direction === "RECALL") return item.back.lemma;
  const meaning = item.back.translation ?? item.back.userMeaning ?? "";
  return meaning.split(/[;,/]/)[0].trim();
}

/**
 * The hint for what is typed so far: the next syllable (letter, in English)
 * after the part of the answer already typed correctly — the first one for
 * an empty field, the second once the first is right, and so on. A wrong
 * character stops the match there, so the hint shows what belongs in its
 * place. Spaces are skipped. Null when everything is typed.
 */
function nextHint(typed: string, answer: string): string | null {
  const want = [...answer.normalize("NFC")];
  const have = [...typed.normalize("NFC").trim()];
  let w = 0;
  for (const char of have) {
    while (want[w] === " ") w++;
    if (char === " ") continue;
    if (w >= want.length || want[w].toLowerCase() !== char.toLowerCase()) break;
    w++;
  }
  while (want[w] === " ") w++;
  return w < want.length ? want[w] : null;
}

/**
 * On "Session done": what comes next, with fresh counters (the ones loaded at
 * the start are stale after the session) — reviews due now, else the
 * countdown to the next one, as on the empty screen.
 */
function UpNext() {
  const [deck, setDeck] = useState<DeckStats | null>(null);
  useEffect(() => {
    fetch("/api/review/deck")
      .then((response) => (response.ok ? response.json() : null))
      .then((data: DeckStats | null) => setDeck(data))
      .catch(() => setDeck(null));
  }, []);
  if (!deck) return null;
  if (deck.due > 0) {
    return (
      <p className="mt-3 text-sm">
        {deck.due} more {deck.due === 1 ? "review is" : "reviews are"} due now —{" "}
        <a href="/review" className="text-celadon-deep underline underline-offset-4">
          review them
        </a>
      </p>
    );
  }
  return deck.nextDue ? <NextReview at={new Date(deck.nextDue)} soon={deck.dueSoon} /> : null;
}

/**
 * The word with its hanja-derived syllables tappable: tapping 공 in 공원
 * shows 公 — its reading and meaning — and a link to every word built on it
 * (/hanja). Hanja syllables carry a dotted underline in the accent colour
 * from the start (it was the faint border colour: invisible in dark mode).
 * The character opens in a small card floating under the word, so the row
 * around it (speak button, level, Edit) does not move; ✕, a tap elsewhere or
 * the same syllable again closes it. Native syllables (and native words:
 * `hanja` null) are plain text.
 */
function HanjaWord({
  lemma,
  hanja,
  className,
}: {
  lemma: string;
  hanja: ReviewItem["back"]["hanja"];
  className: string;
}) {
  const [open, setOpen] = useState<number | null>(null);
  const boxRef = useRef<HTMLSpanElement>(null);
  // A tap anywhere outside the word and its card closes the card.
  useEffect(() => {
    if (open === null) return;
    const close = (event: PointerEvent) => {
      if (!boxRef.current?.contains(event.target as Node)) setOpen(null);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);

  if (!hanja) return <span className={className}>{lemma}</span>;
  // Walk the written word; each Hangul syllable takes the next aligned item.
  let next = 0;
  const parts = [...lemma].map((char, index) => {
    if (!/[가-힣]/.test(char)) return <span key={index}>{char}</span>;
    const at = next++;
    const item = hanja[at];
    if (!item?.char) return <span key={index}>{char}</span>;
    return (
      <button
        key={index}
        type="button"
        onClick={() => setOpen(open === at ? null : at)}
        aria-expanded={open === at}
        aria-label={`${char}: hanja ${item.char}`}
        className={`underline decoration-dotted decoration-2 underline-offset-[0.18em] decoration-celadon ${
          open === at ? "rounded bg-celadon-soft text-celadon-deep" : ""
        }`}
      >
        {char}
      </button>
    );
  });
  const shown = open === null ? null : hanja[open];
  return (
    <span ref={boxRef} className="relative inline-block">
      <span className={className}>{parts}</span>
      {shown?.char && (
        <span
          role="dialog"
          aria-label={`Hanja ${shown.char}`}
          className="absolute left-0 top-full z-20 mt-2 block w-72 max-w-[calc(100vw-3rem)] rounded-2xl border border-line bg-surface p-3 text-left text-sm font-normal shadow-lg"
        >
          <span className="flex items-start gap-3">
            <span className="korean text-4xl leading-none text-celadon-deep">{shown.char}</span>
            <span className="min-w-0 flex-1">
              <span className="korean block text-base">{shown.syllable}</span>
              <span className="block text-ink">{shown.meaning ?? "Meaning not in the hanja list."}</span>
            </span>
            <button
              type="button"
              onClick={() => setOpen(null)}
              aria-label="Close"
              className="-mr-1 -mt-1 rounded p-1 text-muted hover:text-ink"
            >
              <i className="bi bi-x-lg" aria-hidden />
            </button>
          </span>
          {/* A new tab: leaving would end the study session in progress. */}
          <a
            href={`/hanja?char=${encodeURIComponent(shown.char)}`}
            target="_blank"
            rel="noopener"
            className="mt-2 inline-block text-celadon-deep underline underline-offset-4"
          >
            All words with {shown.char}
            <i className="bi bi-box-arrow-up-right ml-1.5 text-xs" aria-hidden />
          </a>
        </span>
      )}
    </span>
  );
}

/** The part of speech as a small outlined label ("noun", "action verb"). */
function PosChip({ label, className = "" }: { label: string; className?: string }) {
  return (
    <span className={`inline-block rounded-full border border-line px-2 py-0.5 text-xs font-normal text-muted ${className}`}>
      {label}
    </span>
  );
}

/**
 * The answer side. Shows only what the front did not: on an English →
 * Korean card the meaning and Korean definition were the question, so they
 * are not repeated here.
 */
function Back({ item, onEdit }: { item: ReviewItem; onEdit: () => void }) {
  const { back, front } = item;
  const size = useContext(TextSizeContext);
  const level = levelLabel(back.level);
  const pos = posLabel(back.partOfSpeech);
  return (
    <div className="mt-4 rounded-2xl border border-line bg-surface p-5">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <HanjaWord lemma={back.lemma} hanja={back.hanja} className="korean text-3xl" />
        <SpeakButton text={back.lemma} className="self-center" />
        {back.originalForm && (
          <span className="korean text-lg text-muted" title="Hanja — the Chinese characters behind the word">
            {back.originalForm}
          </span>
        )}
        {level && (
          <span className="rounded-full bg-celadon-soft px-2.5 py-0.5 text-xs text-celadon-deep">{level}</span>
        )}
        {pos && <PosChip label={pos} />}
        {/* Last in the row, so ml-auto pushes only the button to the right. */}
        <EditButton onClick={onEdit} className="ml-auto" />
      </div>
      <CategoryChips names={item.categories} />
      {back.translation && !front.meaning && <p className={`mt-2 font-medium ${size.second}`}>{back.translation}</p>}
      {back.userMeaning && !front.meaning && (
        <p className="mt-1 text-sm text-muted">Yours: {back.userMeaning}</p>
      )}
      {back.definitionTarget && !front.definitionTarget && (
        <p className={`korean mt-2 ${size.definition}`}>{back.definitionTarget}</p>
      )}
      {back.definitionKnown && !front.meaning && (
        <p className="mt-1 text-sm text-muted">{back.definitionKnown}</p>
      )}
      {back.example && (
        <div className="mt-3 border-l-2 border-celadon pl-3">
          <p className={`korean leading-relaxed ${size.example}`}>{back.example}</p>
          {back.exampleTranslation && (
            <p className={`mt-0.5 text-muted ${size.exampleTranslation}`}>{back.exampleTranslation}</p>
          )}
        </div>
      )}
    </div>
  );
}

/** "Edit" — opens the word editor under the card, to fix the word on the spot. */
function EditButton({ onClick, className = "" }: { onClick: () => void; className?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-md px-2 py-1 text-sm text-muted hover:text-ink ${className}`}
    >
      <i className="bi bi-pencil mr-1" aria-hidden />
      Edit
    </button>
  );
}

/** The word's categories as small tags under the word. */
function CategoryChips({ names }: { names: string[] }) {
  if (names.length === 0) return null;
  return (
    <p className="mt-2 flex flex-wrap gap-1.5">
      {names.map((name) => (
        <span key={name} className="rounded-full bg-paper px-2.5 py-0.5 text-xs text-muted">
          <i className="bi bi-tag mr-1" aria-hidden />
          {name}
        </span>
      ))}
    </p>
  );
}
