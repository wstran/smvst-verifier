
import { writeFileSync, readFileSync, existsSync } from 'fs';
import { resolve } from 'path';

const PROJECT_ROOT = resolve(__dirname, '..');
const LEVELS = 254;

interface RawRecord {
    key: string;
    type: 'A' | 'B' | 'C';
    amount: string;
}

interface ProofInput {
    rootHash: string;
    rootSum: string[];
    key: string;
    amount: string;
    type: string;
    siblings: string[];
    siblingSums: string[][];
}

// Type mapping: A=0, B=1, C=2
function typeToNum(t: 'A' | 'B' | 'C'): bigint {
    return t === 'A' ? 0n : t === 'B' ? 1n : 2n;
}

// Convert string key to bigint (hash the string)
function keyToBigInt(k: string): bigint {
    // Simple approach: use the string bytes as number
    let result = 0n;
    for (let i = 0; i < k.length; i++) {
        result = result * 256n + BigInt(k.charCodeAt(i));
    }
    return result;
}

async function buildTree(records: RawRecord[], poseidon: any, F: any) {
    // Build a tree from all records
    // For simplicity, we'll build a simple indexed tree where:
    // - Each record gets an index from 0 to N-1
    // - The "key" used in circuit is the index (not the string key)
    // - We map string keys to indices for lookup

    const keyMap = new Map<string, number>();
    const leaves: { key: bigint; amount: bigint; type: bigint; leafHash: bigint; leafVector: [bigint, bigint] }[] = [];

    for (let i = 0; i < records.length; i++) {
        const r = records[i];
        const key = BigInt(i); // Use index as key for simplicity
        const amount = BigInt(r.amount);
        const type = typeToNum(r.type);

        keyMap.set(r.key, i);

        // Leaf hash = Poseidon(key, amount, type)
        const leafHash = F.toObject(poseidon([key, amount, type]));

        // Type routing
        const isTypeB = r.type === 'B';
        const leafVector: [bigint, bigint] = isTypeB ? [0n, amount] : [amount, 0n];

        leaves.push({ key, amount, type, leafHash, leafVector });
    }

    // Pad to power of 2
    const depth = Math.max(1, Math.ceil(Math.log2(leaves.length)));
    const size = 1 << depth;

    while (leaves.length < size) {
        leaves.push({ key: 0n, amount: 0n, type: 0n, leafHash: 0n, leafVector: [0n, 0n] });
    }

    // Build tree bottom-up
    type Node = { hash: bigint; sum: [bigint, bigint] };
    let currentLevel: Node[] = leaves.map(l => ({ hash: l.leafHash, sum: l.leafVector }));
    const levels: Node[][] = [currentLevel];

    while (currentLevel.length > 1) {
        const nextLevel: Node[] = [];
        for (let i = 0; i < currentLevel.length; i += 2) {
            const left = currentLevel[i];
            const right = currentLevel[i + 1] || { hash: 0n, sum: [0n, 0n] };
            const nodeSum: [bigint, bigint] = [left.sum[0] + right.sum[0], left.sum[1] + right.sum[1]];
            const nodeHash = F.toObject(poseidon([left.hash, right.hash, nodeSum[0], nodeSum[1]]));
            nextLevel.push({ hash: nodeHash, sum: nodeSum });
        }
        levels.push(nextLevel);
        currentLevel = nextLevel;
    }

    // Now extend to full LEVELS (254)
    let root = currentLevel[0];
    for (let i = levels.length - 1; i < LEVELS; i++) {
        const nodeSum = root.sum;
        const nodeHash = F.toObject(poseidon([root.hash, 0n, nodeSum[0], nodeSum[1]]));
        root = { hash: nodeHash, sum: nodeSum };
    }

    // Generate proof for a given index
    const getProof = (index: number) => {
        const siblings: bigint[] = [];
        const siblingSums: [bigint, bigint][] = [];
        let idx = index;

        // First, handle the built tree levels
        for (let level = 0; level < levels.length - 1; level++) {
            const siblingIdx = idx % 2 === 0 ? idx + 1 : idx - 1;
            const sibling = levels[level][siblingIdx] || { hash: 0n, sum: [0n, 0n] };
            siblings.push(sibling.hash);
            siblingSums.push(sibling.sum);
            idx = Math.floor(idx / 2);
        }

        // Pad remaining levels with zeros
        while (siblings.length < LEVELS) {
            siblings.push(0n);
            siblingSums.push([0n, 0n]);
        }

        return { siblings, siblingSums };
    };

    return { root, leaves, keyMap, getProof };
}

async function main() {
    // Load raw data
    const dataPath = process.argv[2] || resolve(PROJECT_ROOT, 'data', 'raw.json');
    const targetKey = process.argv[3]; // Optional: specific key to prove

    if (!existsSync(dataPath)) {
        console.error(`❌ Data file not found: ${dataPath}`);
        console.log(`\nUsage: npx tsx scripts/prepare-proof.ts <data.json> [target_key]`);
        console.log(`\nExample data.json format:`);
        console.log(`[
  { "key": "s1", "type": "A", "amount": "100" },
  { "key": "s2", "type": "B", "amount": "1" }
]`);
        process.exit(1);
    }

    const rawData: RawRecord[] = JSON.parse(readFileSync(dataPath, 'utf-8'));
    console.log(`📂 Loaded ${rawData.length} records from ${dataPath}`);

    // Build tree
    const { buildPoseidon } = require('circomlibjs');
    const poseidon = await buildPoseidon();
    const F = poseidon.F;

    const { root, leaves, keyMap, getProof } = await buildTree(rawData, poseidon, F);

    console.log(`\n🌳 Tree Built:`);
    console.log(`   Root Hash: ${root.hash}`);
    console.log(`   Root Sum:  [${root.sum[0]}, ${root.sum[1]}]`);
    console.log(`   (Positive: ${root.sum[0]}, Negative: ${root.sum[1]})`);

    // Generate proof for target key (or first key if not specified)
    const keyToProve = targetKey || rawData[0].key;
    const index = keyMap.get(keyToProve);

    if (index === undefined) {
        console.error(`❌ Key "${keyToProve}" not found in data`);
        process.exit(1);
    }

    const leaf = leaves[index];
    const { siblings, siblingSums } = getProof(index);

    const input: ProofInput = {
        rootHash: root.hash.toString(),
        rootSum: root.sum.map(s => s.toString()),
        key: leaf.key.toString(),
        amount: leaf.amount.toString(),
        type: leaf.type.toString(),
        siblings: siblings.map(s => s.toString()),
        siblingSums: siblingSums.map(row => row.map(s => s.toString()))
    };

    // Save input
    const outputPath = resolve(PROJECT_ROOT, 'benchmark', 'input.json');
    writeFileSync(outputPath, JSON.stringify(input, null, 2));
    console.log(`\n✅ Proof input saved to: ${outputPath}`);

    // Print summary
    const record = rawData[index];
    console.log(`\n📋 Proving Record:`);
    console.log(`   Original Key: "${record.key}" → Circuit Key: ${leaf.key}`);
    console.log(`   Type: ${record.type} → ${leaf.type}`);
    console.log(`   Amount: ${leaf.amount}`);
    console.log(`   Slot: ${record.type === 'B' ? 'Negative' : 'Positive'}`);
}

main().catch(e => { console.error(e); process.exit(1); });
