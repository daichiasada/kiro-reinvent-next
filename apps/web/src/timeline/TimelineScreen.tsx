import { Badge } from '@astryxdesign/core/Badge';
import { BottomSheet } from '@astryxdesign/core/BottomSheet';
import { Button } from '@astryxdesign/core/Button';
import { Center } from '@astryxdesign/core/Center';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { Layout, LayoutContent, LayoutPanel } from '@astryxdesign/core/Layout';
import { List, ListItem } from '@astryxdesign/core/List';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { Text } from '@astryxdesign/core/Text';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type {
  TimelineDay,
  TimelinePhoto,
  TimelineRow,
} from '../../../../services/shared/timeline-view-model';
import type { TimelineTarget } from '../navigation';
import { ShareOwnerSheet } from '../share/ShareOwnerSheet';
import { PhotoGalleryProvider, usePhotoGallery } from './PhotoGallery';
import { photoBlob } from './photo-blobs';
import { timelineViewModel } from './timeline-fixture';

const WIDE_GRID_QUERY = '(min-width: 720px)';
const TIME = new Intl.DateTimeFormat('ja-JP', {
  timeZone: 'America/Los_Angeles',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

const KIND_LABEL = {
  session: 'セッション',
  memo: 'メモ',
  photo: '写真',
  caption: '字幕',
  stay: '滞在',
  move: '移動',
} as const;

const PHOTO_STYLE = {
  display: 'block',
  width: '100%',
  aspectRatio: '1 / 1',
  objectFit: 'cover',
  borderRadius: 'var(--radius-element)',
  cursor: 'pointer',
} as const;

function subscribeWideGrid(callback: () => void) {
  const query = matchMedia(WIDE_GRID_QUERY);
  query.addEventListener('change', callback);
  return () => query.removeEventListener('change', callback);
}

function useWideGrid(): boolean {
  return useSyncExternalStore(
    subscribeWideGrid,
    () => matchMedia(WIDE_GRID_QUERY).matches,
    () => false,
  );
}

function rowTime(row: TimelineRow): string {
  const start = TIME.format(new Date(row.start));
  return row.end > row.start + 60_000 ? `${start}–${TIME.format(new Date(row.end))}` : start;
}

function StatusBadge({ status }: { status: TimelineRow['status'] }) {
  if (status === 'confirmed') return null;
  return (
    <Badge
      variant={status === 'planned' ? 'warning' : 'info'}
      label={status === 'planned' ? '予定' : '推定'}
      data-testid={`timeline-status-${status}`}
    />
  );
}

function LazyPhoto({
  photo,
  photos,
  index,
}: {
  photo: TimelinePhoto;
  photos: TimelinePhoto[];
  index: number;
}) {
  const ref = useRef<HTMLImageElement>(null);
  const [isNear, setIsNear] = useState(false);
  const [url, setUrl] = useState<string>();
  const gallery = usePhotoGallery();

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    if (typeof IntersectionObserver === 'undefined') {
      setIsNear(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setIsNear(true);
          observer.disconnect();
        }
      },
      { rootMargin: '200px 0px' },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const blob = useMemo(() => photoBlob(photo.entryId), [photo.entryId]);
  useEffect(() => {
    if (!isNear) return;
    const objectUrl = URL.createObjectURL(blob);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [blob, isNear]);

  const open = () => gallery.open(photos, index);
  return (
    <img
      ref={ref}
      src={url}
      alt={photo.alt}
      loading="lazy"
      decoding="async"
      role="button"
      tabIndex={0}
      aria-haspopup="dialog"
      aria-label={`${photo.alt} を拡大`}
      data-testid="timeline-photo"
      data-photo-id={photo.entryId}
      data-loaded={url ? 'true' : 'false'}
      onClick={open}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          open();
        }
      }}
      style={PHOTO_STYLE}
    />
  );
}

export function PhotoGrid({
  photos,
  testId = 'timeline-photo-grid',
  galleryPhotos,
  galleryIndex,
}: {
  photos: TimelinePhoto[];
  testId?: string;
  /** Optional larger gallery opened by a single thumbnail (T-053 memo). */
  galleryPhotos?: TimelinePhoto[];
  galleryIndex?: number;
}) {
  const columns = useWideGrid() ? 8 : 5;
  const lightboxPhotos = galleryPhotos ?? photos;
  return (
    <Grid columns={columns} gap={1} data-testid={testId} data-columns={columns}>
      {photos.map((photo, index) => (
        <VStack key={photo.id} style={{ position: 'relative', minWidth: 0 }}>
          <LazyPhoto
            photo={photo}
            photos={lightboxPhotos}
            index={galleryPhotos ? (galleryIndex ?? index) : index}
          />
          {index === 0 && photos.length > 1 && (
            <HStack
              style={{
                position: 'absolute',
                insetInlineEnd: 'var(--spacing-1)',
                insetBlockEnd: 'var(--spacing-1)',
                pointerEvents: 'none',
              }}
            >
              <Badge
                variant="neutral"
                label={`+${photos.length - 1}`}
                data-testid="timeline-photo-count"
              />
            </HStack>
          )}
        </VStack>
      ))}
    </Grid>
  );
}

