/** @vitest-environment jsdom */
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Market } from "@/lib/types";

// Mock the balance hook so component tests stay focused on UI behavior
// rather than on Firestore plumbing (which has its own dedicated suite).
const mockUseUserBalance = vi.fn();
vi.mock("@/lib/useUserBalance", () => ({
  useUserBalance: (uid: string | null | undefined) => mockUseUserBalance(uid),
}));

// Mock the auth context the modal reads to pass the uid to the hook.
const mockUser = { uid: "user-1" };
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

describe("BetEntryModal", () => {
  beforeEach(() => {
    mockUseUserBalance.mockReturnValue(1000);
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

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

  it("warns when the wager exceeds the balance", () => {
    mockUseUserBalance.mockReturnValue(40);
    renderModal();
    // Default wager is 50; balance is 40. Warning should render.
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
    // With yesPool=100, noPool=100, stake=100 on YES:
    // payout = round((100 / (100 + 100)) * (100 + 100 + 100)) = round(150) = 150
    expect(screen.getByText(/150 coins/)).toBeInTheDocument();
  });

  it("calls onClose when the Cancel button is clicked", () => {
    const { onClose } = renderModal();
    fireEvent.click(screen.getByRole("button", { name: /Cancel/i }));
    expect(onClose).toHaveBeenCalledTimes(1);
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
