import { PublicKey, TransactionInstruction } from '@solana/web3.js';
import { Account } from '../state';
import { readU8, readU64LE, writeU8, writeU32LE, writeU64LE } from '../utils';

const TOKEN_ACCOUNT_SIZE = 165;
const MINT_SIZE = 82;

export function executeTokenProgram(
  instruction: TransactionInstruction,
  accounts: Map<string, Account>,
  signers: Set<string>
): void {
  const data = instruction.data;
  
  if (data.length < 1) {
    throw new Error('Invalid token instruction data');
  }
  
  const discriminator = readU8(data, 0);
  
  switch (discriminator) {
    case 3: // Transfer
      executeTransfer(instruction, accounts, signers);
      break;
    case 7: // MintTo
      executeMintTo(instruction, accounts, signers);
      break;
    case 8: // Burn
      executeBurn(instruction, accounts, signers);
      break;
    case 9: // CloseAccount
      executeCloseAccount(instruction, accounts, signers);
      break;
    case 12: // TransferChecked
      executeTransferChecked(instruction, accounts, signers);
      break;
    case 18: // InitializeAccount3
      executeInitializeAccount3(instruction, accounts, signers);
      break;
    case 20: // InitializeMint2
      executeInitializeMint2(instruction, accounts, signers);
      break;
    default:
      throw new Error(`Unknown token instruction: ${discriminator}`);
  }
}

function executeInitializeMint2(
  instruction: TransactionInstruction,
  accounts: Map<string, Account>,
  signers: Set<string>
): void {
  if (instruction.keys.length < 1) {
    throw new Error('InitializeMint2 requires at least 1 account');
  }
  
  const mintPubkey = instruction.keys[0].pubkey.toBase58();
  const mintAccount = accounts.get(mintPubkey);
  
  if (!mintAccount) {
    throw new Error('Mint account does not exist');
  }

  if (mintAccount.data.length > 0 && mintAccount.data.length !== MINT_SIZE) {
    throw new Error('Invalid mint account size');
  }
  
  // Check if already initialized
  if (mintAccount.data.length === MINT_SIZE && mintAccount.data[45] === 1) {
    throw new Error('Mint already initialized');
  }
  
  // Ensure data is correct size
  if (mintAccount.data.length !== MINT_SIZE) {
    mintAccount.data = Buffer.alloc(MINT_SIZE);
  }
  
  // Parse: [u8 disc][u8 decimals][32 bytes mintAuthority][u8 hasFreezeAuth][32 bytes freezeAuthority]
  if (instruction.data.length < 1 + 1 + 32 + 1 + 32) {
    throw new Error('Invalid InitializeMint2 instruction data');
  }
  
  const decimals = readU8(instruction.data, 1);
  const mintAuthority = instruction.data.slice(2, 34);
  const hasFreezeAuth = readU8(instruction.data, 34);
  const freezeAuthority = instruction.data.slice(35, 67);
  
  // Mint layout: [4 bytes mintAuthorityOption][32 bytes mintAuthority][8 bytes supply][1 byte decimals][1 byte isInitialized][4 bytes freezeAuthorityOption][32 bytes freezeAuthority]
  writeU32LE(mintAccount.data, 1, 0); // mintAuthorityOption = 1 (COption::Some)
  mintAuthority.copy(mintAccount.data, 4);
  writeU64LE(mintAccount.data, 0n, 36); // supply = 0
  writeU8(mintAccount.data, decimals, 44);
  writeU8(mintAccount.data, 1, 45); // isInitialized = 1
  writeU32LE(mintAccount.data, hasFreezeAuth, 46); // freezeAuthorityOption
  freezeAuthority.copy(mintAccount.data, 50);
}

