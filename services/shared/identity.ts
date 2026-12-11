/**
 * Cognito identity mapping for re:Invent Companion Next (T-022).
 *
 * The data plane is scoped by the *existing* Cognito identity ID, never by the
 * user-pool `sub` and never by a caller-supplied owner. The only caller input
 * accepted here is the signed-in user's user-pool ID token.
 *
 * Security model:
 * - `identityIdFromIdToken` is a JWT *shape* parser. Despite its historical
 *   name it does NOT produce a Cognito identity ID and does NOT verify the
 *   signature, `exp`/`nbf`, issuer, audience, or `token_use`. Authentication
 *   belongs to Cognito (GetId) or a server-side JWT authorizer. Never use the
 *   extracted claims as proof of identity.
 * - `CognitoGetIdProvider` sends that ID token to the Cognito Identity JSON
 *   API (`GetId`). Cognito validates the token and returns the existing
 *   identity ID; that validated response is the only identity ID returned.
 * - No method accepts an identity ID or owner from a request body. The
 *   provider rejects token bags that carry `identityId`/`owner`/`sub` fields,
 *   and `ownPrefix` refuses a prefix that names a different identity ID.
 * - No AWS SDK, no storage, no deployment. Tests inject `fetch`; this module
 *   is never exercised against live AWS in this task.
 */

/** The only credential accepted by the identity provider. */
export interface AuthTokens {
  /** Cognito user-pool ID token (JWT). An access token is not a substitute. */
  idToken: string;
}

/** Claims extracted from an ID token without authenticating it. */
export interface IdTokenClaims {
  sub: string;
  aud: string;
  iss: string;
}

/** Server-side resolver from a signed-in user's token to an identity ID. */
export interface IdentityProvider {
  /**
   * Resolve the caller's existing Cognito identity ID from their ID token.
   * Implementations must not accept a caller-provided identity ID or owner.
   */
  getIdentityId(tokens: AuthTokens): Promise<string>;
}

export type IdentityErrorCode =
  | 'invalid-config'
  | 'invalid-token'
  | 'invalid-identity'
  | 'invalid-prefix'
  | 'timeout'
  | 'network'
  | 'http'
  | 'invalid-response';

/** Error with a stable code so callers can handle failures without parsing text. */
export class IdentityError extends Error {
  readonly code: IdentityErrorCode;
  readonly status?: number;

