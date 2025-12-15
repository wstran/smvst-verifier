# SMVST Verifier

**Sparse Merkle Vector-Sum Tree Verifier** - A zero-knowledge circuit that verifies both **data inclusion** and **conditional sum integrity** in a single proof.

## Overview

```
┌─────────────────────────────────────────────────────────────────┐
│                        SMVST Architecture                        │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│   Raw Data                    Off-Chain                 On-Chain │
│   ┌──────────┐               ┌──────────┐             ┌────────┐│
│   │ key: s1  │               │          │             │        ││
│   │ type: A  │──────────────▶│  Build   │────────────▶│  Root  ││
│   │ amt: 100 │               │  SMVST   │             │  Hash  ││
│   └──────────┘               │          │             │        ││
│   ┌──────────┐               │          │             │ Root   ││
│   │ key: s2  │──────────────▶│ Generate │────────────▶│ Sum[2] ││
│   │ type: B  │               │  Proof   │             │        ││
│   │ amt: 100 │               └──────────┘             └────────┘│
│   └──────────┘                    │                       │     │
│                                   │                       │     │
│                                   ▼                       ▼     │
│                           ┌──────────────────────────────────┐  │
│                           │       ZK Verification            │  │
│                           │  • User exists in tree           │  │
│                           │  • Amount routes to correct slot │  │
│                           │  • Sum binding prevents fakes    │  │
│                           └──────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────────┘
```

## Key Features

### 1. Type-Based Sum Routing
```
Type A/C → Positive Slot (rootSum[0])
Type B   → Negative Slot (rootSum[1])
```

### 2. Cryptographic Binding
Each node hash includes the sum vector, preventing fake sum attacks:
```
NodeHash = Poseidon(LeftHash, RightHash, Sum[0], Sum[1])
```

### 3. Tree Structure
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

## Usage

### 1. Install Dependencies
```bash
npm install
```

### 2. Prepare Proof Input
```bash
# Generate proof input for a specific record
npx tsx scripts/prepare-proof.ts data/raw.json s2

# Output: benchmark/input.json
```

### 3. Run Benchmark
```bash
npx tsx scripts/benchmark-smvst.ts
```

## Circuit Inputs

| Signal | Visibility | Description |
|--------|-----------|-------------|
| `rootHash` | Public | Tree root hash |
| `rootSum[2]` | Public | [positive, negative] totals |
| `key` | Private | Record index |
| `amount` | Private | Value |
| `type` | Private | 0=A, 1=B, 2=C |
| `siblings[254]` | Private | Sibling hashes |
| `siblingSums[254][2]` | Private | Sibling sum vectors |

## Benchmark Results

| Metric | Value |
|--------|-------|
| **Constraints** | 76,211 |
| **Proof Time (Rapidsnark)** | ~1.14s |
| **Tree Depth** | 254 |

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
    └── BENCHMARK_REPORT_SMVST.md
```

## License

MIT
