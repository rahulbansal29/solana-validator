import { PublicKey } from '@solana/web3.js';
import bs58 from 'bs58';

export interface Account {
  lamports: number;
  owner: string;
  data: Buffer;
  executable: boolean;
  rentEpoch: number;
}

export interface SignatureStatus {
  slot: number;
  err: any;
}

export class State {
  accounts: Map<string, Account>;
  blockhashes: Set<string>;
  currentBlockhash: string | null;
  slot: number;
  blockHeight: number;
  signatures: Map<string, SignatureStatus>;

  constructor() {
    this.accounts = new Map();
    this.blockhashes = new Set();
    this.currentBlockhash = null;
    this.slot = 0;
    this.blockHeight = 0;
    this.signatures = new Map();
    
    // Initialize with a blockhash
    this.generateBlockhash();
  }

  getAccount(pubkey: string | PublicKey): Account | null {
    const key = typeof pubkey === 'string' ? pubkey : pubkey.toBase58();
    return this.accounts.get(key) || null;
  }

  setAccount(pubkey: string | PublicKey, account: Partial<Account>): void {
    const key = typeof pubkey === 'string' ? pubkey : pubkey.toBase58();
    this.accounts.set(key, {
      lamports: account.lamports || 0,
      owner: account.owner || '11111111111111111111111111111111',
      data: account.data || Buffer.alloc(0),
      executable: account.executable || false,
      rentEpoch: account.rentEpoch || 0
    });
  }

  deleteAccount(pubkey: string | PublicKey): void {
    const key = typeof pubkey === 'string' ? pubkey : pubkey.toBase58();
    this.accounts.delete(key);
  }

  incrementSlot(): void {
    this.slot++;
    this.blockHeight++;
  }

  generateBlockhash(): string {
    const randomBytes = Buffer.alloc(32);
    for (let i = 0; i < 32; i++) {
      randomBytes[i] = Math.floor(Math.random() * 256);
    }
    const blockhash = bs58.encode(randomBytes);
    this.blockhashes.add(blockhash);
    this.currentBlockhash = blockhash;
    return blockhash;
  }

  isValidBlockhash(blockhash: string): boolean {
    return this.blockhashes.has(blockhash);
  }

  addSignature(signature: string, error: any = null): void {
    this.signatures.set(signature, {
      slot: this.slot,
      err: error
    });
  }

  getSignatureStatus(signature: string): SignatureStatus | null {
    return this.signatures.get(signature) || null;
  }
}

export const state = new State();
