import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Center } from '@astryxdesign/core/Center';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { Layout, LayoutContent, LayoutHeader } from '@astryxdesign/core/Layout';
import { Lightbox, type LightboxMedia } from '@astryxdesign/core/Lightbox';
import { List, ListItem } from '@astryxdesign/core/List';
import { Spinner } from '@astryxdesign/core/Spinner';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { ToggleButton } from '@astryxdesign/core/ToggleButton';
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import {
  SHARE_DEFAULT_TITLE,
  shareDayKey,
} from '../../../../services/shared/share-reader';
import type {
  ShareItem,
  ShareSnapshot,
  ShareSummary,
} from '../../../../services/shared/types';
import type { SnapshotDay } from '../../../../services/shared/share-doc';
import type { PublishedShare } from './local-share-contract';
import { localShareAvailability, localShareNotAvailableMessage } from './local-share-reader';
import {
  loadShareForViewer,
  loadShareSnapshot,
  shareIdFromHash,
  shareIdFromPath,
  type ShareFetch,
} from './share-loader';
import { publishedShareDay, publishedShareToSnapshot } from './local-share-view';

const OP_KINDS = new Set(['captions', 'translate', 'voice', 'reco', 'report', 'announce']);

const FILTERS = [
  { id: 'all', label: 'すべて' },
  { id: 'session', label: 'セッション' },
  { id: 'photo', label: '写真' },
  { id: 'memo', label: 'メモ' },
  { id: 'summary', label: '字幕の要約' },
  { id: 'place', label: '場所' },
] as const;
type Filter = (typeof FILTERS)[number]['id'];

const KIND_LABEL: Record<string, string> = {
  session: 'セッション',
  photo: '写真',
  memo: 'メモ',
  move: '移動',
  stay: '滞在',
  conv: '会話',
  cam: 'カメラ',
  ask: '質問',
  captions: '字幕',
};