  constructor(
    code: IdentityErrorCode,
    message: string,
    options: { status?: number; cause?: unknown } = {},
  ) {
    super(message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = 'IdentityError';
    this.code = code;
    this.status = options.status;
  }
}

export const DEFAULT_GET_ID_TIMEOUT_MS = 5_000;
export const MAX_GET_ID_TIMEOUT_MS = 30_000;

const MAX_ID_TOKEN_CHARS = 32_768;
const MAX_IDENTITY_ID_CHARS = 128;
const MAX_PREFIX_CHARS = 512;

const REGION_SOURCE = String.raw`[a-z]{2}(?:-[a-z]+)+-\d+`;
const UUID_SOURCE = String.raw`[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}`;
const REGION_RE = new RegExp(`^${REGION_SOURCE}$`);
const IDENTITY_RE = new RegExp(`^${REGION_SOURCE}:${UUID_SOURCE}$`);
const IDENTITY_IN_TEXT_RE = new RegExp(`${REGION_SOURCE}:${UUID_SOURCE}`, 'g');
const USER_POOL_RE = new RegExp(`^${REGION_SOURCE}_[A-Za-z0-9]+$`);
const BASE64URL_RE = /^[A-Za-z0-9_-]+$/;

/**
 * Fields that must never be accepted from a request body or caller-provided
 * owner. They are ignored nowhere: their presence is rejected outright.
 */
const CALLER_IDENTITY_FIELDS = [
  'identityId',
  'identityID',
  'identity_id',
  'owner',
  'ownerId',
  'owner_id',
  'sub',
] as const;

type Row = Record<string, unknown>;

const isRecord = (value: unknown): value is Row =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * True only for the canonical Cognito `region:uuid` identity-id shape.
 *
 * This validates shape only. It does not prove that the identity belongs to
 * the caller; the caller must use the ID returned by `CognitoGetIdProvider`.
 */
export function isValidIdentityId(id: unknown): id is string {
  return (
    typeof id === 'string' &&
    id.length > 0 &&
    id.length <= MAX_IDENTITY_ID_CHARS &&
    IDENTITY_RE.test(id)
  );
}

function decodeJwtJson(segment: string, part: 'header' | 'payload'): unknown {
  let json: string;
  try {
    const base64 = segment.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
    const binary = globalThis.atob(padded);
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    json = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch (cause) {
    throw new IdentityError('invalid-token', `ID token ${part} is not valid base64url JSON`, {
      cause,
    });
  }

  try {
    return JSON.parse(json) as unknown;
  } catch (cause) {
    throw new IdentityError('invalid-token', `ID token ${part} is not valid JSON`, { cause });
  }
}

/**
 * Extract `sub`, `aud`, and `iss` from a user-pool ID token's JWT shape.
 *
 * This is extraction only. It does NOT verify the JWT signature, expiry,
 * issuer, audience, or `token_use`, and it does NOT return a Cognito identity
 * ID. Signature and claim validation belong to Cognito GetId or to a
 * server-side JWT authorizer; never use these values as proof of identity.
 *
 * A missing `aud` is rejected intentionally: the old app verified that
 * Cognito GetId accepts the user's ID token while an access token is rejected
 * for lacking an `aud` claim.
 */
export function identityIdFromIdToken(idToken: unknown): IdTokenClaims {
  if (typeof idToken !== 'string' || idToken.length === 0) {
    throw new IdentityError('invalid-token', 'A Cognito ID token is required');
  }
  if (idToken.length > MAX_ID_TOKEN_CHARS) {
    throw new IdentityError('invalid-token', 'ID token is too long');
  }
  if (idToken.trim() !== idToken) {
    throw new IdentityError('invalid-token', 'ID token must not contain surrounding whitespace');
  }

  const parts = idToken.split('.');
  if (parts.length !== 3 || parts.some((part) => part.length === 0)) {
    throw new IdentityError('invalid-token', 'ID token must have three non-empty JWT segments');
  }
  if (!parts.every((part) => BASE64URL_RE.test(part))) {
    throw new IdentityError('invalid-token', 'ID token segments must be base64url');
  }

  const header = decodeJwtJson(parts[0], 'header');
  if (!isRecord(header) || typeof header.alg !== 'string' || header.alg.length === 0) {
    throw new IdentityError('invalid-token', 'ID token header is missing a signing algorithm');
  }

  const payload = decodeJwtJson(parts[1], 'payload');
  if (!isRecord(payload)) {
    throw new IdentityError('invalid-token', 'ID token payload must be a JSON object');
  }

  const { sub, aud, iss } = payload;
  if (typeof sub !== 'string' || sub.length === 0 || sub.length > 256) {
    throw new IdentityError('invalid-token', 'ID token payload is missing a valid sub claim');
  }
  if (typeof aud !== 'string' || aud.length === 0 || aud.length > 256) {
    throw new IdentityError('invalid-token', 'ID token payload is missing a valid aud claim');
  }
  if (typeof iss !== 'string' || iss.length === 0 || iss.length > 512) {
    throw new IdentityError('invalid-token', 'ID token payload is missing a valid iss claim');
  }

  return { sub, aud, iss };
}

function assertNoCallerIdentity(tokens: object): void {
  for (const field of CALLER_IDENTITY_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(tokens, field)) {
      throw new IdentityError(
        'invalid-token',
        `AuthTokens must not carry a caller-supplied ${field}; Cognito derives the identity from the ID token`,
      );
    }
  }
}

/**
 * Build an owner-scoped S3-style prefix such as `backup/<identityId>/`.
 *
 * - `identityId` must be the validated value returned by
 *   `CognitoGetIdProvider`; it must not come from a request body.
 * - `prefix` is a relative namespace (`backup`, `share`, `exports/2026`) or a
 *   namespace already ending in the caller's own identity ID.
 * - Empty prefixes, traversal (`..`), absolute/URL-like paths, and prefixes
 *   that name a different identity ID are rejected. This is the guard that
 *   prevents one-click access to another user's prefix.
 */
export function ownPrefix(identityId: string, prefix: string): string {
  if (!isValidIdentityId(identityId)) {
    throw new IdentityError(
      'invalid-identity',
      'A valid Cognito identity id (region:uuid) is required for an owner prefix',
    );
  }
  if (typeof prefix !== 'string') {
    throw new IdentityError('invalid-prefix', 'Owner prefix must be a string');
  }
  if (prefix.length === 0) {
    throw new IdentityError('invalid-prefix', 'Owner prefix must not be empty');
  }
  if (prefix.length > MAX_PREFIX_CHARS) {
    throw new IdentityError('invalid-prefix', 'Owner prefix is too long');
  }
  if (prefix.trim() !== prefix) {
    throw new IdentityError(
      'invalid-prefix',
      'Owner prefix must not have leading or trailing whitespace',
    );
  }
  if (prefix.includes('..')) {
    throw new IdentityError('invalid-prefix', 'Owner prefix must not contain ".."');
  }
  if (prefix.includes('\\')) {
    throw new IdentityError('invalid-prefix', 'Owner prefix must not contain a backslash');
  }
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(prefix)) {
    throw new IdentityError('invalid-prefix', 'Owner prefix must not contain control characters');
  }
  if (prefix.includes('?') || prefix.includes('#')) {
    throw new IdentityError('invalid-prefix', 'Owner prefix must not contain URL delimiters');
  }
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(prefix)) {
    throw new IdentityError('invalid-prefix', 'Owner prefix must be an S3 key prefix, not a URL');
  }

  const withoutTrailingSlashes = prefix.replace(/\/+$/, '');
  if (withoutTrailingSlashes.length === 0) {
    throw new IdentityError('invalid-prefix', 'Owner prefix must not be empty');
  }
  if (withoutTrailingSlashes.startsWith('/')) {
    throw new IdentityError('invalid-prefix', 'Owner prefix must be relative, not absolute');
  }

  const segments = withoutTrailingSlashes.split('/');
  if (segments.some((segment) => segment.length === 0 || segment === '.' || segment === '..')) {
    throw new IdentityError('invalid-prefix', 'Owner prefix contains an unsafe path segment');
  }

  const namedIdentities = withoutTrailingSlashes.match(IDENTITY_IN_TEXT_RE) ?? [];
  if (namedIdentities.some((named) => named !== identityId)) {
    throw new IdentityError(
      'invalid-prefix',
      'Owner prefix names a different Cognito identity id; refusing cross-user access',
    );
  }

  // If the caller already supplied their own scoped prefix, preserve it
  // instead of appending the identity twice.
  if (namedIdentities.length > 0) {
    return `${withoutTrailingSlashes}/`;
  }
  return `${withoutTrailingSlashes}/${identityId}/`;
}

