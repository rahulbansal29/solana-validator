import { PublicKey } from '@solana/web3.js';
import bs58 from 'bs58';
import { state } from './state';
import { processTransaction } from './transaction-processor';
import { readU64LE, readU8, TOKEN_PROGRAM_ID } from './utils';

interface JsonRpcRequest {
  jsonrpc: string;
  id: number | string | null;
  method: string;
  params?: any[];
}

interface JsonRpcResponse {
  jsonrpc: string;
  id: number | string | null;
  result?: any;
  error?: {
    code: number;
    message: string;
  };
}

class RpcError extends Error {
  code: number;

  constructor(code: number, message: string) {
    super(message);
    this.code = code;
  }
}

function ensureArrayParams(params: unknown): any[] {
  if (params === undefined) {
    return [];
  }
  if (!Array.isArray(params)) {
    throw new RpcError(-32602, 'Invalid params: params must be an array');
  }
  return params;
}

function ensurePubkey(value: unknown, fieldName: string): string {
  if (typeof value !== 'string') {
    throw new RpcError(-32602, `Invalid params: ${fieldName} must be a base58 pubkey string`);
  }
  try {
    return new PublicKey(value).toBase58();
  } catch {
    throw new RpcError(-32602, `Invalid params: ${fieldName} is not a valid pubkey`);
  }
}

function ensureNonNegativeInteger(value: unknown, fieldName: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || !Number.isInteger(value) || value < 0) {
    throw new RpcError(-32602, `Invalid params: ${fieldName} must be a non-negative integer`);
  }
  return value;
}

function ensurePositiveInteger(value: unknown, fieldName: string): number {
  const parsed = ensureNonNegativeInteger(value, fieldName);
  if (parsed <= 0) {
    throw new RpcError(-32602, `Invalid params: ${fieldName} must be > 0`);
  }
  return parsed;
}

export async function handleRpcRequest(request: JsonRpcRequest): Promise<JsonRpcResponse> {
  if (!request || typeof request !== 'object' || Array.isArray(request)) {
    return {
      jsonrpc: '2.0',
      id: null,
      error: {
        code: -32600,
        message: 'Invalid request'
      }
    };
  }

  const { jsonrpc, id, method } = request;
  let params: any[];

  try {
    params = ensureArrayParams(request.params);
  } catch (error) {
    const rpcError = error as RpcError;
    return {
      jsonrpc: '2.0',
      id: id ?? null,
      error: {
        code: rpcError.code,
        message: rpcError.message
      }
    };
  }
  
  // Validate JSON-RPC 2.0
  if (jsonrpc !== '2.0' || (typeof method !== 'string' || method.length === 0)) {
    return {
      jsonrpc: '2.0',
      id: id ?? null,
      error: {
        code: -32600,
        message: 'Invalid request'
      }
    };
  }
  
  try {
    let result: any;
    
    switch (method) {
      case 'getVersion':
        result = await getVersion();
        break;
      case 'getSlot':
        result = await getSlot();
        break;
      case 'getBlockHeight':
        result = await getBlockHeight();
        break;
      case 'getHealth':
        result = await getHealth();
        break;
      case 'getLatestBlockhash':
        result = await getLatestBlockhash(params);
        break;
      case 'getBalance':
        result = await getBalance(params);
        break;
      case 'getAccountInfo':
        result = await getAccountInfo(params);
        break;
      case 'getMinimumBalanceForRentExemption':
        result = await getMinimumBalanceForRentExemption(params);
        break;
      case 'getTokenAccountBalance':
        result = await getTokenAccountBalance(params);
        break;
      case 'getTokenAccountsByOwner':
        result = await getTokenAccountsByOwner(params);
        break;
      case 'requestAirdrop':
        result = await requestAirdrop(params);
        break;
      case 'sendTransaction':
        result = await sendTransaction(params);
        break;
      case 'getSignatureStatuses':
        result = await getSignatureStatuses(params);
        break;
      default:
        return {
          jsonrpc: '2.0',
          id,
          error: {
            code: -32601,
            message: `Method not found: ${method}`
          }
        };
    }
    
    return {
      jsonrpc: '2.0',
      id: id ?? null,
      result
    };
  } catch (error: any) {
    if (error instanceof RpcError) {
      return {
        jsonrpc: '2.0',
        id: id ?? null,
        error: {
          code: error.code,
          message: error.message
        }
      };
    }

    return {
      jsonrpc: '2.0',
      id: id ?? null,
      error: {
        code: -32003,
        message: error.message || 'Transaction failed'
      }
    };
  }
}

