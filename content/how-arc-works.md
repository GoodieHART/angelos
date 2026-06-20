# How Arc Works

Arc is a Layer-2 network purpose-built for **high-throughput, low-value payments**. It solves the problem that has blocked nanopayments for a decade: how to make thousands of sub-cent transactions economically viable without sacrificing decentralization or security.

## The State Channel Approach

At its heart, Arc uses **state channels** — a technique where two parties lock funds on-chain, then exchange signed state updates off-chain, settling only the final balance back on the base layer.

### Opening a Channel

1. Alice and Bob each deposit funds into a smart contract on L1
2. They agree on channel rules (timeout, dispute period, fee split)
3. The contract mints a channel ID and records the initial balances

Once open, Alice and Bob can exchange signed balance updates off-chain indefinitely — each one effectively a nanopayment.

### Making Payments

When Alice wants to pay Bob $0.001 for an article:

1. Alice constructs a new state: `(Alice: $0.999, Bob: $0.001)`
2. She signs it and sends it to Bob
3. Bob verifies Alice's signature and checks the state is valid
4. Bob accepts the payment — no on-chain transaction needed

If Bob wants to pay Alice $0.0005 for another resource, he constructs a state update in the reverse direction. Thousands of these updates can happen per second within a single channel.

## The Aggregation Trick

Arc's breakthrough is **multi-party aggregation**. Instead of N parties opening N×(N-1)/2 channels, Arc uses a hub-and-spoke model:

- A **relay operator** opens channels with many users
- Users never need direct channels with each other
- The relay aggregates incoming payments and batches settlement

This reduces on-chain footprint from O(N²) to O(N). A single Arc relay can serve 100,000 users with only 100,000 on-chain channel openings.

## Settlement and Disputes

When a channel closes:

1. Either party submits the latest signed state to the L1 contract
2. The contract verifies signatures and releases funds
3. The other party has a **challenge period** (e.g., 24 hours) to submit a more recent state if the closer submitted a stale one
4. After the window closes, funds are distributed

This "optimistic" model means the L1 only validates states when there's a dispute — which is rare in practice.

## ZK Integration

Recent Arc upgrades integrate **zero-knowledge proofs** to compress channel state:

- A ZK-SNARK proves "I have a valid chain of 10,000 payments" in ~200 bytes
- Verification takes milliseconds and costs < $0.0001 in gas
- This enables **trustless relays** — users don't need to trust the relay operator because the ZK proof guarantees correct balance computation

## Key Metrics

- **Throughput**: 10,000+ payments/second per relay
- **Latency**: ~500ms for a payment to be considered final (off-chain)
- **Cost**: $0.00001–$0.001 per payment, dominated by relay operating cost, not blockchain fees
- **Settlement**: Batch settlement to L1 every hour or when aggregate value exceeds a threshold

Arc makes nanopayments practical at web scale. It's the infrastructure layer that turns "HTTP 402 Payment Required" from a status code into a viable business model.
