import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Center } from '@astryxdesign/core/Center';
import { Heading } from '@astryxdesign/core/Heading';
import { Icon } from '@astryxdesign/core/Icon';
import { Layout, LayoutContent, LayoutPanel } from '@astryxdesign/core/Layout';
import { List, ListItem } from '@astryxdesign/core/List';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { ChevronLeftIcon, ChevronRightIcon, ArrowLeftIcon } from '@heroicons/react/24/outline';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  captionLineWindowAtTime,
  nearestIndexByTime,
  nearestPhotoIndexAtTime,
  type CaptionPhoto,
  type CaptionRun,
} from '../../../../services/shared/captions-view-model';
import {
  MIN_ENGLISH_CHARS,
  MIN_ENGLISH_LINES,
  hasEnoughCaptionText,
} from '../../../../services/shared/next-sessions';
import type { TimelinePhoto } from '../../../../services/shared/timeline-view-model';
import { NextSessionsPanel } from './NextSessionsPanel';
import { PhotoGalleryProvider, usePhotoGallery } from '../timeline/PhotoGallery';
import { photoBlob } from '../timeline/photo-blobs';
import { captionsViewModel } from '../timeline/timeline-fixture';
import {
  captionFirstLine,
  formatCaptionDate,
  formatCaptionDuration,
  formatCaptionTime,
} from './caption-format';

const PHOTO_STYLE = {
  display: 'block',
  width: '100%',
  maxHeight: '50vh',
  objectFit: 'contain',
  backgroundColor: 'var(--color-background-muted)',
  borderRadius: 'var(--radius-element)',
  cursor: 'pointer',
} as const;

const LINE_STYLE = {
  borderRadius: 'var(--radius-element)',
} as const;

const ACTIVE_LINE_STYLE = {
  ...LINE_STYLE,
  backgroundColor: 'var(--color-accent-muted)',
} as const;

function toTimelinePhoto(photo: CaptionPhoto): TimelinePhoto {
  return {
    id: photo.id,
    entryId: photo.entryId,
    blobKey: photo.blobKey,
    type: photo.type,
    alt: photo.alt,
    caption: photo.caption,
    start: photo.at,
    end: photo.at,
    cover: false,
  };
}

function SummaryBadge({ run }: { run: CaptionRun }) {
  return (
    <Badge
      variant={run.hasSummary ? 'success' : 'neutral'}
      label={run.hasSummary ? '要約あり' : '要約なし'}
      data-testid={`captions-summary-status-${run.id}`}
    />
  );
}

function CaptionRunList({
  runs,
  selectedId,
  onSelect,
}: {
  runs: CaptionRun[];
  selectedId: string;
  onSelect: (id: string) => void;
}) {
  return (
    <VStack gap={3} data-testid="captions-list">
      <HStack gap={2} vAlign="center" hAlign="between" wrap="wrap">
        <Heading level={2}>保存した字幕</Heading>
        <Text size="sm" color="secondary" hasTabularNumbers>
          {`${runs.length}件`}
        </Text>
      </HStack>
      {runs.length === 0 ? (
        <Center minHeight={200} padding={4}>
          <VStack gap={2} data-testid="captions-empty">
            <Heading level={3}>保存した字幕はありません</Heading>
            <Text color="secondary">字幕を保存するとここに表示されます。</Text>
          </VStack>
        </Center>
      ) : (
        <List density="balanced" hasDividers>
          {runs.map((run) => (
            <ListItem
              key={run.id}
              align="start"
              isSelected={run.id === selectedId}
              onClick={() => onSelect(run.id)}
              data-testid={`captions-run-${run.id}`}
              label={
                <VStack gap={1}>
                  <HStack gap={2} vAlign="center" wrap="wrap">
                    <Text weight="semibold" hasTabularNumbers>
                      {`${formatCaptionDate(run.start)} ${formatCaptionTime(run.start)}`}
                    </Text>
                    <SummaryBadge run={run} />
                  </HStack>
                  <Text size="sm" color="secondary" hasTabularNumbers>
                    {`${formatCaptionDuration(run.durationMs)} · ${run.lineCount}行 · 写真${run.photoCount}枚`}
                  </Text>
                  <Text size="sm" textWrap="pretty" maxLines={2} wordBreak="break-word">
                    {captionFirstLine(run.firstLine)}
                  </Text>
                </VStack>
              }
            />
          ))}
        </List>
      )}
    </VStack>
  );
}

