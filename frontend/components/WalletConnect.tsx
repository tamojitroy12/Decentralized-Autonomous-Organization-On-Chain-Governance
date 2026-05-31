"use client";

import React, { useState, useCallback } from "react";
import { getFreighterPublicKey, fundWithFriendbot } from "@/lib/stellar";

interface WalletConnectProps {
  publicKey: string | null;
  onConnect: (key: string) => void;
  onDisconnect: () => void;
}

export default function WalletConnect({
  publicKey,
  onConnect,
  onDisconnect,
}: WalletConnectProps) {
  const [loading, setLoading] = useState(false);
  const [fundingLoading, setFundingLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fundingSuccess, setFundingSuccess] = useState(false);

  // Truncate a public key: GABCD...WXYZ
  const truncateKey = (key: string) =>
    `${key.slice(0, 4)}...${key.slice(-4)}`;

  // Connect wallet via Freighter
  const handleConnect = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const key = await getFreighterPublicKey();
      onConnect(key);
    } catch (err: any) {
      setError(err.message || "Failed to connect wallet");
    } finally {
      setLoading(false);
    }
  }, [onConnect]);

  // Disconnect wallet (local state only)
  const handleDisconnect = useCallback(() => {
    setError(null);
    setFundingSuccess(false);
    onDisconnect();
  }, [onDisconnect]);

  // Fund the connected wallet via Friendbot
  const handleFund = useCallback(async () => {
    if (!publicKey) return;
    setFundingLoading(true);
    setError(null);
    setFundingSuccess(false);
    try {
      await fundWithFriendbot(publicKey);
      setFundingSuccess(true);
    } catch (err: any) {
      setError(err.message || "Failed to fund account");
    } finally {
      setFundingLoading(false);
    }
  }, [publicKey]);

  return (
    <div className="wallet-connect">
      <div className="wallet-connect-inner">
        {/* Left side — logo & branding */}
        <div className="wallet-brand">
          <div className="wallet-icon">
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M20 12V8H6a2 2 0 0 1-2-2c0-1.1.9-2 2-2h12v4" />
              <path d="M4 6v12c0 1.1.9 2 2 2h14v-4" />
              <path d="M18 12a2 2 0 0 0 0 4h4v-4h-4z" />
            </svg>
          </div>
          <span className="wallet-label">Stellar Wallet</span>
        </div>

        {/* Right side — actions */}
        <div className="wallet-actions">
          {publicKey ? (
            <>
              <div className="wallet-address">
                <div className="wallet-address-dot" />
                <span className="wallet-address-text" title={publicKey}>
                  {truncateKey(publicKey)}
                </span>
              </div>

              <button
                onClick={handleFund}
                disabled={fundingLoading}
                className="btn btn-secondary btn-sm"
              >
                {fundingLoading ? (
                  <span className="btn-spinner" />
                ) : (
                  <>
                    <svg
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <line x1="12" y1="1" x2="12" y2="23" />
                      <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
                    </svg>
                    Get Testnet XLM
                  </>
                )}
              </button>

              <button
                onClick={handleDisconnect}
                className="btn btn-ghost btn-sm"
              >
                Disconnect
              </button>
            </>
          ) : (
            <button
              onClick={handleConnect}
              disabled={loading}
              className="btn btn-primary"
            >
              {loading ? (
                <span className="btn-spinner" />
              ) : (
                <>
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M20 12V8H6a2 2 0 0 1-2-2c0-1.1.9-2 2-2h12v4" />
                    <path d="M4 6v12c0 1.1.9 2 2 2h14v-4" />
                    <path d="M18 12a2 2 0 0 0 0 4h4v-4h-4z" />
                  </svg>
                  Connect Freighter
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Status messages */}
      {error && (
        <div className="wallet-error">
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <circle cx="12" cy="12" r="10" />
            <line x1="15" y1="9" x2="9" y2="15" />
            <line x1="9" y1="9" x2="15" y2="15" />
          </svg>
          {error}
        </div>
      )}
      {fundingSuccess && (
        <div className="wallet-success">
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
            <polyline points="22 4 12 14.01 9 11.01" />
          </svg>
          Account funded with Testnet XLM!
        </div>
      )}
    </div>
  );
}