function SessionMeta({ row }: { row: TimelineRow }) {
  if (!row.session) return null;
  const session = row.session;
  const line = [
    session.code,
    session.typeLabel,
    session.levelLabel,
    session.track,
    [session.venue, session.room].filter(Boolean).join(' / '),
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <Text size="sm" color="secondary" textWrap="pretty" maxLines={2} wordBreak="break-word">
      {line}
    </Text>
  );
}

function TimelineRowItem({
  row,
  onOpen,
  isSelected,
}: {
  row: TimelineRow;
  onOpen: (row: TimelineRow) => void;
  isSelected: boolean;
}) {
  return (
    <ListItem
      align="start"
      data-testid={`timeline-row-${row.id}`}
      data-kind={row.kind}
      data-start={String(row.start)}
      data-selected={isSelected ? 'true' : 'false'}
      isSelected={isSelected}
      endContent={
        <Button
          label="詳細"
          variant="ghost"
          size="sm"
          onClick={() => onOpen(row)}
          data-testid={`timeline-open-${row.id}`}
        />
      }
      label={
        <VStack gap={1} data-selected={isSelected ? 'true' : 'false'}>
          <HStack gap={2} vAlign="center" wrap="wrap">
            <Text size="sm" color="secondary" hasTabularNumbers>
              {rowTime(row)}
            </Text>
            <StatusBadge status={row.status} />
            <Text size="sm" color="accent" weight="medium">
              {KIND_LABEL[row.kind]}
            </Text>
            <Text weight="semibold" textWrap="pretty" maxLines={2} wordBreak="break-word">
              {row.title}
            </Text>
          </HStack>
          <SessionMeta row={row} />
          {row.placeName && row.kind !== 'session' && (
            <Text size="sm" color="secondary" textWrap="pretty">
              {row.placeName}
            </Text>
          )}
          {row.excerpt && row.kind !== 'photo' && (
            <Text size="sm" textWrap="pretty" maxLines={2} wordBreak="break-word">
              {row.excerpt}
            </Text>
          )}
          {row.kind === 'photo' && row.photos && (
            <>
              {row.excerpt && (
                <Text size="sm" textWrap="pretty" maxLines={1} wordBreak="break-word">
                  {row.excerpt}
                </Text>
              )}
              <PhotoGrid photos={row.photos} />
            </>
          )}
        </VStack>
      }
    />
  );
}

function EmptyDay() {
  return (
    <Center minHeight={240} padding={4}>
      <VStack gap={2} data-testid="timeline-empty">
        <Heading level={2}>この日の記録はありません</Heading>
        <Text color="secondary" textWrap="pretty">
          日付を切り替えるか、別の日の記録を確認してください。
        </Text>
      </VStack>
    </Center>
  );
}

function TimelineDetail({ row }: { row?: TimelineRow }) {
  if (!row) {
    return (
      <Center minHeight={240} padding={4}>
        <VStack gap={2} data-testid="timeline-detail">
          <Heading level={2} data-testid="timeline-detail-title">
            記録がありません
          </Heading>
          <Text color="secondary">この日には表示できる記録がありません。</Text>
        </VStack>
      </Center>
    );
  }

  return (
    <VStack gap={3} data-testid="timeline-detail">
      <HStack gap={2} vAlign="center" wrap="wrap">
        <StatusBadge status={row.status} />
        <Text size="sm" color="accent" weight="medium">
          {KIND_LABEL[row.kind]}
        </Text>
        <Text size="sm" color="secondary" hasTabularNumbers>
          {rowTime(row)}
        </Text>
      </HStack>
      <Heading level={2} data-testid="timeline-detail-title">
        {row.title}
      </Heading>
      <SessionMeta row={row} />
      {row.placeName && <Text color="secondary">{row.placeName}</Text>}
      {row.excerpt && (
        <Text textWrap="pretty" wordBreak="break-word">
          {row.excerpt}
        </Text>
      )}
      {row.summaryPoints && row.summaryPoints.length > 0 && (
        <VStack gap={1} data-testid="timeline-caption-points">
          <Text weight="semibold">要点</Text>
          {row.summaryPoints.map((point) => (
            <Text key={point} size="sm" textWrap="pretty">
              {`・ ${point}`}
            </Text>
          ))}
        </VStack>
      )}
      {row.summaryNotes && row.summaryNotes.length > 0 && (
        <Text size="sm" color="secondary" textWrap="pretty">
          {`発表された製品・機能: ${row.summaryNotes.join('、')}`}
        </Text>
      )}
      {row.kind === 'photo' && row.photos && <PhotoGrid photos={row.photos} />}
    </VStack>
  );
}

