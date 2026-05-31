// pure functions for market resolution logic

export function supermajorityThreshold(memberCount: number): number {
  return Math.ceil((2 / 3) * memberCount);
}

export function supermajorityReached(forOutcome: number, memberCount: number): boolean {
  return forOutcome >= supermajorityThreshold(memberCount);
}

// each winner's payout: proportional share of the total pool
export function calculatePayout(stake: number, winningPool: number, totalPool: number): number {
  if (winningPool === 0) return 0;
  return Math.floor((stake / winningPool) * totalPool);
}
