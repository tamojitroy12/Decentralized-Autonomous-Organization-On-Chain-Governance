#![no_std]

use soroban_sdk::{
    contract, contractimpl, contracttype, contracterror,
    symbol_short, Address, Env, String, log,
};

// ============================================================================
// Storage Keys — used to namespace all persistent/instance data
// ============================================================================
#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub enum DataKey {
    Admin,                          // Address — the DAO administrator
    ProposalCount,                  // u32 — auto-incrementing proposal counter
    Proposal(u32),                  // Proposal struct for a given proposal_id
    Vote(u32, Address),             // VoteType cast by (proposal_id, voter)
    TokenBalance(Address),          // u128 — governance token balance for a user
    TotalSupply,                    // u128 — total minted governance tokens
}

// ============================================================================
// Vote type — Yes or No
// ============================================================================
#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub enum VoteType {
    Yes,
    No,
}

// ============================================================================
// Proposal status lifecycle
// ============================================================================
#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub enum ProposalStatus {
    Active,
    Passed,
    Rejected,
}

// ============================================================================
// Proposal — on-chain governance proposal
// ============================================================================
#[contracttype]
#[derive(Clone, Debug)]
pub struct Proposal {
    pub id: u32,
    pub proposer: Address,
    pub title: String,
    pub description: String,
    pub deadline: u64,               // ledger timestamp (seconds since epoch)
    pub yes_votes: u128,             // weighted by token balance
    pub no_votes: u128,              // weighted by token balance
    pub status: ProposalStatus,
    pub voter_count: u32,            // how many unique addresses voted
}

// ============================================================================
// Error codes
// ============================================================================
#[contracterror]
#[derive(Copy, Clone, Debug, PartialEq)]
#[repr(u32)]
pub enum DaoError {
    AlreadyInitialized = 1,
    NotInitialized = 2,
    Unauthorized = 3,
    ProposalNotFound = 4,
    ProposalNotActive = 5,
    VotingEnded = 6,
    AlreadyVoted = 7,
    InsufficientBalance = 8,
    VotingNotEnded = 9,
    InvalidDeadline = 10,
    ZeroAmount = 11,
}

// ============================================================================
// Events — emitted for indexer consumption
// ============================================================================
#[contracttype]
#[derive(Clone, Debug)]
pub struct ProposalCreatedEvent {
    pub proposal_id: u32,
    pub proposer: Address,
    pub deadline: u64,
}

#[contracttype]
#[derive(Clone, Debug)]
pub struct VoteCastEvent {
    pub proposal_id: u32,
    pub voter: Address,
    pub vote: VoteType,
    pub weight: u128,
}

#[contracttype]
#[derive(Clone, Debug)]
pub struct ProposalFinalizedEvent {
    pub proposal_id: u32,
    pub status: ProposalStatus,
    pub yes_votes: u128,
    pub no_votes: u128,
}

#[contracttype]
#[derive(Clone, Debug)]
pub struct TokensMintedEvent {
    pub to: Address,
    pub amount: u128,
}

// ============================================================================
// Contract
// ============================================================================
#[contract]
pub struct DaoContract;

#[contractimpl]
impl DaoContract {
    // ------------------------------------------------------------------------
    // initialize — sets the admin and zeroes proposal counter + supply
    // Must be called once before any other function.
    // ------------------------------------------------------------------------
    pub fn initialize(env: Env, admin: Address) -> Result<(), DaoError> {
        // Prevent double-initialization
        if env.storage().instance().has(&DataKey::Admin) {
            return Err(DaoError::AlreadyInitialized);
        }

        // Require the admin to authorize this call
        admin.require_auth();

        // Persist admin, initial counters
        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage().instance().set(&DataKey::ProposalCount, &0u32);
        env.storage().instance().set(&DataKey::TotalSupply, &0u128);

        log!(&env, "DAO initialized with admin: {:?}", admin);
        Ok(())
    }

    // ------------------------------------------------------------------------
    // mint_tokens — admin mints governance tokens to a recipient
    // These tokens act as voting power.
    // ------------------------------------------------------------------------
    pub fn mint_tokens(env: Env, to: Address, amount: u128) -> Result<(), DaoError> {
        // Only admin may mint
        let admin: Address = env
            .storage()
            .instance()
            .get(&DataKey::Admin)
            .ok_or(DaoError::NotInitialized)?;
        admin.require_auth();

        if amount == 0 {
            return Err(DaoError::ZeroAmount);
        }

        // Increase recipient balance
        let balance_key = DataKey::TokenBalance(to.clone());
        let current: u128 = env.storage().persistent().get(&balance_key).unwrap_or(0);
        env.storage().persistent().set(&balance_key, &(current + amount));

        // Increase total supply
        let supply: u128 = env.storage().instance().get(&DataKey::TotalSupply).unwrap_or(0);
        env.storage().instance().set(&DataKey::TotalSupply, &(supply + amount));

        // Emit event
        env.events().publish(
            (symbol_short!("mint"),),
            TokensMintedEvent {
                to: to.clone(),
                amount,
            },
        );

        log!(&env, "Minted {} tokens to {:?}", amount, to);
        Ok(())
    }

