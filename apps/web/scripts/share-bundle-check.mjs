// T-056 build check for the read-only /share/ bundle.
//
// Fails when the share entry's source import graph reaches owner/app modules,
// or when the built share JavaScript contains write APIs, storage mutation,
// AWS SDK markers, or owner service code. Run after `vite build`:
//   node scripts/share-bundle-check.mjs
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const shareHtmlPath = join(dist, 'share', 'index.html');
const entrySource = join(root, 'src', 'share', 'main.tsx');

let failures = 0;
const fail = (message) => {
  failures += 1;
  console.error(`FAIL ${message}`);
};
const ok = (condition, message) => {
  if (!condition) fail(message);
};

// ---------------------------------------------------------------------------
// 1. Source import graph: /share/ must not reach owner/edit-capable modules.
// ---------------------------------------------------------------------------
const FORBIDDEN_SOURCE = [
  /\/src\/App\.tsx?$/,
  /\/src\/main\.tsx$/,
  /\/src\/components\//,
  /\/src\/timeline\//,
  /\/src\/captions\//,
  /\/src\/conversations\//,
  /\/src\/handson\//,
  /\/src\/map\//,
  /\/src\/memos\//,
  /\/src\/navigation\.ts$/,
  /\/src\/lib\//,
  /\/src\/share\/ShareOwner/,
  /\/src\/share\/AiAccess/,
  /\/src\/share\/share-service/,
  /\/src\/share\/local-share-store/,
  /services\/shared\/share-service/,
  /services\/shared\/share-token/,
  /services\/shared\/backup-reader/,
  /services\/shared\/identity/,
  /services\/shared\/model-policy/,
  /services\/shared\/handson/,
  /services\/shared\/next-sessions/,
  /services\/shared\/conversation-view/,
  /services\/shared\/location-history/,
  /services\/shared\/memo-/,
];

const WRITE_SOURCE = [
  /localStorage\s*\.\s*(?:setItem|removeItem|clear)/,
  /sessionStorage\s*\.\s*(?:setItem|removeItem|clear)/,
  /\bindexedDB\b/,
  /\bIDBDatabase\b/,
  /\bnavigator\s*\.\s*serviceWorker\b/,
  /\bdocument\s*\.\s*cookie\b/,
  /\bXMLHttpRequest\b/,
  /method\s*:\s*['"`](?:POST|PUT|PATCH|DELETE)['"`]/i,
];

function resolveSource(fromFile, specifier) {
  if (!specifier.startsWith('.') && !specifier.startsWith('/')) return null;
  const clean = specifier.split('?')[0];
  const base = resolve(dirname(fromFile), clean);
  const candidates = [base, `${base}.ts`, `${base}.tsx`, `${base}.js`, `${base}.mjs`, join(base, 'index.ts'), join(base, 'index.tsx')];
  return candidates.find((candidate) => existsSync(candidate)) ?? base;
}

const visited = new Set();
function walkSource(file) {
  if (visited.has(file)) return;
  visited.add(file);
  if (!existsSync(file)) return;
  if (FORBIDDEN_SOURCE.some((pattern) => pattern.test(file))) {
    fail(`share source imports forbidden owner module: ${file.slice(root.length + 1)}`);
    return;
  }
  const source = readFileSync(file, 'utf8');
  // Strip comments so documentation mentioning a forbidden API does not
  // fail the check; only executable source matters.
  const code = source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/[^\n]*/g, '$1');
  for (const pattern of WRITE_SOURCE) {
    if (pattern.test(code)) {
      fail(`share source contains write API ${pattern}: ${file.slice(root.length + 1)}`);
    }
  }
  const importRe = /(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g;
  for (const match of code.matchAll(importRe)) {
    const specifier = match[1] ?? match[2];
    if (!specifier) continue;
    if (!specifier.startsWith('.') && !specifier.startsWith('/')) {
      if (!/^(?:react|react-dom|@astryxdesign\/)/.test(specifier)) {
        fail(`share source imports unexpected bare module ${specifier} from ${file.slice(root.length + 1)}`);
      }
      continue;
    }
    const resolved = resolveSource(file, specifier);
    if (resolved) walkSource(resolved);
  }
}
walkSource(entrySource);

// ---------------------------------------------------------------------------
// 2. Built /share/ module graph: inspect the actual browser bytes.
// ---------------------------------------------------------------------------
if (!existsSync(shareHtmlPath)) {
  fail('dist/share/index.html is missing; run `vite build` first');
} else {
  const html = readFileSync(shareHtmlPath, 'utf8');
  const queue = [];
  for (const match of html.matchAll(/(?:src|href)="([^"]+\.js)"/g)) queue.push(match[1]);
  const seen = new Set();
  const bundleFiles = [];
  while (queue.length) {
    const url = queue.shift();
    if (!url || seen.has(url)) continue;
    seen.add(url);
    const path = url.startsWith('/') && existsSync(url)
      ? url
      : url.startsWith('/')
        ? join(dist, url)
        : resolve(dirname(shareHtmlPath), url);
    if (!existsSync(path)) {
      fail(`share bundle references missing file ${url}`);
      continue;
    }
    bundleFiles.push(path);
    const code = readFileSync(path, 'utf8');
    const importRe = /(?:from\s*|import\s*\(\s*)['"]([^'"]+\.js)['"]/g;
    for (const match of code.matchAll(importRe)) {
      const specifier = match[1];
      queue.push(specifier.startsWith('/') ? specifier : resolve(dirname(path), specifier));
    }
  }

  const FORBIDDEN_BUNDLE = [
    ['AWS SDK', /@aws-sdk|aws-sdk|DynamoDBClient|CognitoIdentity|BedrockRuntime/],
    ['owner app state/db', /reinvent-next\.share\.v1|mintAiToken|hashSharePasscode|createSyntheticShareSeed|timelineViewModel|photoBlob\(/],
    ['indexedDB', /\bindexedDB\b|\bIDBDatabase\b/],
    ['storage writes', /localStorage\s*\.\s*(?:setItem|removeItem|clear)|sessionStorage\s*\.\s*(?:setItem|removeItem|clear)/],
    ['cookie writes', /document\s*\.\s*cookie\s*=/],
    ['service worker', /navigator\s*\.\s*serviceWorker\s*\.\s*register/],
    ['XHR', /\bXMLHttpRequest\b/],
    ['write HTTP method', /method\s*:\s*['"`](?:POST|PUT|PATCH|DELETE)['"`]/i],
  ];
  for (const path of bundleFiles) {
    const code = readFileSync(path, 'utf8');
    for (const [label, pattern] of FORBIDDEN_BUNDLE) {
      ok(!pattern.test(code), `share bundle ${path.slice(dist.length + 1)} contains ${label}`);
    }
  }
  ok(bundleFiles.length > 0, 'share bundle has at least one JavaScript file');
}

if (failures) {
  console.error(`share-bundle-check: ${failures} failure(s)`);
  process.exit(1);
}
console.log(`share-bundle-check ok (${visited.size} source modules, built share graph clean)`);