function TimelineList({
  days,
  day,
  rows,
  selectedId,
  onDay,
  onOpenRow,
  onShare,
}: {
  days: TimelineDay[];
  day: TimelineDay;
  rows: TimelineRow[];
  selectedId: string;
  onDay: (key: string) => void;
  onOpenRow: (row: TimelineRow) => void;
  onShare: () => void;
}) {
  return (
    <VStack gap={3} data-testid="timeline-list">
      <HStack gap={2} vAlign="center" hAlign="between" wrap="wrap">
        <Heading level={2}>日別タイムライン</Heading>
        <Button
          label="共有リンク"
          variant="primary"
          onClick={onShare}
          data-testid="timeline-share-open"
        />
      </HStack>
      <TabList value={day.key} onChange={onDay} size="lg" hasDivider>
        {days.map((entry) => (
          <Tab
            key={entry.key}
            value={entry.key}
            label={`${entry.label} (${entry.rows.length})`}
            data-testid={`timeline-day-${entry.key}`}
          />
        ))}
      </TabList>
      {rows.length === 0 ? (
        <EmptyDay />
      ) : (
        <List density="balanced" hasDividers>
          {rows.map((row) => (
            <TimelineRowItem
              key={row.id}
              row={row}
              onOpen={onOpenRow}
              isSelected={row.id === selectedId}
            />
          ))}
        </List>
      )}
    </VStack>
  );
}

/**
 * T-050 owner timeline. All data is the synthetic fixture parsed through the
 * shared backup reader; there is no AWS, network, storage, or real user data.
 * Desktop keeps the shell's master/detail scaffold; phone opens the detail in
 * a BottomSheet.
 */
export function TimelineScreen({
  desktop,
  requestedTarget,
  onOpenCaptionRun,
}: {
  desktop: boolean;
  requestedTarget?: TimelineTarget;
  onOpenCaptionRun?: (id: string) => void;
}) {
  const days = timelineViewModel.days;
  const [dayKey, setDayKey] = useState(requestedTarget?.dayKey ?? days[0]?.key ?? '');
  const [selectedId, setSelectedId] = useState(requestedTarget?.rowId ?? '');
  const [sheetOpen, setSheetOpen] = useState(!!requestedTarget && !desktop);
  const [shareOpen, setShareOpen] = useState(false);

  const day = days.find((entry) => entry.key === dayKey) ?? days[0];
  const rows = day?.rows ?? [];
  const selected = rows.find((row) => row.id === selectedId) ?? rows[0];

  useEffect(() => {
    if (!requestedTarget) return;
    setDayKey(requestedTarget.dayKey);
    setSelectedId(requestedTarget.rowId);
    if (!desktop) setSheetOpen(true);
  }, [requestedTarget?.nonce, desktop]);

  const openRow = (row: TimelineRow) => {
    if (row.kind === 'caption') {
      // T-051: the timeline caption row is a link to the saved run detail;
      // the Captions screen owns the full transcript/photo experience.
      onOpenCaptionRun?.(row.id);
      return;
    }
    setSelectedId(row.id);
    if (!desktop) setSheetOpen(true);
  };

  const changeDay = (key: string) => {
    setDayKey(key);
    setSelectedId('');
    setSheetOpen(false);
  };

  const list = day ? (
    <TimelineList
      days={days}
      day={day}
      rows={rows}
      selectedId={selectedId}
      onDay={changeDay}
      onOpenRow={openRow}
      onShare={() => setShareOpen(true)}
    />
  ) : null;

  return (
    <PhotoGalleryProvider>
      {desktop ? (
        <Layout
          height="fill"
          start={
            <LayoutPanel width="44%" hasDivider padding={4} label="タイムライン一覧">
              {list}
            </LayoutPanel>
          }
          content={<LayoutContent padding={5}><TimelineDetail row={selected} /></LayoutContent>}
        />
      ) : (
        <>
          <LayoutContent padding={3}>{list}</LayoutContent>
          <BottomSheet
            isOpen={sheetOpen && !!selected}
            onOpenChange={setSheetOpen}
            label="記録の詳細"
            height="tall"
            padding={4}
          >
            <VStack data-testid="timeline-detail-sheet">
              {selected && <TimelineDetail row={selected} />}
            </VStack>
          </BottomSheet>
        </>
      )}
      <ShareOwnerSheet isOpen={shareOpen} onOpenChange={setShareOpen} desktop={desktop} />
    </PhotoGalleryProvider>
  );
}