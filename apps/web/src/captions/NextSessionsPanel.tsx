import { BottomSheet } from '@astryxdesign/core/BottomSheet';
import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Heading } from '@astryxdesign/core/Heading';
import { List, ListItem } from '@astryxdesign/core/List';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { useEffect, useMemo, useState } from 'react';
import {
  CAPTION_ANALYSIS_NOTICE,
  NextSessionPlanStore,
  recommendNextSessions,
  toPlanSessionSnapshot,
  type AlreadyPlannedSession,
  type NextSessionPick,
  type NextSessionPlanState,
} from '../../../../services/shared/next-sessions';
import type { CaptionRun } from '../../../../services/shared/captions-view-model';
import { formatCaptionDate, formatCaptionTime } from './caption-format';
import {
  fixtureNowFromSearch,
  getNextSessionPlanStore,
  nextSessionCatalog,
} from './next-sessions-fixture';

const CONTENT_STYLE = {
  maxHeight: '72dvh',
} as const;

function timeLabel(start: number, end: number): string {
  return `${formatCaptionDate(start)} ${formatCaptionTime(start)}–${formatCaptionTime(end)}`;
}

function venueLabel(venue?: string, room?: string): string {
  return [venue, room].filter(Boolean).join(' ') || '会場未定';
}

function PickRow({
  pick,
  inPlan,
  onAdd,
  onRemove,
  onSkip,
}: {
  pick: NextSessionPick;
  inPlan: boolean;
  onAdd: () => void;
  onRemove: () => void;
  onSkip: () => void;
}) {
  return (
    <ListItem
      align="start"
      data-testid={`next-pick-${pick.id}`}
      data-code={pick.code}
      label={
        <VStack gap={1}>
          <HStack gap={2} vAlign="center" wrap="wrap">
            <Text weight="semibold" textWrap="pretty" wordBreak="break-word">
              {pick.titleJa || pick.title}
            </Text>
            {pick.code && (
              <Text size="sm" color="secondary" hasTabularNumbers>
                {pick.code}
              </Text>
            )}
          </HStack>
          <Text
            size="sm"
            color="secondary"
            hasTabularNumbers
            data-testid={`next-pick-time-${pick.id}`}
          >
            {timeLabel(pick.start, pick.end)}
          </Text>
          <Text size="sm" color="secondary" data-testid={`next-pick-venue-${pick.id}`}>
            {`会場: ${venueLabel(pick.venue, pick.room)}`}
          </Text>
          <Text size="sm" color="secondary" data-testid={`next-pick-track-${pick.id}`}>
            {`トラック: ${pick.track || '—'}`}
          </Text>
          <Text size="sm" color="secondary" data-testid={`next-pick-level-${pick.id}`}>
            {`レベル: ${pick.levelLabel || '—'}`}
          </Text>
          <Text size="sm" color="secondary" data-testid={`next-pick-format-${pick.id}`}>
            {`形式: ${pick.formatLabel || '—'}`}
          </Text>
          <Text textWrap="pretty" wordBreak="break-word" data-testid={`next-pick-reason-${pick.id}`}>
            {pick.reason}
          </Text>
          <Text
            size="sm"
            color="secondary"
            textWrap="pretty"
            wordBreak="break-word"
            data-testid={`next-pick-quote-${pick.id}`}
          >
            {`「${pick.quote}」`}
          </Text>
          {pick.warning && (
            <Text
              size="sm"
              color="secondary"
              textWrap="pretty"
              data-testid={`next-pick-warning-${pick.id}`}
            >
              {`⚠ ${pick.warning}`}
            </Text>
          )}
          <HStack gap={2} vAlign="center" wrap="wrap">
            {inPlan ? (
              <>
                <Button
                  label="追加済み"
                  variant="secondary"
                  isDisabled
                  data-testid={`next-added-${pick.id}`}
                />
                <Button
                  label="外す"
                  variant="ghost"
                  onClick={onRemove}
                  data-testid={`next-remove-${pick.id}`}
                />
              </>
            ) : (
              <Button
                label="計画に追加"
                variant="secondary"
                onClick={onAdd}
                data-testid={`next-add-${pick.id}`}
              />
            )}
            <Button
              label="スキップ"
              variant="ghost"
              onClick={onSkip}
              data-testid={`next-skip-${pick.id}`}
            />
          </HStack>
        </VStack>
      }
    />
  );
}

