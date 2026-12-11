import { BottomSheet } from '@astryxdesign/core/BottomSheet';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { LayoutContent } from '@astryxdesign/core/Layout';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Slider } from '@astryxdesign/core/Slider';
import { Switch } from '@astryxdesign/core/Switch';
import { Text } from '@astryxdesign/core/Text';
import {
  ArrowDownIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  ArrowPathIcon,
  ArrowUpIcon,
  MinusIcon,
  PlusIcon,
} from '@heroicons/react/24/outline';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  clusterPhotoPoints,
  fixesForDay,
  type MapPhotoPoint,
  type PhotoCluster,
} from '../../../../services/shared/location-history';
import type { TimelinePhoto } from '../../../../services/shared/timeline-view-model';
import { PhotoGalleryProvider, usePhotoGallery } from '../timeline/PhotoGallery';
import { timelineViewModel } from '../timeline/timeline-fixture';
import { locationDays, mapFixture, mapPhotoByEntryId, mapPhotoPoints, photoPointResult, timelineBackup, timelineSupplement } from './map-fixture';
import { mapThumbnailCache } from './map-thumbnail-cache';

const MAP_WIDTH = 800;
const MAP_HEIGHT = 500;
const MIN_ZOOM = 1;
const MAX_ZOOM = 8;
const BASE_CELL_DEGREES = 0.02;
const SHEET_PAGE_SIZE = 12;

const TIME = new Intl.DateTimeFormat('ja-JP', {
  timeZone: 'America/Los_Angeles',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
const DATE = new Intl.DateTimeFormat('ja-JP', {
  timeZone: 'America/Los_Angeles',
  month: 'long',
  day: 'numeric',
  weekday: 'short',
});

const THUMB_STYLE = {
  display: 'block',
  width: '100%',
  aspectRatio: '1 / 1',
  objectFit: 'cover',
  borderRadius: 'var(--radius-element)',
  cursor: 'pointer',
} as const;

interface MapView {
  zoom: number;
  centerLat: number;
  centerLng: number;
}

function shortDay(key: string): string {
  const [, month, day] = key.split('-').map(Number);
  return `${month}/${day}`;
}

function placeName(placeId?: string): string {
  if (!placeId) return '会場外';
  return timelineSupplement.places?.[placeId] ?? placeId;
}

function toTimelinePhoto(point: MapPhotoPoint): TimelinePhoto {
  return {
    id: point.id,
    entryId: point.entryId,
    type: point.type,
    alt: point.alt,
    caption: point.caption,
    start: point.time,
    end: point.time + 60_000,
    cover: false,
  };
}

/**
 * A thumbnail is the only place the map loads image bytes. It is lazy and
 * uses the bounded LRU; map pins/clusters themselves are plain SVG shapes.
 */
function MapThumbnail({ point, onOpen }: { point: MapPhotoPoint; onOpen: () => void }) {
  const ref = useRef<HTMLImageElement>(null);
  const [isNear, setIsNear] = useState(false);
  const [url, setUrl] = useState<string>();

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
      { rootMargin: '160px 0px' },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!isNear) return;
    const objectUrl = mapThumbnailCache.acquire(point.entryId);
    setUrl(objectUrl);
    return () => mapThumbnailCache.release(point.entryId);
  }, [isNear, point.entryId]);

  return (
    <img
      ref={ref}
      src={url}
      alt={point.alt}
      loading="lazy"
      decoding="async"
      role="button"
      tabIndex={0}
      aria-haspopup="dialog"
      aria-label={`${point.alt} を拡大`}
      data-testid="map-sheet-photo"
      data-photo-id={point.entryId}
      data-loaded={url ? 'true' : 'false'}
      onClick={onOpen}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onOpen();
        }
      }}
      style={THUMB_STYLE}
    />
  );
}