    // ------------------------------------------------------------------------
    // faucet — anyone can mint 100 tokens to themselves for testing
    // ------------------------------------------------------------------------
    pub fn faucet(env: Env, to: Address) -> Result<(), DaoError> {
        let amount = 100u128;
        // Require auth from the receiver to prevent spamming others
        to.require_auth();

        // Increase recipient balance
        let balance_key = DataKey::TokenBalance(to.clone());
        let current: u128 = env.storage().persistent().get(&balance_key).unwrap_or(0);
        env.storage().persistent().set(&balance_key, &(current + amount));

        // Increase total supply
        let supply: u128 = env.storage().instance().get(&DataKey::TotalSupply).unwrap_or(0);
        env.storage().instance().set(&DataKey::TotalSupply, &(supply + amount));

        // Emit event
        env.events().publish(
            (symbol_short!("faucet"),),
            TokensMintedEvent {
                to: to.clone(),
                amount,
            },
        );

        log!(&env, "Faucet minted {} tokens to {:?}", amount, to);
        Ok(())
    }

    // ------------------------------------------------------------------------
    // create_proposal — any token-holder can create a proposal
    // Requires at least 1 token to prevent spam.
    // ------------------------------------------------------------------------
    pub fn create_proposal(
        env: Env,
        proposer: Address,
        title: String,
        description: String,
        deadline: u64,
    ) -> Result<u32, DaoError> {
        // DAO must be initialized
        if !env.storage().instance().has(&DataKey::Admin) {
            return Err(DaoError::NotInitialized);
        }

        // Proposer must authenticate
        proposer.require_auth();

        // Proposer must hold at least 1 governance token
        let balance: u128 = env
            .storage()
            .persistent()
            .get(&DataKey::TokenBalance(proposer.clone()))
            .unwrap_or(0);
        if balance == 0 {
            return Err(DaoError::InsufficientBalance);
        }

        // Deadline must be in the future
        let now = env.ledger().timestamp();
        if deadline <= now {
            return Err(DaoError::InvalidDeadline);
        }

        // Auto-increment proposal ID
        let mut count: u32 = env
            .storage()
            .instance()
            .get(&DataKey::ProposalCount)
            .unwrap_or(0);
        count += 1;

        // Build and store the proposal
        let proposal = Proposal {
            id: count,
            proposer: proposer.clone(),
            title,
            description,
            deadline,
            yes_votes: 0,
            no_votes: 0,
            status: ProposalStatus::Active,
            voter_count: 0,
        };

        env.storage().persistent().set(&DataKey::Proposal(count), &proposal);
        env.storage().instance().set(&DataKey::ProposalCount, &count);

        // Emit event
        env.events().publish(
            (symbol_short!("propose"),),
            ProposalCreatedEvent {
                proposal_id: count,
                proposer: proposer.clone(),
                deadline,
            },
        );

        log!(&env, "Proposal #{} created by {:?}", count, proposer);
        Ok(count)
    }

    // ------------------------------------------------------------------------
    // vote — cast a Yes/No vote on an active proposal
    // Voting weight = voter's token balance at time of vote.
    // Each address can vote only once per proposal.
    // ------------------------------------------------------------------------
    pub fn vote(
        env: Env,
        voter: Address,
        proposal_id: u32,
        vote_type: VoteType,
    ) -> Result<(), DaoError> {
        // Voter must authenticate
        voter.require_auth();

        // Load the proposal
        let proposal_key = DataKey::Proposal(proposal_id);
        let mut proposal: Proposal = env
            .storage()
            .persistent()
            .get(&proposal_key)
            .ok_or(DaoError::ProposalNotFound)?;

        // Proposal must still be active
        if proposal.status != ProposalStatus::Active {
            return Err(DaoError::ProposalNotActive);
        }

        // Must be before the deadline
        let now = env.ledger().timestamp();
        if now >= proposal.deadline {
            return Err(DaoError::VotingEnded);
        }

        // Check that voter hasn't voted already
        let vote_key = DataKey::Vote(proposal_id, voter.clone());
        if env.storage().persistent().has(&vote_key) {
            return Err(DaoError::AlreadyVoted);
        }

        // Voter must hold tokens
        let weight: u128 = env
            .storage()
            .persistent()
            .get(&DataKey::TokenBalance(voter.clone()))
            .unwrap_or(0);
        if weight == 0 {
            return Err(DaoError::InsufficientBalance);
        }

        // Apply vote
        match vote_type {
            VoteType::Yes => proposal.yes_votes += weight,
            VoteType::No => proposal.no_votes += weight,
        }
        proposal.voter_count += 1;

        // Record the vote so this address can't vote again
        env.storage().persistent().set(&vote_key, &vote_type);
        env.storage().persistent().set(&proposal_key, &proposal);

        // Emit event
        env.events().publish(
            (symbol_short!("vote"),),
            VoteCastEvent {
                proposal_id,
                voter: voter.clone(),
                vote: vote_type,
                weight,
            },
        );

        log!(&env, "Vote cast on proposal #{} by {:?}, weight={}", proposal_id, voter, weight);
        Ok(())
    }

