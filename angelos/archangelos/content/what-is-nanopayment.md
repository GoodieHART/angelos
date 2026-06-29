# What is a Nanopayment?

Every time you visit a website, your browser transfers data across the internet. Today, that transfer is paid for by ads, subscriptions, or platform subsidies. But what if you could pay **fractions of a cent** for exactly the content you consume? That's the promise of nanopayments.

## The Core Idea

A **nanopayment** is an extremely small financial transaction — typically less than $0.01 (one cent) and often as low as $0.001 (one-tenth of a cent) or even smaller. The term "nano" refers to the denomination, not a time scale: these are micro-fractions of fiat or cryptocurrency value.

Traditional payment systems (credit cards, ACH, even most crypto) cannot economically process sub-cent transactions because the fixed fee — whether the $0.30 + 2.9% of Stripe or the gas fee of Ethereum mainnet — exceeds the payment itself.

## How x402 Works

The **x402** protocol (named after HTTP 402 "Payment Required") is an emerging standard for HTTP-level nanopayments. The flow is elegant:

1. A client requests a resource (e.g., `GET /article`)
2. The server responds with `402 Payment Required` and a payment challenge
3. The client constructs a STARK-proof showing they have sufficient balance
4. The server verifies the proof and serves the content

This keeps the protocol stateless on the server side. No sessions, no login — just cryptographic proof of payment.

## Circle's Role

**Circle**, the company behind USDC, has been a key driver of nanopayment infrastructure. Their smart-contract platform enables:

- **Programmable wallets** that can authorize sub-cent payments
- **Gasless transactions** using meta-transactions (relayers pay gas, users pay in USDC)
- **Cross-chain settlement** so a nanopayment on Arbitrum can settle to a bank account

## The Arc Network

**Arc** is a Layer-2 scaling solution designed specifically for nanopayments. It aggregates thousands of micropayment channel updates into a single on-chain settlement. Arc achieves throughput of 10,000+ transactions per second with finality under one second — making it practical for pay-per-article browsing at web scale.

## Why It Matters Now

Nanopayments became viable in 2024-2025 due to three converging trends:

1. **ZK-proofs** (zero-knowledge proofs) became cheap enough to verify in browser WASM
2. **L2 scaling** brought transaction costs below $0.0001 on networks like Arbitrum and Base
3. **Stablecoin adoption** gave users a non-volatile unit of account for tiny payments

The result: a web where you can read a single article, stream 30 seconds of a podcast, or download a high-res photo, all for less than a penny — without subscriptions, ads, or data harvesting.