function CaptionSummary({ run }: { run: CaptionRun }) {
  if (!run.summary) {
    return (
      <VStack gap={2} data-testid="captions-summary-empty">
        <Heading level={3}>要約</Heading>
        <HStack gap={2} vAlign="center" wrap="wrap">
          <Button
            label="要約を作る"
            variant="secondary"
            isDisabled
            data-testid="captions-summary-make"
          />
          <Text size="sm" color="secondary">
            AI 要約はまだ利用できません。
          </Text>
        </HStack>
      </VStack>
    );
  }

  return (
    <VStack gap={2} data-testid="captions-summary">
      <Heading level={3}>要約</Heading>
      <Text textWrap="pretty" wordBreak="break-word">
        {run.summary.overview}
      </Text>
      {run.summary.points.length > 0 && (
        <VStack gap={1} data-testid="captions-summary-points">
          <Text weight="semibold">要点</Text>
          {run.summary.points.map((point) => (
            <Text key={point} size="sm" textWrap="pretty" wordBreak="break-word">
              {`・ ${point}`}
            </Text>
          ))}
        </VStack>
      )}
      {run.summary.notes.length > 0 && (
        <Text size="sm" color="secondary" textWrap="pretty" wordBreak="break-word">
          {`発表された製品・機能: ${run.summary.notes.join('、')}`}
        </Text>
      )}
    </VStack>
  );
}

function CaptionTranscript({
  run,
  highlightedLines,
  scrollRef,
  lineRefs,
  onScroll,
}: {
  run: CaptionRun;
  highlightedLines: number[];
  scrollRef: React.RefObject<HTMLElement | null>;
  lineRefs: React.MutableRefObject<(HTMLElement | null)[]>;
  onScroll: () => void;
}) {
  const highlighted = new Set(highlightedLines);
  return (
    <VStack gap={2} data-testid="captions-transcript">
      <Heading level={3}>文字起こし</Heading>
      <VStack
        ref={scrollRef}
        gap={1}
        isScrollable
        onScroll={onScroll}
        data-testid="captions-transcript-scroll"
        style={{ maxHeight: '40vh' }}
      >
        {run.lines.map((line, index) => (
          <VStack
            key={`${line.at}-${index}`}
            ref={(element) => {
              lineRefs.current[index] = element;
            }}
            gap={0.5}
            padding={2}
            data-testid={`captions-line-${index}`}
            data-active={highlighted.has(index) ? 'true' : 'false'}
            style={highlighted.has(index) ? ACTIVE_LINE_STYLE : LINE_STYLE}
          >
            <Text size="sm" color="secondary" hasTabularNumbers>
              {formatCaptionTime(line.at)}
            </Text>
            <Text textWrap="pretty" wordBreak="break-word">
              {line.ja}
            </Text>
            <Text size="sm" color="secondary" textWrap="pretty" wordBreak="break-word">
              {line.en}
            </Text>
          </VStack>
        ))}
      </VStack>
    </VStack>
  );
}

