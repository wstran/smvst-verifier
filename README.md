# SMVST Verifier

**Sparse Merkle Vector-Sum Tree Verifier** - A zero-knowledge circuit primitive for verifying **data inclusion** and **conditional sum integrity** in Sparse Merkle Trees.

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

## Overview

SMVST enables verification of:
1. **Inclusion**: A record `(key, amount, type)` exists in the tree
2. **Sum Integrity**: The `amount` is routed to the correct vector slot based on `type`
3. **Cryptographic Binding**: Node hashes include sum vectors, preventing tampering

```
┌─────────────────────────────────────────────────────────────────┐
│                        Type Routing Logic                        │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│   Input: { key, amount, type }                                  │
│                                                                  │
│   Type A or C  ──────────▶  Positive Slot (rootSum[0])          │
│   Type B       ──────────▶  Negative Slot (rootSum[1])          │
│                                                                  │
│   Cryptographic Binding:                                         │
│   NodeHash = Poseidon(LeftHash, RightHash, Sum[0], Sum[1])      │
│                                                                  │
└─────────────────────────────────────────────────────────────────┘
```

## 🔐 Security Model

### What This Circuit Guarantees

✅ **Cryptographic Integrity**: Node hashes are bound to sum vectors via Poseidon
✅ **Type Routing Logic**: Each leaf's vector is computed correctly from its type
✅ **Path Verification**: Merkle path from leaf to root is cryptographically valid

### Trust Assumptions

⚠️ **Client MUST trust the Root publisher** to have:
- Applied correct Type logic to ALL leaves (including hidden siblings)
- Built the tree honestly without poisoning sibling branches

This circuit does **NOT** provide trustless verification of sibling correctness in a single-proof model.

### Suitable Use Cases

✅ **Internal Systems**: Trusted aggregator (e.g., company payroll, audited server)
✅ **Multi-Party Consensus**: Root published by 2/3+ independent validators
✅ **Optimistic Systems**: Combined with fraud proof mechanisms + economic security
✅ **Educational PoC**: Demonstrating vector-sum tree concepts

❌ **NOT Suitable For**:
- Pure client-side trustless verification without additional architecture
- Systems where Root publisher is adversarial and unconstrained

### Path to Trustless Verification

For **fully trustless** verification at scale, consider:

| Approach | Description | Security | Trade-off |
|----------|-------------|----------|-----------|
| **Recursive SNARKs** | Halo2/Nova/Plonky2 | Trustless | Complex (Rust) |
| **Fraud Proofs** | Optimistic + challenge | Economic | Delayed finality |
| **Multi-Party** | N-of-M consensus | 1 honest party | Coordination |

See [Future Work](#future-work) for migration paths.

---

## Tree Structure

```
                    ┌─────────────────────┐
                    │   Root              │
                    │   Hash: H4          │
                    │   Sum: [112, 100]   │
                    └─────────────────────┘
                              │
              ┌───────────────┴───────────────┐
              ▼                               ▼
    ┌─────────────────┐             ┌─────────────────┐
    │   Node L        │             │   Node R        │
    │   Hash: H2      │             │   Hash: H3      │
    │   Sum: [100,100]│             │   Sum: [12, 0]  │
    └─────────────────┘             └─────────────────┘
              │                               │
      ┌───────┴───────┐               ┌───────┴───────┐
      ▼               ▼               ▼               ▼
  ┌───────┐       ┌───────┐       ┌───────┐       ┌───────┐
  │ s1    │       │ s2    │       │ s3    │       │ s4    │
  │ A:100 │       │ B:100 │       │ A:2   │       │ C:10  │
  │[100,0]│       │[0,100]│       │[2,0]  │       │[10,0] │
  └───────┘       └───────┘       └───────┘       └───────┘
```

---

## Usage

### Install
```bash
npm install
```

### 1. Prepare Proof Input
```bash
# Generate proof input for a specific record
npx tsx scripts/prepare-proof.ts data/raw.json s2

# Output: benchmark/input.json
```

### 2. Run Benchmark
```bash
npm run benchmark
```

---

## Circuit Specification

### Inputs

| Signal | Visibility | Description |
|--------|-----------|-------------|
| `rootHash` | Public | Tree root hash (from trusted source) |
| `rootSum[2]` | Public | [positive, negative] totals |
| `key` | Private | Record index |
| `amount` | Private | Value |
| `type` | Private | 0=A, 1=B, 2=C |
| `siblings[254]` | Private | Sibling hashes |
| `siblingSums[254][2]` | Private | Sibling sum vectors |

### Type Routing Constraints

```
isTypeB = (type == 1)
leafVector[0] = amount * (1 - isTypeB)  // Positive if NOT B
leafVector[1] = amount * isTypeB        // Negative if B
```

### Cryptographic Binding

```
NodeHash = Poseidon(LeftHash, RightHash, Sum[0], Sum[1])
```
> This prevents tampering with sum values - any change to sums invalidates the hash.

---

## Benchmark Results

| Metric | Value |
|--------|-------|
| **Constraints** | 76,211 |
| **Compilation** | ~4.77s |
| **Proof Time (Rapidsnark)** | **1.14s** |
| **Tree Depth** | 254 |
| **Vector Size** | 2 slots |

---

## Project Structure

```
├── circuits/
│   └── smvst.circom          # Main circuit
├── scripts/
│   ├── prepare-proof.ts      # Data → Proof input
│   └── benchmark-smvst.ts    # Benchmark suite
├── data/
│   └── raw.json              # Sample data
└── benchmark/
    ├── input.json            # Generated proof input
    └── BENCHMARK_REPORT_SMVST.md
```

---

## Example Data Format

```json
[
  { "key": "s1", "type": "A", "amount": "100" },
  { "key": "s2", "type": "B", "amount": "100" },
  { "key": "s3", "type": "A", "amount": "2" },
  { "key": "s4", "type": "C", "amount": "10" }
]
```

**Result:**
- `rootSum[0]` (Positive): 100 + 2 + 10 = **112**
- `rootSum[1]` (Negative): **100**

---

## Future Work

### Option A: Recursive SNARK Migration
- Migrate to **Halo2/Nova/Plonky2**
- Trustless verification without Root publisher
- Trade-off: Rust implementation, increased complexity

### Option B: Fraud Proof System
- Add `FraudProof.circom` circuit
- Optimistic verification with 7-day challenge period
- Trade-off: Delayed finality, requires watchers

### Option C: Multi-Party Root
- Require N-of-M validators to agree on Root
- Byzantine fault tolerance
- Trade-off: Coordination overhead

---

## Contributing

This is a research prototype. Contributions welcome for:
- Fraud proof circuit implementation
- Benchmark optimizations
- Documentation improvements

---

## License

MIT

---

## Citation

If you use this work, please cite:

```
SMVST Verifier - Sparse Merkle Vector-Sum Tree
https://github.com/[your-username]/smvst-verifier
```

---

## Disclaimer

This is experimental software for research purposes. Use in production at your own risk. Always conduct security audits before deployment.
