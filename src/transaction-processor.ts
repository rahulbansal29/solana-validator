import { Transaction, PublicKey } from '@solana/web3.js';
import bs58 from 'bs58';
import { state, Account } from './state';
import { verifySignature, SYSTEM_PROGRAM_ID, TOKEN_PROGRAM_ID, ASSOCIATED_TOKEN_PROGRAM_ID } from './utils';
import { executeSystemProgram } from './programs/system';
import { executeTokenProgram } from './programs/token';
import { executeATAProgram } from './programs/ata';

export async function processTransaction(encodedTx: string): Promise<string> {
  // Decode base64 transaction
  let txBuffer: Buffer;
  try {
    txBuffer = Buffer.from(encodedTx, 'base64');
  } catch {
    throw new Error('Invalid base64 transaction encoding');
  }

  if (!txBuffer.length) {
    throw new Error('Invalid transaction payload');
  }
  
  // Deserialize transaction
  let transaction: Transaction;
  try {
    transaction = Transaction.from(txBuffer);
  } catch {
    throw new Error('Failed to deserialize transaction');
  }
  
  // Verify blockhash
  if (!transaction.recentBlockhash) {
    throw new Error('Transaction missing blockhash');
  }
  
  if (!state.isValidBlockhash(transaction.recentBlockhash)) {
    throw new Error('Invalid blockhash');
  }
  
  // Verify all signatures
  const message = transaction.compileMessage();
  const messageBytes = message.serialize();
  
  for (let i = 0; i < transaction.signatures.length; i++) {
    const signature = transaction.signatures[i];
    
    // Check if signature exists
    if (!signature.signature) {
      throw new Error(`Missing signature for account ${i}`);
    }
    
    // Skip if signature is all zeros (not signed)
    const isAllZeros = signature.signature.every(b => b === 0);
    if (isAllZeros) {
      throw new Error(`Missing signature for account ${i}`);
    }
    
    const publicKey = signature.publicKey.toBuffer();
    const signatureBytes = signature.signature;
    
    if (!verifySignature(messageBytes, signatureBytes, publicKey)) {
      throw new Error(`Invalid signature for account ${i}`);
    }
  }
  
  // Build signers set
  const signers = new Set<string>();
  for (const sig of transaction.signatures) {
    if (sig.signature && !sig.signature.every(b => b === 0)) {
      signers.add(sig.publicKey.toBase58());
    }
  }
  
  // Create a working copy of accounts for this transaction
  const workingAccounts = new Map<string, Account>();
  
  // Load all accounts referenced in the transaction
  const allKeys = new Set<string>();
  for (const instruction of transaction.instructions) {
    allKeys.add(instruction.programId.toBase58());
    for (const key of instruction.keys) {
      allKeys.add(key.pubkey.toBase58());
    }
  }
  
  for (const key of allKeys) {
    const account = state.getAccount(key);
    if (account) {
      // Deep copy the account
      workingAccounts.set(key, {
        lamports: account.lamports,
        owner: account.owner,
        data: Buffer.from(account.data),
        executable: account.executable,
        rentEpoch: account.rentEpoch
      });
    } else {
      // Create default account
      workingAccounts.set(key, {
        lamports: 0,
        owner: SYSTEM_PROGRAM_ID.toBase58(),
        data: Buffer.alloc(0),
        executable: false,
        rentEpoch: 0
      });
    }
  }
  
  // Execute each instruction
  for (const instruction of transaction.instructions) {
    const programId = instruction.programId.toBase58();
    
    try {
      if (programId === SYSTEM_PROGRAM_ID.toBase58()) {
        executeSystemProgram(instruction, workingAccounts, signers);
      } else if (programId === TOKEN_PROGRAM_ID.toBase58()) {
        executeTokenProgram(instruction, workingAccounts, signers);
      } else if (programId === ASSOCIATED_TOKEN_PROGRAM_ID.toBase58()) {
        await executeATAProgram(instruction, workingAccounts, signers);
      } else {
        throw new Error(`Unknown program: ${programId}`);
      }
    } catch (error: any) {
      throw new Error(`Instruction failed: ${error.message}`);
    }
  }
  
  // Remove accounts that were deleted during instruction execution.
  for (const key of allKeys) {
    if (!workingAccounts.has(key) && state.getAccount(key)) {
      state.deleteAccount(key);
    }
  }

  // Commit all account changes to state
  for (const [pubkey, account] of workingAccounts.entries()) {
    if (account.lamports === 0 && account.data.length === 0) {
      // Don't store empty accounts unless they existed before
      const existingAccount = state.getAccount(pubkey);
      if (existingAccount) {
        state.setAccount(pubkey, account);
      }
    } else {
      state.setAccount(pubkey, account);
    }
  }
  
  // Increment slot
  state.incrementSlot();
  
  // Return the first signature as the transaction signature
  const firstSigData = transaction.signatures[0]?.signature;
  if (!firstSigData) {
    throw new Error('Transaction missing signature');
  }
  // TypeScript doesn't narrow the type properly, so we cast it
  const txSignature = bs58.encode(firstSigData as Buffer);
  state.addSignature(txSignature, null);
  
  return txSignature;
}
