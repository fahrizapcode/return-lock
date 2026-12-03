// Copies the RentalVault ABI from the Foundry build into src/abi.ts.
// Run `forge build` in the repo root first.
import { readFileSync, writeFileSync } from 'node:fs';

const artifact = JSON.parse(readFileSync(new URL('../../out/RentalVault.sol/RentalVault.json', import.meta.url), 'utf8'));
writeFileSync(
  new URL('../src/abi.ts', import.meta.url),
  '// Generated from out/RentalVault.sol/RentalVault.json. Run: npm run abi\nexport const vaultAbi = ' +
    JSON.stringify(artifact.abi, null, 2) +
    ' as const;\n',
);
console.log('src/abi.ts updated');
