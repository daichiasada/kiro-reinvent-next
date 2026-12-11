/**
 * Local Node HTTP adapter for the read-only MCP server (T-030).
 *
 * This is a test/development adapter, not a public deployment. It:
 * - binds only to a loopback address (default 127.0.0.1, random port);
 * - applies a simple in-memory token-bucket rate limit per token hash or IP;
 * - logs only timestamp, HTTP method, status, and duration — never tokens,
 *   Authorization headers, request bodies, tool arguments, or content;
 * - delegates all MCP semantics to the pure handler in server.ts.
 *
 * Lambda note: an in-memory limiter is per process/container. Lambda
 * instance limits are per container, so this is not a global limit. The
 * production wrapper must add an account-level guard (for example API
 * Gateway/WAF rate limits or a DynamoDB daily counter) before deployment.
 */

import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';

import {
  createMcpRequestHandler,
  extractBearerToken,
  type McpHttpResponse,
} from './server.ts';
import { hashToken } from './tokens.ts';
import type { McpStore } from './types.ts';

export interface TokenBucketOptions {
  /** Maximum burst size. Default 60. */
  capacity?: number;
  /** Refill rate in tokens per second. Default 1. */
  refillPerSecond?: number;
  /** Maximum tracked keys before old buckets are dropped. Default 10,000. */
  maxBuckets?: number;
  now?: () => number;
}

interface Bucket {
  tokens: number;
  updatedAt: number;
}

/** A small in-memory token bucket. It is per process, not global. */
export class TokenBucketRateLimiter {
  readonly capacity: number;
  readonly refillPerSecond: number;
  private readonly maxBuckets: number;
  private readonly now: () => number;
  private readonly buckets = new Map<string, Bucket>();

  constructor(options: TokenBucketOptions = {}) {
    const capacity = options.capacity ?? 60;
    const refillPerSecond = options.refillPerSecond ?? 1;
    if (!Number.isFinite(capacity) || capacity <= 0) {
      throw new Error('Token bucket capacity must be positive');
    }
    if (!Number.isFinite(refillPerSecond) || refillPerSecond < 0) {
      throw new Error('Token bucket refillPerSecond must be non-negative');
    }
    this.capacity = capacity;
    this.refillPerSecond = refillPerSecond;
    this.maxBuckets = options.maxBuckets ?? 10_000;
    this.now = options.now ?? (() => Date.now());
  }

  consume(key: string): { allowed: boolean; retryAfterSeconds: number } {
    const now = this.now();
    let bucket = this.buckets.get(key);
    if (!bucket) {
      if (this.buckets.size >= this.maxBuckets) {
        const oldest = this.buckets.keys().next().value;
        if (oldest !== undefined) this.buckets.delete(oldest);
      }
      bucket = { tokens: this.capacity, updatedAt: now };
      this.buckets.set(key, bucket);
    } else {
      const elapsedSeconds = Math.max(0, now - bucket.updatedAt) / 1_000;
      bucket.tokens = Math.min(
        this.capacity,
        bucket.tokens + elapsedSeconds * this.refillPerSecond,
      );
      bucket.updatedAt = now;
    }

    if (bucket.tokens >= 1) {
      bucket.tokens -= 1;
      return { allowed: true, retryAfterSeconds: 0 };
    }
    const retryAfterSeconds =
      this.refillPerSecond > 0
        ? Math.max(1, Math.ceil((1 - bucket.tokens) / this.refillPerSecond))
        : 60;
    return { allowed: false, retryAfterSeconds };
  }
}

export interface McpNodeAdapterOptions {
  store: McpStore;
  /** Loopback only. Default 127.0.0.1. */
  host?: string;
  /** Default 0 (random free port). */
  port?: number;
  maxResponseBytes?: number;
  maxRequestBodyBytes?: number;
  serverInfo?: { name: string; version: string };
  rateLimit?: TokenBucketOptions | false;
  /** Receives one safe JSON line per request. No token or content is included. */
  logger?: (line: string) => void;
  now?: () => number;
}

export interface RunningMcpNodeAdapter {
  host: string;
  port: number;
  url: string;
  close(): Promise<void>;
}

const BASE_HEADERS: Record<string, string> = {
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
};

function errorResponse(
  status: number,
  code: number,
  message: string,
  data?: unknown,
  extraHeaders: Record<string, string> = {},
): McpHttpResponse {
  return {
    status,
    headers: {
      ...BASE_HEADERS,
      'content-type': 'application/json; charset=utf-8',
      ...extraHeaders,
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: null,
      error: { code, message, ...(data !== undefined ? { data } : {}) },
    }),
  };
}

interface BodyReadResult {
  tooLarge: boolean;
  text: string;
}

