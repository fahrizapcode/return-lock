import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  createWalletClient,
  custom,
  http,
  parseEventLogs,
  type Address,
  type EIP1193Provider,
  type Hash,
  type Hex,
  type WalletClient,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { vaultAbi } from './abi';
import { chain, devKeys, publicClient, rpcUrl, vaultAddress } from './config';

declare global {
  interface Window {
    ethereum?: EIP1193Provider;
  }
}

type Wallet = {
  account: Address | null;
  /** local anvil accounts, when VITE_DEV_KEYS is set */
  devAccounts: Address[];
  hasInjected: boolean;
  connecting: boolean;
  error: string | null;
  connect: () => Promise<void>;
  selectDev: (a: Address) => void;
  client: () => Promise<WalletClient>;
};

const WalletContext = createContext<Wallet | null>(null);
const DEV_KEY = 'rl.devAccount';

export function WalletProvider({ children }: { children: ReactNode }) {
  const devAccounts = useMemo(() => devKeys.map((k) => privateKeyToAccount(k)), []);
  const dev = devAccounts.length > 0;
  const [account, setAccount] = useState<Address | null>(() => {
    if (!dev) return null;
    const saved = localStorage.getItem(DEV_KEY);
    return devAccounts.find((a) => a.address === saved)?.address ?? devAccounts[0].address;
  });
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Pick up an already-authorised injected account, and follow account switches.
  useEffect(() => {
    const eth = window.ethereum;
    if (dev || !eth) return;
    eth.request({ method: 'eth_accounts' }).then((a) => setAccount((a as Address[])[0] ?? null)).catch(() => {});
    const onAccounts = (a: unknown) => setAccount((a as Address[])[0] ?? null);
    eth.on?.('accountsChanged', onAccounts);
    return () => eth.removeListener?.('accountsChanged', onAccounts);
  }, [dev]);

  const injectedClient = useCallback(async (): Promise<WalletClient> => {
    const eth = window.ethereum;
    if (!eth) throw new Error('No wallet found. Install MetaMask or another browser wallet.');
    const wc = createWalletClient({ chain, transport: custom(eth) });
    const [addr] = await wc.requestAddresses();
    setAccount(addr);
    if ((await wc.getChainId()) !== chain.id) {
      try {
        await wc.switchChain({ id: chain.id });
      } catch {
        await wc.addChain({ chain });
      }
    }
    return createWalletClient({ account: addr, chain, transport: custom(eth) });
  }, []);

  const client = useCallback(async (): Promise<WalletClient> => {
    if (dev) {
      const acc = devAccounts.find((a) => a.address === account) ?? devAccounts[0];
      return createWalletClient({ account: acc, chain, transport: http(rpcUrl) });
    }
    return injectedClient();
  }, [dev, devAccounts, account, injectedClient]);

  const connect = useCallback(async () => {
    setConnecting(true);
    setError(null);
    try {
      await client();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setConnecting(false);
    }
  }, [client]);

  const selectDev = useCallback((a: Address) => {
    localStorage.setItem(DEV_KEY, a);
    setAccount(a);
  }, []);

  const value: Wallet = {
    account,
    devAccounts: devAccounts.map((a) => a.address),
    hasInjected: typeof window !== 'undefined' && !!window.ethereum,
    connecting,
    error,
    connect,
    selectDev,
    client,
  };
  return <WalletContext.Provider value={value}>{children}</WalletContext.Provider>;
}

export function useWallet(): Wallet {
  const w = useContext(WalletContext);
  if (!w) throw new Error('useWallet outside WalletProvider');
  return w;
}

export function errorText(e: unknown): string {
  if (e && typeof e === 'object') {
    const err = e as { shortMessage?: string; message?: string; cause?: { data?: { errorName?: string } } };
    const name = err.cause?.data?.errorName;
    if (name) return friendlyError(name);
    if (err.shortMessage) {
      const m = err.shortMessage.match(/reverted with the following signature|Error: (\w+)\(/);
      if (m?.[1]) return friendlyError(m[1]);
      return err.shortMessage;
    }
    if (err.message) return err.message.split('\n')[0];
  }
  return String(e);
}

function friendlyError(name: string): string {
  switch (name) {
    case 'NotAllowed':
      return 'This wallet is not allowed to do that on this rental.';
    case 'WrongStatus':
      return 'The rental has already moved on. Refresh to see its current state.';
    case 'TooLate':
      return 'The window for this has closed. The rental will settle by itself.';
    case 'BadInput':
      return 'Check the amounts and dates and try again.';
    case 'NothingOwed':
      return 'Nothing to withdraw.';
    default:
      return name;
  }
}

// ----------------------------------------------------------------- writes

type VaultWrite =
  | { fn: 'openRental'; args: [Address, bigint, bigint]; value: bigint }
  | { fn: 'markReturned' | 'acceptClaim' | 'disputeClaim' | 'settle'; args: [bigint] }
  | { fn: 'claimDamage'; args: [bigint, bigint] }
  | { fn: 'withdraw'; args: [] };

/** Sends a vault transaction (with an optional note appended to calldata) and waits for it. */
export async function sendVault(wallet: Wallet, call: VaultWrite, note?: Hex): Promise<{ hash: Hash; openedId?: bigint }> {
  if (!vaultAddress) throw new Error('Vault address is not configured.');
  const wc = await wallet.client();
  const { request } = await publicClient.simulateContract({
    account: wc.account!,
    address: vaultAddress,
    abi: vaultAbi,
    functionName: call.fn,
    args: call.args,
    value: 'value' in call ? call.value : undefined,
    dataSuffix: note,
  } as Parameters<typeof publicClient.simulateContract>[0]);
  const hash = await wc.writeContract(request as Parameters<WalletClient['writeContract']>[0]);
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== 'success') throw new Error('Transaction failed.');
  const opened = parseEventLogs({ abi: vaultAbi, logs: receipt.logs, eventName: 'RentalOpened' })[0];
  return { hash, openedId: opened?.args.id };
}