function CaptionPhotoStage({
  run,
  photoIndex,
  onSelectPhoto,
}: {
  run: CaptionRun;
  photoIndex: number;
  onSelectPhoto: (index: number) => void;
}) {
  const gallery = usePhotoGallery();
  const photo = run.photos[photoIndex];
  const [url, setUrl] = useState<string>();
  const timelinePhotos = useMemo(() => run.photos.map(toTimelinePhoto), [run.photos]);

  useEffect(() => {
    if (!photo) {
      setUrl(undefined);
      return;
    }
    const objectUrl = URL.createObjectURL(photoBlob(photo.entryId));
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [photo]);

  if (!photo) {
    return (
      <Card variant="muted" data-testid="captions-photo-empty">
        <Center minHeight={200} padding={4}>
          <VStack gap={2}>
            <Heading level={3}>写真はありません</Heading>
            <Text color="secondary">この字幕には写真が添付されていません。</Text>
          </VStack>
        </Center>
      </Card>
    );
  }

  const openLightbox = () => gallery.open(timelinePhotos, photoIndex);

  return (
    <VStack gap={2} data-testid="captions-photo-stage" data-photo-id={photo.entryId}>
      <Center>
        <img
          src={url}
          alt={photo.alt}
          role="button"
          tabIndex={0}
          aria-haspopup="dialog"
          aria-label={`${photo.alt} を拡大`}
          data-testid="captions-photo"
          data-photo-id={photo.entryId}
          data-loaded={url ? 'true' : 'false'}
          onClick={openLightbox}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              openLightbox();
            }
          }}
          style={PHOTO_STYLE}
        />
      </Center>
      <HStack gap={2} vAlign="center" hAlign="center" wrap="wrap">
        <Button
          label="前の写真"
          variant="secondary"
          icon={<Icon icon={ChevronLeftIcon} size="sm" />}
          isDisabled={photoIndex === 0}
          onClick={() => onSelectPhoto(photoIndex - 1)}
          data-testid="captions-photo-prev"
        />
        <Text size="sm" color="secondary" hasTabularNumbers data-testid="captions-photo-counter">
          {`${photoIndex + 1} / ${run.photos.length}`}
        </Text>
        <Button
          label="次の写真"
          variant="secondary"
          icon={<Icon icon={ChevronRightIcon} size="sm" />}
          isDisabled={photoIndex >= run.photos.length - 1}
          onClick={() => onSelectPhoto(photoIndex + 1)}
          data-testid="captions-photo-next"
        />
      </HStack>
      <Text size="sm" color="secondary" textWrap="pretty" wordBreak="break-word">
        {`${formatCaptionTime(photo.at)} ${photo.caption || photo.alt}`}
      </Text>
    </VStack>
  );
}

function CaptionDetail({
  run,
  desktop,
  onBack,
}: {
  run: CaptionRun;
  desktop: boolean;
  onBack: () => void;
}) {
  const [photoIndex, setPhotoIndex] = useState(0);
  const [highlightedLines, setHighlightedLines] = useState<number[]>([]);
  const [nextSessionsOpen, setNextSessionsOpen] = useState(false);
  const scrollRef = useRef<HTMLElement | null>(null);
  const lineRefs = useRef<(HTMLElement | null)[]>([]);
  const enoughCaptionText = hasEnoughCaptionText(run.lines);

  const selectPhoto = (index: number) => {
    const clamped = Math.max(0, Math.min(index, run.photos.length - 1));
    const photo = run.photos[clamped];
    if (!photo) return;
    setPhotoIndex(clamped);
    setHighlightedLines(captionLineWindowAtTime(run.lines, photo.at));

    const nearest = nearestIndexByTime(run.lines, photo.at);
    const line = lineRefs.current[nearest];
    const container = scrollRef.current;
    if (line && container) {
      const top =
        line.getBoundingClientRect().top -
        container.getBoundingClientRect().top +
        container.scrollTop -
        container.clientHeight / 2 +
        line.clientHeight / 2;
      container.scrollTo({ top, behavior: 'auto' });
    }
  };

  const onTranscriptScroll = () => {
    const container = scrollRef.current;
    if (!container || run.lines.length === 0 || run.photos.length === 0) return;
    const rect = container.getBoundingClientRect();
    const center = rect.top + rect.height / 2;
    let nearest = -1;
    let bestDistance = Number.POSITIVE_INFINITY;
    lineRefs.current.forEach((line, index) => {
      if (!line) return;
      const lineRect = line.getBoundingClientRect();
      const distance = Math.abs(lineRect.top + lineRect.height / 2 - center);
      if (distance < bestDistance) {
        bestDistance = distance;
        nearest = index;
      }
    });
    if (nearest < 0) return;
    const photoIndexAtTime = nearestPhotoIndexAtTime(run.photos, run.lines[nearest].at);
    if (photoIndexAtTime >= 0) {
      setPhotoIndex((current) => (current === photoIndexAtTime ? current : photoIndexAtTime));
    }
  };

  return (
    <VStack gap={4} data-testid="captions-detail" data-run-id={run.id}>
      {!desktop && (
        <HStack>
          <Button
            label="字幕一覧"
            variant="ghost"
            icon={<Icon icon={ArrowLeftIcon} size="sm" />}
            onClick={onBack}
            data-testid="captions-back"
          />
        </HStack>
      )}
      <VStack gap={1}>
        <HStack gap={2} vAlign="center" wrap="wrap">
          <Text weight="semibold" hasTabularNumbers>
            {`${formatCaptionDate(run.start)} ${formatCaptionTime(run.start)}–${formatCaptionTime(run.end)}`}
          </Text>
          <SummaryBadge run={run} />
        </HStack>
        {run.sessionTitle && (
          <Text size="sm" color="accent" textWrap="pretty" data-testid="captions-session-title">
            {`セッション: ${run.sessionTitle}`}
          </Text>
        )}
        <Text size="sm" color="secondary" hasTabularNumbers>
          {`${formatCaptionDuration(run.durationMs)} · ${run.lineCount}行 · 写真${run.photoCount}枚`}
        </Text>
      </VStack>

      <VStack gap={1} data-testid="captions-next-sessions">
        <HStack gap={2} vAlign="center" wrap="wrap">
          <Button
            label="次のセッションを探す"
            variant="secondary"
            isDisabled={!enoughCaptionText}
            onClick={() => setNextSessionsOpen(true)}
            data-testid="captions-next-sessions-open"
          />
        </HStack>
        {!enoughCaptionText && (
          <Text
            size="sm"
            color="secondary"
            textWrap="pretty"
            data-testid="captions-next-sessions-disabled-reason"
          >
            {`英語の字幕が${MIN_ENGLISH_LINES}行・${MIN_ENGLISH_CHARS}文字以上あると、次のセッションを探せます。`}
          </Text>
        )}
      </VStack>
      <NextSessionsPanel
        isOpen={nextSessionsOpen}
        onOpenChange={setNextSessionsOpen}
        desktop={desktop}
        run={run}
      />

      <CaptionPhotoStage run={run} photoIndex={photoIndex} onSelectPhoto={selectPhoto} />
      <CaptionSummary run={run} />
      <CaptionTranscript
        run={run}
        highlightedLines={highlightedLines}
        scrollRef={scrollRef}
        lineRefs={lineRefs}
        onScroll={onTranscriptScroll}
      />
    </VStack>
  );
}

