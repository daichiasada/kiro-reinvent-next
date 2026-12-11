/**
 * T-056 local-only reference-mode relay for Vite dev and `vite preview`.
 *
 * It exists because a real browser context has isolated storage: the owner
 * can publish in one context and open `/share/<uuid>` in another, and the
 * read-only viewer must still resolve the snapshot. This is test/dev
 * infrastructure only. It is not bundled into the web app, it has no AWS or
 * external dependency, and a production static host does not have it.
 *
 * Endpoints:
 *   POST /__local-share/sync          replace the relay's synthetic records
 *   GET  /__local-share/<id>          JSON envelope for the viewer loader
 *   GET  /share/<id>                  rewrite to the /share/ viewer HTML
 *   GET  /share/<id>/llms.txt         local AI index (text)
 *   GET  /share/<id>/index.md         local full Markdown (text)
 *   GET  /share/<id>/<day>.md         local day Markdown (text)
 *   GET  /share/<id>/index.json       local JSON index
 */

import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_BODY_BYTES = 24 * 1024 * 1024;
const MAX_RECORDS = 200;

const NOT_AVAILABLE_JA =
  'この共有は利用できません。取り消されたか、期限が切れた可能性があります。';
const NOT_AVAILABLE_EN =
  'This share is not available. It may have been revoked or expired.';
const NOT_AVAILABLE_TEXT = `${NOT_AVAILABLE_JA}\n${NOT_AVAILABLE_EN}\n`;

interface RelayShare {
  version: 1;
  id: string;
  title: string;
  description: string;
  createdAt: number;
  expiresAt: number | null;
  revokedAt: number | null;
  state: string;
  passcodeProtected: boolean;
  aiMarkdown: boolean;
  url: string;
  indexUrl?: string;
  markdownUrl?: string;
  doc: {
    schema: string;
    version: number;
    title: string;
    description: string;
    publishedAt: string;
    period: { from: string; to: string } | null;
    timezone: string;
    categories: Record<string, boolean>;
    counts: Record<string, number>;
    days: unknown[];
  };
  photos: Record<string, string>;
  markdown: string;
  llmsIndex: string;
  documents: Record<string, string>;
}

// One process-wide store shared by the dev server and the preview server.
const store = new Map<string, RelayShare>();

function headers(res: ServerResponse, type: string, status = 200): void {
  res.statusCode = status;
  res.setHeader('content-type', type);
  res.setHeader('cache-control', 'no-store');
  res.setHeader('x-robots-tag', 'noindex, nofollow');
  res.setHeader('referrer-policy', 'no-referrer');
  res.setHeader('x-content-type-options', 'nosniff');
}

function json(res: ServerResponse, status: number, body: unknown, head = false): void {
  headers(res, 'application/json; charset=utf-8', status);
  res.end(head ? undefined : JSON.stringify(body));
}