function executeInitializeAccount3(
  instruction: TransactionInstruction,
  accounts: Map<string, Account>,
  signers: Set<string>
): void {
  if (instruction.keys.length < 2) {
    throw new Error('InitializeAccount3 requires at least 2 accounts');
  }
  
  const tokenAccountPubkey = instruction.keys[0].pubkey.toBase58();
  const mintPubkey = instruction.keys[1].pubkey.toBase58();
  
  const tokenAccount = accounts.get(tokenAccountPubkey);
  const mintAccount = accounts.get(mintPubkey);
  
  if (!tokenAccount) {
    throw new Error('Token account does not exist');
  }
  
  if (!mintAccount) {
    throw new Error('Mint account does not exist');
  }

  if (mintAccount.data.length !== MINT_SIZE || mintAccount.data[45] !== 1) {
    throw new Error('Mint is not initialized');
  }

  if (tokenAccount.owner !== 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA') {
    throw new Error('Token account must be owned by token program');
  }
  
  // Ensure data is correct size
  if (tokenAccount.data.length !== TOKEN_ACCOUNT_SIZE) {
    tokenAccount.data = Buffer.alloc(TOKEN_ACCOUNT_SIZE);
  }

  if (tokenAccount.data[108] === 1) {
    throw new Error('Token account already initialized');
  }
  
  // Parse: [u8 disc][32 bytes owner]
  if (instruction.data.length < 1 + 32) {
    throw new Error('Invalid InitializeAccount3 instruction data');
  }
  
  const owner = instruction.data.slice(1, 33);
  
  // Token account layout: [32 bytes mint][32 bytes owner][8 bytes amount][36 bytes delegate option][1 byte state]...
  new PublicKey(mintPubkey).toBuffer().copy(tokenAccount.data, 0);
  owner.copy(tokenAccount.data, 32);
  writeU64LE(tokenAccount.data, 0n, 64); // amount = 0
  // delegate option (36 bytes) - set to None (0)
  writeU32LE(tokenAccount.data, 0, 72);
  writeU8(tokenAccount.data, 1, 108); // state = 1 (initialized)
}

function executeMintTo(
  instruction: TransactionInstruction,
  accounts: Map<string, Account>,
  signers: Set<string>
): void {
  if (instruction.keys.length < 3) {
    throw new Error('MintTo requires at least 3 accounts');
  }
  
  const mintPubkey = instruction.keys[0].pubkey.toBase58();
  const destinationPubkey = instruction.keys[1].pubkey.toBase58();
  const authorityPubkey = instruction.keys[2].pubkey.toBase58();
  
  if (!signers.has(authorityPubkey)) {
    throw new Error('Authority must be a signer');
  }
  
  const mintAccount = accounts.get(mintPubkey);
  const destinationAccount = accounts.get(destinationPubkey);
  
  if (!mintAccount) {
    throw new Error('Mint account does not exist');
  }

  if (mintAccount.data.length !== MINT_SIZE || mintAccount.data[45] !== 1) {
    throw new Error('Mint is not initialized');
  }
  
  if (!destinationAccount) {
    throw new Error('Destination account does not exist');
  }

  if (destinationAccount.data.length < TOKEN_ACCOUNT_SIZE) {
    throw new Error('Invalid destination token account');
  }

  const destinationMint = new PublicKey(destinationAccount.data.slice(0, 32)).toBase58();
  if (destinationMint !== mintPubkey) {
    throw new Error('Destination mint mismatch');
  }
  
  // Verify authority matches mint authority
  const mintAuthority = new PublicKey(mintAccount.data.slice(4, 36)).toBase58();
  if (mintAuthority !== authorityPubkey) {
    throw new Error('Invalid mint authority');
  }
  
  // Parse: [u8 disc][u64 amount]
  if (instruction.data.length < 9) {
    throw new Error('Invalid MintTo instruction data');
  }
  
  const amount = readU64LE(instruction.data, 1);
  
  // Update destination balance
  const currentBalance = readU64LE(destinationAccount.data, 64);
  writeU64LE(destinationAccount.data, currentBalance + amount, 64);
  
  // Update mint supply
  const currentSupply = readU64LE(mintAccount.data, 36);
  writeU64LE(mintAccount.data, currentSupply + amount, 36);
}

