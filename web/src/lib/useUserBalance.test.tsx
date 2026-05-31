/** @vitest-environment jsdom */
import { renderHook, act } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Capture the onSnapshot callback so tests can drive snapshot updates manually.
// Each call to onSnapshot registers a new callback and returns the unsubscribe.
type SnapshotCallback = (snap: {
  exists: () => boolean;
  data: () => { balance?: number } | undefined;
}) => void;

let lastCallback: SnapshotCallback | null = null;
const unsubMock = vi.fn();

vi.mock("firebase/firestore", () => ({
  doc: vi.fn((_db: unknown, collection: string, id: string) => ({
    path: `${collection}/${id}`,
  })),
  onSnapshot: vi.fn((_ref: unknown, cb: SnapshotCallback) => {
    lastCallback = cb;
    return unsubMock;
  }),
}));

vi.mock("@/lib/firebase", () => ({ db: { __isMockDb: true } }));

import { useUserBalance } from "./useUserBalance";

function fireSnap(balance: number | undefined, exists = true) {
  if (!lastCallback) throw new Error("onSnapshot callback not registered");
  act(() => {
    lastCallback!({
      exists: () => exists,
      data: () => (exists ? { balance } : undefined),
    });
  });
}

describe("useUserBalance", () => {
  beforeEach(() => {
    lastCallback = null;
    unsubMock.mockClear();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("returns null while waiting for the first snapshot", () => {
    const { result } = renderHook(() => useUserBalance("user-1"));
    expect(result.current).toBeNull();
  });

  it("returns the balance once the snapshot fires", () => {
    const { result } = renderHook(() => useUserBalance("user-1"));
    fireSnap(1000);
    expect(result.current).toBe(1000);
  });

  it("updates the balance when subsequent snapshots fire", () => {
    const { result } = renderHook(() => useUserBalance("user-1"));
    fireSnap(1000);
    fireSnap(850);
    expect(result.current).toBe(850);
  });

  it("treats a missing balance field as 0 rather than null", () => {
    const { result } = renderHook(() => useUserBalance("user-1"));
    fireSnap(undefined);
    expect(result.current).toBe(0);
  });

  it("ignores snapshots where the doc does not exist", () => {
    const { result } = renderHook(() => useUserBalance("user-1"));
    fireSnap(500);
    fireSnap(undefined, false);
    expect(result.current).toBe(500);
  });

  it("does not subscribe when uid is null", () => {
    const { result } = renderHook(() => useUserBalance(null));
    expect(result.current).toBeNull();
    expect(lastCallback).toBeNull();
  });

  it("does not subscribe when uid is undefined", () => {
    const { result } = renderHook(() => useUserBalance(undefined));
    expect(result.current).toBeNull();
    expect(lastCallback).toBeNull();
  });

  it("calls the unsubscribe function on unmount", () => {
    const { unmount } = renderHook(() => useUserBalance("user-1"));
    expect(unsubMock).not.toHaveBeenCalled();
    unmount();
    expect(unsubMock).toHaveBeenCalledTimes(1);
  });

  it("resubscribes when the uid changes and clears stale balance", () => {
    const { result, rerender } = renderHook(({ uid }) => useUserBalance(uid), {
      initialProps: { uid: "user-1" as string | null },
    });
    fireSnap(1000);
    expect(result.current).toBe(1000);

    rerender({ uid: "user-2" });
    // Previous subscription torn down; balance reset until next snapshot arrives.
    expect(unsubMock).toHaveBeenCalledTimes(1);
    expect(result.current).toBeNull();

    fireSnap(750);
    expect(result.current).toBe(750);
  });

  it("returns null and tears down when uid transitions to null (sign-out)", () => {
    const { result, rerender } = renderHook(({ uid }) => useUserBalance(uid), {
      initialProps: { uid: "user-1" as string | null },
    });
    fireSnap(1000);
    expect(result.current).toBe(1000);

    rerender({ uid: null });
    expect(unsubMock).toHaveBeenCalledTimes(1);
    expect(result.current).toBeNull();
  });
});