export interface CognitoGetIdProviderOptions {
  /** Existing identity pool, `region:uuid`. Reused; never created here. */
  identityPoolId: string;
  /** Existing user pool, `region_suffix`. Reused; never created here. */
  userPoolId: string;
  /** Region that must match both pool IDs. */
  region: string;
  /**
   * Optional fetch implementation for tests or non-browser runtimes.
   * Defaults to `globalThis.fetch`. Tests must inject a mock: this module
   * must not make live AWS calls in T-022.
   */
  fetch?: typeof globalThis.fetch;
  /** Request timeout in milliseconds. Default 5,000; maximum 30,000. */
  timeoutMs?: number;
}

function responseText(response: Response): Promise<string> {
  // Real Response objects use text(). The json() fallback keeps simple test
  // doubles usable without weakening the real path.
  const candidate = response as unknown as {
    text?: () => Promise<string>;
    json?: () => Promise<unknown>;
  };
  if (typeof candidate.text === 'function') return candidate.text();
  if (typeof candidate.json === 'function') {
    return candidate.json().then((value) => JSON.stringify(value));
  }
  return Promise.resolve('');
}

function awsErrorDetail(body: string): string {
  if (body.length === 0) return '';
  let detail = body;
  try {
    const parsed = JSON.parse(body) as unknown;
    if (isRecord(parsed)) {
      const message = parsed.message ?? parsed.Message ?? parsed.__type;
      if (typeof message === 'string' && message.length > 0) detail = message;
    }
  } catch {
    // Keep the plain-text body, capped below.
  }
  return detail.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 300);
}

/**
 * Resolves the signed-in user's existing Cognito identity ID using the
 * Cognito Identity JSON API `GetId` operation.
 *
 * Request:
 *   POST https://cognito-identity.<region>.amazonaws.com/
 *   X-Amz-Target: AWSCognitoIdentityService.GetId
 *   { IdentityPoolId, Logins: { "cognito-idp.<region>.amazonaws.com/<userPoolId>": idToken } }
 *
 * GetId validates the ID token server-side and returns the identity ID. The
 * method returns only that validated ID string; it never accepts an identity
 * ID from the caller. `identityIdFromIdToken` is used only as a local shape
 * check, not as authentication.
 */
export class CognitoGetIdProvider implements IdentityProvider {
  readonly identityPoolId: string;
  readonly userPoolId: string;
  readonly region: string;
  readonly timeoutMs: number;
  readonly loginsKey: string;
  readonly endpoint: string;

  private readonly fetchImpl?: typeof globalThis.fetch;

