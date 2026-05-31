/** @vitest-environment jsdom */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Market } from "@/lib/types";

// Mock the balance hook so component tests stay focused on UI behavior
// rather than on Firestore plumbing (which has its own dedicated suite).
const mockUseUserBalance = vi.fn();
vi.mock("@/lib/useUserBalance", () => ({
  useUserBalance: (uid: string | null | undefined) => mockUseUserBalance(uid),
}));

// Mock the auth context. Including a getIdToken so handleConfirm can mint
// the Authorization bearer header in tests just like in production.
const mockGetIdToken = vi.fn().mockResolvedValue("test-id-token");
const mockUser = { uid: "user-1", getIdToken: mockGetIdToken };
vi.mock("@/lib/AuthContext", () => ({
  useAuth: () => ({ user: mockUser }),
}));

import { BetEntryModal } from "./BetEntryModal";

const baseMarket: Market & { id: string } = {
  id: "market-1",
  groupId: "group-1",
  creatorId: "creator-1",
  question: "Will Mike eat the whole pizza?",
  winCondition: "Mike eats every slice",
  loseCondition: "At least one slice remains",
  // Status + deadline are required by the type but not consulted by the modal.
  status: "OPEN",
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  deadline: { toMillis: () => Date.now() + 60_000 } as any,
  yesPool: 100,
  noPool: 100,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  created_at: { toMillis: () => Date.now() } as any,
};

function renderModal(overrides: Partial<{ outcome: boolean; onClose: () => void }> = {}) {
  const onClose = overrides.onClose ?? vi.fn();
  const outcome = overrides.outcome ?? true;
  render(<BetEntryModal market={baseMarket} outcome={outcome} onClose={onClose} />);
  return { onClose };
}

// Stub global fetch with a configurable response per test.
function stubFetch(status: number, body: Record<string, unknown> = {}) {
  const response = {
    status,
    json: async () => body,
  };
  const mock = vi.fn().mockResolvedValue(response);
  globalThis.fetch = mock as unknown as typeof fetch;
  return mock;
}

