import assert from 'node:assert/strict';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import ts from 'typescript';

/**
 * Unit check for useDesktop's match-media contract. The hook itself is also
 * exercised in a real browser by tests/shell.spec.ts (including landscape
 * phones and a mouse desktop). Here we verify the exact query, the snapshot
 * function, subscribe/unsubscribe, and the server fallback.
 */

const EXPECTED_QUERY = '(min-width: 900px) and (pointer: fine) and (hover: hover)';
let matches = false;
const listeners = new Set();

globalThis.matchMedia = (media) => {
  assert.equal(media, EXPECTED_QUERY);
  return {
    media,
    get matches() {
      return matches;
    },
    addEventListener(type, cb) {
      assert.equal(type, 'change');
      listeners.add(cb);
    },
    removeEventListener(type, cb) {
      assert.equal(type, 'change');
      listeners.delete(cb);
    },
  };
};

// Compile the TypeScript module on the fly so the check runs against the real
// source, not a duplicated copy of the query.
const source = readFileSync(new URL('../src/lib/useDesktop.ts', import.meta.url), 'utf8');
const output = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
}).outputText;
const tmp = new URL(`./.use-desktop-${process.pid}.mjs`, import.meta.url);
writeFileSync(tmp, output);

try {
  const mod = await import(tmp.href);
  assert.equal(mod.DESKTOP_QUERY, EXPECTED_QUERY);

  matches = false;
  assert.equal(mod.isDesktopNow(), false, 'coarse/narrow must not be desktop');
  matches = true;
  assert.equal(mod.isDesktopNow(), true, 'wide fine-pointer hover must be desktop');

  let calls = 0;
  const unsubscribe = mod.subscribe(() => {
    calls += 1;
  });
  assert.equal(listeners.size, 1, 'subscribe adds one change listener');
  for (const listener of [...listeners]) listener();
  assert.equal(calls, 1, 'change listener is called');
  unsubscribe();
  assert.equal(listeners.size, 0, 'unsubscribe removes the listener');

  function Probe() {
    return createElement('span', null, String(mod.useDesktop()));
  }
  assert.match(renderToString(createElement(Probe)), /false/, 'server snapshot falls back to phone');

  console.log('useDesktop check: query, snapshot, subscribe, and hook fallback passed');
} finally {
  rmSync(tmp, { force: true });
}
