import { PublicKey, TransactionInstruction } from '@solana/web3.js';
import { Account } from '../state';
import { TOKEN_PROGRAM_ID, ASSOCIATED_TOKEN_PROGRAM_ID, SYSTEM_PROGRAM_ID, findProgramAddress, writeU8, writeU32LE, writeU64LE } from '../utils';

const TOKEN_ACCOUNT_SIZE = 165;

export async function executeATAProgram(
  instruction: TransactionInstruction,
  accounts: Map<string, Account>,
  signers: Set<string>
): Promise<void> {
  // ATA Program only has Create instruction
  await executeCreate(instruction, accounts, signers);
}

async function executeCreate(
  instruction: TransactionInstruction,
  accounts: Map<string, Account>,
  signers: Set<string>
): Promise<void> {
  if (instruction.keys.length < 6) {
    throw new Error('ATA Create requires at least 6 accounts');
  }
  
  const payerPubkey = instruction.keys[0].pubkey.toBase58();
  const ataPubkey = instruction.keys[1].pubkey.toBase58();
  const ownerPubkey = instruction.keys[2].pubkey;
  const mintPubkey = instruction.keys[3].pubkey;
  const systemProgramPubkey = instruction.keys[4].pubkey.toBase58();
  const tokenProgramPubkey = instruction.keys[5].pubkey.toBase58();

  // Create may be empty data or [0]
  if (!(instruction.data.length === 0 || (instruction.data.length === 1 && instruction.data[0] === 0))) {
    throw new Error('Invalid ATA create instruction data');
  }

  if (systemProgramPubkey !== SYSTEM_PROGRAM_ID.toBase58()) {
    throw new Error('Invalid system program account');
  }

  if (tokenProgramPubkey !== TOKEN_PROGRAM_ID.toBase58()) {
    throw new Error('Invalid token program account');
  }
  
  // Verify payer is a signer
  if (!signers.has(payerPubkey)) {
    throw new Error('Payer must be a signer');
  }
  
  // Derive the expected ATA address
  const [expectedAta] = await findProgramAddress(
    [
      ownerPubkey.toBuffer(),
      TOKEN_PROGRAM_ID.toBuffer(),
      mintPubkey.toBuffer()
    ],
    ASSOCIATED_TOKEN_PROGRAM_ID
  );
  
  // Verify the provided ATA matches the derived address
  if (expectedAta.toBase58() !== ataPubkey) {
    throw new Error('Invalid associated token account address');
  }
  
  // Check if ATA already exists
  const existingAta = accounts.get(ataPubkey);
  if (existingAta && (existingAta.lamports > 0 || existingAta.data.length > 0)) {
    throw new Error('Associated token account already exists');
  }
  
  // Get payer account
  const payerAccount = accounts.get(payerPubkey);
  if (!payerAccount) {
    throw new Error('Payer account does not exist');
  }

  const mintAccount = accounts.get(mintPubkey.toBase58());
  if (!mintAccount || mintAccount.owner !== TOKEN_PROGRAM_ID.toBase58()) {
    throw new Error('Mint account is missing or invalid');
  }
  
  // Calculate rent exemption (simple formula)
  const rentExemptMinimum = (TOKEN_ACCOUNT_SIZE + 128) * 2;
  
  if (payerAccount.lamports < rentExemptMinimum) {
    throw new Error('Insufficient funds for rent');
  }
  
  // Debit payer
  payerAccount.lamports -= rentExemptMinimum;
  
  // Create the ATA account
  const ataData = Buffer.alloc(TOKEN_ACCOUNT_SIZE);
  
  // Initialize token account data
  // [32 bytes mint][32 bytes owner][8 bytes amount][36 bytes delegate option][1 byte state]...
  mintPubkey.toBuffer().copy(ataData, 0);
  ownerPubkey.toBuffer().copy(ataData, 32);
  writeU64LE(ataData, 0n, 64); // amount = 0
  writeU32LE(ataData, 0, 72); // delegate option = None
  writeU8(ataData, 1, 108); // state = 1 (initialized)
  
  accounts.set(ataPubkey, {
    lamports: rentExemptMinimum,
    owner: TOKEN_PROGRAM_ID.toBase58(),
    data: ataData,
    executable: false,
    rentEpoch: 0
  });
}