async function getVersion(): Promise<any> {
  return {
    'solana-core': '1.18.0',
    'feature-set': 3488713414
  };
}

async function getSlot(): Promise<number> {
  return state.slot;
}

async function getBlockHeight(): Promise<number> {
  return state.blockHeight;
}

async function getHealth(): Promise<string> {
  return 'ok';
}

async function getLatestBlockhash(params: any[]): Promise<any> {
  if (params[0] !== undefined && (typeof params[0] !== 'object' || params[0] === null || Array.isArray(params[0]))) {
    throw new RpcError(-32602, 'Invalid params: config must be an object');
  }

  // Generate a new blockhash
  const blockhash = state.generateBlockhash();
  
  return {
    context: {
      slot: state.slot
    },
    value: {
      blockhash,
      lastValidBlockHeight: state.blockHeight + 150
    }
  };
}

async function getBalance(params: any[]): Promise<any> {
  const pubkey = ensurePubkey(params[0], 'pubkey');
  const account = state.getAccount(pubkey);
  
  return {
    context: {
      slot: state.slot
    },
    value: account ? account.lamports : 0
  };
}

async function getAccountInfo(params: any[]): Promise<any> {
  const pubkey = ensurePubkey(params[0], 'pubkey');
  const config = params[1];

  if (config !== undefined) {
    if (typeof config !== 'object' || config === null || Array.isArray(config)) {
      throw new RpcError(-32602, 'Invalid params: config must be an object');
    }
    if (config.encoding !== undefined && config.encoding !== 'base64') {
      throw new RpcError(-32602, 'Invalid params: only base64 encoding is supported');
    }
  }

  const account = state.getAccount(pubkey);
  
  if (!account) {
    return {
      context: {
        slot: state.slot
      },
      value: null
    };
  }
  
  return {
    context: {
      slot: state.slot
    },
    value: {
      data: [account.data.toString('base64'), 'base64'],
      executable: account.executable,
      lamports: account.lamports,
      owner: account.owner,
      rentEpoch: account.rentEpoch
    }
  };
}

async function getMinimumBalanceForRentExemption(params: any[]): Promise<number> {
  const dataSize = ensureNonNegativeInteger(params[0], 'dataSize');
  return (dataSize + 128) * 2;
}

async function getTokenAccountBalance(params: any[]): Promise<any> {
  const pubkey = ensurePubkey(params[0], 'pubkey');
  const account = state.getAccount(pubkey);
  
  if (!account) {
    throw new RpcError(-32602, 'Account does not exist');
  }
  
  if (account.owner !== TOKEN_PROGRAM_ID.toBase58() || account.data.length < 165) {
    throw new RpcError(-32602, 'Account is not a token account');
  }
  
  // Get mint to read decimals
  const mintPubkey = new PublicKey(account.data.slice(0, 32)).toBase58();
  const mintAccount = state.getAccount(mintPubkey);
  
  if (!mintAccount || mintAccount.data.length < 82) {
    throw new RpcError(-32602, 'Invalid mint account for token account');
  }
  
  const amount = readU64LE(account.data, 64);
  const decimals = readU8(mintAccount.data, 44);
  const uiAmount = Number(amount) / Math.pow(10, decimals);
  const uiAmountString = decimals === 0
    ? amount.toString()
    : uiAmount.toFixed(decimals).replace(/\.0+$/, '').replace(/(\.\d*?)0+$/, '$1');
  
  return {
    context: {
      slot: state.slot
    },
    value: {
      amount: amount.toString(),
      decimals,
      uiAmount,
      uiAmountString
    }
  };
}

