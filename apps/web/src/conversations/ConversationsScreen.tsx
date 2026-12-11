import { Button } from '@astryxdesign/core/Button';
import { Center } from '@astryxdesign/core/Center';
import { Heading } from '@astryxdesign/core/Heading';
import { Icon } from '@astryxdesign/core/Icon';
import { Layout, LayoutContent, LayoutPanel } from '@astryxdesign/core/Layout';
import { List, ListItem } from '@astryxdesign/core/List';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { ArrowLeftIcon } from '@heroicons/react/24/outline';
import { useMemo, useRef, useState } from 'react';
import {
  CONVERSATION_PAGE_SIZE,
  conversationTurnLabels,
  filterConversations,
  formatConversationTime,
  remainingTurns,
  summarizeConversation,
  type ConversationListSession,
} from '../../../../services/shared/conversation-view';
import {
  formatCaptionDate,
  formatCaptionDuration,
} from '../captions/caption-format';
import { conversationSessionsForLocation } from './conversation-fixture';

function SessionRow({
  session,
  isSelected,
  onSelect,
}: {
  session: ConversationListSession;
  isSelected: boolean;
  onSelect: (id: string) => void;
}) {
  const summary = summarizeConversation(session);
  return (
    <ListItem
      align="start"
      isSelected={isSelected}
      onClick={() => onSelect(session.id)}
      data-testid={`conversation-session-${session.id}`}
      label={
        <VStack gap={1}>
          <Text size="sm" color="secondary" hasTabularNumbers>
            {`${formatCaptionDate(session.startedAt)} ${formatConversationTime(session.startedAt)}`}
          </Text>
          {session.title && (
            <HStack gap={2} vAlign="center" wrap="wrap">
              <Text weight="semibold" textWrap="pretty" wordBreak="break-word">
                {summary.title}
              </Text>
              {summary.titleLabel && (
                <Text size="sm" color="accent" data-testid={`conversation-auto-${session.id}`}>
                  {summary.titleLabel}
                </Text>
              )}
            </HStack>
          )}
          <Text size="sm" color="secondary" hasTabularNumbers>
            {`${formatCaptionDuration(session.durationMs)} · ${session.turnCount}件`}
          </Text>
          <Text size="sm" maxLines={2} textWrap="pretty" wordBreak="break-word">
            {session.lastLine || '保存された発話はありません'}
          </Text>
        </VStack>
      }
    />
  );
}

function Turn({
  turn,
}: {
  turn: ConversationListSession['turns'][number];
}) {
  const labels = conversationTurnLabels(turn.lang);
  return (
    <ListItem
      align="start"
      data-testid={`conversation-turn-${turn.index}`}
      data-lang={turn.lang}
      label={
        <VStack gap={1}>
          <HStack gap={2} vAlign="center" wrap="wrap">
            <Text weight="semibold">{labels.speaker}</Text>
            <Text size="sm" color="secondary" hasTabularNumbers>
              {formatConversationTime(turn.at)}
            </Text>
          </HStack>
          <VStack gap={0.5}>
            <Text size="sm" color="secondary">
              {`${labels.originalLanguage}（原文）`}
            </Text>
            <Text textWrap="pretty" wordBreak="break-word">
              {turn.original || '—'}
            </Text>
            <Text size="sm" color="secondary">
              {`${labels.translatedLanguage}（訳文）`}
            </Text>
            <Text color="secondary" textWrap="pretty" wordBreak="break-word">
              {turn.translated || '翻訳はありません'}
            </Text>
          </VStack>
        </VStack>
      }
    />
  );
}

function ConversationDetail({
  session,
  desktop,
  onBack,
}: {
  session: ConversationListSession;
  desktop: boolean;
  onBack: () => void;
}) {
  const summary = summarizeConversation(session);
  const [visibleCount, setVisibleCount] = useState(CONVERSATION_PAGE_SIZE);
  const visibleTurns = session.turns.slice(0, visibleCount);
  const remaining = remainingTurns(session.turnCount, visibleCount);

  return (
    <VStack gap={4} data-testid="conversations-detail" data-session-id={session.id}>
      {!desktop && (
        <HStack>
          <Button
            label="会話一覧"
            variant="ghost"
            icon={<Icon icon={ArrowLeftIcon} size="sm" />}
            onClick={onBack}
            data-testid="conversations-back"
          />
        </HStack>
      )}
      <VStack gap={1}>
        <HStack gap={2} vAlign="center" wrap="wrap">
          <Heading level={2} data-testid="conversation-title">
            {summary.title}
          </Heading>
          {summary.titleLabel && (
            <Text size="sm" color="accent" data-testid="conversation-title-source">
              {summary.titleLabel}
            </Text>
          )}
        </HStack>
        <Text size="sm" color="secondary" hasTabularNumbers>
          {`${formatCaptionDate(summary.startedAt)} ${formatConversationTime(summary.startedAt)}–${formatConversationTime(summary.endedAt)}`}
        </Text>
        <Text size="sm" color="secondary" hasTabularNumbers>
          {`${formatCaptionDuration(summary.durationMs)} · ${summary.turnCount}件 · ${summary.languageLabels.join('・')}`}
        </Text>
      </VStack>

      <VStack gap={2}>
        <HStack gap={2} vAlign="center" hAlign="between" wrap="wrap">
          <Heading level={3}>会話の内容</Heading>
          {session.turnCount > 0 && (
            <Text size="sm" color="secondary" hasTabularNumbers data-testid="conversations-turn-progress">
              {`全${session.turnCount}件中 ${Math.min(visibleCount, session.turnCount)}件を表示`}
            </Text>
          )}
        </HStack>
        {session.turnCount === 0 ? (
          <Center minHeight={160} padding={4}>
            <Text color="secondary" data-testid="conversations-turns-empty">
              保存された発話はありません。
            </Text>
          </Center>
        ) : (
          <>
            <List density="balanced" hasDividers data-testid="conversations-turns">
              {visibleTurns.map((turn) => (
                <Turn key={`${turn.at}-${turn.index}`} turn={turn} />
              ))}
            </List>
            {remaining > 0 && (
              <HStack gap={2} vAlign="center" wrap="wrap">
                <Button
                  label="もっと表示"
                  variant="secondary"
                  onClick={() => setVisibleCount((count) => count + CONVERSATION_PAGE_SIZE)}
                  data-testid="conversations-more"
                />
                <Text size="sm" color="secondary" hasTabularNumbers>
                  {`残り ${remaining} 件`}
                </Text>
              </HStack>
            )}
          </>
        )}
      </VStack>
    </VStack>
  );
}

