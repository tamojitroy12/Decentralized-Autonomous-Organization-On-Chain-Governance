# Decentralized Autonomous Organization (DAO) On-Chain Governance

A complete, working full-stack decentralized application (dApp) on the Stellar network for DAO governance. Token holders can create proposals (title, description, voting deadline) and vote Yes/No using their governance token balance as voting power. The Soroban smart contract tallies votes and allows anyone to mark proposals as Passed or Rejected after the deadline. The frontend provides a clean interface to view active proposals, cast votes, and create new proposals.

## Deployed Contract
- **Contract ID**: CAKBA4Q6UH6XTUMK5LNUH3IH3XSQ2VCHU5YH6CU6L7GUF42T3VHUABJX
- **Explorer Link**: [https://stellar.expert/explorer/testnet/contract/CAKBA4Q6UH6XTUMK5LNUH3IH3XSQ2VCHU5YH6CU6L7GUF42T3VHUABJX](https://stellar.expert/explorer/testnet/contract/CAKBA4Q6UH6XTUMK5LNUH3IH3XSQ2VCHU5YH6CU6L7GUF42T3VHUABJX)

## Tech Stack
- **Smart Contract**: Rust with Soroban SDK (`soroban-sdk` = "21.0.0")
- **Frontend**: Next.js 14 (App Router) + TypeScript + Tailwind CSS
- **Stellar Integration**: `@stellar/stellar-sdk` (latest)
- **Wallet**: Freighter browser extension (`@stellar/freighter-api`)
- **Network**: Stellar Testnet (all RPC, Horizon, and transactions target Testnet)

## Prerequisites
- Rust installed: `curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh`
- Wasm target: `rustup target add wasm32-unknown-unknown`
- Stellar CLI: `cargo install --locked stellar-cli --features opt`
- Node.js 18+
- Freighter wallet browser extension installed from https://freighter.app

## Project Structure
```text
/contracts
  /src
    lib.rs             # Soroban smart contract code and unit tests
  Cargo.toml           # Rust dependencies and optimized build profile
/frontend
  /app
    page.tsx           # Main Next.js page connecting the components
    layout.tsx         # Next.js root layout with metadata
    globals.css        # Global styles and Tailwind utilities
  /components
    WalletConnect.tsx  # Freighter wallet connection and Friendbot funding UI
    MainFeature.tsx    # DAO proposals list, voting interface, and creation form
  /lib
    stellar.ts         # Wallet connection, transaction signing, Friendbot integration
    contract.ts        # Typed async wrappers for each DAO contract method
  /types
    index.ts           # Shared TypeScript types for Proposals and Votes
  package.json         # Frontend dependencies and scripts
  tailwind.config.ts   # Tailwind CSS configuration
  next.config.ts       # Next.js configuration
  .env.example         # Environment variables template
README.md              # You are here
```

## Step 1 — Build the Smart Contract
```bash
cd contracts
cargo build --target wasm32-unknown-unknown --release
```
This command compiles the Rust code into a WebAssembly (.wasm) file optimized for the Stellar network. The output file will be located at `target/wasm32-unknown-unknown/release/stellar_dao.wasm`.

## Step 2 — Set Up a Testnet Identity
```bash
stellar keys generate --global my-key --network testnet
stellar keys address my-key
```
This generates a new Stellar keypair named `my-key` and automatically requests free Testnet XLM from Friendbot to fund it so it can pay for transaction fees. The second command prints out the public address.

## Step 3 — Deploy Contract to Testnet
```bash
stellar contract deploy \
  --wasm target/wasm32-unknown-unknown/release/stellar_dao.wasm \
  --source my-key \
  --network testnet
```
This command uploads the compiled WebAssembly to the Stellar Testnet and instantiates the contract. It will output a 56-character string starting with 'C' — **this is your Contract ID**. Copy it, as you will need it for the frontend.

### Initialize the DAO and Mint Tokens (Admin Actions)
Before the DAO can be used, you must initialize it and mint some governance tokens.
```bash
# Initialize (replace C... with your Contract ID)
stellar contract invoke \
  --id CAKBA4Q6UH6XTUMK5LNUH3IH3XSQ2VCHU5YH6CU6L7GUF42T3VHUABJX \
  --source my-key \
  --network testnet \
  -- \
  initialize \
  --admin $(stellar keys address my-key)

# Mint 10,000 tokens to your address
stellar contract invoke \
  --id CAKBA4Q6UH6XTUMK5LNUH3IH3XSQ2VCHU5YH6CU6L7GUF42T3VHUABJX \
  --source my-key \
  --network testnet \
  -- \
  mint_tokens \
  --to $(stellar keys address my-key) \
  --amount 10000
```

## Step 4 — Install Frontend Dependencies
```bash
cd ../frontend
npm install
```

## Step 5 — Configure Environment Variables
```bash
cp .env.example .env.local
```
Open `.env.local` in a text editor. Paste the Contract ID you copied from Step 3 into the `NEXT_PUBLIC_CONTRACT_ID` variable. The other variables are already configured for Testnet.

## Step 6 — Run the Frontend
```bash
npm run dev
```
Open http://localhost:3000 in your browser to interact with the DAO.

## Step 7 — Using the App
1. **Connect Wallet**: Install Freighter at https://freighter.app and set it to Testnet mode (Settings → Network → Testnet). Click "Connect Freighter" in the app to link your wallet.
2. **Fund Wallet**: If your wallet is brand new, click "Get Testnet XLM" to automatically fund it via Friendbot.
3. **Get Voting Power**: To participate, you need Governance Tokens. If you followed Step 3, the `my-key` account has 10,000 tokens. Import the secret key for `my-key` into Freighter, or use the CLI to mint tokens to your Freighter's public address.
4. **Create a Proposal**: Enter a title, description, and duration (in days), then click "Submit Proposal". Approve the transaction in Freighter.
5. **Vote**: View active proposals and click "Vote Yes" or "Vote No". Your voting power is equal to your token balance.
6. **Finalize**: Once a proposal's deadline passes, the "Finalize Proposal" button appears. Anyone can click this to tally the final votes and mark the proposal as Passed or Rejected.

## Smart Contract Functions
- `initialize(admin: Address)`: (Write) Sets the admin and initializes counters. Must be called once.
- `mint_tokens(to: Address, amount: u128)`: (Write) Admin-only. Mints governance tokens to provide voting power.
- `create_proposal(proposer: Address, title: String, description: String, deadline: u64) -> u32`: (Write) Creates a new proposal. Proposer must hold >0 tokens. Returns the proposal ID.
- `vote(voter: Address, proposal_id: u32, vote_type: VoteType)`: (Write) Casts a Yes or No vote. Voting weight equals the voter's token balance.
- `finalize_proposal(proposal_id: u32) -> ProposalStatus`: (Write) Closes an expired proposal and tallies the final Passed/Rejected status.
- `get_proposal(proposal_id: u32) -> Proposal`: (Read) Fetches proposal details.
- `get_proposal_count() -> u32`: (Read) Returns the total number of proposals.
- `get_vote(proposal_id: u32, voter: Address) -> VoteType`: (Read) Checks how a specific address voted.
- `get_balance(account: Address) -> u128`: (Read) Returns the governance token balance for an address.
- `get_total_supply() -> u128`: (Read) Returns the total minted tokens.
- `get_admin() -> Address`: (Read) Returns the admin address.

## Common Errors & Fixes
- **"Transaction simulation failed"**: Your contract is either not deployed, not initialized, or the `NEXT_PUBLIC_CONTRACT_ID` in `.env.local` is incorrect/missing.
- **"Freighter not found"**: You must install the Freighter browser extension from https://freighter.app and refresh the page.
- **"Account not found"**: The account does not exist on Testnet. Click the "Get Testnet XLM" button in the UI to fund it via Friendbot.
- **"wasm32 target not found"**: When building the contract, if you see this error, run: `rustup target add wasm32-unknown-unknown`
- **"InsufficientBalance" error when proposing/voting**: Your account has 0 voting power. You must mint tokens to your address using the `mint_tokens` CLI command.

## Testnet Resources
- Stellar Testnet Explorer: https://stellar.expert/explorer/testnet
- Stellar Lab (manual transactions): https://lab.stellar.org
- Friendbot: https://friendbot.stellar.org/?addr=YOUR_PUBLIC_KEY