function PlannedRow({
  entry,
  onRemove,
}: {
  entry: AlreadyPlannedSession;
  onRemove: () => void;
}) {
  return (
    <ListItem
      align="start"
      data-testid={`next-planned-${entry.id}`}
      data-source={entry.source}
      label={
        <VStack gap={1}>
          <HStack gap={2} vAlign="center" wrap="wrap">
            <Text weight="semibold" textWrap="pretty" wordBreak="break-word">
              {entry.titleJa || entry.title}
            </Text>
            {entry.code && (
              <Text size="sm" color="secondary" hasTabularNumbers>
                {entry.code}
              </Text>
            )}
          </HStack>
          <Text size="sm" color="secondary" hasTabularNumbers>
            {timeLabel(entry.start, entry.end)}
          </Text>
          <Text size="sm" color="secondary">
            {`会場: ${venueLabel(entry.venue, entry.room)}`}
          </Text>
          <Text size="sm" color="secondary">
            {entry.source === 'fixture' ? '保存済みの計画' : 'この端末で追加'}
          </Text>
          <HStack gap={2} vAlign="center" wrap="wrap">
            <Button
              label="追加済み"
              variant="secondary"
              isDisabled
              data-testid={`next-planned-added-${entry.id}`}
            />
            {entry.source === 'plan' && (
              <Button
                label="外す"
                variant="ghost"
                onClick={onRemove}
                data-testid={`next-planned-remove-${entry.id}`}
              />
            )}
          </HStack>
        </VStack>
      }
    />
  );
}

function NextSessionsContent({
  run,
  store,
  plan,
  onPlanChange,
  now,
}: {
  run: CaptionRun;
  store: NextSessionPlanStore;
  plan: NextSessionPlanState;
  onPlanChange: (plan: NextSessionPlanState) => void;
  now: number;
}) {
  const recommendation = useMemo(
    () =>
      recommendNextSessions({
        lines: run.lines,
        sessions: nextSessionCatalog,
        now,
        plan,
      }),
    [run, now, plan],
  );
  const keynoteName =
    run.sessionTitle ||
    recommendation.keynote?.titleJa ||
    recommendation.keynote?.title ||
    '保存した字幕';
  const emptyMessage =
    recommendation.upcomingSessions === 0
      ? 'これから3日間に、開始前のセッションはありません。'
      : '字幕の内容に合うセッションが見つかりませんでした。';

  return (
    <VStack
      gap={4}
      padding={4}
      isScrollable
      style={CONTENT_STYLE}
      data-testid="next-sessions-content"
    >
      <VStack gap={1}>
        <Text size="sm" color="secondary">
          キーノート
        </Text>
        <Heading level={2} data-testid="next-keynote-name">
          {keynoteName}
        </Heading>
        <Text size="sm" color="secondary" data-testid="next-data-notice">
          {CAPTION_ANALYSIS_NOTICE}
        </Text>
        <Text size="sm" color="secondary" data-testid="next-rule-label">
          {recommendation.ruleLabel}
        </Text>
      </VStack>

      <VStack gap={2}>
        <HStack gap={2} vAlign="center" hAlign="between" wrap="wrap">
          <Heading level={3}>おすすめのセッション</Heading>
          <Text size="sm" color="secondary" hasTabularNumbers>
            {`${recommendation.picks.length}件`}
          </Text>
        </HStack>
        {recommendation.picks.length === 0 ? (
          <Text color="secondary" data-testid="next-empty">
            {emptyMessage}
          </Text>
        ) : (
          <List density="balanced" hasDividers data-testid="next-picks">
            {recommendation.picks.map((pick) => {
              const inPlan = plan.added.some(
                (entry) =>
                  entry.id === pick.id ||
                  (!!pick.code && !!entry.code && entry.code === pick.code),
              );
              return (
                <PickRow
                  key={pick.id}
                  pick={pick}
                  inPlan={inPlan}
                  onAdd={() => onPlanChange(store.add(toPlanSessionSnapshot(pick)))}
                  onRemove={() => onPlanChange(store.remove(pick.id))}
                  onSkip={() => onPlanChange(store.skip(pick.id))}
                />
              );
            })}
          </List>
        )}
      </VStack>

      <VStack gap={2}>
        <HStack gap={2} vAlign="center" hAlign="between" wrap="wrap">
          <Heading level={3}>すでに計画済み</Heading>
          <Text size="sm" color="secondary" hasTabularNumbers>
            {`${recommendation.alreadyPlanned.length}件`}
          </Text>
        </HStack>
        {recommendation.alreadyPlanned.length === 0 ? (
          <Text color="secondary" data-testid="next-planned-empty">
            まだ計画はありません。
          </Text>
        ) : (
          <List density="balanced" hasDividers data-testid="next-planned-list">
            {recommendation.alreadyPlanned.map((entry) => (
              <PlannedRow
                key={`${entry.source}:${entry.id}`}
                entry={entry}
                onRemove={() => onPlanChange(store.remove(entry.id))}
              />
            ))}
          </List>
        )}
      </VStack>
    </VStack>
  );
}

