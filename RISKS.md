# Risks - Lepton Relay MVP

## Task 0: x402 SDK Validation on Termux (ARM64)

**Status**: ⚠️ BLOCKED — No physical Android device with Termux available

**Impact**: Medium. The x402 SDK (`@circle-fin/x402-batching`) is a pure Node.js package and will be developed and tested on Linux (x86_64). If it has native ARM64 bindings, the code will need adaptation when deploying to Termux.

**Mitigation**:
- Development proceeds on Linux (x86_64) where the SDK should load normally
- The CLI and server are platform-agnostic Node.js — same code runs on any OS
- `termux-wake-lock` calls are guarded with try/catch and gracefully skipped on non-Termux
- Fallback path: if SDK fails on Termux ARM64, deploy relay to a VPS instead
- Task 0 validation must be performed on a real Termux device before production deployment

**Decision**: Proceeding with all implementation tasks on Linux. Task 0 deferred until Termux device is available.
