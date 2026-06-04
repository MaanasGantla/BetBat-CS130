import { Timestamp } from "firebase/firestore";

export type UserRole = "owner" | "member";
export type MarketStatus = "OPEN" | "VOTING" | "RESOLVED" | "DISPUTED";
export type TransactionType = "BET" | "PAYOUT" | "REFUND";

// users/{userId}
export interface User {
  username: string;
  avatarUrl: string;
  balance: number;
  groupIds: string[];
  created_at: Timestamp;
}

// groups/{groupId}
export interface Group {
  name: string;
  inviteCode: string;
  memberCount: number;
  openMarketCount: number;
  created_at: Timestamp;
}

// groups/{groupId}/members/{userId}
export interface GroupMember {
  userId: string;
  role: UserRole;
  joined_at: Timestamp;
  // Rank as of the previous weekly snapshot. Written by a future cron job
  // (Arnav's leaderboard-delta-arrows extra). Undefined on first creation.
  weekly_rank?: number;
}

// invites/{code}
export interface Invite {
  groupId: string;
  groupName: string;
}

// markets/{marketId}
export interface Market {
  groupId: string;
  creatorId: string;
  question: string;
  winCondition: string;
  loseCondition: string;
  status: MarketStatus;
  deadline: Timestamp;
  // set when transitioning to VOTING
  votingStartedAt?: Timestamp;
  votingMemberCount?: number;
  voteYesCount?: number;
  voteNoCount?: number;
  // set when RESOLVED
  resolvedOutcome?: boolean;
  yesPool: number;
  noPool: number;
  created_at: Timestamp;
}

// bets/{betId}
export interface Bet {
  marketId: string;
  userId: string;
  outcome: boolean; // true = YES, false = NO
  amount: number;
  placed_at: Timestamp;
}

// votes/{voteId}
export interface Vote {
  marketId: string;
  userId: string;
  outcome: boolean; // true = Agree, false = Disagree
  created_at: Timestamp;
}

// transactions/{txId}
export interface Transaction {
  userId: string;
  marketId: string;
  type: TransactionType;
  amount: number;
  created_at: Timestamp;
}