  constructor(options: CognitoGetIdProviderOptions) {
    if (!isRecord(options)) {
      throw new IdentityError('invalid-config', 'CognitoGetIdProvider options are required');
    }

    const { identityPoolId, userPoolId, region } = options;
    if (typeof region !== 'string' || !REGION_RE.test(region)) {
      throw new IdentityError('invalid-config', 'A valid AWS region is required');
    }
    if (!isValidIdentityId(identityPoolId) || !identityPoolId.startsWith(`${region}:`)) {
      throw new IdentityError(
        'invalid-config',
        'identityPoolId must be a region:uuid value in the configured region',
      );
    }
    if (
      typeof userPoolId !== 'string' ||
      !USER_POOL_RE.test(userPoolId) ||
      !userPoolId.startsWith(`${region}_`)
    ) {
      throw new IdentityError(
        'invalid-config',
        'userPoolId must be a region_suffix value in the configured region',
      );
    }

    const timeoutMs = options.timeoutMs ?? DEFAULT_GET_ID_TIMEOUT_MS;
    if (
      !Number.isInteger(timeoutMs) ||
      timeoutMs < 1 ||
      timeoutMs > MAX_GET_ID_TIMEOUT_MS
    ) {
      throw new IdentityError(
        'invalid-config',
        `timeoutMs must be an integer between 1 and ${MAX_GET_ID_TIMEOUT_MS}`,
      );
    }
    if (options.fetch !== undefined && typeof options.fetch !== 'function') {
      throw new IdentityError('invalid-config', 'fetch must be a function when provided');
    }

    this.identityPoolId = identityPoolId;
    this.userPoolId = userPoolId;
    this.region = region;
    this.timeoutMs = timeoutMs;
    this.loginsKey = `cognito-idp.${region}.amazonaws.com/${userPoolId}`;
    this.endpoint = `https://cognito-identity.${region}.amazonaws.com/`;
    this.fetchImpl = options.fetch;
  }

  async getIdentityId(tokens: AuthTokens): Promise<string> {
    if (!isRecord(tokens)) {
      throw new IdentityError('invalid-token', 'AuthTokens with an ID token are required');
    }
    assertNoCallerIdentity(tokens);

    const idToken = tokens.idToken;
    if (typeof idToken !== 'string' || idToken.length === 0) {
      throw new IdentityError('invalid-token', 'AuthTokens.idToken must be a non-empty string');
    }

    // Cheap local shape check only. Cognito GetId remains the authority for
    // signature, expiry, issuer, audience, and token_use.
    identityIdFromIdToken(idToken);

    const fetchImpl = this.fetchImpl ?? globalThis.fetch?.bind(globalThis);
    if (typeof fetchImpl !== 'function') {
      throw new IdentityError(
        'invalid-config',
        'No fetch implementation is available; pass options.fetch',
      );
    }

    const body = JSON.stringify({
      IdentityPoolId: this.identityPoolId,
      Logins: { [this.loginsKey]: idToken },
    });

    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(
          new IdentityError(
            'timeout',
            `Cognito GetId timed out after ${this.timeoutMs} ms`,
          ),
        );
      }, this.timeoutMs);
    });

    let response: Response;
    try {
      response = await Promise.race([
        fetchImpl(this.endpoint, {
          method: 'POST',
          headers: {
            'content-type': 'application/x-amz-json-1.1',
            'x-amz-target': 'AWSCognitoIdentityService.GetId',
          },
          body,
          signal: controller.signal,
          cache: 'no-store',
          credentials: 'omit',
          referrerPolicy: 'no-referrer',
        }),
        timeout,
      ]);
    } catch (cause) {
      if (cause instanceof IdentityError) throw cause;
      if (controller.signal.aborted) {
        throw new IdentityError(
          'timeout',
          `Cognito GetId timed out after ${this.timeoutMs} ms`,
          { cause },
        );
      }
      throw new IdentityError('network', 'Cognito GetId request failed', { cause });
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }

    let responseBody = '';
    try {
      responseBody = await responseText(response);
    } catch (cause) {
      throw new IdentityError('invalid-response', 'Cognito GetId response body could not be read', {
        cause,
      });
    }

    const status = typeof response.status === 'number' ? response.status : 0;
    const ok =
      typeof response.ok === 'boolean' ? response.ok : status >= 200 && status < 300;

    if (!ok) {
      const detail = awsErrorDetail(responseBody);
      throw new IdentityError(
        'http',
        `Cognito GetId failed with HTTP ${status}${detail ? `: ${detail}` : ''}`,
        { status },
      );
    }

    let payload: unknown;
    try {
      payload = responseBody.length > 0 ? JSON.parse(responseBody) : undefined;
    } catch (cause) {
      throw new IdentityError('invalid-response', 'Cognito GetId returned invalid JSON', {
        cause,
      });
    }

    if (!isRecord(payload) || !('IdentityId' in payload)) {
      throw new IdentityError(
        'invalid-response',
        'Cognito GetId response is missing IdentityId',
      );
    }
    if (!isValidIdentityId(payload.IdentityId)) {
      throw new IdentityError(
        'invalid-identity',
        'Cognito GetId returned a malformed identity id',
      );
    }

    return payload.IdentityId;
  }

  /** Alias for callers that prefer the AWS operation name. */
  async getId(tokens: AuthTokens): Promise<string> {
    return this.getIdentityId(tokens);
  }
}