# 📊 SMVST Benchmark Report

> **Generated:** 2025-12-14
> **Circuit:** SparseMerkleVectorSumVerifier (Depth 254)

## Summary

This circuit verifies **Inclusion + Conditional Vector-Sum Integrity** in a single proof.

### Features
- **Type Routing**: Type A/C → Positive slot, Type B → Negative slot
- **Cryptographic Binding**: NodeHash includes Sum vector (prevents fake sums)
- **Vector Size**: 2 slots [positive, negative]

### Metrics

| Metric | Value |
| :--- | :--- |
| **Constraints** | **76,211** |
| **Compilation** | 4.77s |
| **Witness Gen** | 0.20s |
| **Setup** | 113.91s |
| **Proof (SnarkJS)** | 4.51s |
| **Proof (Rapidsnark)** | 1.14s |

### Test Case
- **Key**: 42
- **Amount**: 5000
- **Type**: B (Negative)
- **Root Sum**: [0, 5000]
