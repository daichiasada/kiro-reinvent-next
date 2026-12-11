/**
 * Minimal local declaration for `node:http`.
 *
 * This repository intentionally has no @types/node dependency (only
 * TypeScript is installed), so the test-only adapter declares the small
 * surface it uses. Remove this file if @types/node is added later.
 */
declare module 'node:http' {
  export interface IncomingMessage {
    method?: string;
    url?: string;
    headers: Record<string, string | string[] | undefined>;
    socket: { remoteAddress?: string };
    on(event: 'data', listener: (chunk: Uint8Array) => void): unknown;
    on(event: 'end', listener: () => void): unknown;
    on(event: 'error', listener: (error: Error) => void): unknown;
    destroy(): void;
  }

  export interface ServerResponse {
    writeHead(status: number, headers?: Record<string, string>): void;
    end(body?: string): void;
  }

  export interface Server {
    listen(port: number, host: string, callback: () => void): void;
    close(callback?: (error?: Error) => void): void;
    closeAllConnections?(): void;
    address(): { address: string; family: string; port: number } | null;
    on(event: 'error', listener: (error: Error) => void): unknown;
  }

  export function createServer(
    handler: (request: IncomingMessage, response: ServerResponse) => void,
  ): Server;
}