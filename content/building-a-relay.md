# Building a Relay Server

A **relay server** sits at the center of a nanopayment network. It accepts payments from readers, forwards them to content creators, and serves the requested content — all without managing user accounts or storing sensitive financial data.

## What a Relay Does

In the Lepton architecture, the relay has three core responsibilities:

### 1. Payment Verification

When a client sends a nanopayment proof, the relay must verify it before serving content:

```
Client                        Relay
  │                            │
  ├── GET /article.md ────────▶│
  │                            ├── 402 Payment Required
  │◀───────────────────────────┤
  ├── POST /pay {proof} ──────▶│
  │                            ├── Verify STARK proof
  │                            ├── Record payment
  │                            ├── Serve content
  │◀── 200 OK + article ──────┤
```

Payment verification is stateless: the relay checks a cryptographic proof against a known verification key. No database lookup required for the critical path.

### 2. Content Serving

Once payment is verified, the relay serves the requested file. This is straightforward static file serving — no different from nginx or a simple Express static middleware. The only twist is the 402 → payment → 200 flow.

### 3. Settlement

Periodically, the relay aggregates received payments and settles with content creators. Settlement can happen:

- **On-chain** (L1 or L2 transaction)
- **Off-chain** (another channel update)
- **Batch** (hourly, or when aggregate value exceeds a threshold)

## Minimal Implementation

A basic relay can be built with just a few files:

```
relay/
├── server.js        # HTTP server with 402 flow
├── verify.js        # Payment proof verification
├── content/         # Static files (gated)
└── catalog.json     # Content metadata + prices
```

The server logic is a simple Express app:

```javascript
app.get('/:id', async (req, res) => {
  const entry = catalog[req.params.id];
  if (!entry) return res.sendStatus(404);

  const payment = req.headers['x-payment-proof'];
  if (!payment) {
    return res.status(402).json({
      price: entry.price,
      address: relayAddress,
    });
  }

  if (!verifyProof(payment, entry.price)) {
    return res.status(402).json({ error: 'invalid proof' });
  }

  const content = await fs.readFile(entry.path, 'utf8');
  res.send(content);
});
```

## Scaling Considerations

### Caching

Payment verification is expensive (ZK proof verification takes milliseconds). Cache verified proofs by their hash using a short TTL (30–60 seconds) to handle rapid reloads.

### Concurrency

The verification step is CPU-bound for ZK proofs. Use a worker thread pool (`worker_threads`) to avoid blocking the event loop:

```javascript
const { Worker } = require('worker_threads');
function verifyProof(proof, price) {
  return new Promise((resolve, reject) => {
    const worker = new Worker('./verify-worker.js');
    worker.postMessage({ proof, price });
    worker.on('message', resolve);
    worker.on('error', reject);
  });
}
```

### Dishonest Relays

Users must be able to verify that a relay served the correct content after payment. This is solved with **content commitment**: the catalog includes a hash of each file, and users verify the served content matches.

## The Lepton Relay

This project — the Lepton Relay — is a reference implementation of exactly these ideas. It demonstrates that a content-gating nanopayment relay can be built in under 500 lines of code, run on a $5 VPS, and serve thousands of micropayments per hour. The code is intentionally minimal to show the core pattern without unnecessary abstraction.

Start small. Scale later. The relay pattern is simple by design.
