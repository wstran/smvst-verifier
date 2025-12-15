
import { execSync } from 'child_process';
import { writeFileSync, existsSync, mkdirSync, rmSync, readFileSync } from 'fs';
import { resolve } from 'path';
import { performance } from 'perf_hooks';
import https from 'https';
import fs from 'fs';

const PROJECT_ROOT = resolve(__dirname, '..');
const BENCHMARK_DIR = resolve(PROJECT_ROOT, 'benchmark');
const TEMP_DIR = resolve(BENCHMARK_DIR, 'temp_smvst_bench');
const REPORT_FILE = resolve(BENCHMARK_DIR, 'BENCHMARK_REPORT_SMVST.md');
const PTAU_PATH = resolve(PROJECT_ROOT, 'circuits', 'powersOfTau28_hez_final_21.ptau');
const RAPIDSNARK_PATH = resolve(PROJECT_ROOT, '../rapidsnark/build/src/prover');
const LEVELS = 254;

function run(cmd: string, cwd: string = PROJECT_ROOT) {
    try { execSync(cmd, { cwd, stdio: 'pipe' }); }
    catch (e: any) { throw new Error(`CMD Failed: ${cmd}\n${e.stderr?.toString()}`); }
}

async function getPtau() {
    if (existsSync(PTAU_PATH)) return;
    console.log("    > Downloading PTau...");
    const file = fs.createWriteStream(PTAU_PATH);
    await new Promise((res, rej) => https.get("https://storage.googleapis.com/zkevm/ptau/powersOfTau28_hez_final_21.ptau", r => r.pipe(file).on('finish', () => { file.close(); res(null); })).on('error', rej));
}

