import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Center } from '@astryxdesign/core/Center';
import { Heading } from '@astryxdesign/core/Heading';
import { Icon } from '@astryxdesign/core/Icon';
import { Layout, LayoutContent, LayoutPanel } from '@astryxdesign/core/Layout';
import { Link } from '@astryxdesign/core/Link';
import { List, ListItem } from '@astryxdesign/core/List';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Spinner } from '@astryxdesign/core/Spinner';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Thumbnail } from '@astryxdesign/core/Thumbnail';
import { ArrowLeftIcon } from '@heroicons/react/24/outline';
import { useMemo, useRef, useState } from 'react';
import type {
  HandsonLab,
  HandsonNavigator,
} from '../../../../services/shared/types';
import {
  askNavigator,
  buildQuestion,
  formatMaskHits,
  maskSecrets,
  MockNavigator,
  type MaskHits,
  type NavigatorKind,
} from '../lib/handson/navigator';
import { handsonMockAnswer } from './handson-fixture';
import {
  HandsOnStore,
  navigatorKindLabel,
  type HandsonShotView,
  type KeyValueStorage,
} from './handson-store';

interface PanelState {
  open: boolean;
  kind: NavigatorKind;
  /** Masked, user-editable screen text. */
  text: string;
  question: string;
  /** Counts from the original OCR when the panel was opened. */
  hits: MaskHits;
  loading: boolean;
  error?: string;
  answer?: HandsonNavigator;
}