function executeTransfer(
  instruction: TransactionInstruction,
  accounts: Map<string, Account>,
  signers: Set<string>
): void {
  if (instruction.keys.length < 3) {
    throw new Error('Transfer requires at least 3 accounts');
  }
  
  const sourcePubkey = instruction.keys[0].pubkey.toBase58();
  const destinationPubkey = instruction.keys[1].pubkey.toBase58();
  const ownerPubkey = instruction.keys[2].pubkey.toBase58();
  
  if (!signers.has(ownerPubkey)) {
    throw new Error('Owner must be a signer');
  }
  
  const sourceAccount = accounts.get(sourcePubkey);
  const destinationAccount = accounts.get(destinationPubkey);
  
  if (!sourceAccount) {
    throw new Error('Source account does not exist');
  }
  
  if (!destinationAccount) {
    throw new Error('Destination account does not exist');
  }

  if (sourceAccount.owner !== 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA' || destinationAccount.owner !== 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA') {
    throw new Error('Accounts must be token accounts');
  }

  if (sourceAccount.data.length < TOKEN_ACCOUNT_SIZE || destinationAccount.data.length < TOKEN_ACCOUNT_SIZE) {
    throw new Error('Invalid token account data');
  }

  const sourceMint = new PublicKey(sourceAccount.data.slice(0, 32)).toBase58();
  const destinationMint = new PublicKey(destinationAccount.data.slice(0, 32)).toBase58();
  if (sourceMint !== destinationMint) {
    throw new Error('Token mint mismatch');
  }
  
  // Verify owner
  const sourceOwner = new PublicKey(sourceAccount.data.slice(32, 64)).toBase58();
  if (sourceOwner !== ownerPubkey) {
    throw new Error('Invalid token account owner');
  }
  
  // Parse: [u8 disc][u64 amount]
  if (instruction.data.length < 9) {
    throw new Error('Invalid Transfer instruction data');
  }
  
  const amount = readU64LE(instruction.data, 1);
  
  // Check balance
  const sourceBalance = readU64LE(sourceAccount.data, 64);
  if (sourceBalance < amount) {
    throw new Error('Insufficient token balance');
  }
  
  // Transfer
  writeU64LE(sourceAccount.data, sourceBalance - amount, 64);
  const destBalance = readU64LE(destinationAccount.data, 64);
  writeU64LE(destinationAccount.data, destBalance + amount, 64);
}

function executeTransferChecked(
  instruction: TransactionInstruction,
  accounts: Map<string, Account>,
  signers: Set<string>
): void {
  if (instruction.keys.length < 4) {
    throw new Error('TransferChecked requires at least 4 accounts');
  }
  
  const sourcePubkey = instruction.keys[0].pubkey.toBase58();
  const mintPubkey = instruction.keys[1].pubkey.toBase58();
  const destinationPubkey = instruction.keys[2].pubkey.toBase58();
  const ownerPubkey = instruction.keys[3].pubkey.toBase58();
  
  if (!signers.has(ownerPubkey)) {
    throw new Error('Owner must be a signer');
  }
  
  const sourceAccount = accounts.get(sourcePubkey);
  const mintAccount = accounts.get(mintPubkey);
  const destinationAccount = accounts.get(destinationPubkey);
  
  if (!sourceAccount) {
    throw new Error('Source account does not exist');
  }
  
  if (!mintAccount) {
    throw new Error('Mint account does not exist');
  }
  
  if (!destinationAccount) {
    throw new Error('Destination account does not exist');
  }

  if (mintAccount.data.length !== MINT_SIZE || mintAccount.data[45] !== 1) {
    throw new Error('Mint is not initialized');
  }

  if (sourceAccount.owner !== 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA' || destinationAccount.owner !== 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA') {
    throw new Error('Accounts must be token accounts');
  }

  if (sourceAccount.data.length < TOKEN_ACCOUNT_SIZE || destinationAccount.data.length < TOKEN_ACCOUNT_SIZE) {
    throw new Error('Invalid token account data');
  }

  const sourceMint = new PublicKey(sourceAccount.data.slice(0, 32)).toBase58();
  const destinationMint = new PublicKey(destinationAccount.data.slice(0, 32)).toBase58();
  if (sourceMint !== mintPubkey || destinationMint !== mintPubkey) {
    throw new Error('Token mint mismatch');
  }
  
  // Verify owner
  const sourceOwner = new PublicKey(sourceAccount.data.slice(32, 64)).toBase58();
  if (sourceOwner !== ownerPubkey) {
    throw new Error('Invalid token account owner');
  }
  
  // Parse: [u8 disc][u64 amount][u8 decimals]
  if (instruction.data.length < 10) {
    throw new Error('Invalid TransferChecked instruction data');
  }
  
  const amount = readU64LE(instruction.data, 1);
  const decimals = readU8(instruction.data, 9);
  
  // Verify decimals
  const mintDecimals = readU8(mintAccount.data, 44);
  if (decimals !== mintDecimals) {
    throw new Error('Decimals mismatch');
  }
  
  // Check balance
  const sourceBalance = readU64LE(sourceAccount.data, 64);
  if (sourceBalance < amount) {
    throw new Error('Insufficient token balance');
  }
  
  // Transfer
  writeU64LE(sourceAccount.data, sourceBalance - amount, 64);
  const destBalance = readU64LE(destinationAccount.data, 64);
  writeU64LE(destinationAccount.data, destBalance + amount, 64);
}

