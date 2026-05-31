// =============================================================================
// stellar.ts — Freighter wallet integration & Stellar Testnet helpers
// =============================================================================
import {
  isConnected as freighterIsConnected,
  getPublicKey,
  signTransaction,
} from "@stellar/freighter-api";
import * as StellarSdk from "@stellar/stellar-sdk";

// ---------------------------------------------------------------------------
// Network configuration — ALL TESTNET
// ---------------------------------------------------------------------------
export function getNetworkConfig() {
  return {
    rpcUrl:
      process.env.NEXT_PUBLIC_RPC_URL || "https://soroban-testnet.stellar.org",
    networkPassphrase:
      process.env.NEXT_PUBLIC_NETWORK_PASSPHRASE ||
      "Test SDF Network ; September 2015",
    horizonUrl:
      process.env.NEXT_PUBLIC_HORIZON_URL ||
      "https://horizon-testnet.stellar.org",
  };
}

// ---------------------------------------------------------------------------
// getFreighterPublicKey — connect to Freighter and return the public key
// ---------------------------------------------------------------------------
export async function getFreighterPublicKey(): Promise<string> {
  // Freighter API may return a boolean or an object. We just check truthiness.
  const isInstalled = await freighterIsConnected();
  if (!isInstalled) {
    throw new Error(
      "Freighter wallet is not installed. Please install it from https://freighter.app"
    );
  }
  const publicKey = await getPublicKey();
  if (!publicKey) {
    throw new Error(
      "Could not retrieve public key from Freighter. Please unlock your wallet."
    );
  }
  return publicKey;
}

// ---------------------------------------------------------------------------
// signAndSubmitTransaction — sign XDR with Freighter & submit to Testnet
// ---------------------------------------------------------------------------
export async function signAndSubmitTransaction(
  xdr: string
): Promise<{ status: string; hash: string }> {
  const { networkPassphrase, rpcUrl } = getNetworkConfig();

  // Sign the transaction via Freighter
  const signedXdr = await signTransaction(xdr, {
    networkPassphrase,
    network: "TESTNET",
  });

  // PITFALL: Do NOT use TransactionBuilder.fromXDR(signedXdr, networkPassphrase)
  // to parse the signed XDR back into a Transaction object.
  // Freighter may use a newer protocol envelope type that the installed SDK
  // can't parse, causing "Error: Bad union switch: N".
  // Instead, submit the raw base64 XDR directly via JSON-RPC fetch.
  const sendResponse = await fetch(rpcUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "sendTransaction",
      params: { transaction: signedXdr },
    }),
  });
  const sendResult = await sendResponse.json();

  if (sendResult.error) {
    throw new Error(
      `Transaction submission error: ${sendResult.error.message || JSON.stringify(sendResult.error)}`
    );
  }

  const txStatus = sendResult.result?.status;
  const txHash = sendResult.result?.hash;

  if (txStatus === "ERROR") {
    throw new Error(
      `Transaction submission returned ERROR: ${JSON.stringify(sendResult.result)}`
    );
  }

  // Poll for completion using raw JSON-RPC (same reason: avoid fromXDR)
  if (txStatus === "PENDING" || txStatus === "TRY_AGAIN_LATER") {
    const maxAttempts = 30;
    for (let i = 0; i < maxAttempts; i++) {
      await new Promise((resolve) => setTimeout(resolve, 1500));

      const pollResponse = await fetch(rpcUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "getTransaction",
          params: { hash: txHash },
        }),
      });
      const pollResult = await pollResponse.json();
      const pollStatus = pollResult.result?.status;

      if (pollStatus === "SUCCESS") {
        return { status: "SUCCESS", hash: txHash };
      } else if (pollStatus === "FAILED") {
        throw new Error(
          `Transaction failed on-chain: ${JSON.stringify(pollResult.result)}`
        );
      }
      // NOT_FOUND means still processing — keep polling
    }
    throw new Error("Transaction timed out after 45 seconds of polling.");
  }

  return { status: txStatus, hash: txHash };
}

// ---------------------------------------------------------------------------
// fundWithFriendbot — fund a Testnet account with free XLM
// ---------------------------------------------------------------------------
export async function fundWithFriendbot(publicKey: string): Promise<void> {
  const url = `https://friendbot.stellar.org/?addr=${encodeURIComponent(publicKey)}`;
  const resp = await fetch(url);
  if (!resp.ok) {
    const body = await resp.text();
    // Friendbot returns error if already funded — that's OK
    if (body.includes("createAccountAlreadyExist")) {
      return; // account already exists, no problem
    }
    throw new Error(`Friendbot funding failed: ${body}`);
  }
}