    // ------------------------------------------------------------------------
    // finalize_proposal — close voting and set final status
    // Can be called by anyone after the deadline has passed.
    // Proposal is Passed if yes_votes > no_votes, otherwise Rejected.
    // ------------------------------------------------------------------------
    pub fn finalize_proposal(env: Env, proposal_id: u32) -> Result<ProposalStatus, DaoError> {
        let proposal_key = DataKey::Proposal(proposal_id);
        let mut proposal: Proposal = env
            .storage()
            .persistent()
            .get(&proposal_key)
            .ok_or(DaoError::ProposalNotFound)?;

        // Must still be active
        if proposal.status != ProposalStatus::Active {
            return Err(DaoError::ProposalNotActive);
        }

        // Deadline must have passed
        let now = env.ledger().timestamp();
        if now < proposal.deadline {
            return Err(DaoError::VotingNotEnded);
        }

        // Determine outcome: simple majority
        let final_status = if proposal.yes_votes > proposal.no_votes {
            ProposalStatus::Passed
        } else {
            ProposalStatus::Rejected
        };

        proposal.status = final_status.clone();
        env.storage().persistent().set(&proposal_key, &proposal);

        // Emit event
        env.events().publish(
            (symbol_short!("finalize"),),
            ProposalFinalizedEvent {
                proposal_id,
                status: final_status.clone(),
                yes_votes: proposal.yes_votes,
                no_votes: proposal.no_votes,
            },
        );

        log!(&env, "Proposal #{} finalized as {:?}", proposal_id, final_status);
        Ok(final_status)
    }

    // ------------------------------------------------------------------------
    // get_proposal — read-only: fetch a single proposal by ID
    // ------------------------------------------------------------------------
    pub fn get_proposal(env: Env, proposal_id: u32) -> Result<Proposal, DaoError> {
        env.storage()
            .persistent()
            .get(&DataKey::Proposal(proposal_id))
            .ok_or(DaoError::ProposalNotFound)
    }

    // ------------------------------------------------------------------------
    // get_proposal_count — read-only: total number of proposals created
    // ------------------------------------------------------------------------
    pub fn get_proposal_count(env: Env) -> u32 {
        env.storage()
            .instance()
            .get(&DataKey::ProposalCount)
            .unwrap_or(0)
    }

    // ------------------------------------------------------------------------
    // get_vote — read-only: check how a specific address voted on a proposal
    // Returns None (via error) if the address has not voted.
    // ------------------------------------------------------------------------
    pub fn get_vote(env: Env, proposal_id: u32, voter: Address) -> Result<VoteType, DaoError> {
        env.storage()
            .persistent()
            .get(&DataKey::Vote(proposal_id, voter))
            .ok_or(DaoError::ProposalNotFound)
    }

    // ------------------------------------------------------------------------
    // get_balance — read-only: governance token balance for an address
    // ------------------------------------------------------------------------
    pub fn get_balance(env: Env, account: Address) -> u128 {
        env.storage()
            .persistent()
            .get(&DataKey::TokenBalance(account))
            .unwrap_or(0)
    }

    // ------------------------------------------------------------------------
    // get_total_supply — read-only: total governance tokens minted
    // ------------------------------------------------------------------------
    pub fn get_total_supply(env: Env) -> u128 {
        env.storage()
            .instance()
            .get(&DataKey::TotalSupply)
            .unwrap_or(0)
    }

    // ------------------------------------------------------------------------
    // get_admin — read-only: returns the DAO admin address
    // ------------------------------------------------------------------------
    pub fn get_admin(env: Env) -> Result<Address, DaoError> {
        env.storage()
            .instance()
            .get(&DataKey::Admin)
            .ok_or(DaoError::NotInitialized)
    }
}

