// Focused enforcement test for recordFeedback: anonymous accept / signed-in grader
// attach / message validation. Runs against an isolated Postgres schema so it never
// touches dev data, and mocks Clerk's server auth() to drive the auth provider —
// the same wiring (and the same skip-without-a-database convention) as
// record-vote.test.ts.

import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { execSync } from "node:child_process";

// --- isolated Postgres schema wiring (must be set BEFORE importing anything that opens
// Prisma). Uses a uniquely-named schema in the local Supabase Postgres so the test never
// touches dev data, and drops it afterward. If no Postgres is reachable, the whole
// suite is skipped so `npm test` stays green.
const TEST_SCHEMA = `arcade_feedback_test_${process.pid}_${Date.now()}`;
const BASE_URL =
  process.env.TEST_DATABASE_URL ??
  process.env.DATABASE_URL ??
  "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const TEST_URL = `${BASE_URL.split("?")[0]}?schema=${TEST_SCHEMA}`;
process.env.DATABASE_URL = TEST_URL;
process.env.DIRECT_URL = TEST_URL;

let dbReady = false;
try {
  execSync("npx prisma db push --skip-generate --accept-data-loss", {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: TEST_URL, DIRECT_URL: TEST_URL },
    stdio: "ignore",
    timeout: 90_000,
  });
  dbReady = true;
} catch {
  dbReady = false;
}

// --- a controllable Clerk session standing in for @clerk/nextjs/server ---
const clerkSession = vi.hoisted(() => ({ userId: null as string | null }));
vi.mock("@clerk/nextjs/server", () => ({
  auth: async () => ({ userId: clerkSession.userId }),
  currentUser: async () =>
    clerkSession.userId
      ? { id: clerkSession.userId, username: "tester", emailAddresses: [], externalAccounts: [] }
      : null,
}));

// Imported lazily after env + mocks are in place.
let prisma: typeof import("./db").prisma;
let recordFeedback: typeof import("./data").recordFeedback;

const AUTH_ID = "dev_feedback_grader";

beforeAll(async () => {
  if (!dbReady) return;
  ({ prisma } = await import("./db"));
  ({ recordFeedback } = await import("./data"));
});

afterAll(async () => {
  if (prisma) {
    await prisma.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${TEST_SCHEMA}" CASCADE`);
    await prisma.$disconnect();
  }
});

function signIn() {
  clerkSession.userId = AUTH_ID;
}
function signOut() {
  clerkSession.userId = null;
}

describe.skipIf(!dbReady)("recordFeedback", () => {
  it("accepts anonymous feedback and stores it with a null userId", async () => {
    signOut();
    const res = await recordFeedback({
      message: "  The frogger build eats my arrow keys.  ",
      pagePath: "/arcade",
    });
    expect(res).toEqual({ ok: true });

    const row = await prisma.feedback.findFirstOrThrow({
      where: { pagePath: "/arcade" },
    });
    expect(row.message).toBe("The frogger build eats my arrow keys."); // trimmed
    expect(row.userId).toBeNull();
    expect(row.email).toBeNull();
  });

  it("attaches the grader's User.id and email when signed in", async () => {
    signIn();
    const res = await recordFeedback({
      message: "Love the Test Lab flow.",
      pagePath: "/test",
      email: "pat@example.com",
    });
    expect(res).toEqual({ ok: true });

    // getSessionUser find-or-creates the grader from the Clerk id.
    const user = await prisma.user.findUniqueOrThrow({ where: { authId: AUTH_ID } });
    const row = await prisma.feedback.findFirstOrThrow({ where: { pagePath: "/test" } });
    expect(row.userId).toBe(user.id);
    expect(row.email).toBe("pat@example.com");
  });

  it("rejects an empty / whitespace-only message", async () => {
    signOut();
    const res = await recordFeedback({ message: "   ", pagePath: "/arcade" });
    expect(res).toEqual({ ok: false, error: "invalid" });
  });

  it("rejects a message over the 2000-character cap", async () => {
    signOut();
    const res = await recordFeedback({
      message: "x".repeat(2001),
      pagePath: "/arcade",
    });
    expect(res).toEqual({ ok: false, error: "invalid" });
  });

  it("rejects a missing pagePath", async () => {
    signOut();
    const res = await recordFeedback({ message: "hi", pagePath: "" });
    expect(res).toEqual({ ok: false, error: "invalid" });
  });

  it("stores nothing on a rejected note", async () => {
    signOut();
    const before = await prisma.feedback.count();
    await recordFeedback({ message: "", pagePath: "/arcade" });
    expect(await prisma.feedback.count()).toBe(before);
  });
});
