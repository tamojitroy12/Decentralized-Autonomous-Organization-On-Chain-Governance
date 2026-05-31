"use client";

import React, { useState, useEffect, useCallback } from "react";
import { Proposal, VoteType } from "@/types";
import {
  getAllProposals,
  createProposal,
  vote,
  finalizeProposal,
  getBalance,
  faucet,
} from "@/lib/contract";

interface MainFeatureProps {
  publicKey: string | null;
}

export default function MainFeature({ publicKey }: MainFeatureProps) {
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [balance, setBalance] = useState<bigint>(BigInt(0));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Form state
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [days, setDays] = useState("3");
  const [formLoading, setFormLoading] = useState(false);

  // Voting state tracking (proposalId -> loading state)
  const [actionLoading, setActionLoading] = useState<Record<number, boolean>>({});

  const fetchData = useCallback(async () => {
    if (!publicKey) {
      setProposals([]);
      setBalance(BigInt(0));
      return;
    }

    try {
      setLoading(true);
      setError(null);
      const [fetchedProposals, userBalance] = await Promise.all([
        getAllProposals(publicKey),
        getBalance(publicKey, publicKey),
      ]);
      setProposals(fetchedProposals.sort((a, b) => b.id - a.id)); // Newest first
      setBalance(userBalance);
    } catch (err: any) {
      console.error("Error fetching data:", err);
      setError("Failed to fetch proposals from the contract. Is the CONTRACT_ID correct?");
    } finally {
      setLoading(false);
    }
  }, [publicKey]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const handleCreateProposal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!publicKey) return;

    try {
      setFormLoading(true);
      setError(null);
      
      const deadlineTimestamp = Math.floor(Date.now() / 1000) + parseInt(days) * 24 * 60 * 60;
      await createProposal(publicKey, title, description, deadlineTimestamp);
      
      setTitle("");
      setDescription("");
      setDays("3");
      await fetchData();
    } catch (err: any) {
      setError(err.message || "Failed to create proposal");
    } finally {
      setFormLoading(false);
    }
  };

  const handleVote = async (proposalId: number, voteType: VoteType) => {
    if (!publicKey) return;

    try {
      setActionLoading((prev) => ({ ...prev, [proposalId]: true }));
      setError(null);
      
      await vote(publicKey, proposalId, voteType);
      await fetchData();
    } catch (err: any) {
      setError(err.message || `Failed to vote ${voteType}`);
    } finally {
      setActionLoading((prev) => ({ ...prev, [proposalId]: false }));
    }
  };

  const handleFinalize = async (proposalId: number) => {
    if (!publicKey) return;

    try {
      setActionLoading((prev) => ({ ...prev, [proposalId]: true }));
      setError(null);
      
      await finalizeProposal(publicKey, proposalId);
      await fetchData();
    } catch (err: any) {
      setError(err.message || "Failed to finalize proposal");
    } finally {
      setActionLoading((prev) => ({ ...prev, [proposalId]: false }));
    }
  };

  const handleFaucet = async () => {
    if (!publicKey) return;
    try {
      setLoading(true);
      setError(null);
      await faucet(publicKey);
      await fetchData();
    } catch (err: any) {
      setError(err.message || "Failed to mint from faucet");
    } finally {
      setLoading(false);
    }
  };

  if (!publicKey) {
    return (
      <div className="empty-state">
        <div className="empty-icon">🔒</div>
        <h3>Wallet Not Connected</h3>
        <p>Connect your Freighter wallet to view and participate in DAO governance.</p>
      </div>
    );
  }

  const formatBalance = (amount: bigint) => {
    return amount.toString(); // If we had decimals, we'd divide here. For governance tokens, let's keep it simple.
  };

  const isDeadlinePassed = (deadline: number) => {
    return Math.floor(Date.now() / 1000) >= deadline;
  };

  const formatDeadline = (deadline: number) => {
    return new Date(deadline * 1000).toLocaleString();
  };

  return (
    <div className="dao-container">
      {error && (
        <div className="error-banner">
          <strong>Error:</strong> {error}
          <button className="error-close" onClick={() => setError(null)}>×</button>
        </div>
      )}

      <div className="dashboard-header">
        <div>
          <h2>Governance Dashboard</h2>
          <p className="subtitle">Network: Testnet • Contract Active</p>
        </div>
        <div className="balance-card">
          <span className="balance-label">Your Voting Power</span>
          <span className="balance-value">{formatBalance(balance)} VP</span>
          <button 
            onClick={handleFaucet} 
            disabled={loading}
            className="btn btn-secondary btn-sm"
            style={{ marginTop: '0.5rem' }}
          >
            Get 100 VP (Faucet)
          </button>
        </div>
      </div>

      <div className="grid-layout">
        {/* Left Column: Create Proposal */}
        <div className="card create-card">
          <h3>Create Proposal</h3>
          <p className="card-desc">Propose an action for the DAO to vote on.</p>
          
          <form onSubmit={handleCreateProposal} className="proposal-form">
            <div className="form-group">
              <label htmlFor="title">Title</label>
              <input
                id="title"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Fund marketing campaign"
                disabled={formLoading}
                className="input-field"
              />
            </div>
            
            <div className="form-group">
              <label htmlFor="description">Description</label>
              <textarea
                id="description"
                required
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Details about the proposal..."
                rows={4}
                disabled={formLoading}
                className="input-field"
              />
            </div>
            
            <div className="form-group">
              <label htmlFor="days">Voting Duration (Days)</label>
              <input
                id="days"
                type="number"
                required
                min="1"
                max="30"
                value={days}
                onChange={(e) => setDays(e.target.value)}
                disabled={formLoading}
                className="input-field"
              />
            </div>
            
            <button
              type="submit"
              disabled={formLoading || balance === BigInt(0)}
              className="btn btn-primary w-full"
            >
              {formLoading ? "Submitting..." : "Submit Proposal"}
            </button>
            {balance === BigInt(0) && (
              <p className="form-warning">You need Voting Power to create a proposal.</p>
            )}
          </form>
        </div>

        {/* Right Column: Active Proposals */}
        <div className="proposals-list">
          <div className="list-header">
            <h3>Proposals</h3>
            <button onClick={fetchData} disabled={loading} className="btn btn-ghost btn-icon">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.59-9.21l-5.42 6.84" />
              </svg>
            </button>
          </div>

          {loading && proposals.length === 0 ? (
            <div className="loading-state">Loading proposals...</div>
          ) : proposals.length === 0 ? (
            <div className="empty-state small">
              <p>No proposals found.</p>
            </div>
          ) : (
            <div className="proposals-grid">
              {proposals.map((p) => {
                const passed = isDeadlinePassed(p.deadline);
                const isActive = p.status === "Active";
                
                // Calculate percentages for visual bars
                const yesVotes = Number(p.yesVotes);
                const noVotes = Number(p.noVotes);
                const totalVotes = yesVotes + noVotes;
                const yesPercent = totalVotes > 0 ? (yesVotes / totalVotes) * 100 : 0;
                const noPercent = totalVotes > 0 ? (noVotes / totalVotes) * 100 : 0;

                return (
                  <div key={p.id} className={`proposal-card ${!isActive ? 'archived' : ''}`}>
                    <div className="proposal-header">
                      <span className="proposal-id">#{p.id}</span>
                      <span className={`status-badge ${p.status.toLowerCase()}`}>
                        {p.status}
                      </span>
                    </div>
                    
                    <h4 className="proposal-title">{p.title}</h4>
                    <p className="proposal-desc">{p.description}</p>
                    
                    <div className="proposal-meta">
                      <span>By: {p.proposer.slice(0, 4)}...{p.proposer.slice(-4)}</span>
                      <span>Ends: {formatDeadline(p.deadline)}</span>
                    </div>

                    <div className="vote-stats">
                      <div className="vote-bar-container">
                        <div className="vote-bar yes" style={{ width: `${yesPercent}%` }} />
                        <div className="vote-bar no" style={{ width: `${noPercent}%` }} />
                      </div>
                      <div className="vote-labels">
                        <span>Yes: {yesVotes} VP</span>
                        <span>No: {noVotes} VP</span>
                      </div>
                    </div>

                    {isActive && (
                      <div className="proposal-actions">
                        {!passed ? (
                          <>
                            <button
                              onClick={() => handleVote(p.id, "Yes")}
                              disabled={actionLoading[p.id] || balance === BigInt(0)}
                              className="btn btn-success"
                            >
                              Vote Yes
                            </button>
                            <button
                              onClick={() => handleVote(p.id, "No")}
                              disabled={actionLoading[p.id] || balance === BigInt(0)}
                              className="btn btn-danger"
                            >
                              Vote No
                            </button>
                          </>
                        ) : (
                          <button
                            onClick={() => handleFinalize(p.id)}
                            disabled={actionLoading[p.id]}
                            className="btn btn-primary w-full"
                          >
                            {actionLoading[p.id] ? "Finalizing..." : "Finalize Proposal"}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