describe("BetEntryModal", () => {
  beforeEach(() => {
    mockUseUserBalance.mockReturnValue(1000);
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe("rendering", () => {
    it("renders the market question", () => {
      renderModal();
      expect(screen.getByText(/Will Mike eat the whole pizza/)).toBeInTheDocument();
    });

    it("renders the chosen outcome label (YES)", () => {
      renderModal({ outcome: true });
      expect(screen.getByText(/You picked: YES/i)).toBeInTheDocument();
    });

    it("renders the chosen outcome label (NO)", () => {
      renderModal({ outcome: false });
      expect(screen.getByText(/You picked: NO/i)).toBeInTheDocument();
    });
  });

  describe("balance display", () => {
    it("displays the user's current balance", () => {
      mockUseUserBalance.mockReturnValue(1234);
      renderModal();
      expect(screen.getByText(/Your balance/i)).toBeInTheDocument();
      expect(screen.getByText(/1,234/)).toBeInTheDocument();
    });

    it("shows a loading placeholder when the balance is null", () => {
      mockUseUserBalance.mockReturnValue(null);
      renderModal();
      expect(screen.getByText(/Loading balance/i)).toBeInTheDocument();
    });
  });

  describe("client-side validation", () => {
    it("warns when the wager exceeds the balance", () => {
      mockUseUserBalance.mockReturnValue(40);
      renderModal();
      expect(screen.getByText(/Not enough coins/i)).toBeInTheDocument();
    });

    it("does not warn when the wager equals the balance", () => {
      mockUseUserBalance.mockReturnValue(50);
      renderModal();
      expect(screen.queryByText(/Not enough coins/i)).not.toBeInTheDocument();
    });

    it("does not warn when the wager is below the balance", () => {
      mockUseUserBalance.mockReturnValue(100);
      renderModal();
      expect(screen.queryByText(/Not enough coins/i)).not.toBeInTheDocument();
    });

    it("recomputes the payout preview when the amount changes", () => {
      renderModal({ outcome: true });
      const input = screen.getByLabelText(/Coins to wager/i) as HTMLInputElement;
      fireEvent.change(input, { target: { value: "100" } });
      expect(screen.getByText(/150 coins/)).toBeInTheDocument();
    });

    it("disables the Confirm button when the wager exceeds the balance", () => {
      mockUseUserBalance.mockReturnValue(40);
      renderModal();
      const confirm = screen.getByRole("button", { name: /Confirm/i }) as HTMLButtonElement;
      expect(confirm.disabled).toBe(true);
    });

    it("disables the Confirm button when the balance is still loading (null)", () => {
      mockUseUserBalance.mockReturnValue(null);
      renderModal();
      const confirm = screen.getByRole("button", { name: /Confirm/i }) as HTMLButtonElement;
      expect(confirm.disabled).toBe(true);
    });

    it("subscribes with the current user's uid", () => {
      renderModal();
      expect(mockUseUserBalance).toHaveBeenCalledWith("user-1");
    });
  });

  describe("cancel", () => {
    it("calls onClose when the Cancel button is clicked", () => {
      const { onClose } = renderModal();
      fireEvent.click(screen.getByRole("button", { name: /Cancel/i }));
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  describe("confirm flow", () => {
    it("POSTs to /api/v1/markets/:id/bets with the correct payload", async () => {
      const fetchMock = stubFetch(201, { id: "bet-abc" });
      renderModal({ outcome: true });
      fireEvent.click(screen.getByRole("button", { name: /Confirm/i }));
      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
      const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(url).toBe("/api/v1/markets/market-1/bets");
      expect(init.method).toBe("POST");
      expect(init.headers).toMatchObject({
        "Content-Type": "application/json",
        Authorization: "Bearer test-id-token",
      });
      expect(JSON.parse(init.body as string)).toEqual({ amount: 50, outcome: true });
    });

    it("closes the modal on 201 success", async () => {
      stubFetch(201, { id: "bet-abc" });
      const { onClose } = renderModal();
      fireEvent.click(screen.getByRole("button", { name: /Confirm/i }));
      await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    });

    it("shows the placing-bet label while submission is in flight", async () => {
      // Pending forever so the Confirm button stays in its submitting state.
      globalThis.fetch = vi.fn(() => new Promise(() => {})) as unknown as typeof fetch;
      renderModal();
      fireEvent.click(screen.getByRole("button", { name: /Confirm/i }));
      await waitFor(() =>
        expect(screen.getByRole("button", { name: /Placing bet/i })).toBeInTheDocument(),
      );
    });

    it("renders the server's 409 message as a friendly error", async () => {
      stubFetch(409, { error: "Market is not open for bets" });
      renderModal();
      fireEvent.click(screen.getByRole("button", { name: /Confirm/i }));
      await waitFor(() =>
        expect(screen.getByText(/no longer accepting bets/i)).toBeInTheDocument(),
      );
    });

    it("renders the server's 403 group-membership error as a friendly message", async () => {
      stubFetch(403, { error: "User is not a member of this market's group" });
      renderModal();
      fireEvent.click(screen.getByRole("button", { name: /Confirm/i }));
      await waitFor(() =>
        expect(screen.getByText(/groups you've joined/i)).toBeInTheDocument(),
      );
    });

    it("renders the 400 insufficient-balance server error", async () => {
      // Server enforces this too even though the client gates the button on
      // local balance; covers the race where balance changes after onClick.
      mockUseUserBalance.mockReturnValue(1000);
      stubFetch(400, { error: "Insufficient balance" });
      renderModal();
      fireEvent.click(screen.getByRole("button", { name: /Confirm/i }));
      await waitFor(() =>
        expect(screen.getByText(/Not enough coins for that wager/i)).toBeInTheDocument(),
      );
    });

    it("renders a generic message for unrecognized statuses", async () => {
      stubFetch(500, { error: "Internal server error" });
      renderModal();
      fireEvent.click(screen.getByRole("button", { name: /Confirm/i }));
      await waitFor(() =>
        expect(screen.getByText(/Something went wrong/i)).toBeInTheDocument(),
      );
    });

    it("shows a network-error message when fetch throws", async () => {
      globalThis.fetch = vi.fn().mockRejectedValue(new Error("offline")) as unknown as typeof fetch;
      renderModal();
      fireEvent.click(screen.getByRole("button", { name: /Confirm/i }));
      await waitFor(() =>
        expect(screen.getByText(/Network error/i)).toBeInTheDocument(),
      );
    });

    it("disables Cancel while a submission is in flight", async () => {
      globalThis.fetch = vi.fn(() => new Promise(() => {})) as unknown as typeof fetch;
      renderModal();
      fireEvent.click(screen.getByRole("button", { name: /Confirm/i }));
      await waitFor(() => {
        const cancel = screen.getByRole("button", { name: /Cancel/i }) as HTMLButtonElement;
        expect(cancel.disabled).toBe(true);
      });
    });

    it("re-enables Confirm after a server error so the user can retry", async () => {
      stubFetch(409, { error: "Market is not open for bets" });
      renderModal();
      fireEvent.click(screen.getByRole("button", { name: /Confirm/i }));
      await waitFor(() => {
        const confirm = screen.getByRole("button", { name: /Confirm/i }) as HTMLButtonElement;
        expect(confirm.disabled).toBe(false);
      });
    });
  });
});