const LA_TIME = new Intl.DateTimeFormat('ja-JP', {
  timeZone: 'America/Los_Angeles',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
const LA_DATE = new Intl.DateTimeFormat('ja-JP', {
  timeZone: 'America/Los_Angeles',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
});

function formatTime(epochMs: number): string {
  return LA_TIME.format(new Date(epochMs));
}

function timeLabel(item: ShareItem): string {
  const start = formatTime(item.start);
  return item.end > item.start + 60_000 ? `${start}–${formatTime(item.end)}` : start;
}

function dayLabel(day: string): string {
  const [, month, date] = day.split('-');
  return `${Number(month)}月${Number(date)}日`;
}

function publishedLabel(iso: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : LA_DATE.format(date);
}

function kindLabel(kind: string): string {
  return KIND_LABEL[kind] ?? kind;
}

function itemMatchesKind(item: ShareItem, filter: Filter, photos: Record<string, string>): boolean {
  if (filter === 'all') return true;
  if (filter === 'session') return item.kind === 'session';
  if (filter === 'memo') return item.kind === 'memo';
  if (filter === 'place') return item.kind === 'stay' || item.kind === 'move';
  if (filter === 'photo') return item.kind === 'photo' || !!photos[item.id];
  return false;
}

function itemMatchesText(item: ShareItem, needle: string): boolean {
  if (!needle) return true;
  return [item.title, item.text, item.placeName, item.session?.room, item.session?.code].some(
    (value) => value?.toLowerCase().includes(needle),
  );
}

function summaryMatchesText(summary: ShareSummary, needle: string): boolean {
  if (!needle) return true;
  return [summary.overview, summary.place, ...summary.points, ...summary.notes].some((value) =>
    value?.toLowerCase().includes(needle),
  );
}

type LoadState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; snapshot: ShareSnapshot }
  | { kind: 'local'; share: PublishedShare };

const PHOTO_IMAGE_STYLE: CSSProperties = {
  display: 'block',
  width: '100%',
  aspectRatio: '1 / 1',
  objectFit: 'cover',
  borderRadius: 'var(--radius-element)',
};

function PhotoThumb({
  src,
  alt,
  onOpen,
}: {
  src: string;
  alt: string;
  onOpen: () => void;
}) {
  return (
    <Button
      label={alt}
      variant="ghost"
      size="sm"
      width="100%"
      onClick={onOpen}
      data-testid="share-photo"
    >
      <img
        src={src}
        alt={alt}
        loading="lazy"
        decoding="async"
        style={PHOTO_IMAGE_STYLE}
      />
    </Button>
  );
}

function ItemRow({
  item,
  photo,
  onOpenPhoto,
}: {
  item: ShareItem;
  photo?: string;
  onOpenPhoto: () => void;
}) {
  const session = item.session;
  const sessionLine = session
    ? [session.code, session.levelLabel, session.typeLabel, session.room].filter(Boolean).join(' / ')
    : '';
  const place = item.placeName && item.placeName !== item.title ? item.placeName : '';
  return (
    <ListItem
      align="start"
      data-testid={`share-item-${item.kind}`}
      label={
        <VStack gap={1}>
          <HStack gap={2} vAlign="center" wrap="wrap">
            <Text size="sm" color="secondary" hasTabularNumbers>
              {timeLabel(item)}
            </Text>
            <Text size="sm" color="accent" weight="medium">
              {kindLabel(item.kind)}
            </Text>
            <Text weight="semibold" textWrap="pretty">
              {item.title || '(無題)'}
            </Text>
          </HStack>
          {sessionLine && (
            <Text size="sm" color="secondary" textWrap="pretty">
              {sessionLine}
            </Text>
          )}
          {place && (
            <Text size="sm" color="secondary" textWrap="pretty">
              {place}
            </Text>
          )}
          {item.text && item.kind !== 'session' && item.text !== item.title && (
            <Text size="sm" textWrap="pretty">
              {item.text}
            </Text>
          )}
          {photo && (
            <Grid columns={{ minWidth: 140, max: 4 }} gap={2}>
              <PhotoThumb src={photo} alt={item.title || '写真'} onOpen={onOpenPhoto} />
            </Grid>
          )}
        </VStack>
      }
    />
  );
}

function SummaryCard({ summary }: { summary: ShareSummary }) {
  return (
    <VStack data-testid="share-summary">
      <VStack gap={1} padding={3}>
        <Text size="sm" color="secondary" textWrap="pretty">
          {`${formatTime(summary.at)}${summary.place ? ` ・ ${summary.place}` : ''} ・ 字幕の要約 (AI が作成。全文ではありません)`}
        </Text>
        <Text textWrap="pretty">{summary.overview}</Text>
        {summary.points.length > 0 && (
          <VStack gap={0.5}>
            {summary.points.map((point) => (
              <Text key={point} size="sm" textWrap="pretty">
                {`・ ${point}`}
              </Text>
            ))}
          </VStack>
        )}
        {summary.notes.length > 0 && (
          <Text size="sm" color="secondary" textWrap="pretty">
            {`発表された製品・機能: ${summary.notes.join('、')}`}
          </Text>
        )}
      </VStack>
    </VStack>
  );
}

function DaySection({
  day,
  items,
  summaries,
  photos,
  extra,
  onOpenPhoto,
}: {
  day: string;
  items: ShareItem[];
  summaries: ShareSummary[];
  photos: Record<string, string>;
  extra?: SnapshotDay;
  onOpenPhoto: (id: string) => void;
}) {
  return (
    <VStack gap={3} data-testid="share-day-section" data-day={day}>
      <Heading level={2}>{dayLabel(day)}</Heading>
      {items.length > 0 ? (
        <List density="balanced" hasDividers>
          {items.map((item) => (
            <ItemRow
              key={item.id}
              item={item}
              photo={photos[item.id]}
              onOpenPhoto={() => onOpenPhoto(item.id)}
            />
          ))}
        </List>
      ) : (
        <Text color="secondary">{`${dayLabel(day)} の記録はありません。`}</Text>
      )}
      {summaries.length > 0 && (
        <VStack gap={2} data-testid="share-summaries">
          <Heading level={3}>字幕の要約</Heading>
          {summaries.map((summary) => (
            <SummaryCard key={summary.id} summary={summary} />
          ))}
        </VStack>
      )}
      {extra && extra.captionText.length > 0 && (
        <VStack gap={2} data-testid="share-caption-text">
          <Heading level={3}>字幕の全文</Heading>
          {extra.captionText.map((run) => (
            <VStack key={run.id} gap={0.5} data-testid="share-caption-run">
              {run.lines.map((line, index) => (
                <Text key={index} size="sm" textWrap="pretty">
                  {line.en} / {line.ja}
                </Text>
              ))}
            </VStack>
          ))}
        </VStack>
      )}
      {extra && extra.conversations.length > 0 && (
        <VStack gap={2} data-testid="share-history">
          <Heading level={3}>会話の履歴</Heading>
          {extra.conversations.map((conversation) => (
            <VStack key={conversation.id} gap={0.5} data-testid="share-history-conversation">
              <Text weight="semibold">{conversation.title || '会話の履歴'}</Text>
              {conversation.lines.map((line, index) => (
                <Text key={index} size="sm" textWrap="pretty">
                  {line.original} → {line.translated}
                </Text>
              ))}
            </VStack>
          ))}
        </VStack>
      )}
    </VStack>
  );
}

function EmptyState() {
  return (
    <Center minHeight={320} padding={6}>
      <VStack gap={2} data-testid="share-empty">
        <Heading level={2}>記録がありません</Heading>
        <Text color="secondary" textWrap="pretty">
          この共有には表示できる記録がありません。
        </Text>
      </VStack>
    </Center>
  );
}

/**
 * Read-only viewer for old `/share/#<uuid>` links (T-021).
 *
 * It renders only validated snapshot data as React text nodes: no HTML
 * execution, no editor, no AWS SDK/auth/microphone/analytics, no external
 * resources, and no writes. In fixture mode the caller injects a local fetch
 * map; otherwise the caller must inject a same-origin fetch.
 */
export function ShareApp({
  fetcher,
  fixtureName,
}: {
  fetcher?: ShareFetch;
  fixtureName?: string | null;
}) {
  const fixtureMode = fixtureName != null;
  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  const [day, setDay] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = () => {
      const id = fixtureMode
        ? shareIdFromHash(window.location.hash, true)
        : shareIdFromPath(window.location.pathname) ?? shareIdFromHash(window.location.hash, false);
      if (!id) {
        setState({
          kind: 'error',
          message: '共有リンクが正しくありません。URL を確認してください。',
        });
        return;
      }
      setState({ kind: 'loading' });
      const fetchImpl = fetcher ?? globalThis.fetch.bind(globalThis);
      const onError = (error: unknown) => {
        if (!cancelled) {
          setState({
            kind: 'error',
            message:
              error instanceof Error && error.message
                ? error.message
                : '共有を開けませんでした。',
          });
        }
      };
      if (fixtureMode) {
        loadShareSnapshot(id, fetchImpl).then((snapshot) => {
          if (!cancelled) setState({ kind: 'ready', snapshot });
        }, onError);
        return;
      }
      loadShareForViewer(id, fetchImpl).then((result) => {
        if (cancelled) return;
        setState(
          result.kind === 'local'
            ? { kind: 'local', share: result.share }
            : { kind: 'ready', snapshot: result.snapshot },
        );
      }, onError);
    };
    load();
    window.addEventListener('hashchange', load);
    return () => {
      cancelled = true;
      window.removeEventListener('hashchange', load);
    };
  }, [fetcher, fixtureMode]);

  const localShare = state.kind === 'local' ? state.share : null;
  const localSnapshot = useMemo(
    () => (localShare ? publishedShareToSnapshot(localShare) : null),
    [localShare],
  );
  const snapshot = state.kind === 'ready' ? state.snapshot : localSnapshot;
  const items = snapshot?.items ?? [];
  const photos = snapshot?.photos ?? {};
  const summaries = snapshot?.metadata.summaries ?? [];
  const displayItems = useMemo(() => items.filter((item) => !OP_KINDS.has(item.kind)), [items]);

  const days = useMemo(() => {
    const keys = new Set<string>();
    for (const item of displayItems) keys.add(shareDayKey(item.start));
    for (const summary of summaries) keys.add(shareDayKey(summary.at));
    if (localShare) {
      for (const entry of localShare.doc.days) keys.add(entry.date);
    }
    return [...keys].sort((a, b) => {
      if (a === 'unknown') return 1;
      if (b === 'unknown') return -1;
      return a.localeCompare(b);
    });
  }, [displayItems, summaries, localShare]);

  useEffect(() => {
    if (days.length > 0 && !days.includes(day)) setDay(days[0]);
  }, [days, day]);

  const needle = query.trim().toLowerCase();
  const perDay = useMemo(() => {
    const map = new Map<string, { items: ShareItem[]; summaries: ShareSummary[] }>();
    for (const key of days) {
      const dayItems = displayItems.filter((item) => shareDayKey(item.start) === key);
      const daySummaries = summaries.filter((summary) => shareDayKey(summary.at) === key);
      map.set(key, {
        items:
          filter === 'summary'
            ? []
            : dayItems.filter(
                (item) => itemMatchesKind(item, filter, photos) && itemMatchesText(item, needle),
              ),
        summaries:
          filter === 'all' || filter === 'summary'
            ? daySummaries.filter((summary) => summaryMatchesText(summary, needle))
            : [],
      });
    }
    return map;
  }, [days, displayItems, summaries, filter, photos, needle]);

  const visibleDays = needle
    ? days.filter((key) => {
        const value = perDay.get(key);
        return (value?.items.length ?? 0) + (value?.summaries.length ?? 0) > 0;
      })
    : days.filter((key) => key === day);

  const shotEntries = useMemo(() => {
    const out: { id: string; media: LightboxMedia }[] = [];
    for (const key of visibleDays) {
      for (const item of perDay.get(key)?.items ?? []) {
        const src = photos[item.id];
        if (src) {
          const alt = `${dayLabel(key)} ${formatTime(item.start)} ${item.title}`;
          out.push({ id: item.id, media: { src, alt, caption: alt, type: 'image' } });
        }
      }
    }
    return out;
  }, [visibleDays, perDay, photos]);
  const shots = shotEntries.map((entry) => entry.media);

  const openShot = (id: string) => {
    const index = shotEntries.findIndex((entry) => entry.id === id);
    setLightboxIndex(index >= 0 ? index : 0);
  };

  if (state.kind === 'loading') {
    return (
      <Center minHeight="100vh">
        <Spinner size="lg" label="読み込み中" />
      </Center>
    );
  }

  if (state.kind === 'error') {
    return (
      <Center minHeight="100vh" padding={4}>
        <VStack gap={3} data-testid="share-error">
          <Banner
            status="error"
            title="開けませんでした"
            description={state.message}
            collapsible={false}
          />
        </VStack>
      </Center>
    );
  }

  if (state.kind === 'local') {
    const availability = localShareAvailability(state.share);
    if (availability === 'revoked' || availability === 'expired') {
      return (
        <Center minHeight="100vh" padding={4}>
          <VStack gap={3} data-testid="share-not-available">
            <Banner
              status="warning"
              title="共有を利用できません"
              description={localShareNotAvailableMessage()}
              collapsible={false}
            />
          </VStack>
        </Center>
      );
    }
    if (availability === 'passcode') {
      return (
        <Center minHeight="100vh" padding={4}>
          <VStack gap={3} data-testid="share-passcode-required">
            <Banner
              status="info"
              title="パスコードで保護されています"
              description="この共有はパスコードで保護されています。発行者に確認してください。AI Markdown / llms.txt は発行されていません。"
              collapsible={false}
            />
          </VStack>
        </Center>
      );
    }
  }

  if (!snapshot) return null;

  const metadata = snapshot.metadata;
  const title = metadata.title || SHARE_DEFAULT_TITLE;
  const published = publishedLabel(metadata.publishedAt);
  const period = metadata.period;
  const isEmpty =
    snapshot.items.length === 0 || (displayItems.length === 0 && summaries.length === 0);
  const total =
    visibleDays.reduce(
      (sum, key) =>
        sum + (perDay.get(key)?.items.length ?? 0) + (perDay.get(key)?.summaries.length ?? 0),
      0,
    );

  return (
    <>
      <Layout
        height="auto"
        padding={4}
        contentWidth={960}
      header={
        <LayoutHeader padding={4} hasDivider>
          <VStack gap={2} data-testid="share-header">
            <HStack gap={2} vAlign="center" wrap="wrap">
              <Heading level={1} data-testid="share-title">
                {title}
              </Heading>
              <HStack data-testid="share-readonly-badge">
                <Badge variant="info" label="読み取り専用" />
              </HStack>
            </HStack>
            {metadata.description && <Text textWrap="pretty">{metadata.description}</Text>}
            <Text color="secondary" size="sm" textWrap="pretty" data-testid="share-snapshot-note">
              {`これは読み取り専用のスナップショットです。公開日: ${published || '不明'}。公開後の変更は反映されません。`}
            </Text>
            {period && (
              <Text color="secondary" size="sm" data-testid="share-period">
                {`期間: ${period.from} から ${period.to} まで (ラスベガス時間)`}
              </Text>
            )}
          </VStack>
        </LayoutHeader>
      }
      content={
        <LayoutContent padding={4}>
          <VStack gap={5}>
            {isEmpty ? (
              <EmptyState />
            ) : (
              <>
                <VStack gap={3}>
                  <TextInput
                    label="検索"
                    type="search"
                    value={query}
                    onChange={setQuery}
                    placeholder="タイトル・メモ・場所で検索"
                    width="100%"
                    hasClear
                    data-testid="share-search"
                  />
                  <HStack gap={2} wrap="wrap" data-testid="share-filters">
                    {FILTERS.map((entry) => (
                      <ToggleButton
                        key={entry.id}
                        label={entry.label}
                        isPressed={filter === entry.id}
                        onPressedChange={() => setFilter(entry.id)}
                        data-testid={`share-filter-${entry.id}`}
                      />
                    ))}
                  </HStack>
                </VStack>

                <VStack data-testid="share-days">
                  <TabList
                    value={day}
                    onChange={(value) => {
                      setQuery('');
                      setDay(value);
                    }}
                    size="lg"
                    hasDivider
                  >
                    {days.map((key) => {
                      const value = perDay.get(key);
                      const count =
                        (value?.items.length ?? 0) + (value?.summaries.length ?? 0);
                      return (
                        <Tab
                          key={key}
                          value={key}
                          label={`${dayLabel(key)} (${count})`}
                        />
                      );
                    })}
                  </TabList>
                </VStack>

                {needle && (
                  <Text color="secondary" role="status" data-testid="share-search-result">
                    {`「${query.trim()}」の検索結果: ${total} 件`}
                  </Text>
                )}

                {visibleDays.length === 0 ? (
                  <Center minHeight={200}>
                    <Text color="secondary" data-testid="share-no-results">
                      該当する記録はありません。
                    </Text>
                  </Center>
                ) : (
                  visibleDays.map((key) => (
                    <DaySection
                      key={key}
                      day={key}
                      items={perDay.get(key)?.items ?? []}
                      summaries={perDay.get(key)?.summaries ?? []}
                      photos={photos}
                      extra={localShare ? publishedShareDay(localShare, key) : undefined}
                      onOpenPhoto={openShot}
                    />
                  ))
                )}
              </>
            )}
            <Text size="xsm" color="secondary">
              共有リンクは発行した本人がいつでも取り消せます。取り消されると、このページはそれ以上見られなくなります。
            </Text>
          </VStack>
        </LayoutContent>
      }
      />
      {shots.length > 0 && (
        <Lightbox
          isOpen={lightboxIndex !== null}
          onOpenChange={(open) => {
            if (!open) setLightboxIndex(null);
          }}
          media={shots}
          index={Math.min(lightboxIndex ?? 0, shots.length - 1)}
          onIndexChange={setLightboxIndex}
          hasZoom
        />
      )}
    </>
  );
}
