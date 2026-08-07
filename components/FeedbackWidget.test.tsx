import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, fireEvent, waitFor } from "@testing-library/react";
import { FeedbackWidget, FeedbackLink } from "./FeedbackWidget";

vi.mock("next/navigation", () => ({
  usePathname: () => "/arcade",
}));

/** fetch stub answering POST /api/feedback with the given body/status. */
function stubFetch(body: unknown, status = 201) {
  const fetchMock = vi.fn((_url: string, _init?: RequestInit) =>
    Promise.resolve({
      ok: status < 400,
      status,
      json: async () => body,
    }),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function openWidget(getByRole: ReturnType<typeof render>["getByRole"]) {
  fireEvent.click(getByRole("button", { name: "Feedback" }));
}

beforeEach(() => {
  vi.restoreAllMocks();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("FeedbackWidget", () => {
  it("renders the floating Feedback button with the dialog closed", () => {
    const { getByRole, queryByRole } = render(<FeedbackWidget />);
    expect(getByRole("button", { name: "Feedback" })).toBeInTheDocument();
    expect(queryByRole("dialog")).toBeNull();
  });

  it("opens the labeled dialog and moves focus into the message field", () => {
    const { getByRole, getByLabelText } = render(<FeedbackWidget />);
    openWidget(getByRole);

    const dialog = getByRole("dialog", { name: /tell me what's broken/i });
    expect(dialog).toBeInTheDocument();
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(getByLabelText(/your feedback/i)).toHaveFocus();
    expect(getByLabelText(/so I can follow up/i)).toBeInTheDocument();
  });

  it("rejects an empty submit with an inline error and no request", () => {
    const fetchMock = stubFetch({ ok: true });
    const { getByRole, getByText } = render(<FeedbackWidget />);
    openWidget(getByRole);
    fireEvent.click(getByRole("button", { name: /send feedback/i }));

    expect(getByText(/the message can't be empty/i)).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("posts message + captured pagePath (+ email) and shows the thanks state", async () => {
    const fetchMock = stubFetch({ ok: true });
    const { getByRole, getByLabelText, findByText } = render(<FeedbackWidget />);
    openWidget(getByRole);

    fireEvent.change(getByLabelText(/your feedback/i), {
      target: { value: "  The frogger build eats my arrow keys.  " },
    });
    fireEvent.change(getByLabelText(/so I can follow up/i), {
      target: { value: "pat@example.com" },
    });
    fireEvent.click(getByRole("button", { name: /send feedback/i }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/feedback");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual({
      message: "The frogger build eats my arrow keys.",
      pagePath: "/arcade",
      email: "pat@example.com",
    });

    expect(await findByText(/thanks — got it!/i)).toBeInTheDocument();
  });

  it("surfaces the rate-limit response gracefully", async () => {
    stubFetch({ ok: false, error: "rate_limited" }, 429);
    const { getByRole, getByLabelText, findByText } = render(<FeedbackWidget />);
    openWidget(getByRole);

    fireEvent.change(getByLabelText(/your feedback/i), { target: { value: "hi" } });
    fireEvent.click(getByRole("button", { name: /send feedback/i }));

    expect(await findByText(/give it a few minutes/i)).toBeInTheDocument();
  });

  it("surfaces a server rejection as a friendly error", async () => {
    stubFetch({ ok: false, error: "invalid" }, 400);
    const { getByRole, getByLabelText, findByText } = render(<FeedbackWidget />);
    openWidget(getByRole);

    fireEvent.change(getByLabelText(/your feedback/i), { target: { value: "hi" } });
    fireEvent.click(getByRole("button", { name: /send feedback/i }));

    expect(await findByText(/couldn't be sent/i)).toBeInTheDocument();
  });

  it("closes on Escape and returns focus to the trigger", () => {
    const { getByRole, queryByRole } = render(<FeedbackWidget />);
    // jsdom's click doesn't focus the button the way a real click does — focus
    // explicitly so the focus-return path has something to return to.
    const trigger = getByRole("button", { name: "Feedback" });
    trigger.focus();
    fireEvent.click(trigger);
    expect(queryByRole("dialog")).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "Escape" });
    expect(queryByRole("dialog")).toBeNull();
    expect(getByRole("button", { name: "Feedback" })).toHaveFocus();
  });

  it("closes on a backdrop click, but not on clicks inside the panel", () => {
    const { getByRole, getByTestId, queryByRole } = render(<FeedbackWidget />);
    openWidget(getByRole);

    fireEvent.pointerDown(getByRole("dialog"));
    expect(queryByRole("dialog")).toBeInTheDocument();

    fireEvent.pointerDown(getByTestId("feedback-backdrop"));
    expect(queryByRole("dialog")).toBeNull();
  });

  it("closes via the ✕ button", () => {
    const { getByRole, queryByRole } = render(<FeedbackWidget />);
    openWidget(getByRole);
    fireEvent.click(getByRole("button", { name: /close feedback/i }));
    expect(queryByRole("dialog")).toBeNull();
  });

  it("opens from the Footer's FeedbackLink (the phone path)", () => {
    const { getByRole, queryByRole } = render(
      <>
        <FeedbackWidget />
        <FeedbackLink />
      </>,
    );
    expect(queryByRole("dialog")).toBeNull();
    fireEvent.click(getByRole("button", { name: /leave feedback/i }));
    expect(getByRole("dialog", { name: /tell me what's broken/i })).toBeInTheDocument();
  });
});
