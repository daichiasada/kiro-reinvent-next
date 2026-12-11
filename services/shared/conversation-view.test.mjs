import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { parseBackup } from './backup-reader.ts';
import {
  CONVERSATION_PAGE_SIZE,
  buildConversationViewModel,
  conversationDisplayTitle,
  conversationFallbackTitle,
  conversationLanguageLabel,
  conversationTurnLabels,
  filterConversations,
  formatConversationTime,
  remainingTurns,
  summarizeConversation,
} from './conversation-view.ts';

const fixtureUrl = (name) => new URL(`./fixtures/${name}`, import.meta.url);
const load = (name) => JSON.parse(readFileSync(fixtureUrl(name), 'utf8'));

function fixtureViewModel() {
  return buildConversationViewModel(parseBackup(load('timeline.json')));
}

test('saved conversation list is newest first with turn counts and last lines', () => {
  const vm = fixtureViewModel();
  assert.deepEqual(
    vm.sessions.map((session) => session.id),
    ['conv-long-untitled', 'conv-ai-runtime', 'conv-user-serverless'],
  );
  assert.deepEqual(
    vm.sessions.map((session) => session.turnCount),
    [250, 4, 3],
  );
  assert.equal(vm.sessions[0].lastLine, 'This is the final saved turn.');
  assert.equal(vm.sessions[1].lastLine, '共有する場合もアクセス権限は分けたままです。');
  assert.equal(vm.sessions[2].lastLine, '再試行と冪等性も確認できました。');
  assert.equal(vm.sessions[1].turns[0].index, 0);
  assert.equal(vm.sessions[1].turns[3].index, 3);
  assert.equal(CONVERSATION_PAGE_SIZE, 200);
  assert.equal(remainingTurns(250, CONVERSATION_PAGE_SIZE), 50);
  assert.equal(remainingTurns(4, CONVERSATION_PAGE_SIZE), 0);
});

test('summary keeps real titles, marks AI titles, and falls back to 会話 HH:mm', () => {
  const sessions = fixtureViewModel().sessions;
  const long = sessions.find((session) => session.id === 'conv-long-untitled');
  const ai = sessions.find((session) => session.id === 'conv-ai-runtime');
  const user = sessions.find((session) => session.id === 'conv-user-serverless');
  assert.ok(long && ai && user);

  assert.deepEqual(summarizeConversation(long), {
    title: '会話 15:02',
    isFallbackTitle: true,
    startedAt: long.startedAt,
    endedAt: long.endedAt,
    durationMs: 33 * 60_000,
    turnCount: 250,
    lastLine: 'This is the final saved turn.',
    languageLabels: ['英語', '日本語'],
  });
  assert.equal(conversationDisplayTitle(long), '会話 15:02');
  assert.equal(conversationFallbackTitle(long.startedAt), '会話 15:02');
  assert.equal(formatConversationTime(long.startedAt), '15:02');

  assert.equal(summarizeConversation(ai).title, 'AgentCore Runtime と Gateway の質問');
  assert.equal(summarizeConversation(ai).titleLabel, '自動タイトル');
  assert.equal(summarizeConversation(ai).isFallbackTitle, false);

  assert.equal(summarizeConversation(user).title, '展示ブースで話したサーバーレスのこと');
  assert.equal(summarizeConversation(user).titleLabel, undefined);
  assert.equal(summarizeConversation(user).isFallbackTitle, false);
});

test('filter searches title and original/translated turn text across sessions', () => {
  const sessions = fixtureViewModel().sessions;
  assert.deepEqual(
    filterConversations(sessions, 'AgentCore').map((session) => session.id),
    ['conv-ai-runtime'],
  );
  assert.deepEqual(
    filterConversations(sessions, 'queues absorb').map((session) => session.id),
    ['conv-user-serverless'],
  );
  assert.deepEqual(
    filterConversations(sessions, '最後の保存').map((session) => session.id),
    ['conv-long-untitled'],
  );
  assert.deepEqual(
    filterConversations(sessions, '15:02').map((session) => session.id),
    ['conv-long-untitled'],
  );
  assert.equal(filterConversations(sessions, '   ').length, 3);
  assert.deepEqual(filterConversations(sessions, 'no such phrase'), []);
  assert.deepEqual(
    sessions.map((session) => session.id),
    ['conv-long-untitled', 'conv-ai-runtime', 'conv-user-serverless'],
    'filtering must not mutate or reorder the source list',
  );
});

test('speaker and language labels support short and locale values', () => {
  assert.deepEqual(conversationTurnLabels('en'), {
    speaker: '相手',
    originalLanguage: '英語',
    translatedLanguage: '日本語',
  });
  assert.deepEqual(conversationTurnLabels('ja-JP'), {
    speaker: '自分',
    originalLanguage: '日本語',
    translatedLanguage: '英語',
  });
  assert.deepEqual(conversationTurnLabels('fr-FR'), {
    speaker: '話者',
    originalLanguage: 'fr-FR',
    translatedLanguage: '翻訳',
  });
  assert.deepEqual(conversationTurnLabels(''), {
    speaker: '話者',
    originalLanguage: '言語不明',
    translatedLanguage: '翻訳',
  });
  assert.equal(conversationLanguageLabel('en-US'), '英語');
  assert.equal(conversationLanguageLabel('ja'), '日本語');
  assert.equal(conversationLanguageLabel(''), '言語不明');
});

test('empty backup produces an empty conversation list', () => {
  const raw = load('v1-minimal.json');
  assert.deepEqual(buildConversationViewModel(parseBackup(raw)), { sessions: [] });
});

test('builder and filter do not mutate the parsed reader output', () => {
  const backup = parseBackup(load('timeline.json'));
  const deepFreeze = (value) => {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
      Object.freeze(value);
      for (const child of Object.values(value)) deepFreeze(child);
    }
    return value;
  };
  deepFreeze(backup);
  const vm = buildConversationViewModel(backup);
  filterConversations(vm.sessions, 'Runtime');
  assert.equal(vm.sessions.length, 3);
  assert.equal(vm.sessions[0].turns.length, 250);
});