function text(res: ServerResponse, status: number, body: string, head = false): void {
  headers(res, 'text/plain; charset=utf-8', status);
  res.end(head ? undefined : body);
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isRelayShare(value: unknown): value is RelayShare {
  if (!isRecord(value) || value.version !== 1) return false;
  if (typeof value.id !== 'string' || !UUID_RE.test(value.id)) return false;
  if (typeof value.title !== 'string' || typeof value.createdAt !== 'number') return false;
  if (!isRecord(value.doc) || !Array.isArray(value.doc.days)) return false;
  if (typeof value.url !== 'string' || !value.url.startsWith('/share/')) return false;
  if (typeof value.passcodeProtected !== 'boolean' || typeof value.aiMarkdown !== 'boolean') {
    return false;
  }
  return true;
}

function isAvailable(share: RelayShare, now = Date.now()): boolean {
  if (share.revokedAt !== null) return false;
  if (share.state === 'revoked' || share.state === 'purge-pending') return false;
  if (share.expiresAt !== null && now >= share.expiresAt) return false;
  if (share.state === 'expired') return false;
  return true;
}

function emptyDoc(share: RelayShare): RelayShare['doc'] {
  return {
    schema: 'retranslate-share-doc',
    version: 1,
    title: '',
    description: '',
    publishedAt: '',
    period: null,
    timezone: 'America/Los_Angeles',
    categories: {
      sessions: false,
      photos: false,
      memos: false,
      summaries: false,
      places: false,
      history: false,
      captionText: false,
    },
    counts: {
      days: 0,
      sessions: 0,
      photos: 0,
      memos: 0,
      summaries: 0,
      captionText: 0,
      conversations: 0,
      places: 0,
    },
    days: [],
  };
}

/** Do not expose a passcode-protected snapshot through the relay. */
function publicRelayShare(share: RelayShare): RelayShare {
  if (!share.passcodeProtected) return share;
  return {
    ...share,
    doc: emptyDoc(share),
    photos: {},
    markdown: '',
    llmsIndex: '',
    documents: {},
  };
}

function sameOrigin(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

async function handle(req: IncomingMessage, res: ServerResponse, next: () => void): Promise<void> {
  const url = new URL(req.url ?? '/', 'http://local-share.invalid');
  let pathname: string;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    next();
    return;
  }

  if (pathname === '/__local-share/sync' && req.method === 'POST') {
    if (!sameOrigin(req)) {
      json(res, 403, { error: 'forbidden' });
      return;
    }
    try {
      const body = JSON.parse(await readBody(req)) as unknown;
      if (!isRecord(body) || !Array.isArray(body.shares)) {
        json(res, 400, { error: 'invalid-body' });
        return;
      }
      const shares = body.shares.filter(isRelayShare).slice(0, MAX_RECORDS);
      store.clear();
      for (const share of shares) store.set(share.id.toLowerCase(), share);
      json(res, 200, { ok: true, count: store.size });
    } catch {
      json(res, 400, { error: 'invalid-json' });
    }
    return;
  }

  const api = /^\/__local-share\/([0-9a-f-]{36})$/i.exec(pathname);
  if (api && req.method === 'GET') {
    const share = store.get(api[1].toLowerCase());
    if (!share) {
      json(res, 404, { error: 'not-found' });
      return;
    }
    json(res, 200, { share: publicRelayShare(share) });
    return;
  }

  const sharePath = /^\/share\/([0-9a-f-]{36})\/?(.*)$/i.exec(pathname);
  if (sharePath && (req.method === 'GET' || req.method === 'HEAD')) {
    const id = sharePath[1].toLowerCase();
    const rest = sharePath[2];
    const head = req.method === 'HEAD';
    if (rest === '') {
      // Let Vite's dev transform or preview static middleware serve the
      // separate read-only bundle.
      req.url = '/share/index.html';
      next();
      return;
    }
    const share = store.get(id);
    if (!share || !isAvailable(share)) {
      text(res, 410, NOT_AVAILABLE_TEXT, head);
      return;
    }
    if (share.passcodeProtected || !share.aiMarkdown) {
      text(res, 410, NOT_AVAILABLE_TEXT, head);
      return;
    }
    if (rest === 'llms.txt') {
      text(res, 200, share.llmsIndex, head);
      return;
    }
    if (rest === 'index.json') {
      const body = {
        id: share.id,
        title: share.title,
        period: share.doc.period,
        documents: Object.keys(share.documents),
        days: share.doc.days,
      };
      json(res, 200, body, head);
      return;
    }
    const document = share.documents[rest];
    if (document !== undefined) {
      text(res, 200, document, head);
      return;
    }
    text(res, 410, NOT_AVAILABLE_TEXT, head);
    return;
  }

  next();
}

export function localShareRelay(): Plugin {
  return {
    name: 'reinvent-next-local-share-relay',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        void handle(req, res, next);
      });
    },
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        void handle(req, res, next);
      });
    },
  };
}