function PhotoSheetBody({
  points,
  visibleCount,
  desktop,
  onMore,
  onOpen,
  onTimeline,
}: {
  points: MapPhotoPoint[];
  visibleCount: number;
  desktop: boolean;
  onMore: () => void;
  onOpen: (index: number) => void;
  onTimeline: (point: MapPhotoPoint) => void;
}) {
  const visible = points.slice(0, visibleCount);
  return (
    <VStack gap={3} data-testid="map-photo-sheet">
      <Heading level={2}>写真 {points.length}件</Heading>
      <Grid columns={desktop ? 4 : 2} gap={2} data-testid="map-photo-grid">
        {visible.map((point, index) => (
          <VStack key={point.entryId} gap={1} style={{ minWidth: 0 }}>
            <MapThumbnail point={point} onOpen={() => onOpen(index)} />
            <Text size="sm" maxLines={1} textWrap="pretty">
              {point.caption || '写真'}
            </Text>
            <Button
              label="タイムラインで見る"
              size="sm"
              variant="ghost"
              onClick={() => onTimeline(point)}
              data-testid={`map-photo-timeline-${point.entryId}`}
            />
          </VStack>
        ))}
      </Grid>
      {visibleCount < points.length && (
        <Button
          label="もっと見る"
          variant="secondary"
          onClick={onMore}
          data-testid="map-photo-more"
        />
      )}
    </VStack>
  );
}