// ============================================================================
// Unit Tests
// ============================================================================
#[cfg(test)]
mod test {
    use super::*;
    use soroban_sdk::{testutils::Address as _, Env, String};

    /// Helper: deploy the contract and return (env, contract_id, client)
    fn setup() -> (Env, Address, DaoContractClient<'static>) {
        let env = Env::default();
        env.mock_all_auths();
        let contract_id = env.register_contract(None, DaoContract);
        let client = DaoContractClient::new(&env, &contract_id);
        (env, contract_id, client)
    }

    #[test]
    fn test_initialize_and_mint() {
        let (env, _id, client) = setup();
        let admin = Address::generate(&env);
        let user = Address::generate(&env);

        // Initialize the DAO
        client.initialize(&admin);

        // Mint 1000 tokens to user
        client.mint_tokens(&user, &1000u128);
        assert_eq!(client.get_balance(&user), 1000u128);
        assert_eq!(client.get_total_supply(), 1000u128);

        // Mint more tokens
        client.mint_tokens(&user, &500u128);
        assert_eq!(client.get_balance(&user), 1500u128);
        assert_eq!(client.get_total_supply(), 1500u128);
    }

    #[test]
    fn test_create_proposal_and_vote() {
        let (env, _id, client) = setup();
        let admin = Address::generate(&env);
        let voter_a = Address::generate(&env);
        let voter_b = Address::generate(&env);

        // Initialize and mint tokens
        client.initialize(&admin);
        client.mint_tokens(&voter_a, &100u128);
        client.mint_tokens(&voter_b, &200u128);

        // Create a proposal with a deadline far in the future
        let title = String::from_str(&env, "Fund Community Pool");
        let desc = String::from_str(&env, "Allocate 10000 tokens to the community grants pool.");
        let deadline = env.ledger().timestamp() + 86400; // +1 day

        let prop_id = client.create_proposal(&voter_a, &title, &desc, &deadline);
        assert_eq!(prop_id, 1u32);
        assert_eq!(client.get_proposal_count(), 1u32);

        // voter_a votes Yes (weight 100)
        client.vote(&voter_a, &prop_id, &VoteType::Yes);

        // voter_b votes No (weight 200)
        client.vote(&voter_b, &prop_id, &VoteType::No);

        // Check vote records
        let vote_a = client.get_vote(&prop_id, &voter_a);
        assert_eq!(vote_a, VoteType::Yes);

        // Fetch proposal and check tallies
        let proposal = client.get_proposal(&prop_id);
        assert_eq!(proposal.yes_votes, 100u128);
        assert_eq!(proposal.no_votes, 200u128);
        assert_eq!(proposal.voter_count, 2u32);
        assert_eq!(proposal.status, ProposalStatus::Active);
    }

    #[test]
    fn test_finalize_proposal_passed() {
        let (env, _id, client) = setup();
        let admin = Address::generate(&env);
        let voter_a = Address::generate(&env);
        let voter_b = Address::generate(&env);

        client.initialize(&admin);
        client.mint_tokens(&voter_a, &500u128);
        client.mint_tokens(&voter_b, &100u128);

        let title = String::from_str(&env, "Upgrade Protocol");
        let desc = String::from_str(&env, "Upgrade to v2 of the protocol.");
        let deadline = env.ledger().timestamp() + 100;

        let prop_id = client.create_proposal(&voter_a, &title, &desc, &deadline);

        // Both vote Yes: 500 + 100 = 600 yes, 0 no
        client.vote(&voter_a, &prop_id, &VoteType::Yes);
        client.vote(&voter_b, &prop_id, &VoteType::Yes);

        // Advance ledger past deadline
        env.ledger().with_mut(|li| {
            li.timestamp = deadline + 1;
        });

        let status = client.finalize_proposal(&prop_id);
        assert_eq!(status, ProposalStatus::Passed);

        let proposal = client.get_proposal(&prop_id);
        assert_eq!(proposal.status, ProposalStatus::Passed);
    }

    #[test]
    fn test_finalize_proposal_rejected() {
        let (env, _id, client) = setup();
        let admin = Address::generate(&env);
        let voter = Address::generate(&env);

        client.initialize(&admin);
        client.mint_tokens(&voter, &100u128);

        let title = String::from_str(&env, "Bad Idea");
        let desc = String::from_str(&env, "This should be rejected.");
        let deadline = env.ledger().timestamp() + 100;

        let prop_id = client.create_proposal(&voter, &title, &desc, &deadline);
        client.vote(&voter, &prop_id, &VoteType::No);

        // Advance past deadline
        env.ledger().with_mut(|li| {
            li.timestamp = deadline + 1;
        });

        let status = client.finalize_proposal(&prop_id);
        assert_eq!(status, ProposalStatus::Rejected);
    }
}