function EmptyState({ searching }: { searching: boolean }) {
  return (
    <Center minHeight={200} padding={4}>
      <VStack gap={2} data-testid={searching ? 'conversations-empty-search' : 'conversations-empty'}>
        <Heading level={3}>
          {searching ? '会話が見つかりません' : '保存された会話はありません'}
        </Heading>
        <Text color="secondary">
          {searching
            ? '別の言葉で検索してください。'
            : '会話を保存するとここに表示されます。'}
        </Text>
      </VStack>
    </Center>
  );
}

/**
 * T-051 conversation half. Read-only, fixture-backed saved conversations:
 * searchable list, phone list -> detail, and desktop two-pane layout. There
 * is no microphone, speech synthesis, AWS/network call, edit/delete/rename,
 * storage write, or real user data.
 */
export function ConversationsScreen({ desktop }: { desktop: boolean }) {
  // The list is the fixture-backed source of truth. `?fixture=conversations-empty`
  // selects the empty synthetic view for QA without changing real data.
  const sessions = useMemo(conversationSessionsForLocation, []);
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState(sessions[0]?.id ?? '');
  const [phoneDetail, setPhoneDetail] = useState(false);
  const listRef = useRef<HTMLElement | null>(null);

  const visibleSessions = useMemo(() => filterConversations(sessions, query), [sessions, query]);
  const selected =
    visibleSessions.find((session) => session.id === selectedId) ?? visibleSessions[0];

  const openSession = (id: string) => {
    setSelectedId(id);
    if (!desktop) setPhoneDetail(true);
  };

  const focusRow = (index: number) => {
    const rows = listRef.current?.querySelectorAll<HTMLButtonElement>(
      'li[data-testid^="conversation-session-"] button',
    );
    if (!rows || rows.length === 0) return;
    rows[Math.max(0, Math.min(index, rows.length - 1))]?.focus();
  };

  const list = (
    <VStack
      ref={listRef}
      gap={3}
      data-testid="conversations-list"
      onKeyDown={(event) => {
        if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
        const rows = Array.from(
          listRef.current?.querySelectorAll<HTMLButtonElement>(
            'li[data-testid^="conversation-session-"] button',
          ) ?? [],
        );
        const current = rows.indexOf(document.activeElement as HTMLButtonElement);
        if (current < 0) return;
        event.preventDefault();
        if (event.key === 'ArrowDown') focusRow(current + 1);
        if (event.key === 'ArrowUp') focusRow(current - 1);
        if (event.key === 'Home') focusRow(0);
        if (event.key === 'End') focusRow(rows.length - 1);
      }}
    >
      <HStack gap={2} vAlign="center" hAlign="between" wrap="wrap">
        <Heading level={2}>保存した会話</Heading>
        <Text size="sm" color="secondary" hasTabularNumbers>
          {query ? `${visibleSessions.length} / ${sessions.length}件` : `${sessions.length}件`}
        </Text>
      </HStack>
      <TextInput
        type="search"
        label="会話を検索"
        isLabelHidden
        width="100%"
        value={query}
        onChange={setQuery}
        placeholder="タイトル・会話の内容で検索"
        startIcon="search"
        hasClear
        enterKeyHint="search"
        autoCapitalize="off"
        hasSpellCheck={false}
        data-testid="conversations-search"
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'ArrowDown') {
            event.preventDefault();
            focusRow(0);
          } else if (event.key === 'Enter' && visibleSessions[0]) {
            event.preventDefault();
            openSession(visibleSessions[0].id);
          }
        }}
      />
      {visibleSessions.length === 0 ? (
        <EmptyState searching={sessions.length > 0 && query.trim().length > 0} />
      ) : (
        <List density="balanced" hasDividers>
          {visibleSessions.map((session) => (
            <SessionRow
              key={session.id}
              session={session}
              isSelected={session.id === selected?.id}
              onSelect={openSession}
            />
          ))}
        </List>
      )}
    </VStack>
  );

  return desktop ? (
    <Layout
      height="fill"
      start={
        <LayoutPanel width="42%" hasDivider padding={4} label="保存した会話一覧">
          {list}
        </LayoutPanel>
      }
      content={
        <LayoutContent padding={5}>
          {selected ? (
            <ConversationDetail key={selected.id} session={selected} desktop onBack={() => {}} />
          ) : (
            <Center minHeight={240} padding={4}>
              <Text color="secondary" data-testid="conversations-no-selection">
                表示できる会話がありません。
              </Text>
            </Center>
          )}
        </LayoutContent>
      }
    />
  ) : (
    <LayoutContent padding={3}>
      {phoneDetail && selected ? (
        <ConversationDetail
          key={selected.id}
          session={selected}
          desktop={false}
          onBack={() => setPhoneDetail(false)}
        />
      ) : (
        list
      )}
    </LayoutContent>
  );
}