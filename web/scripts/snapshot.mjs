// Writes src/snapshot.json: every vault event from the deploy block to now.
// The app starts its event scan from this snapshot, so a first visit reads only
// the blocks mined since the last build instead of the whole chain history.
// Usage: node scripts/snapshot.mjs   (reads VITE_* from .env.local)
import { readFileSync, writeFileSync } from 'node:fs';
import { createPublicClient, http, parseAbiItem } from 'viem';
import { baseSepolia } from 'viem/chains';

const env = Object.fromEntries(
  readFileSync(new URL('../.env.local', import.meta.url), 'utf8')
    .split(/\r?\n/)
    .filter((l) => /^VITE_(VAULT_ADDRESS|DEPLOY_BLOCK|RPC_URL)=/.test(l))
    .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]),
);
const vault = env.VITE_VAULT_ADDRESS;
const deployBlock = BigInt(env.VITE_DEPLOY_BLOCK);
const client = createPublicClient({ chain: baseSepolia, transport: http(env.VITE_RPC_URL || undefined, { retryCount: 6 }) });

const events = [
  parseAbiItem('event RentalOpened(uint256 indexed id, address indexed renter, address indexed owner, uint256 deposit, uint64 returnBy, uint64 deadline)'),
  parseAbiItem('event ClaimOpened(uint256 indexed id, uint256 amount, uint64 deadline)'),
  parseAbiItem('event ClaimDisputed(uint256 indexed id, uint64 deadline)'),
  parseAbiItem('event RentalClosed(uint256 indexed id, uint256 toOwner, uint256 toRenter)'),
];

const CHUNK = 50_000n;
const latest = (await client.getBlockNumber()) - 10n; // stay clear of reorgs at the tip
const byId = new Map();
for (let from = deployBlock; from <= latest; from += CHUNK) {
  const to = from + CHUNK - 1n < latest ? from + CHUNK - 1n : latest;
  const logs = await client.getLogs({ address: vault, events, fromBlock: from, toBlock: to });
  for (const log of logs) {
    const { id, toOwner, toRenter } = log.args;
    const ev = byId.get(id) ?? {};
    const ref = { tx: log.transactionHash, block: log.blockNumber };
    if (log.eventName === 'RentalOpened') ev.opened = ref;
    else if (log.eventName === 'ClaimOpened') ev.claimed = ref;
    else if (log.eventName === 'ClaimDisputed') ev.disputed = ref;
    else if (log.eventName === 'RentalClosed') ev.closed = { ...ref, toOwner, toRenter };
    byId.set(id, ev);
  }
  process.stdout.write(`\r${to - deployBlock + 1n} / ${latest - deployBlock + 1n} blocks`);
}

const toJson = (_k, v) => (typeof v === 'bigint' ? `${v}n` : v);
const out = { vault: vault.toLowerCase(), deployBlock: `${deployBlock}n`, scannedTo: `${latest}n`, events: [...byId] };
writeFileSync(new URL('../src/snapshot.json', import.meta.url), JSON.stringify(out, toJson, 1) + '\n');
console.log(`\nsrc/snapshot.json: ${byId.size} rentals, scanned to block ${latest}`);
