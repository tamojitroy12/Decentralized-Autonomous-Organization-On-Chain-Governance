// =============================================================================
// types/index.ts — shared TypeScript types for the DAO dApp
// =============================================================================

export type VoteType = "Yes" | "No";

export type ProposalStatus = "Active" | "Passed" | "Rejected";

export interface Proposal {
  id: number;
  proposer: string;
  title: string;
  description: string;
  deadline: number;         // unix timestamp (seconds)
  yesVotes: bigint;
  noVotes: bigint;
  status: ProposalStatus;
  voterCount: number;
}
