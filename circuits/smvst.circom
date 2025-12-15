pragma circom 2.1.5;

include "circomlib/circuits/poseidon.circom";
include "circomlib/circuits/bitify.circom";
include "circomlib/circuits/comparators.circom";
include "circomlib/circuits/switcher.circom";

/**
 * Sparse Merkle Vector-Sum Tree Verifier (SMVST)
 *
 * Verifies:
 * 1. Inclusion: (key, amount, type) exists in the tree
 * 2. Sum Integrity: amount contributes to correct slot in rootSum vector
 *
 * Type Routing:
 * - Type 0 (A) or 2 (C): amount → Positive slot (index 0)
 * - Type 1 (B): amount → Negative slot (index 1)
 *
 * Cryptographic Binding:
 * NodeHash = Poseidon(LeftHash, RightHash, NodeSum[0], NodeSum[1])
 * This prevents fake sum attacks.
 */
template SparseMerkleVectorSumVerifier(nLevels) {
    // ==================== INPUTS ====================
    // Public
    signal input rootHash;
    signal input rootSum[2]; // [positive_total, negative_total]

    // Private
    signal input key;
    signal input amount;
    signal input type; // 0=A, 1=B, 2=C
    signal input siblings[nLevels];
    signal input siblingSums[nLevels][2];

    // ==================== TYPE ROUTING ====================
    // Compute isTypeB = (type == 1)
    component isB = IsEqual();
    isB.in[0] <== type;
    isB.in[1] <== 1;

    // leafVector: Route amount to correct slot based on type
    // isTypeB = 1 → [0, amount] (Negative)
    // isTypeB = 0 → [amount, 0] (Positive: Type A or C)
    signal leafVector[2];
    leafVector[0] <== amount * (1 - isB.out); // Positive if NOT B
    leafVector[1] <== amount * isB.out;       // Negative if B

    // ==================== LEAF HASH ====================
    // Binding: Include all leaf data
    component leafHasher = Poseidon(3);
    leafHasher.inputs[0] <== key;
    leafHasher.inputs[1] <== amount;
    leafHasher.inputs[2] <== type;

    // ==================== PATH COMPUTATION ====================
    // Extract key bits for path direction
    component keyBits = Num2Bits(254);
    keyBits.in <== key;

    // State arrays
    signal hashes[nLevels + 1];
    signal sums[nLevels + 1][2];

    hashes[0] <== leafHasher.out;
    sums[0][0] <== leafVector[0];
    sums[0][1] <== leafVector[1];

    // Components
    component switchers[nLevels];
    component nodeHashers[nLevels];
    signal nodeSums[nLevels][2];

    for (var i = 0; i < nLevels; i++) {
        // Path Selector: keyBit determines if current node is Left or Right
        switchers[i] = Switcher();
        switchers[i].sel <== keyBits.out[i];
        switchers[i].L <== hashes[i];
        switchers[i].R <== siblings[i];

        // Vector Sum Accumulation
        // If keyBit = 0: current is Left, sibling is Right
        // If keyBit = 1: current is Right, sibling is Left
        // But for sum, order doesn't matter (commutative)
        nodeSums[i][0] <== sums[i][0] + siblingSums[i][0];
        nodeSums[i][1] <== sums[i][1] + siblingSums[i][1];

        // CRYPTOGRAPHIC BINDING: Hash includes sum vector
        // NodeHash = Poseidon(LeftHash, RightHash, Sum[0], Sum[1])
        nodeHashers[i] = Poseidon(4);
        nodeHashers[i].inputs[0] <== switchers[i].outL;
        nodeHashers[i].inputs[1] <== switchers[i].outR;
        nodeHashers[i].inputs[2] <== nodeSums[i][0];
        nodeHashers[i].inputs[3] <== nodeSums[i][1];

        hashes[i + 1] <== nodeHashers[i].out;
        sums[i + 1][0] <== nodeSums[i][0];
        sums[i + 1][1] <== nodeSums[i][1];
    }

    // ==================== VERIFICATION ====================
    rootHash === hashes[nLevels];
    rootSum[0] === sums[nLevels][0];
    rootSum[1] === sums[nLevels][1];
}

component main {public [rootHash, rootSum]} = SparseMerkleVectorSumVerifier(254);
