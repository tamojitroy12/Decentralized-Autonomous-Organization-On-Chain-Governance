// =============================================================================
// contract.ts — typed wrappers around every DAO smart-contract function
// =============================================================================
import * as StellarSdk from "@stellar/stellar-sdk";
import { getNetworkConfig, signAndSubmitTransaction } from "./stellar";
import type { Proposal, VoteType } from "@/types";

const CONTRACT_ID = process.env.NEXT_PUBLIC_CONTRACT_ID || "";

// ============================================================================
// User-friendly error mapping (Guide #5)
// Soroban contracts return custom error codes like "HostError: Error(Contract, #N)".
// We parse these into readable messages so the UI doesn't show cryptic errors.
// ============================================================================
const CONTRACT_ERROR_MAP: Record<string, string> = {
  "#1": "Contract is already initialized.",
  "#2": "Contract is not initialized. Deploy and initialize first.",
  "#3": "Not authorized. Only the admin can perform this action.",
  "#4": "Proposal not found. Check the proposal ID.",
  "#5": "Proposal is no longer active (already finalized).",
  "#6": "Voting has ended for this proposal.",
  "#7": "You have already voted on this proposal.",
  "#8": "Insufficient voting power. You need governance tokens to participate.",
  "#9": "Voting has not ended yet. Wait for the deadline to pass.",
  "#10": "Invalid deadline. The deadline must be in the future.",
  "#11": "Amount must be greater than zero.",
};

function mapContractError(err: any): Error {
  const msg = err?.message || String(err);
  for (const [code, friendlyMsg] of Object.entries(CONTRACT_ERROR_MAP)) {
    if (msg.includes(code)) {
      return new Error(friendlyMsg);
    }
  }
  return err instanceof Error ? err : new Error(msg);
}

// ---------------------------------------------------------------------------
// Helper: get a configured Soroban RPC server
// ---------------------------------------------------------------------------
function getServer(): StellarSdk.SorobanRpc.Server {
  const { rpcUrl } = getNetworkConfig();
  return new StellarSdk.SorobanRpc.Server(rpcUrl);
}

// ---------------------------------------------------------------------------
// Helper: build a contract call transaction
// ---------------------------------------------------------------------------
async function buildContractTx(
  sourcePublicKey: string,
  method: string,
  args: StellarSdk.xdr.ScVal[]
): Promise<StellarSdk.Transaction> {
  const { networkPassphrase } = getNetworkConfig();
  const server = getServer();

  if (!CONTRACT_ID) throw new Error("CONTRACT_ID is empty. Did you restart the server after creating .env.local?");
  const sourceAccount = await server.getAccount(sourcePublicKey);
  const contract = new StellarSdk.Contract(CONTRACT_ID);

  const tx = new StellarSdk.TransactionBuilder(sourceAccount, {
    fee: "1000000",
    networkPassphrase,
  })
    .addOperation(contract.call(method, ...args))
    .setTimeout(120)
    .build();

  return tx;
}

// ---------------------------------------------------------------------------
// Helper: simulate & sign a write call
// ---------------------------------------------------------------------------
async function executeWriteCall(
  sourcePublicKey: string,
  method: string,
  args: StellarSdk.xdr.ScVal[]
): Promise<{ status: string; hash: string }> {
  const server = getServer();
  const tx = await buildContractTx(sourcePublicKey, method, args);

  // Simulate first to get the assembled transaction
  const simResult = await server.simulateTransaction(tx);
  if (!StellarSdk.SorobanRpc.Api.isSimulationSuccess(simResult)) {
    // Parse simulation errors into friendly messages
    throw mapContractError(
      new Error(`Simulation failed: ${JSON.stringify(simResult)}`)
    );
  }

  // PITFALL (Guide #1): assembleTransaction takes exactly 2 arguments.
  // Do NOT pass networkPassphrase as 2nd arg — that silently breaks things.
  const assembledTx = StellarSdk.SorobanRpc.assembleTransaction(
    tx,
    simResult
  ).build();

  // Sign and submit
  try {
    return await signAndSubmitTransaction(assembledTx.toXDR());
  } catch (err) {
    throw mapContractError(err);
  }
}

// ============================================================================
// PUBLIC API — one function per contract method
// ============================================================================