/**
 * T-051 captions half. Saved runs come from the same fixture-backed reader
 * result as the timeline; no AWS, microphone, live transcription, AI call,
 * storage write, or real user data. Phone is list -> detail with a back
 * button; desktop is a two-pane list/detail inside the existing shell.
 */
export function CaptionsScreen({
  desktop,
  requestedRunId,
}: {
  desktop: boolean;
  requestedRunId?: string;
}) {
  const runs = captionsViewModel.runs;
  const [selectedId, setSelectedId] = useState(requestedRunId ?? runs[0]?.id ?? '');
  const [phoneDetail, setPhoneDetail] = useState(Boolean(requestedRunId));

  useEffect(() => {
    if (!requestedRunId) return;
    if (runs.some((run) => run.id === requestedRunId)) {
      setSelectedId(requestedRunId);
      setPhoneDetail(true);
    }
  }, [requestedRunId, runs]);

  const selected = runs.find((run) => run.id === selectedId) ?? runs[0];

  const openRun = (id: string) => {
    setSelectedId(id);
    if (!desktop) setPhoneDetail(true);
  };

  return (
    <PhotoGalleryProvider>
      {desktop ? (
        <Layout
          height="fill"
          start={
            <LayoutPanel width="42%" hasDivider padding={4} label="保存した字幕一覧">
              <CaptionRunList runs={runs} selectedId={selected?.id ?? ''} onSelect={openRun} />
            </LayoutPanel>
          }
          content={
            <LayoutContent padding={5}>
              {selected ? (
                <CaptionDetail key={selected.id} run={selected} desktop onBack={() => {}} />
              ) : (
                <Center minHeight={240} padding={4}>
                  <Text color="secondary">表示できる字幕がありません。</Text>
                </Center>
              )}
            </LayoutContent>
          }
        />
      ) : (
        <LayoutContent padding={3}>
          {phoneDetail && selected ? (
            <CaptionDetail
              key={selected.id}
              run={selected}
              desktop={false}
              onBack={() => setPhoneDetail(false)}
            />
          ) : (
            <CaptionRunList runs={runs} selectedId={selected?.id ?? ''} onSelect={openRun} />
          )}
        </LayoutContent>
      )}
    </PhotoGalleryProvider>
  );
}