/**
 * T-054 phone BottomSheet / desktop Dialog. Opening it runs only the local
 * rule engine over the selected captions run and the synthetic catalog; no
 * network request, AWS call, or fixture write is possible here.
 */
export function NextSessionsPanel({
  isOpen,
  onOpenChange,
  desktop,
  run,
}: {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  desktop: boolean;
  run: CaptionRun;
}) {
  const store = useMemo(() => getNextSessionPlanStore(), []);
  const [plan, setPlan] = useState<NextSessionPlanState>(() => store.getState());
  const now = useMemo(
    () =>
      typeof window === 'undefined'
        ? fixtureNowFromSearch('')
        : fixtureNowFromSearch(window.location.search),
    [],
  );

  useEffect(() => {
    if (isOpen) setPlan(store.getState());
  }, [isOpen, store]);

  const content = (
    <NextSessionsContent
      run={run}
      store={store}
      plan={plan}
      onPlanChange={setPlan}
      now={now}
    />
  );

  if (desktop) {
    return (
      <Dialog
        isOpen={isOpen}
        onOpenChange={onOpenChange}
        width={820}
        maxHeight="90dvh"
        padding={0}
        purpose="form"
      >
        <DialogHeader
          title="次のセッションを探す"
          subtitle="字幕から端末内のルールで候補を選びます"
          onOpenChange={onOpenChange}
        />
        {isOpen && content}
      </Dialog>
    );
  }

  return (
    <BottomSheet
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      label="次のセッションを探す"
      height="tall"
      padding={0}
      purpose="form"
    >
      {isOpen && (
        <VStack gap={0}>
          <HStack padding={4} vAlign="center" hAlign="between" gap={2}>
            <VStack gap={0.5}>
              <Heading level={2}>次のセッションを探す</Heading>
              <Text size="sm" color="secondary">
                字幕から端末内のルールで候補を選びます
              </Text>
            </VStack>
            <Button
              label="閉じる"
              variant="ghost"
              onClick={() => onOpenChange(false)}
              data-testid="next-sessions-close"
            />
          </HStack>
          {content}
        </VStack>
      )}
    </BottomSheet>
  );
}