async function getTokenAccountsByOwner(params: any[]): Promise<any> {
  const ownerPubkey = ensurePubkey(params[0], 'owner');
  const filter = params[1];
  const config = params[2];

  if (!filter || typeof filter !== 'object' || Array.isArray(filter)) {
    throw new RpcError(-32602, 'Invalid params: filter is required');
  }

  const hasMint = typeof filter.mint === 'string';
  const hasProgramId = typeof filter.programId === 'string';
  if ((hasMint && hasProgramId) || (!hasMint && !hasProgramId)) {
    throw new RpcError(-32602, 'Invalid params: filter must contain exactly one of mint or programId');
  }

  if (hasMint) {
    ensurePubkey(filter.mint, 'filter.mint');
  }
  if (hasProgramId) {
    ensurePubkey(filter.programId, 'filter.programId');
  }

  if (config !== undefined) {
    if (typeof config !== 'object' || config === null || Array.isArray(config)) {
      throw new RpcError(-32602, 'Invalid params: config must be an object');
    }
    if (config.encoding !== undefined && config.encoding !== 'base64') {
      throw new RpcError(-32602, 'Invalid params: only base64 encoding is supported');
    }
  }
  
  const results: any[] = [];
  
  for (const [pubkey, account] of state.accounts.entries()) {
    if (account.owner !== TOKEN_PROGRAM_ID.toBase58() || account.data.length < 165) {
      continue;
    }
    
    // Check if this is a token account
    const accountOwner = new PublicKey(account.data.slice(32, 64)).toBase58();
    
    if (accountOwner !== ownerPubkey) {
      continue;
    }
    
    // Apply filter
    if (filter.mint) {
      const mint = new PublicKey(account.data.slice(0, 32)).toBase58();
      if (mint !== filter.mint) {
        continue;
      }
    } else if (filter.programId) {
      if (account.owner !== filter.programId) {
        continue;
      }
    }
    
    results.push({
      pubkey,
      account: {
        data: [account.data.toString('base64'), 'base64'],
        executable: account.executable,
        lamports: account.lamports,
        owner: account.owner,
        rentEpoch: account.rentEpoch
      }
    });
  }
  
  return {
    context: {
      slot: state.slot
    },
    value: results
  };
}

async function requestAirdrop(params: any[]): Promise<string> {
  const pubkey = ensurePubkey(params[0], 'pubkey');
  const lamports = ensurePositiveInteger(params[1], 'lamports');
  
  let account = state.getAccount(pubkey);
  
  if (!account) {
    state.setAccount(pubkey, {
      lamports,
      owner: '11111111111111111111111111111111',
      data: Buffer.alloc(0),
      executable: false,
      rentEpoch: 0
    });
  } else {
    account.lamports += lamports;
  }
  
  // Generate a unique signature
  const randomBytes = Buffer.alloc(64);
  for (let i = 0; i < 64; i++) {
    randomBytes[i] = Math.floor(Math.random() * 256);
  }
  const signature = bs58.encode(randomBytes);
  
  state.incrementSlot();
  state.addSignature(signature, null);
  
  return signature;
}

async function sendTransaction(params: any[]): Promise<string> {
  if (typeof params[0] !== 'string' || params[0].length === 0) {
    throw new RpcError(-32602, 'Invalid params: missing encoded transaction');
  }

  if (params[1] !== undefined) {
    const config = params[1];
    if (typeof config !== 'object' || config === null || Array.isArray(config)) {
      throw new RpcError(-32602, 'Invalid params: config must be an object');
    }
    if (config.encoding !== undefined && config.encoding !== 'base64') {
      throw new RpcError(-32602, 'Invalid params: only base64 encoding is supported');
    }
  }
  
  const encodedTx = params[0];
  
  try {
    const signature = await processTransaction(encodedTx);
    return signature;
  } catch (error: any) {
    throw new RpcError(-32003, error.message || 'Transaction failed');
  }
}

async function getSignatureStatuses(params: any[]): Promise<any> {
  if (!params[0] || !Array.isArray(params[0])) {
    throw new RpcError(-32602, 'Invalid params: signatures must be an array');
  }
  
  const signatures = params[0];
  const statuses = signatures.map((sig: string) => {
    const status = state.getSignatureStatus(sig);
    
    if (!status) {
      return null;
    }
    
    return {
      slot: status.slot,
      confirmations: null,
      err: status.err,
      confirmationStatus: 'confirmed'
    };
  });
  
  return {
    context: {
      slot: state.slot
    },
    value: statuses
  };
}