function executeBurn(
  instruction: TransactionInstruction,
  accounts: Map<string, Account>,
  signers: Set<string>
): void {
  if (instruction.keys.length < 3) {
    throw new Error('Burn requires at least 3 accounts');
  }
  
  const tokenAccountPubkey = instruction.keys[0].pubkey.toBase58();
  const mintPubkey = instruction.keys[1].pubkey.toBase58();
  const ownerPubkey = instruction.keys[2].pubkey.toBase58();
  
  if (!signers.has(ownerPubkey)) {
    throw new Error('Owner must be a signer');
  }
  
  const tokenAccount = accounts.get(tokenAccountPubkey);
  const mintAccount = accounts.get(mintPubkey);
  
  if (!tokenAccount) {
    throw new Error('Token account does not exist');
  }
  
  if (!mintAccount) {
    throw new Error('Mint account does not exist');
  }

  if (mintAccount.data.length !== MINT_SIZE || mintAccount.data[45] !== 1) {
    throw new Error('Mint is not initialized');
  }

  if (tokenAccount.owner !== 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA') {
    throw new Error('Account is not a token account');
  }

  if (tokenAccount.data.length < TOKEN_ACCOUNT_SIZE) {
    throw new Error('Invalid token account data');
  }

  const tokenMint = new PublicKey(tokenAccount.data.slice(0, 32)).toBase58();
  if (tokenMint !== mintPubkey) {
    throw new Error('Token mint mismatch');
  }
  
  // Verify owner
  const accountOwner = new PublicKey(tokenAccount.data.slice(32, 64)).toBase58();
  if (accountOwner !== ownerPubkey) {
    throw new Error('Invalid token account owner');
  }
  
  // Parse: [u8 disc][u64 amount]
  if (instruction.data.length < 9) {
    throw new Error('Invalid Burn instruction data');
  }
  
  const amount = readU64LE(instruction.data, 1);
  
  // Check balance
  const balance = readU64LE(tokenAccount.data, 64);
  if (balance < amount) {
    throw new Error('Insufficient token balance');
  }
  
  // Burn
  writeU64LE(tokenAccount.data, balance - amount, 64);
  
  // Update mint supply
  const supply = readU64LE(mintAccount.data, 36);
  writeU64LE(mintAccount.data, supply - amount, 36);
}

function executeCloseAccount(
  instruction: TransactionInstruction,
  accounts: Map<string, Account>,
  signers: Set<string>
): void {
  if (instruction.keys.length < 3) {
    throw new Error('CloseAccount requires at least 3 accounts');
  }
  
  const accountPubkey = instruction.keys[0].pubkey.toBase58();
  const destinationPubkey = instruction.keys[1].pubkey.toBase58();
  const ownerPubkey = instruction.keys[2].pubkey.toBase58();
  
  if (!signers.has(ownerPubkey)) {
    throw new Error('Owner must be a signer');
  }
  
  const account = accounts.get(accountPubkey);
  let destinationAccount = accounts.get(destinationPubkey);
  
  if (!account) {
    throw new Error('Account does not exist');
  }

  if (account.owner !== 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA') {
    throw new Error('Account is not a token account');
  }

  if (account.data.length < TOKEN_ACCOUNT_SIZE) {
    throw new Error('Invalid token account data');
  }
  
  // Verify owner
  const accountOwner = new PublicKey(account.data.slice(32, 64)).toBase58();
  if (accountOwner !== ownerPubkey) {
    throw new Error('Invalid token account owner');
  }
  
  // Check balance is 0
  const balance = readU64LE(account.data, 64);
  if (balance !== 0n) {
    throw new Error('Token account balance must be 0');
  }
  
  // Create destination if it doesn't exist
  if (!destinationAccount) {
    destinationAccount = {
      lamports: 0,
      owner: '11111111111111111111111111111111',
      data: Buffer.alloc(0),
      executable: false,
      rentEpoch: 0
    };
    accounts.set(destinationPubkey, destinationAccount);
  }
  
  // Transfer lamports and delete account
  destinationAccount.lamports += account.lamports;
  accounts.delete(accountPubkey);
}