function getConstraints(circuitPath: string): number {
    try {
        const output = execSync(`snarkjs r1cs info ${circuitPath}`, { encoding: 'utf8' });
        const match = output.match(/# of Constraints: (\d+)/);
        return match ? parseInt(match[1]) : 0;
    } catch { return 0; }
}

async function main() {
    console.log(`\n🔹 SMVST Benchmark (Depth ${LEVELS})...`);

    if (existsSync(TEMP_DIR)) rmSync(TEMP_DIR, { recursive: true });
    mkdirSync(TEMP_DIR, { recursive: true });

    // 1. Compile
    console.log("    > Compiling...");
    const circuitContent = `pragma circom 2.1.5;\ninclude "${resolve(PROJECT_ROOT, 'circuits', 'smvst.circom')}";\n`;
    writeFileSync(resolve(TEMP_DIR, 'circuit.circom'), circuitContent);

    const startCompile = performance.now();
    run(`circom circuit.circom --r1cs --wasm --sym --O2 -l ${resolve(PROJECT_ROOT, 'node_modules')} --output .`, TEMP_DIR);
    const compileTime = (performance.now() - startCompile) / 1000;
    const constraints = getConstraints(resolve(TEMP_DIR, 'circuit.r1cs'));
    console.log(`    ✅ Compile: ${compileTime.toFixed(2)}s | Constraints: ${constraints.toLocaleString()}`);

    // 2. Generate Test Data
    console.log("    > Generating Test Data...");
    const { buildPoseidon } = require('circomlibjs');
    const poseidon = await buildPoseidon();
    const F = poseidon.F;

    // Test Case: Single leaf with Type B (Negative)
    const key = 42n;
    const amount = 5000n;
    const type = 1n; // Type B → Negative slot

    // Compute leaf vector based on type
    const isTypeB = type === 1n;
    const leafVector = isTypeB ? [0n, amount] : [amount, 0n];

    // Leaf hash = Poseidon(key, amount, type)
    const leafHash = F.toObject(poseidon([key, amount, type]));

    // All siblings are 0 (single leaf tree)
    const siblings: bigint[] = new Array(LEVELS).fill(0n);
    const siblingSums: bigint[][] = new Array(LEVELS).fill(null).map(() => [0n, 0n]);

    // Compute root by simulating circuit
    let currentHash = leafHash;
    let currentSum = [...leafVector];

    for (let i = 0; i < LEVELS; i++) {
        const pathBit = (key >> BigInt(i)) & 1n;

        const left = pathBit === 0n ? currentHash : siblings[i];
        const right = pathBit === 0n ? siblings[i] : currentHash;
        const nodeSum = [currentSum[0] + siblingSums[i][0], currentSum[1] + siblingSums[i][1]];

        // NodeHash = Poseidon(leftHash, rightHash, sum[0], sum[1])
        currentHash = F.toObject(poseidon([left, right, nodeSum[0], nodeSum[1]]));
        currentSum = nodeSum;
    }

    const computedRootHash = currentHash;
    const computedRootSum = currentSum;

    console.log(`    > Root Hash: ${computedRootHash}`);
    console.log(`    > Root Sum: [${computedRootSum[0]}, ${computedRootSum[1]}]`);

    // 3. Generate Witness
    console.log("    > Generating Witness...");
    const inputs = {
        rootHash: computedRootHash.toString(),
        rootSum: computedRootSum.map((s: bigint) => s.toString()),
        key: key.toString(),
        amount: amount.toString(),
        type: type.toString(),
        siblings: siblings.map(s => s.toString()),
        siblingSums: siblingSums.map(row => row.map(s => s.toString()))
    };
    writeFileSync(resolve(TEMP_DIR, 'input.json'), JSON.stringify(inputs));

    const startWitness = performance.now();
    run(`node circuit_js/generate_witness.js circuit_js/circuit.wasm input.json witness.wtns`, TEMP_DIR);
    const witnessTime = (performance.now() - startWitness) / 1000;
    console.log(`    ✅ Witness: ${witnessTime.toFixed(2)}s`);

    // 4. Setup & Proof
    await getPtau();
    console.log("    > Setup (Groth16)...");
    const startSetup = performance.now();
    run(`snarkjs groth16 setup circuit.r1cs ${PTAU_PATH} circuit_final.zkey`, TEMP_DIR);
    const setupTime = (performance.now() - startSetup) / 1000;
    console.log(`    ✅ Setup: ${setupTime.toFixed(2)}s`);

    console.log("    > Proof (SnarkJS)...");
    const startSnark = performance.now();
    run(`snarkjs groth16 prove circuit_final.zkey witness.wtns proof.json public.json`, TEMP_DIR);
    const snarkTime = (performance.now() - startSnark) / 1000;
    console.log(`    ✅ SnarkJS: ${snarkTime.toFixed(2)}s`);

    let rapidTime = 0;
    if (existsSync(RAPIDSNARK_PATH)) {
        console.log("    > Proof (Rapidsnark)...");
        const startRapid = performance.now();
        run(`${RAPIDSNARK_PATH} circuit_final.zkey witness.wtns proof_rapid.json public_rapid.json`, TEMP_DIR);
        rapidTime = (performance.now() - startRapid) / 1000;
        console.log(`    ✅ Rapidsnark: ${rapidTime.toFixed(2)}s`);
    }

    // 5. Generate Report
    const report = `# 📊 SMVST Benchmark Report

> **Generated:** ${new Date().toISOString().split('T')[0]}
> **Circuit:** SparseMerkleVectorSumVerifier (Depth ${LEVELS})

## Summary

This circuit verifies **Inclusion + Conditional Vector-Sum Integrity** in a single proof.

### Features
- **Type Routing**: Type A/C → Positive slot, Type B → Negative slot
- **Cryptographic Binding**: NodeHash includes Sum vector (prevents fake sums)
- **Vector Size**: 2 slots [positive, negative]

### Metrics

| Metric | Value |
| :--- | :--- |
| **Constraints** | **${constraints.toLocaleString()}** |
| **Compilation** | ${compileTime.toFixed(2)}s |
| **Witness Gen** | ${witnessTime.toFixed(2)}s |
| **Setup** | ${setupTime.toFixed(2)}s |
| **Proof (SnarkJS)** | ${snarkTime.toFixed(2)}s |
| **Proof (Rapidsnark)** | ${rapidTime.toFixed(2)}s |

### Test Case
- **Key**: ${key}
- **Amount**: ${amount}
- **Type**: B (Negative)
- **Root Sum**: [${computedRootSum[0]}, ${computedRootSum[1]}]
`;

    writeFileSync(REPORT_FILE, report);
    console.log(`\n    ✅ Report: ${REPORT_FILE}`);
}

main().catch(e => { console.error(e); process.exit(1); });