const clock = (ms: number): string =>
  new Date(ms).toLocaleTimeString('ja-JP', {
    timeZone: 'America/Los_Angeles',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

const dayLabel = (ms: number): string =>
  new Date(ms).toLocaleDateString('ja-JP', {
    timeZone: 'America/Los_Angeles',
    month: 'numeric',
    day: 'numeric',
  });

function labRange(lab: HandsonLab): string {
  const end = lab.endedAt ? `–${clock(lab.endedAt)}` : '';
  return `${dayLabel(lab.startedAt)} ${clock(lab.startedAt)}${end} (ラスベガス時間)`;
}

function Lines({ text, testId }: { text: string; testId?: string }) {
  return (
    <VStack gap={0.5} data-testid={testId}>
      {text.split('\n').map((line, index) => (
        <Text key={`${index}-${line.slice(0, 12)}`} size="sm" wordBreak="break-word">
          {line || ' '}
        </Text>
      ))}
    </VStack>
  );
}

function AnswerView({
  shotId,
  navigator,
  memoAdded,
  onMemo,
}: {
  shotId: string;
  navigator: HandsonNavigator;
  memoAdded: boolean;
  onMemo: () => void;
}) {
  return (
    <VStack gap={2} data-testid={`navigator-answer-${shotId}`}>
      <HStack gap={2} vAlign="center" wrap="wrap">
        <Heading level={5}>回答</Heading>
        <Badge
          variant={navigator.grounded ? 'success' : 'warning'}
          label={navigator.grounded ? '出典あり' : '出典なし'}
        />
      </HStack>
      <Lines text={navigator.answer} />
      <VStack gap={1}>
        <Text size="sm" weight="semibold">出典</Text>
        {navigator.sources.length === 0 && (
          <Text size="sm" color="secondary">出典はありません。</Text>
        )}
        {navigator.sources.map((source) => (
          <VStack key={`${source.n}-${source.url}`} data-testid={`navigator-source-${source.n}-${shotId}`}>
            <Link
              href={source.url}
              isExternalLink
              target="_blank"
              rel="noopener noreferrer"
              hasUnderline
            >
              {`[S${source.n}] ${source.title}`}
            </Link>
          </VStack>
        ))}
      </VStack>
      <Text size="sm" color="secondary" data-testid={`navigator-grounded-${shotId}`}>
        {navigator.grounded
          ? '公式ドキュメントの出典に基づく回答です（モック）。'
          : '出典を確認できませんでした。内容を確認してください（モック）。'}
      </Text>
      <HStack>
        <Button
          label={memoAdded ? 'メモに追加しました' : 'メモに追加'}
          variant="secondary"
          isDisabled={memoAdded}
          onClick={onMemo}
          data-testid={`navigator-memo-${shotId}`}
        />
      </HStack>
    </VStack>
  );
}

function NavigatorPanel({
  shot,
  panel,
  onText,
  onQuestion,
  onSend,
  onCancel,
  onMemo,
}: {
  shot: HandsonShotView;
  panel: PanelState;
  onText: (value: string) => void;
  onQuestion: (value: string) => void;
  onSend: () => void;
  onCancel: () => void;
  onMemo: () => void;
}) {
  const built = buildQuestion(panel.kind, panel.text, panel.question);
  const memoAdded =
    panel.answer !== undefined &&
    shot.memoAppendedAt !== undefined &&
    shot.memoAppendedAt === panel.answer.at;

  return (
    <Card variant="muted" padding={3}>
      <VStack gap={3} data-testid={`navigator-panel-${shot.id}`}>
        <HStack gap={2} vAlign="center" wrap="wrap">
          <Heading level={4}>{navigatorKindLabel(panel.kind)}</Heading>
          <Badge variant="info" label="モック" />
        </HStack>
        <VStack
          gap={1}
          data-testid={`navigator-mask-counts-${shot.id}`}
          data-access-key={panel.hits.accessKey}
          data-secret-key={panel.hits.secretKey}
          data-arn-account={panel.hits.arnAccount}
          data-account-id={panel.hits.accountId}
          data-email={panel.hits.email}
          data-token={panel.hits.token}
        >
          <Text size="sm" weight="semibold">送信前にマスクした項目</Text>
          <Text size="sm" color="secondary" data-testid={`navigator-mask-summary-${shot.id}`}>
            {formatMaskHits(panel.hits)}
          </Text>
        </VStack>
        <TextArea
          label="送信する画面の文字（マスク済み・編集できます）"
          value={panel.text}
          onChange={onText}
          rows={6}
          isReadOnly={panel.loading}
          hasSpellCheck={false}
          data-testid={`navigator-text-${shot.id}`}
        />
        <TextInput
          label="質問（任意）"
          value={panel.question}
          onChange={onQuestion}
          isReadOnly={panel.loading}
          placeholder="例: このエラーの対処は？"
          width="100%"
          data-testid={`navigator-question-${shot.id}`}
        />
        <Text
          size="sm"
          color="secondary"
          hasTabularNumbers
          data-testid={`navigator-count-${shot.id}`}
          data-length={built.question.length}
        >
          {`送信文 ${built.question.length} / 500 文字`}
        </Text>
        <Card variant="muted" padding={2}>
          <VStack gap={1}>
            <Text size="sm" color="secondary">送信内容プレビュー</Text>
            <Lines text={built.question} testId={`navigator-preview-${shot.id}`} />
          </VStack>
        </Card>
        {panel.error && (
          <VStack gap={1} data-testid={`navigator-error-${shot.id}`}>
            <Badge variant="error" label="エラー" />
            <Text size="sm" color="secondary">{panel.error}</Text>
          </VStack>
        )}
        {panel.loading && (
          <HStack gap={2} vAlign="center">
            <Spinner size="sm" aria-label="送信中" />
            <Text size="sm" data-testid={`navigator-loading-${shot.id}`}>送信中…</Text>
          </HStack>
        )}
        {panel.answer && (
          <AnswerView
            shotId={shot.id}
            navigator={panel.answer}
            memoAdded={memoAdded}
            onMemo={onMemo}
          />
        )}
        <HStack gap={2} wrap="wrap">
          <Button
            label="送信"
            variant="primary"
            onClick={onSend}
            isLoading={panel.loading}
            isDisabled={!built.question.trim()}
            data-testid={`navigator-send-${shot.id}`}
          />
          <Button
            label="キャンセル"
            variant="ghost"
            onClick={onCancel}
            data-testid={`navigator-cancel-${shot.id}`}
          />
        </HStack>
      </VStack>
    </Card>
  );
}

function CaptureCard({
  shot,
  panel,
  onOpen,
  onText,
  onQuestion,
  onSend,
  onCancel,
  onMemo,
  onEditOcr,
  onEditNote,
}: {
  shot: HandsonShotView;
  panel?: PanelState;
  onOpen: (kind: NavigatorKind) => void;
  onText: (value: string) => void;
  onQuestion: (value: string) => void;
  onSend: () => void;
  onCancel: () => void;
  onMemo: () => void;
  onEditOcr: (value: string) => void;
  onEditNote: (value: string) => void;
}) {
  const step = shot.stepNo ?? 0;
  return (
    <Card padding={3}>
      <VStack gap={3} data-testid={`handson-shot-${shot.id}`}>
        <HStack gap={3} vAlign="start" wrap="wrap">
          <Thumbnail
            src={shot.imageUrl}
            alt={`手順 ${step} の画面`}
            label={`手順 ${step} のサムネイル`}
            data-testid={`handson-shot-image-${shot.id}`}
          />
          <VStack gap={1}>
            <HStack gap={2} vAlign="center" wrap="wrap">
              <Heading level={4}>{`手順 ${step}`}</Heading>
              <Text size="sm" color="secondary" hasTabularNumbers>
                {clock(shot.at)}
              </Text>
            </HStack>
            {shot.navigator && <Badge variant="neutral" label="Navigator 保存済み" />}
          </VStack>
        </HStack>
        <TextArea
          label="読み取った文字"
          value={shot.ocrText}
          onChange={onEditOcr}
          rows={5}
          hasSpellCheck={false}
          data-testid={`handson-ocr-${shot.id}`}
        />
        <TextArea
          label="メモ"
          value={shot.note ?? ''}
          onChange={onEditNote}
          rows={2}
          data-testid={`handson-note-${shot.id}`}
        />
        <HStack gap={2} wrap="wrap">
          <Button
            label="次にやること"
            variant="secondary"
            onClick={() => onOpen('next')}
            data-testid={`handson-next-${shot.id}`}
          />
          <Button
            label="エラーの原因"
            variant="secondary"
            onClick={() => onOpen('error')}
            data-testid={`handson-error-${shot.id}`}
          />
        </HStack>
        {shot.navigator && !panel?.open && (
          <AnswerView
            shotId={shot.id}
            navigator={shot.navigator}
            memoAdded={shot.memoAppendedAt === shot.navigator.at}
            onMemo={onMemo}
          />
        )}
        {panel?.open && (
          <NavigatorPanel
            shot={shot}
            panel={panel}
            onText={onText}
            onQuestion={onQuestion}
            onSend={onSend}
            onCancel={onCancel}
            onMemo={onMemo}
          />
        )}
      </VStack>
    </Card>
  );
}

/**
 * T-055 hands-on screen: a synthetic lab list/detail with editable captures
 * and an inline Navigator panel. All answers are deterministic mocks; there
 * is no AWS, AgentCore, network, or real user data.
 */
export function HandsOnScreen({ desktop }: { desktop: boolean }) {
  const storeRef = useRef<HandsOnStore | null>(null);
  if (!storeRef.current) {
    let storage: KeyValueStorage | null = null;
    try {
      storage = window.localStorage;
    } catch {
      storage = null;
    }
    storeRef.current = new HandsOnStore({ storage });
  }
  const store = storeRef.current;
  const [revision, setRevision] = useState(0);
  const refresh = () => setRevision((value) => value + 1);
  const [selectedLabId, setSelectedLabId] = useState(store.getLabs()[0]?.id ?? '');
  const [phoneDetail, setPhoneDetail] = useState(false);
  const [panels, setPanels] = useState<Record<string, PanelState>>({});
  const controllers = useRef<Record<string, AbortController>>({});

  const mode =
    typeof window === 'undefined'
      ? null
      : new URLSearchParams(window.location.search).get('navigator');
  const navigator = useMemo(
    () =>
      new MockNavigator({
        answer: handsonMockAnswer,
        delayMs: mode === 'slow' ? 800 : 60,
        fail: mode === 'error',
      }),
    [mode],
  );

  // `revision` intentionally invalidates this read after store mutations.
  void revision;
  const labs = store.getLabs();
  const selectedLab = labs.find((lab) => lab.id === selectedLabId) ?? labs[0];
  const shots = selectedLab ? store.getShots(selectedLab.id) : [];

  const openPanel = (shot: HandsonShotView, kind: NavigatorKind) => {
    setPanels((current) => {
      const existing = current[shot.id];
      if (existing) {
        return {
          ...current,
          [shot.id]: {
            ...existing,
            open: true,
            kind,
            error: undefined,
            answer: existing.kind === kind ? existing.answer : undefined,
          },
        };
      }
      const masked = maskSecrets(shot.ocrText);
      return {
        ...current,
        [shot.id]: {
          open: true,
          kind,
          text: masked.text,
          question: '',
          hits: masked.hits,
          loading: false,
        },
      };
    });
  };

  const updatePanel = (shotId: string, patch: Partial<PanelState>) => {
    setPanels((current) => ({
      ...current,
      [shotId]: { ...current[shotId], ...patch },
    }));
  };

  const closePanel = (shotId: string) => {
    controllers.current[shotId]?.abort();
    delete controllers.current[shotId];
    updatePanel(shotId, { open: false, loading: false });
  };

  const send = async (shot: HandsonShotView) => {
    const panel = panels[shot.id];
    if (!panel || panel.loading) return;
    const built = buildQuestion(panel.kind, panel.text, panel.question);
    const controller = new AbortController();
    controllers.current[shot.id] = controller;
    updatePanel(shot.id, { loading: true, error: undefined, answer: undefined });
    try {
      const result = await askNavigator(
        navigator,
        { kind: panel.kind, question: built.question, captureId: shot.id },
        controller.signal,
      );
      const previous = store.getShot(shot.id)?.navigator;
      const saved: HandsonNavigator = {
        kind: panel.kind,
        question: built.question,
        answer: result.answer,
        sources: result.sources,
        grounded: result.grounded,
        at: previous ? Math.max(Date.now(), previous.at + 1) : Date.now(),
      };
      store.saveNavigator(shot.id, saved);
      refresh();
      updatePanel(shot.id, { loading: false, error: undefined, answer: saved });
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') return;
      updatePanel(shot.id, {
        loading: false,
        error:
          '回答を取得できませんでした。入力内容は保持しています。もう一度お試しください。',
      });
    } finally {
      delete controllers.current[shot.id];
    }
  };

  const appendMemo = (shot: HandsonShotView, navigatorAt: number) => {
    store.appendNavigatorToNote(shot.id, navigatorAt);
    refresh();
  };

  const list = (
    <VStack gap={3} data-testid="handson-lab-list">
      <HStack gap={2} vAlign="center" hAlign="between" wrap="wrap">
        <Heading level={2}>ハンズオンラボ</Heading>
        <Text size="sm" color="secondary" hasTabularNumbers>{`${labs.length}件`}</Text>
      </HStack>
      <Text size="sm" color="secondary">
        合成データのラボです。画面の文字とメモは端末内だけで編集できます。
      </Text>
      <List density="balanced" hasDividers>
        {labs.map((lab) => (
          <ListItem
            key={lab.id}
            isSelected={lab.id === selectedLab?.id}
            onClick={() => {
              setSelectedLabId(lab.id);
              if (!desktop) setPhoneDetail(true);
            }}
            data-testid={`handson-lab-${lab.id}`}
            label={
              <VStack gap={1}>
                <Text weight="semibold" wordBreak="break-word">{lab.title}</Text>
                <Text size="sm" color="secondary" hasTabularNumbers>{labRange(lab)}</Text>
                <Text size="sm" color="secondary" hasTabularNumbers>
                  {`${store.getShots(lab.id).length} キャプチャ`}
                </Text>
              </VStack>
            }
          />
        ))}
      </List>
    </VStack>
  );

  const detail = selectedLab ? (
    <VStack gap={4} data-testid="handson-detail">
      {!desktop && (
        <HStack>
          <Button
            label="ラボ一覧"
            variant="ghost"
            icon={<Icon icon={ArrowLeftIcon} size="sm" />}
            onClick={() => setPhoneDetail(false)}
            data-testid="handson-back"
          />
        </HStack>
      )}
      <VStack gap={1}>
        <Heading level={2} data-testid="handson-lab-title">{selectedLab.title}</Heading>
        <Text size="sm" color="secondary" hasTabularNumbers>{labRange(selectedLab)}</Text>
        {selectedLab.note && (
          <Text size="sm" color="secondary" data-testid="handson-lab-note">
            {selectedLab.note}
          </Text>
        )}
      </VStack>
      <Card variant="muted">
        <VStack gap={1} data-testid="handson-mock-notice">
          <Text weight="semibold">ローカルデモ（モック回答）</Text>
          <Text size="sm" color="secondary">
            回答は固定の合成データです。AWS・AgentCore・公式ドキュメントの検索には接続していません。バックエンド接続後に実際の回答へ切り替わります。
          </Text>
        </VStack>
      </Card>
      <VStack gap={3}>
        <Heading level={3}>キャプチャ</Heading>
        {shots.map((shot) => (
          <CaptureCard
            key={shot.id}
            shot={shot}
            panel={panels[shot.id]}
            onOpen={(kind) => openPanel(shot, kind)}
            onText={(value) => updatePanel(shot.id, { text: value })}
            onQuestion={(value) => updatePanel(shot.id, { question: value })}
            onSend={() => void send(shot)}
            onCancel={() => closePanel(shot.id)}
            onMemo={() => {
              const current = panels[shot.id]?.answer ?? shot.navigator;
              if (current) appendMemo(shot, current.at);
            }}
            onEditOcr={(value) => {
              store.updateOcr(shot.id, value);
              refresh();
            }}
            onEditNote={(value) => {
              store.updateNote(shot.id, value);
              refresh();
            }}
          />
        ))}
      </VStack>
    </VStack>
  ) : (
    <Center minHeight={240} padding={4}>
      <Text color="secondary" data-testid="handson-empty">表示できるラボがありません。</Text>
    </Center>
  );

  return desktop ? (
    <Layout
      height="fill"
      start={
        <LayoutPanel width="42%" hasDivider padding={4} label="ハンズオンラボ一覧">
          {list}
        </LayoutPanel>
      }
      content={<LayoutContent padding={5}>{detail}</LayoutContent>}
    />
  ) : (
    <LayoutContent padding={3}>
      {phoneDetail && selectedLab ? detail : list}
    </LayoutContent>
  );
}

