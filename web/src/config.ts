import { createPublicClient, defineChain, http, isAddress, type Address, type Chain } from 'viem';
import { baseSepolia } from 'viem/chains';

const env = import.meta.env;

const anvil = defineChain({
  id: 31337,
  name: 'Anvil',
  nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  rpcUrls: { default: { http: ['http://127.0.0.1:8545'] } },
});

export const chain: Chain = env.VITE_CHAIN === 'anvil' ? anvil : baseSepolia;
// .env.local is loaded in every mode, so its Base Sepolia VITE_RPC_URL must not leak into anvil mode.
export const rpcUrl: string = (chain.id === anvil.id ? '' : env.VITE_RPC_URL) || chain.rpcUrls.default.http[0];

const vaultEnv = (env.VITE_VAULT_ADDRESS ?? '').trim();
export const vaultAddress: Address | null = isAddress(vaultEnv) ? vaultEnv : null;

const reactiveEnv = (env.VITE_REACTIVE_ADDRESS ?? '').trim();
export const reactiveAddress: Address | null = isAddress(reactiveEnv) ? reactiveEnv : null;

export const deployBlock = BigInt(env.VITE_DEPLOY_BLOCK || 0);

/** Comma-separated anvil test keys: local development only. */
export const devKeys: `0x${string}`[] = (env.VITE_DEV_KEYS ?? '')
  .split(',')
  .map((k: string) => k.trim())
  .filter((k: string) => /^0x[0-9a-fA-F]{64}$/.test(k)) as `0x${string}`[];

export const publicClient = createPublicClient({ chain, transport: http(rpcUrl) });

const explorer = chain.id === baseSepolia.id ? 'https://sepolia.basescan.org' : null;
export const txUrl = (hash: string) => (explorer ? `${explorer}/tx/${hash}` : null);
export const addressUrl = (addr: string) => (explorer ? `${explorer}/address/${addr}` : null);
export const reactscanUrl = reactiveAddress ? `https://lasna.reactscan.net/address/${reactiveAddress}` : null;

/** Footer links on the landing page; empty ones are hidden. */
export const links = {
  github: env.VITE_GITHUB_URL ?? '',
  video: env.VITE_VIDEO_URL ?? '',
};
