"use client";

// FeedbackWidget — the site-wide "tell me what's broken" affordance, mounted once
// in app/layout.tsx. A small fixed coin-gold button (bottom-right) opens a modal
// panel: one message textarea + an optional follow-up email → POST /api/feedback
// with the current path attached. Works signed out; the server attaches the
// grader's id when a session exists (lib/data.recordFeedback).
//
// Phone placement: the floating button is hidden below the sm breakpoint — the
// pop-up play window (ArcadeFloor / Test Lab) fills a phone screen and its
// controls would sit exactly where a fixed bottom-right button lives. The
// Footer's "Leave feedback" link (FeedbackLink below) is the always-available
// path; it opens this same panel via a window event, so the two stay one widget.
//
// The modal mirrors PlayWindow's dialog manners: Escape closes, backdrop
// pointer-down closes, focus moves into the panel on open and returns to the
// opener on close, and the page scroll is locked while it's up.

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { usePathname } from "next/navigation";
import { Button } from "./Button";
import type { RecordFeedbackResult } from "@/lib/types";

/** Window event the Footer link fires to open the panel from anywhere. */
const OPEN_EVENT = "arcade:feedback-open";

/** How long the thanks state stays up before the panel closes itself. */
const SENT_CLOSE_MS = 1600;

export function FeedbackWidget() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [email, setEmail] = useState("");
  const [pending, setPending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const messageRef = useRef<HTMLTextAreaElement>(null);
  // Whatever opened the panel (floating button OR footer link), so closing can
  // hand focus back to it.
  const returnFocusRef = useRef<HTMLElement | null>(null);

  function openPanel() {
    returnFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setSent(false);
    setError(null);
    setOpen(true);
  }

  function close() {
    setOpen(false);
    setError(null);
    setSent(false);
    returnFocusRef.current?.focus();
    returnFocusRef.current = null;
  }

  // The Footer's "Leave feedback" link opens the same panel via a window event —
  // no context plumbing between the server-rendered footer and this widget.
  useEffect(() => {
    const onOpen = () => openPanel();
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_EVENT, onOpen);
    // openPanel only touches refs/setters — safe to bind once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Dialog manners while open: focus the textarea, lock the page scroll, Esc closes.
  useEffect(() => {
    if (!open) return;
    messageRef.current?.focus();
    const root = document.documentElement;
    const prevRoot = root.style.overflow;
    const prevBody = document.body.style.overflow;
    root.style.overflow = "hidden";
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      root.style.overflow = prevRoot;
      document.body.style.overflow = prevBody;
      window.removeEventListener("keydown", onKey);
    };
    // close is stable for this purpose; react only to open/close transitions.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Success = thank, then get out of the way.
  useEffect(() => {
    if (!sent) return;
    const id = window.setTimeout(() => close(), SENT_CLOSE_MS);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sent]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const trimmed = message.trim();
    if (!trimmed) {
      setError("Write a quick note first — the message can't be empty.");
      return;
    }
    setError(null);
    setPending(true);
    try {
      const res = await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: trimmed,
          pagePath: pathname ?? "/",
          email: email.trim(),
        }),
      });
      const data: RecordFeedbackResult = await res
        .json()
        .catch(() => ({ ok: false }) as RecordFeedbackResult);
      if (data.ok) {
        setSent(true);
        setMessage("");
        setEmail("");
      } else if (data.error === "rate_limited") {
        setError("That's a lot of feedback at once — give it a few minutes and try again.");
      } else {
        setError("That couldn't be sent — check the message (and email) and try again.");
      }
    } catch {
      setError("Something went wrong sending your feedback. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      {/* Floating trigger — sm+ only (see the phone-placement note up top).
          z-40 keeps it under the nav (z-50) and under the pop-up play window. */}
      <button
        type="button"
        onClick={openPanel}
        aria-haspopup="dialog"
        className="btn fixed bottom-5 right-5 z-40 hidden bg-yellow px-4 py-2.5 text-sm text-ink shadow-hard-sm hover:brightness-95 sm:inline-flex"
      >
        <BubbleGlyph />
        Feedback
      </button>

      {open && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-ink/70 p-4 sm:p-6"
          data-testid="feedback-backdrop"
          onPointerDown={(e) => {
            // Backdrop click closes; clicks inside the panel never reach here.
            if (e.target === e.currentTarget) close();
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="feedback-title"
            className="w-full max-w-[460px] overflow-hidden rounded-[14px] border-2 border-ink bg-surface shadow-[8px_8px_0_#1B1A22]"
          >
            {/* Head: eyebrow + title + close, on the canvas shade like card heads. */}
            <div className="flex items-start justify-between gap-3 border-b-2 border-ink bg-cream-2 px-5 py-4">
              <div>
                <span className="eyebrow mb-2 inline-flex">Feedback</span>
                <h2 id="feedback-title" className="font-grotesk text-[20px] font-bold tracking-[-0.01em]">
                  Tell me what&apos;s broken (or great)
                </h2>
              </div>
              <button
                type="button"
                onClick={close}
                aria-label="Close feedback"
                className="btn rounded-chip bg-surface px-2.5 py-1.5 font-mono text-[11px] font-bold uppercase tracking-[0.08em] shadow-hard-sm hover:bg-cream coarse:min-h-[44px] coarse:min-w-[44px]"
              >
                ✕
              </button>
            </div>

            {sent ? (
              <div className="px-5 py-8 text-center">
                <p className="font-grotesk text-[18px] font-bold">Thanks — got it!</p>
                <p className="mt-1 font-sans text-[14px] text-ink-soft">
                  Every note gets read.
                </p>
              </div>
            ) : (
              <form onSubmit={submit} noValidate className="flex flex-col gap-4 px-5 py-5">
                {error && (
                  <div
                    role="alert"
                    className="rounded-chip border-2 border-danger px-4 py-3 text-center font-sans text-sm text-danger"
                  >
                    {error}
                  </div>
                )}

                <div>
                  <label
                    htmlFor="feedback-message"
                    className="mb-1.5 block font-mono text-[11px] uppercase tracking-[0.16em] text-ink-soft"
                  >
                    Your feedback
                  </label>
                  <textarea
                    id="feedback-message"
                    ref={messageRef}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    maxLength={2000}
                    rows={5}
                    placeholder="A broken build, a confusing page, an idea…"
                    className="w-full resize-y rounded-chip border-2 border-ink bg-cream px-3 py-2.5 font-sans text-[15px] leading-relaxed placeholder:text-ink-soft/70"
                  />
                </div>

                <div>
                  <label
                    htmlFor="feedback-email"
                    className="mb-1.5 block font-mono text-[11px] uppercase tracking-[0.16em] text-ink-soft"
                  >
                    Email — so I can follow up (optional)
                  </label>
                  <input
                    id="feedback-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    maxLength={200}
                    placeholder="you@example.com"
                    className="w-full rounded-chip border-2 border-ink bg-cream px-3 py-2.5 font-sans text-[15px]"
                  />
                </div>

                <div className="flex items-center justify-end gap-2.5">
                  <Button type="button" variant="ghost" onClick={close}>
                    Cancel
                  </Button>
                  <Button type="submit" disabled={pending}>
                    {pending ? "Sending…" : "Send feedback"}
                  </Button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </>
  );
}

/** Footer "Leave feedback" trigger — the always-available path (phones included).
 *  Fires the widget's open event so the two share one panel and one state. */
export function FeedbackLink() {
  return (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new Event(OPEN_EVENT))}
      // No background/border — coarse-pointer padding + negative margin grows the
      // tap target invisibly, matching the footer's link language.
      className="font-semibold text-ink underline underline-offset-2 coarse:-m-2.5 coarse:p-2.5"
    >
      Leave feedback
    </button>
  );
}

/** Pixel speech bubble on the 16-unit icon grid (design.md §6). */
function BubbleGlyph() {
  return (
    <svg
      width={12}
      height={12}
      viewBox="0 0 16 16"
      className="pixelated"
      shapeRendering="crispEdges"
      aria-hidden
    >
      <rect x={1} y={2} width={14} height={9} fill="#1B1A22" />
      <rect x={3} y={11} width={4} height={3} fill="#1B1A22" />
      <rect x={4} y={6} width={2} height={2} fill="#FBF7EF" />
      <rect x={7} y={6} width={2} height={2} fill="#FBF7EF" />
      <rect x={10} y={6} width={2} height={2} fill="#FBF7EF" />
    </svg>
  );
}