// ---------------------------------------------------------------------------
// initialize — initialize the DAO (admin only)
// ---------------------------------------------------------------------------
export async function initialize(
  adminPublicKey: string
): Promise<{ status: string; hash: string }> {
  return executeWriteCall(adminPublicKey, "initialize", [
    new StellarSdk.Address(adminPublicKey).toScVal(),
  ]);
}

// ---------------------------------------------------------------------------
// mintTokens — mint governance tokens to a recipient (admin only)
// ---------------------------------------------------------------------------
export async function mintTokens(
  adminPublicKey: string,
  toPublicKey: string,
  amount: bigint
): Promise<{ status: string; hash: string }> {
  return executeWriteCall(adminPublicKey, "mint_tokens", [
    new StellarSdk.Address(toPublicKey).toScVal(),
    StellarSdk.nativeToScVal(amount, { type: "u128" }),
  ]);
}

// ---------------------------------------------------------------------------
// faucet — get 100 free tokens for testing
// ---------------------------------------------------------------------------
export async function faucet(
  callerPublicKey: string
): Promise<{ status: string; hash: string }> {
  return executeWriteCall(callerPublicKey, "faucet", [
    new StellarSdk.Address(callerPublicKey).toScVal(),
  ]);
}

// ---------------------------------------------------------------------------
// createProposal — create a new governance proposal
// ---------------------------------------------------------------------------
export async function createProposal(
  proposerPublicKey: string,
  title: string,
  description: string,
  deadlineTimestamp: number
): Promise<{ status: string; hash: string }> {
  return executeWriteCall(proposerPublicKey, "create_proposal", [
    new StellarSdk.Address(proposerPublicKey).toScVal(),
    StellarSdk.nativeToScVal(title, { type: "string" }),
    StellarSdk.nativeToScVal(description, { type: "string" }),
    StellarSdk.nativeToScVal(deadlineTimestamp, { type: "u64" }),
  ]);
}

// ---------------------------------------------------------------------------
// vote — cast a vote on a proposal
// ---------------------------------------------------------------------------
export async function vote(
  voterPublicKey: string,
  proposalId: number,
  voteType: VoteType
): Promise<{ status: string; hash: string }> {
  // Build the VoteType enum ScVal
  const voteVal = StellarSdk.xdr.ScVal.scvVec([
    StellarSdk.xdr.ScVal.scvSymbol(voteType === "Yes" ? "Yes" : "No"),
  ]);

  return executeWriteCall(voterPublicKey, "vote", [
    new StellarSdk.Address(voterPublicKey).toScVal(),
    StellarSdk.nativeToScVal(proposalId, { type: "u32" }),
    voteVal,
  ]);
}

// ---------------------------------------------------------------------------
// finalizeProposal — finalize a proposal after its deadline
// ---------------------------------------------------------------------------
export async function finalizeProposal(
  callerPublicKey: string,
  proposalId: number
): Promise<{ status: string; hash: string }> {
  return executeWriteCall(callerPublicKey, "finalize_proposal", [
    StellarSdk.nativeToScVal(proposalId, { type: "u32" }),
  ]);
}

// ---------------------------------------------------------------------------
// getProposal — read-only: fetch a single proposal by ID
// ---------------------------------------------------------------------------
export async function getProposal(
  callerPublicKey: string,
  proposalId: number
): Promise<Proposal | null> {
  const server = getServer();
  const { networkPassphrase } = getNetworkConfig();

  try {
    if (!CONTRACT_ID) throw new Error("CONTRACT_ID is empty");
    const contract = new StellarSdk.Contract(CONTRACT_ID);
    const sourceAccount = await server.getAccount(callerPublicKey);
    const tx = new StellarSdk.TransactionBuilder(sourceAccount, {
      fee: "100",
      networkPassphrase,
    })
      .addOperation(
        contract.call(
          "get_proposal",
          StellarSdk.nativeToScVal(proposalId, { type: "u32" })
        )
      )
      .setTimeout(30)
      .build();

    const simResult = await server.simulateTransaction(tx);
    if (
      StellarSdk.SorobanRpc.Api.isSimulationSuccess(simResult) &&
      simResult.result
    ) {
      return parseProposal(simResult.result.retval);
    }
    return null;
  } catch (e: any) {
    if (e.message?.includes("CONTRACT_ID is empty")) throw e;
    return null;
  }
}

