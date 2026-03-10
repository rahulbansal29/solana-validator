import { PublicKey, TransactionInstruction } from '@solana/web3.js';
import { state, Account } from '../state';
import { readU32LE, readU64LE, SYSTEM_PROGRAM_ID } from '../utils';

export function executeSystemProgram(
  instruction: TransactionInstruction,
  accounts: Map<string, Account>,
  signers: Set<string>
): void {
  const data = instruction.data;
  
  if (data.length < 4) {
    throw new Error('Invalid system instruction data');
  }
  
  const discriminator = readU32LE(data, 0);
  
  switch (discriminator) {
    case 0: // CreateAccount
      executeCreateAccount(instruction, accounts, signers);
      break;
    case 2: // Transfer
      executeTransfer(instruction, accounts, signers);
      break;
    default:
      throw new Error(`Unknown system instruction: ${discriminator}`);
  }
}

function executeCreateAccount(
  instruction: TransactionInstruction,
  accounts: Map<string, Account>,
  signers: Set<string>
): void {
  if (instruction.keys.length < 2) {
    throw new Error('CreateAccount requires at least 2 accounts');
  }
  
  const fromPubkey = instruction.keys[0].pubkey.toBase58();
  const newPubkey = instruction.keys[1].pubkey.toBase58();

  if (!signers.has(fromPubkey)) {
    throw new Error('From account must be a signer');
  }
  
  // New account must be a signer
  if (!signers.has(newPubkey)) {
    throw new Error('New account must be a signer');
  }
  
  // Parse instruction data: [u32 disc][u64 lamports][u64 space][32-byte owner]
  if (instruction.data.length < 4 + 8 + 8 + 32) {
    throw new Error('Invalid CreateAccount instruction data');
  }
  
  const lamports = Number(readU64LE(instruction.data, 4));
  const space = Number(readU64LE(instruction.data, 12));
  const owner = new PublicKey(instruction.data.slice(20, 52)).toBase58();
  
  // Check if account already exists
  const existingAccount = accounts.get(newPubkey);
  if (existingAccount && (existingAccount.lamports > 0 || existingAccount.data.length > 0)) {
    throw new Error('Account already exists');
  }
  
  // Get payer account
  const payerAccount = accounts.get(fromPubkey);
  if (!payerAccount || payerAccount.lamports < lamports) {
    throw new Error('Insufficient funds');
  }
  
  // Debit payer
  payerAccount.lamports -= lamports;
  
  // Create new account
  accounts.set(newPubkey, {
    lamports,
    owner,
    data: Buffer.alloc(space),
    executable: false,
    rentEpoch: 0
  });
}

function executeTransfer(
  instruction: TransactionInstruction,
  accounts: Map<string, Account>,
  signers: Set<string>
): void {
  if (instruction.keys.length < 2) {
    throw new Error('Transfer requires at least 2 accounts');
  }
  
  const fromPubkey = instruction.keys[0].pubkey.toBase58();
  const toPubkey = instruction.keys[1].pubkey.toBase58();
  
  // From account must be a signer
  if (!signers.has(fromPubkey)) {
    throw new Error('From account must be a signer');
  }
  
  // Parse instruction data: [u32 disc][u64 lamports]
  if (instruction.data.length < 12) {
    throw new Error('Invalid Transfer instruction data');
  }
  
  const lamports = Number(readU64LE(instruction.data, 4));
  
  // Get from account
  const fromAccount = accounts.get(fromPubkey);
  if (!fromAccount) {
    throw new Error('From account does not exist');
  }
  
  if (fromAccount.lamports < lamports) {
    throw new Error('Insufficient funds');
  }
  
  // Get or create to account
  let toAccount = accounts.get(toPubkey);
  if (!toAccount) {
    toAccount = {
      lamports: 0,
      owner: SYSTEM_PROGRAM_ID.toBase58(),
      data: Buffer.alloc(0),
      executable: false,
      rentEpoch: 0
    };
    accounts.set(toPubkey, toAccount);
  }
  
  // Transfer
  fromAccount.lamports -= lamports;
  toAccount.lamports += lamports;
}
