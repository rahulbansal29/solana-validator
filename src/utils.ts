import { PublicKey } from '@solana/web3.js';
import nacl from 'tweetnacl';

export const SYSTEM_PROGRAM_ID = new PublicKey('11111111111111111111111111111111');
export const TOKEN_PROGRAM_ID = new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
export const ASSOCIATED_TOKEN_PROGRAM_ID = new PublicKey('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL');

export function verifySignature(
  message: Buffer,
  signature: Buffer,
  publicKey: Buffer
): boolean {
  try {
    return nacl.sign.detached.verify(message, signature, publicKey);
  } catch (e) {
    return false;
  }
}

export function readU8(buffer: Buffer, offset: number): number {
  return buffer.readUInt8(offset);
}

export function readU32LE(buffer: Buffer, offset: number): number {
  return buffer.readUInt32LE(offset);
}

export function readU64LE(buffer: Buffer, offset: number): bigint {
  return buffer.readBigUInt64LE(offset);
}

export function writeU8(buffer: Buffer, value: number, offset: number): void {
  buffer.writeUInt8(value, offset);
}

export function writeU32LE(buffer: Buffer, value: number, offset: number): void {
  buffer.writeUInt32LE(value, offset);
}

export function writeU64LE(buffer: Buffer, value: bigint, offset: number): void {
  buffer.writeBigUInt64LE(value, offset);
}

export async function findProgramAddress(
  seeds: (Buffer | Uint8Array)[],
  programId: PublicKey
): Promise<[PublicKey, number]> {
  let nonce = 255;
  let address: PublicKey | undefined;
  
  while (nonce >= 0) {
    try {
      const seedsWithNonce = [...seeds, Buffer.from([nonce])];
      address = await PublicKey.createProgramAddress(seedsWithNonce, programId);
      return [address, nonce];
    } catch (e) {
      nonce--;
    }
  }
  
  throw new Error('Unable to find a valid program address');
}