// ---------------------------------------------------------------------------
// getProposalCount — read-only: get total number of proposals
// ---------------------------------------------------------------------------
export async function getProposalCount(
  callerPublicKey: string
): Promise<number> {
  const server = getServer();
  const { networkPassphrase } = getNetworkConfig();

  try {
    if (!CONTRACT_ID) throw new Error("CONTRACT_ID is empty");
    const contract = new StellarSdk.Contract(CONTRACT_ID);
    const sourceAccount = await server.getAccount(callerPublicKey);
    const tx = new StellarSdk.TransactionBuilder(sourceAccount, {
      fee: "100",
      networkPassphrase,
    })
      .addOperation(contract.call("get_proposal_count"))
      .setTimeout(30)
      .build();

    const simResult = await server.simulateTransaction(tx);
    if (
      StellarSdk.SorobanRpc.Api.isSimulationSuccess(simResult) &&
      simResult.result
    ) {
      return StellarSdk.scValToNative(simResult.result.retval) as number;
    }
    return 0;
  } catch (e: any) {
    if (e.message?.includes("CONTRACT_ID is empty")) throw e;
    return 0;
  }
}

// ---------------------------------------------------------------------------
// getBalance — read-only: governance token balance for an address
// ---------------------------------------------------------------------------
export async function getBalance(
  callerPublicKey: string,
  accountPublicKey: string
): Promise<bigint> {
  const server = getServer();
  const { networkPassphrase } = getNetworkConfig();

  try {
    if (!CONTRACT_ID) throw new Error("CONTRACT_ID is empty");
    const contract = new StellarSdk.Contract(CONTRACT_ID);
    const sourceAccount = await server.getAccount(callerPublicKey);
    const tx = new StellarSdk.TransactionBuilder(sourceAccount, {
      fee: "100",
      networkPassphrase,
    })
      .addOperation(
        contract.call(
          "get_balance",
          new StellarSdk.Address(accountPublicKey).toScVal()
        )
      )
      .setTimeout(30)
      .build();

    const simResult = await server.simulateTransaction(tx);
    if (
      StellarSdk.SorobanRpc.Api.isSimulationSuccess(simResult) &&
      simResult.result
    ) {
      return StellarSdk.scValToNative(simResult.result.retval) as bigint;
    }
    return BigInt(0);
  } catch (e: any) {
    if (e.message?.includes("CONTRACT_ID is empty")) throw e;
    return BigInt(0);
  }
}

// ---------------------------------------------------------------------------
// getAllProposals — convenience: fetch all proposals by iterating IDs
// ---------------------------------------------------------------------------
export async function getAllProposals(
  callerPublicKey: string
): Promise<Proposal[]> {
  const count = await getProposalCount(callerPublicKey);
  const proposals: Proposal[] = [];

  for (let i = 1; i <= count; i++) {
    const proposal = await getProposal(callerPublicKey, i);
    if (proposal) {
      proposals.push(proposal);
    }
  }

  return proposals;
}

// ============================================================================
// ScVal Parsing Helpers
// ============================================================================

function parseProposal(scVal: StellarSdk.xdr.ScVal): Proposal {
  const native = StellarSdk.scValToNative(scVal);

  // The native value from scValToNative for a struct is a Map or object
  // depending on the SDK version. Handle both.
  const getField = (obj: any, key: string): any => {
    if (obj instanceof Map) {
      return obj.get(key);
    }
    return obj[key];
  };

  const statusRaw = getField(native, "status");
  let status: "Active" | "Passed" | "Rejected" = "Active";
  if (typeof statusRaw === "string") {
    status = statusRaw as "Active" | "Passed" | "Rejected";
  } else if (statusRaw instanceof Array) {
    status = statusRaw[0] as "Active" | "Passed" | "Rejected";
  } else if (statusRaw && typeof statusRaw === "object") {
    // Could be a Map with a single key
    const keys =
      statusRaw instanceof Map
        ? [...statusRaw.keys()]
        : Object.keys(statusRaw);
    if (keys.length > 0) {
      status = keys[0] as "Active" | "Passed" | "Rejected";
    }
  }

  return {
    id: Number(getField(native, "id")),
    proposer: String(getField(native, "proposer")),
    title: String(getField(native, "title")),
    description: String(getField(native, "description")),
    deadline: Number(getField(native, "deadline")),
    yesVotes: BigInt(getField(native, "yes_votes") ?? 0),
    noVotes: BigInt(getField(native, "no_votes") ?? 0),
    status,
    voterCount: Number(getField(native, "voter_count")),
  };
}