function readBody(request: IncomingMessage, maxBytes: number): Promise<BodyReadResult> {
  return new Promise((resolve, reject) => {
    const chunks: Uint8Array[] = [];
    let length = 0;
    let tooLarge = false;
    let settled = false;
    request.on('data', (chunk: Uint8Array) => {
      if (tooLarge) return;
      length += chunk.byteLength;
      if (length > maxBytes) {
        tooLarge = true;
        chunks.length = 0;
        return;
      }
      chunks.push(chunk);
    });
    request.on('end', () => {
      if (settled) return;
      settled = true;
      if (tooLarge) {
        resolve({ tooLarge: true, text: '' });
        return;
      }
      const all = new Uint8Array(length);
      let offset = 0;
      for (const chunk of chunks) {
        all.set(chunk, offset);
        offset += chunk.byteLength;
      }
      resolve({ tooLarge: false, text: new TextDecoder().decode(all) });
    });
    request.on('error', (error: Error) => {
      if (settled) return;
      settled = true;
      reject(error);
    });
  });
}

/**
 * Start the loopback-only test adapter on a random (or supplied) port.
 * No external network access is used by the adapter or its tests.
 */
export async function startMcpNodeAdapter(
  options: McpNodeAdapterOptions,
): Promise<RunningMcpNodeAdapter> {
  const host = options.host ?? '127.0.0.1';
  const port = options.port ?? 0;
  if (!['127.0.0.1', 'localhost', '::1'].includes(host)) {
    throw new Error('The local MCP test adapter only binds to a loopback address');
  }
  if (!Number.isInteger(port) || port < 0 || port > 65_535) {
    throw new Error('The local MCP test adapter port is invalid');
  }

  const maxRequestBodyBytes = options.maxRequestBodyBytes ?? 128 * 1024;
  const now = options.now ?? (() => Date.now());
  const logger = options.logger ?? ((line: string) => console.log(line));
  const limiter =
    options.rateLimit === false
      ? undefined
      : new TokenBucketRateLimiter({ ...(options.rateLimit ?? {}), now });
  const handler = createMcpRequestHandler({
    store: options.store,
    ...(options.maxResponseBytes !== undefined
      ? { maxResponseBytes: options.maxResponseBytes }
      : {}),
    maxRequestBodyBytes,
    ...(options.serverInfo !== undefined ? { serverInfo: options.serverInfo } : {}),
    now,
  });

  const server = createServer((request: IncomingMessage, response: ServerResponse) => {
    void (async () => {
      const startedAt = now();
      let status = 500;
      try {
        const body = await readBody(request, maxRequestBodyBytes);
        if (body.tooLarge) {
          const tooLarge = errorResponse(
            413,
            -32600,
            'Request body is too large',
          );
          status = tooLarge.status;
          response.writeHead(tooLarge.status, tooLarge.headers);
          response.end(tooLarge.body);
          return;
        }

        if (limiter) {
          const bearer = extractBearerToken(request.headers);
          const key = bearer.token
            ? `token:${await hashToken(bearer.token)}`
            : `ip:${request.socket.remoteAddress ?? 'unknown'}`;
          const decision = limiter.consume(key);
          if (!decision.allowed) {
            const limited = errorResponse(
              429,
              -32029,
              'Rate limit exceeded',
              { retryAfterSeconds: decision.retryAfterSeconds },
              { 'retry-after': String(decision.retryAfterSeconds) },
            );
            status = limited.status;
            response.writeHead(limited.status, limited.headers);
            response.end(limited.body);
            return;
          }
        }

        const result = await handler({
          method: request.method ?? 'GET',
          headers: request.headers,
          body: body.text,
          ...(request.url !== undefined ? { path: request.url } : {}),
        });
        status = result.status;
        response.writeHead(result.status, result.headers);
        response.end(result.body);
      } catch {
        const internal = errorResponse(500, -32603, 'Internal error');
        status = internal.status;
        response.writeHead(internal.status, internal.headers);
        response.end(internal.body);
      } finally {
        // Deliberately no URL, query, headers, token, body, tool arguments,
        // or response content. This is the only log line the adapter emits.
        logger(
          JSON.stringify({
            ts: new Date(now()).toISOString(),
            method: request.method ?? 'UNKNOWN',
            status,
            durationMs: Math.max(0, now() - startedAt),
          }),
        );
      }
    })();
  });

  await new Promise<void>((resolve, reject) => {
    server.on('error', (error: Error) => reject(error));
    server.listen(port, host, () => resolve());
  });

  const address = server.address();
  if (!address) {
    server.close();
    throw new Error('The local MCP test adapter did not bind a port');
  }

  return {
    host,
    port: address.port,
    url: `http://${host}:${address.port}`,
    close: async () => {
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections?.();
      });
    },
  };
}