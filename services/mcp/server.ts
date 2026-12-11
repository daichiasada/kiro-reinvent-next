/**
 * Pure Streamable HTTP MCP handler (T-030).
 *
 * This module has no Node HTTP or AWS dependency. It accepts a small request
 * shape (method, headers, body) and returns status/headers/body, so the same
 * code can later be wrapped by a Lambda Function URL handler or by the local
 * Node adapter used in tests.
 *
 * Transport rules implemented here:
 * - JSON-RPC 2.0 over POST with application/json;
 * - initialize / notifications/initialized / ping;
 * - tools/list / tools/call and prompts/list / prompts/get;
 * - protocol version negotiation;
 * - GET (and other methods) -> 405, no SSE, no CORS;
 * - bearer token required on every request; owner comes only from the token
 *   record, never from the body or the URL.
 */

import { getPrompt, listPrompts, McpPromptInputError } from './prompts.ts';
import { authenticateToken } from './tokens.ts';
import {
  callTool,
  McpToolInputError,
  McpUnknownToolError,
  TOOL_DEFINITIONS,
} from './tools.ts';
import type { McpStore } from './types.ts';

export const MCP_PROTOCOL_VERSIONS: readonly string[] = [
  '2025-06-18',
  '2025-03-26',
  '2024-11-05',
];
export const LATEST_MCP_PROTOCOL_VERSION = MCP_PROTOCOL_VERSIONS[0];
export const DEFAULT_MAX_REQUEST_BODY_BYTES = 128 * 1024;
export const DEFAULT_SERVER_INFO = {
  name: 'reinvent-companion-readonly',
  version: '0.1.0',
} as const;

export const JSON_RPC_PARSE_ERROR = -32700;
export const JSON_RPC_INVALID_REQUEST = -32600;
export const JSON_RPC_METHOD_NOT_FOUND = -32601;
export const JSON_RPC_INVALID_PARAMS = -32602;
export const JSON_RPC_INTERNAL_ERROR = -32603;
export const JSON_RPC_UNAUTHORIZED = -32001;

export interface McpHttpRequest {
  method: string;
  headers: Record<string, string | string[] | undefined>;
  /** UTF-8 decoded request body. */
  body?: string;
  /** Path is informational only; it never selects an owner. */
  path?: string;
}

export interface McpHttpResponse {
  status: number;
  headers: Record<string, string>;
  body?: string;
}

export interface McpServerOptions {
  store: McpStore;
  maxResponseBytes?: number;
  maxRequestBodyBytes?: number;
  serverInfo?: { name: string; version: string };
  now?: () => number;
}

type JsonRpcId = string | number | null;
type Row = Record<string, unknown>;

const isRecord = (value: unknown): value is Row =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const hasOwn = (value: Row, key: string): boolean =>
  Object.prototype.hasOwnProperty.call(value, key);

const clip = (value: string, max: number): string =>
  value.length > max ? value.slice(0, max) : value;

const BASE_HEADERS: Record<string, string> = {
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
};

function jsonResponse(
  status: number,
  payload: unknown,
  extraHeaders: Record<string, string> = {},
): McpHttpResponse {
  return {
    status,
    headers: {
      ...BASE_HEADERS,
      'content-type': 'application/json; charset=utf-8',
      ...extraHeaders,
    },
    body: JSON.stringify(payload),
  };
}

function emptyResponse(
  status: number,
  extraHeaders: Record<string, string> = {},
): McpHttpResponse {
  return { status, headers: { ...BASE_HEADERS, ...extraHeaders } };
}

function errorResponse(
  status: number,
  id: JsonRpcId,
  code: number,
  message: string,
  data?: unknown,
  extraHeaders: Record<string, string> = {},
): McpHttpResponse {
  return jsonResponse(
    status,
    {
      jsonrpc: '2.0',
      id,
      error: {
        code,
        message,
        ...(data !== undefined ? { data } : {}),
      },
    },
    extraHeaders,
  );
}

function resultResponse(id: JsonRpcId, result: unknown): McpHttpResponse {
  return jsonResponse(200, { jsonrpc: '2.0', id, result });
}

function headerValue(
  headers: Record<string, string | string[] | undefined>,
  name: string,
): string | undefined {
  const direct = headers[name] ?? headers[name.toLowerCase()];
  const key =
    direct !== undefined
      ? undefined
      : Object.keys(headers).find((candidate) => candidate.toLowerCase() === name.toLowerCase());
  const value = direct ?? (key !== undefined ? headers[key] : undefined);
  if (Array.isArray(value)) return value.length === 1 ? value[0] : undefined;
  return typeof value === 'string' ? value : undefined;
}

export interface BearerTokenExtraction {
  present: boolean;
  malformed?: boolean;
  token?: string;
}