function MapScreenContent({
  desktop,
  onOpenTimelinePhoto,
}: {
  desktop: boolean;
  onOpenTimelinePhoto: (dayKey: string, rowId: string) => void;
}) {
  const gallery = usePhotoGallery();
  const bounds = mapFixture.bounds;
  const initialView = (): MapView => ({
    zoom: MIN_ZOOM,
    centerLat: (bounds.south + bounds.north) / 2,
    centerLng: (bounds.west + bounds.east) / 2,
  });

  const [photoMode, setPhotoMode] = useState(false);
  const [ownDayKey, setOwnDayKey] = useState(
    () =>
      locationDays.find((day) => day.hasFixes && day.key === '2026-12-02')?.key ??
      locationDays.find((day) => day.hasFixes)?.key ??
      locationDays[0]?.key ??
      '',
  );
  const [photoDay, setPhotoDay] = useState('all');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [view, setView] = useState<MapView>(initialView);
  const [sheetIds, setSheetIds] = useState<string[] | null>(null);
  const [sheetVisible, setSheetVisible] = useState(SHEET_PAGE_SIZE);

  const ownFixes = useMemo(
    () => fixesForDay(timelineBackup.timeline.fixes, ownDayKey),
    [ownDayKey],
  );
  const selectedFix = ownFixes[Math.min(selectedIndex, Math.max(0, ownFixes.length - 1))];

  useEffect(() => {
    setSelectedIndex(0);
    setView(initialView());
    setSheetIds(null);
    // initialView is derived from stable fixture bounds.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ownDayKey]);

  useEffect(() => {
    setSheetIds(null);
  }, [photoMode, photoDay]);

  const midLat = (bounds.south + bounds.north) / 2;
  const cosLat = Math.cos((midLat * Math.PI) / 180);
  const baseScale =
    Math.min(
      MAP_WIDTH / ((bounds.east - bounds.west) * cosLat),
      MAP_HEIGHT / (bounds.north - bounds.south),
    ) * 0.92;
  const scale = baseScale * view.zoom;

  const project = (lat: number, lng: number) => ({
    x: MAP_WIDTH / 2 + (lng - view.centerLng) * scale * cosLat,
    y: MAP_HEIGHT / 2 - (lat - view.centerLat) * scale,
  });

  const gridLines = useMemo(() => {
    const lines: Array<{ key: string; x1: number; y1: number; x2: number; y2: number }> = [];
    const step = mapFixture.gridStep;
    const extra = 16;
    for (let i = -extra; i <= extra; i++) {
      const lng = (bounds.west + bounds.east) / 2 + i * step;
      const a = project(bounds.south - extra * step, lng);
      const b = project(bounds.north + extra * step, lng);
      lines.push({ key: `lng:${i}`, x1: a.x, y1: a.y, x2: b.x, y2: b.y });
      const lat = (bounds.south + bounds.north) / 2 + i * step;
      const c = project(lat, bounds.west - extra * step);
      const d = project(lat, bounds.east + extra * step);
      lines.push({ key: `lat:${i}`, x1: c.x, y1: c.y, x2: d.x, y2: d.y });
    }
    return lines;
    // The projection is recomputed with the view; grid geometry follows it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.centerLat, view.centerLng, view.zoom]);

  const visiblePhotoPoints = useMemo(
    () =>
      photoDay === 'all'
        ? mapPhotoPoints
        : mapPhotoPoints.filter((point) => point.dayKey === photoDay),
    [photoDay],
  );
  const clusters = useMemo(
    () => clusterPhotoPoints(visiblePhotoPoints, BASE_CELL_DEGREES / view.zoom),
    [visiblePhotoPoints, view.zoom],
  );

  const openSheet = (ids: string[]) => {
    setSheetVisible(SHEET_PAGE_SIZE);
    setSheetIds(ids);
  };

  const openCluster = (cluster: PhotoCluster) => {
    if (cluster.count === 1 || view.zoom >= MAX_ZOOM) {
      openSheet(cluster.pointIds);
      return;
    }
    setView((current) => ({
      zoom: Math.min(MAX_ZOOM, current.zoom * 2),
      centerLat: cluster.lat,
      centerLng: cluster.lng,
    }));
  };

  const sheetPoints = useMemo(
    () =>
      (sheetIds ?? [])
        .map((id) => mapPhotoByEntryId.get(id))
        .filter((point): point is MapPhotoPoint => point !== undefined),
    [sheetIds],
  );

  const openTimeline = (point: MapPhotoPoint) => {
    const day = timelineViewModel.days.find((entry) => entry.key === point.dayKey);
    const row = day?.rows.find((candidate) =>
      candidate.photos?.some((photo) => photo.entryId === point.entryId),
    );
    if (!row) return;
    setSheetIds(null);
    onOpenTimelinePhoto(point.dayKey, row.id);
  };

  const moveSelection = (key: string) => {
    if (ownFixes.length === 0) return;
    setSelectedIndex((current) => {
      if (key === 'Home') return 0;
      if (key === 'End') return ownFixes.length - 1;
      if (key === 'ArrowLeft' || key === 'ArrowDown') return Math.max(0, current - 1);
      return Math.min(ownFixes.length - 1, current + 1);
    });
  };

  const onSliderKeyDown = (event: React.KeyboardEvent) => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    moveSelection(event.key);
  };

  const pan = (dLat: number, dLng: number) => {
    setView((current) => ({
      ...current,
      centerLat: current.centerLat + dLat / current.zoom,
      centerLng: current.centerLng + dLng / current.zoom,
    }));
  };
  const latStep = (bounds.north - bounds.south) / 3;
  const lngStep = (bounds.east - bounds.west) / 3;

  const trackPoints = ownFixes
    .map((fix) => {
      const point = project(fix.lat, fix.lng);
      return `${point.x},${point.y}`;
    })
    .join(' ');

  // Several fixes can share a coordinate (for example consecutive fixes at
  // one venue). Render one marker per unique location so markers never stack
  // into an unclickable pile; the slider still reaches every fix.
  const fixMarkers = ownFixes
    .map((fix, index) => ({ fix, index }))
    .filter(
      (entry, index, all) =>
        all.findIndex(
          (other) => other.fix.lat === entry.fix.lat && other.fix.lng === entry.fix.lng,
        ) === index,
    );

  const ownDay = locationDays.find((day) => day.key === ownDayKey);
  const modeLabel = photoMode ? '写真' : '自分の記録';

  return (
    <LayoutContent padding={desktop ? 5 : 3}>
      <VStack gap={3} data-testid="map-screen" style={{ minWidth: 0 }}>
        <HStack gap={3} vAlign="center" wrap="wrap">
          <Text weight="semibold" data-testid="map-mode-label">
            {modeLabel}
          </Text>
          <VStack data-testid="map-photo-toggle">
            <Switch
              label="写真"
              description="地図に写真を表示"
              value={photoMode}
              onChange={(checked) => setPhotoMode(checked)}
            />
          </VStack>
        </HStack>

        {photoMode ? (
          <HStack gap={2} wrap="wrap" data-testid="map-photo-days">
            <Button
              label="すべて"
              size="sm"
              variant={photoDay === 'all' ? 'primary' : 'secondary'}
              onClick={() => setPhotoDay('all')}
              data-testid="map-day-all"
            />
            {locationDays.map((day) => (
              <Button
                key={day.key}
                label={shortDay(day.key)}
                size="sm"
                variant={photoDay === day.key ? 'primary' : 'secondary'}
                onClick={() => setPhotoDay(day.key)}
                data-testid={`map-day-${day.key}`}
              />
            ))}
          </HStack>
        ) : (
          <HStack gap={2} wrap="wrap" data-testid="map-own-days">
            {locationDays.map((day) => (
              <Button
                key={day.key}
                label={shortDay(day.key)}
                size="sm"
                variant={ownDayKey === day.key ? 'primary' : 'secondary'}
                onClick={() => setOwnDayKey(day.key)}
                data-testid={`map-day-${day.key}`}
              />
            ))}
          </HStack>
        )}

        {photoMode ? (
          <VStack gap={1}>
            <Text size="sm" color="secondary" data-testid="map-photo-status">
              {photoDay === 'all' ? 'すべての日' : ownDay?.label ?? photoDay} · 写真{' '}
              {visiblePhotoPoints.length}件
            </Text>
            {photoPointResult.capped && (
              <VStack data-testid="map-photo-cap-note">
                <Banner
                  status="info"
                  title={`写真は新しい順に${photoPointResult.cap}件まで表示しています。`}
                />
              </VStack>
            )}
            {visiblePhotoPoints.length === 0 && (
              <Text color="secondary" data-testid="map-photo-empty">
                この条件で地図に表示できる写真はありません。
              </Text>
            )}
          </VStack>
        ) : (
          <VStack gap={2}>
            {ownFixes.length === 0 ? (
              <Text color="secondary" data-testid="map-empty">
                この日の位置情報はありません。別の日を選んでください。
              </Text>
            ) : (
              <>
                <VStack
                  gap={1}
                  data-testid="map-time-slider"
                  onKeyDownCapture={onSliderKeyDown}
                  style={{ minWidth: 0 }}
                >
                  <Slider
                    label="時刻"
                    min={0}
                    max={Math.max(0, ownFixes.length - 1)}
                    step={1}
                    value={Math.min(selectedIndex, ownFixes.length - 1)}
                    onChange={(value: number) => setSelectedIndex(value)}
                    formatValue={(value) =>
                      ownFixes[value] ? TIME.format(new Date(ownFixes[value].ts)) : ''
                    }
                  />
                </VStack>
                {selectedFix && (
                  <VStack gap={0.5} data-testid="map-selected-fix" data-fix-index={selectedIndex}>
                    <HStack gap={2} vAlign="center" wrap="wrap">
                      <Text weight="semibold" hasTabularNumbers data-testid="map-selected-time">
                        {TIME.format(new Date(selectedFix.ts))}
                      </Text>
                      <Text data-testid="map-selected-place">{placeName(selectedFix.placeId)}</Text>
                    </HStack>
                    <Text size="sm" color="secondary">
                      {DATE.format(new Date(selectedFix.ts))} · {selectedIndex + 1}/{ownFixes.length}
                    </Text>
                  </VStack>
                )}
              </>
            )}
          </VStack>
        )}

        <VStack
          data-testid="map-canvas-container"
          style={{
            width: '100%',
            height: '55vh',
            minWidth: 0,
            overflow: 'hidden',
            borderRadius: 'var(--radius-container)',
            background: 'var(--color-background-muted)',
          }}
        >
          <svg
            viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`}
            preserveAspectRatio="xMidYMid meet"
            role="img"
            aria-label="合成データのオフライン地図"
            data-testid="map-canvas"
            data-mode={photoMode ? 'photos' : 'own'}
            data-zoom={view.zoom}
            data-photo-count={photoMode ? visiblePhotoPoints.length : 0}
            data-cluster-count={photoMode ? clusters.length : 0}
            data-photo-ids={photoMode ? visiblePhotoPoints.map((point) => point.entryId).join(',') : ''}
            data-day={photoMode ? photoDay : ownDayKey}
            style={{ display: 'block', width: '100%', height: '100%' }}
          >
            <rect width={MAP_WIDTH} height={MAP_HEIGHT} fill="var(--color-background-muted)" />
            <g data-testid="map-grid" aria-hidden="true">
              {gridLines.map((line) => (
                <line
                  key={line.key}
                  x1={line.x1}
                  y1={line.y1}
                  x2={line.x2}
                  y2={line.y2}
                  stroke="var(--color-border)"
                  strokeWidth={1}
                  opacity={0.5}
                />
              ))}
            </g>
            <g data-testid="map-outlines" aria-hidden="true">
              {mapFixture.geojson.features.map((feature) => {
                const ring = feature.geometry.coordinates[0] ?? [];
                const points = ring
                  .map(([lng, lat]) => {
                    const point = project(lat, lng);
                    return `${point.x},${point.y}`;
                  })
                  .join(' ');
                return (
                  <polygon
                    key={feature.properties.id}
                    points={points}
                    fill="var(--color-background-surface)"
                    stroke="var(--color-border-emphasized)"
                    strokeWidth={2}
                    opacity={0.85}
                  />
                );
              })}
            </g>

            {!photoMode && ownFixes.length >= 2 && (
              <polyline
                data-testid="map-track"
                points={trackPoints}
                fill="none"
                stroke="var(--color-accent)"
                strokeWidth={4}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            )}

            {!photoMode &&
              fixMarkers.map(({ fix, index }) => {
                const point = project(fix.lat, fix.lng);
                const selected =
                  selectedFix !== undefined &&
                  selectedFix.lat === fix.lat &&
                  selectedFix.lng === fix.lng;
                return (
                  <g
                    key={`${fix.ts}-${index}`}
                    role="button"
                    tabIndex={0}
                    aria-label={`${TIME.format(new Date(fix.ts))} ${placeName(fix.placeId)}`}
                    data-testid="map-fix-point"
                    data-fix-index={index}
                    onClick={() => setSelectedIndex(index)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        setSelectedIndex(index);
                      } else if (event.key === 'Home') {
                        event.preventDefault();
                        setSelectedIndex(0);
                      } else if (event.key === 'End') {
                        event.preventDefault();
                        setSelectedIndex(ownFixes.length - 1);
                      }
                    }}
                    style={{ cursor: 'pointer' }}
                  >
                    <circle cx={point.x} cy={point.y} r={20} fill="transparent" />
                    <circle
                      cx={point.x}
                      cy={point.y}
                      r={selected ? 9 : 6}
                      fill={selected ? 'var(--color-accent)' : 'var(--color-background-surface)'}
                      stroke="var(--color-accent)"
                      strokeWidth={3}
                    />
                  </g>
                );
              })}

            {photoMode &&
              clusters.map((cluster) => {
                const point = project(cluster.lat, cluster.lng);
                const single = cluster.count === 1;
                const photo = single ? mapPhotoByEntryId.get(cluster.pointIds[0]) : undefined;
                return (
                  <g
                    key={cluster.id}
                    role="button"
                    tabIndex={0}
                    aria-label={
                      single
                        ? `${photo?.alt ?? '写真'} を開く`
                        : `写真 ${cluster.count}件を拡大`
                    }
                    data-testid={single ? 'map-photo-pin' : 'map-cluster'}
                    data-photo-id={photo?.entryId}
                    data-count={cluster.count}
                    onClick={() => openCluster(cluster)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        openCluster(cluster);
                      }
                    }}
                    style={{ cursor: 'pointer' }}
                  >
                    <circle cx={point.x} cy={point.y} r={22} fill="transparent" />
                    <circle
                      cx={point.x}
                      cy={point.y}
                      r={single ? 8 : 17}
                      fill={single ? 'var(--color-accent)' : 'var(--color-info)'}
                      stroke="var(--color-background-surface)"
                      strokeWidth={2}
                    />
                    {!single && (
                      <text
                        x={point.x}
                        y={point.y + 4}
                        textAnchor="middle"
                        fontSize={13}
                        fontWeight={700}
                        fill="var(--color-on-info)"
                        style={{ pointerEvents: 'none' }}
                      >
                        {cluster.count}
                      </text>
                    )}
                  </g>
                );
              })}
          </svg>
        </VStack>

        <HStack gap={1} wrap="wrap" data-testid="map-controls">
          <IconButton
            label="拡大"
            icon={<Icon icon={PlusIcon} size="sm" />}
            variant="secondary"
            onClick={() =>
              setView((current) => ({
                ...current,
                zoom: Math.min(MAX_ZOOM, current.zoom * 2),
              }))
            }
            data-testid="map-zoom-in"
          />
          <IconButton
            label="縮小"
            icon={<Icon icon={MinusIcon} size="sm" />}
            variant="secondary"
            onClick={() =>
              setView((current) => ({
                ...current,
                zoom: Math.max(MIN_ZOOM, current.zoom / 2),
              }))
            }
            data-testid="map-zoom-out"
          />
          <IconButton
            label="上へ"
            icon={<Icon icon={ArrowUpIcon} size="sm" />}
            variant="secondary"
            onClick={() => pan(latStep, 0)}
            data-testid="map-pan-up"
          />
          <IconButton
            label="下へ"
            icon={<Icon icon={ArrowDownIcon} size="sm" />}
            variant="secondary"
            onClick={() => pan(-latStep, 0)}
            data-testid="map-pan-down"
          />
          <IconButton
            label="左へ"
            icon={<Icon icon={ArrowLeftIcon} size="sm" />}
            variant="secondary"
            onClick={() => pan(0, -lngStep)}
            data-testid="map-pan-left"
          />
          <IconButton
            label="右へ"
            icon={<Icon icon={ArrowRightIcon} size="sm" />}
            variant="secondary"
            onClick={() => pan(0, lngStep)}
            data-testid="map-pan-right"
          />
          <Button
            label="全体"
            size="sm"
            variant="ghost"
            icon={<Icon icon={ArrowPathIcon} size="sm" />}
            onClick={() => setView(initialView())}
            data-testid="map-reset"
          />
        </HStack>
      </VStack>

      {desktop ? (
        <Dialog
          isOpen={sheetIds !== null}
          onOpenChange={(open) => {
            if (!open) setSheetIds(null);
          }}
          width={820}
          maxHeight="85dvh"
          padding={0}
        >
          <DialogHeader
            title="写真"
            subtitle={`${sheetPoints.length}件`}
            onOpenChange={(open) => {
              if (!open) setSheetIds(null);
            }}
          />
          {sheetIds !== null && (
            <LayoutContent padding={4}>
              <PhotoSheetBody
                points={sheetPoints}
                visibleCount={sheetVisible}
                desktop
                onMore={() => setSheetVisible((count) => count + SHEET_PAGE_SIZE)}
                onOpen={(index) =>
                  gallery.open(sheetPoints.slice(0, sheetVisible).map(toTimelinePhoto), index)
                }
                onTimeline={openTimeline}
              />
            </LayoutContent>
          )}
        </Dialog>
      ) : (
        <BottomSheet
          isOpen={sheetIds !== null}
          onOpenChange={(open) => {
            if (!open) setSheetIds(null);
          }}
          label="写真"
          height="tall"
          padding={4}
        >
          <PhotoSheetBody
            points={sheetPoints}
            visibleCount={sheetVisible}
            desktop={false}
            onMore={() => setSheetVisible((count) => count + SHEET_PAGE_SIZE)}
            onOpen={(index) =>
              gallery.open(sheetPoints.slice(0, sheetVisible).map(toTimelinePhoto), index)
            }
            onTimeline={openTimeline}
          />
        </BottomSheet>
      )}
    </LayoutContent>
  );
}

/**
 * T-052 map screen: owner location history for any local day plus an opt-in
 * photo layer. It is an offline SVG map (no MapLibre/WebGL dependency): the
 * fixture supplies a GeoJSON-shaped outline and the grid is generated locally.
 * No tile, geocoding, upload, or device-location request exists.
 */
export function MapScreen(props: {
  desktop: boolean;
  onOpenTimelinePhoto: (dayKey: string, rowId: string) => void;
}) {
  return (
    <PhotoGalleryProvider>
      <MapScreenContent {...props} />
    </PhotoGalleryProvider>
  );
}