/** Extract `Authorization: Bearer <token>`. The token is never logged. */
export function extractBearerToken(
  headers: Record<string, string | string[] | undefined>,
): BearerTokenExtraction {
  const value = headerValue(headers, 'authorization');
  if (value === undefined) return { present: false };
  const match = /^Bearer ([^\s]+)$/i.exec(value.trim());
  if (!match) return { present: true, malformed: true };
  return { present: true, token: match[1] };
}

function isJsonContentType(value: string | undefined): boolean {
  if (value === undefined) return false;
  return value.split(';')[0].trim().toLowerCase() === 'application/json';
}

function negotiateProtocolVersion(requested: unknown): string | undefined {
  if (typeof requested !== 'string' || requested.length === 0) return undefined;
  return MCP_PROTOCOL_VERSIONS.includes(requested) ? requested : LATEST_MCP_PROTOCOL_VERSION;
}

function toolResultContent(payload: unknown): {
  content: Array<{ type: 'text'; text: string }>;
} {
  return {
    content: [
      {
        type: 'text',
        // JSON.stringify keeps Japanese text readable; pretty printing makes
        // the payload friendlier to MCP clients and to humans.
        text: JSON.stringify(payload, null, 2),
      },
    ],
  };
}

/**
 * Create the pure MCP request handler.
 *
 * The returned function is safe to call concurrently. It keeps no session
 * state, performs no network access, and writes no logs. The caller (Node
 * adapter or Lambda wrapper) owns logging and transport-level limits.
 */
export function createMcpRequestHandler(
  options: McpServerOptions,
): (request: McpHttpRequest) => Promise<McpHttpResponse> {
  if (!options || !options.store) throw new Error('McpServerOptions.store is required');
  const maxResponseBytes = options.maxResponseBytes;
  const maxRequestBodyBytes =
    options.maxRequestBodyBytes ?? DEFAULT_MAX_REQUEST_BODY_BYTES;
  const serverInfo = options.serverInfo ?? DEFAULT_SERVER_INFO;
  const now = options.now ?? (() => Date.now());

  if (
    maxResponseBytes !== undefined &&
    (!Number.isInteger(maxResponseBytes) || maxResponseBytes <= 0)
  ) {
    throw new Error('maxResponseBytes must be a positive integer');
  }
  if (!Number.isInteger(maxRequestBodyBytes) || maxRequestBodyBytes <= 0) {
    throw new Error('maxRequestBodyBytes must be a positive integer');
  }

  return async (request: McpHttpRequest): Promise<McpHttpResponse> => {
    const method = typeof request.method === 'string' ? request.method.toUpperCase() : '';

    // Streamable HTTP: this server does not offer a GET SSE stream.
    if (method === 'GET') {
      return errorResponse(
        405,
        null,
        JSON_RPC_INVALID_REQUEST,
        'Method not allowed. Use POST for JSON-RPC requests.',
        undefined,
        { allow: 'POST' },
      );
    }
    if (method !== 'POST') {
      return errorResponse(
        405,
        null,
        JSON_RPC_INVALID_REQUEST,
        'Method not allowed. Use POST for JSON-RPC requests.',
        undefined,
        { allow: 'POST' },
      );
    }

    // Authentication precedes parsing. The owner is derived only from the
    // token record; body and path are never consulted for identity.
    const bearer = extractBearerToken(request.headers ?? {});
    if (!bearer.present) {
      return errorResponse(
        401,
        null,
        JSON_RPC_UNAUTHORIZED,
        'A bearer token is required',
        { reason: 'missing' },
        { 'www-authenticate': 'Bearer realm="mcp"' },
      );
    }
    if (bearer.malformed || bearer.token === undefined) {
      return errorResponse(
        401,
        null,
        JSON_RPC_UNAUTHORIZED,
        'The Authorization header must be: Bearer <token>',
        { reason: 'malformed' },
        { 'www-authenticate': 'Bearer realm="mcp", error="invalid_token"' },
      );
    }
    let auth: Awaited<ReturnType<typeof authenticateToken>>;
    try {
      auth = await authenticateToken(options.store, bearer.token, now());
    } catch {
      return errorResponse(500, null, JSON_RPC_INTERNAL_ERROR, 'Internal error');
    }
    if (!auth.ok) {
      return errorResponse(
        401,
        null,
        JSON_RPC_UNAUTHORIZED,
        auth.message,
        { reason: auth.reason },
        { 'www-authenticate': 'Bearer realm="mcp", error="invalid_token"' },
      );
    }

    if (!isJsonContentType(headerValue(request.headers ?? {}, 'content-type'))) {
      return errorResponse(
        415,
        null,
        JSON_RPC_INVALID_REQUEST,
        'Content-Type must be application/json',
      );
    }

    const body = request.body ?? '';
    if (new TextEncoder().encode(body).length > maxRequestBodyBytes) {
      return errorResponse(
        413,
        null,
        JSON_RPC_INVALID_REQUEST,
        'Request body is too large',
      );
    }

    let payload: unknown;
    try {
      payload = JSON.parse(body);
    } catch {
      return errorResponse(400, null, JSON_RPC_PARSE_ERROR, 'Parse error: invalid JSON');
    }

    if (Array.isArray(payload)) {
      return errorResponse(
        200,
        null,
        JSON_RPC_INVALID_REQUEST,
        'JSON-RPC batching is not supported',
      );
    }
    if (!isRecord(payload) || payload.jsonrpc !== '2.0' || typeof payload.method !== 'string') {
      return errorResponse(200, null, JSON_RPC_INVALID_REQUEST, 'Invalid JSON-RPC request');
    }

    const hasId = hasOwn(payload, 'id');
    const rawId = hasId ? payload.id : null;
    const validId =
      rawId === null ||
      typeof rawId === 'string' ||
      (typeof rawId === 'number' && Number.isFinite(rawId));
    if (!validId) {
      return errorResponse(200, null, JSON_RPC_INVALID_REQUEST, 'Invalid JSON-RPC id');
    }
    const id = rawId as JsonRpcId;
    const methodName = payload.method;

    // Notifications have no response body. The initialized notification is
    // acknowledged at the HTTP level with 202, as required by Streamable HTTP.
    if (!hasId) {
      return emptyResponse(202);
    }

    if (methodName === 'notifications/initialized' || methodName === 'notifications/cancelled') {
      return resultResponse(id, {});
    }

    if (methodName === 'initialize') {
      if (!isRecord(payload.params)) {
        return errorResponse(200, id, JSON_RPC_INVALID_PARAMS, 'initialize params are required');
      }
      const protocolVersion = negotiateProtocolVersion(payload.params.protocolVersion);
      if (!protocolVersion) {
        return errorResponse(
          200,
          id,
          JSON_RPC_INVALID_PARAMS,
          'initialize requires a protocolVersion string',
        );
      }
      return resultResponse(id, {
        protocolVersion,
        capabilities: {
          tools: { listChanged: false },
          prompts: { listChanged: false },
        },
        serverInfo,
        instructions:
          '読み取り専用の re:Invent 記録 MCP です。個人トークンの所有者のデータだけを返します。write_trip_report プロンプトで日本語レポートを作成できます。',
      });
    }

    if (methodName === 'ping') {
      return resultResponse(id, {});
    }

    if (methodName === 'tools/list') {
      return resultResponse(id, { tools: TOOL_DEFINITIONS });
    }

    if (methodName === 'tools/call') {
      if (!isRecord(payload.params)) {
        return errorResponse(200, id, JSON_RPC_INVALID_PARAMS, 'tools/call params are required');
      }
      const toolName = payload.params.name;
      if (typeof toolName !== 'string' || toolName.length === 0 || toolName.length > 200) {
        return errorResponse(200, id, JSON_RPC_INVALID_PARAMS, 'tools/call requires a tool name');
      }
      try {
        const outcome = await callTool(
          {
            store: options.store,
            identityId: auth.identityId,
            ...(maxResponseBytes !== undefined ? { maxResponseBytes } : {}),
          },
          toolName,
          payload.params.arguments,
        );
        if (outcome.isError) {
          return resultResponse(id, {
            content: [{ type: 'text', text: outcome.message }],
            isError: true,
          });
        }
        return resultResponse(id, toolResultContent(outcome.payload));
      } catch (error) {
        if (error instanceof McpUnknownToolError) {
          return errorResponse(
            200,
            id,
            JSON_RPC_INVALID_PARAMS,
            `Unknown tool: ${clip(toolName, 200)}`,
          );
        }
        if (error instanceof McpToolInputError) {
          return errorResponse(200, id, JSON_RPC_INVALID_PARAMS, error.message);
        }
        // Do not leak internal error text, storage values, or tokens.
        return errorResponse(200, id, JSON_RPC_INTERNAL_ERROR, 'Internal error');
      }
    }

    if (methodName === 'prompts/list') {
      return resultResponse(id, listPrompts());
    }

    if (methodName === 'prompts/get') {
      if (!isRecord(payload.params)) {
        return errorResponse(200, id, JSON_RPC_INVALID_PARAMS, 'prompts/get params are required');
      }
      const promptName = payload.params.name;
      if (typeof promptName !== 'string' || promptName.length === 0) {
        return errorResponse(
          200,
          id,
          JSON_RPC_INVALID_PARAMS,
          'prompts/get requires a prompt name',
        );
      }
      try {
        return resultResponse(id, getPrompt(promptName, payload.params.arguments));
      } catch (error) {
        if (error instanceof McpPromptInputError) {
          return errorResponse(200, id, JSON_RPC_INVALID_PARAMS, error.message);
        }
        return errorResponse(200, id, JSON_RPC_INTERNAL_ERROR, 'Internal error');
      }
    }

    return errorResponse(
      200,
      id,
      JSON_RPC_METHOD_NOT_FOUND,
      `Method not found: ${clip(methodName, 200)}`,
    );
  };
}