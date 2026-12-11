import { Button } from '@astryxdesign/core/Button';
import { Center } from '@astryxdesign/core/Center';
import { Heading } from '@astryxdesign/core/Heading';
import { Icon } from '@astryxdesign/core/Icon';
import { Layout, LayoutContent, LayoutPanel } from '@astryxdesign/core/Layout';
import { List, ListItem } from '@astryxdesign/core/List';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import {
  ArrowDownTrayIcon,
  ArrowLeftIcon,
  CodeBracketIcon,
  DocumentTextIcon,
  SparklesIcon,
} from '@heroicons/react/24/outline';
import { useMemo, useState } from 'react';
import type { MemoExportFormat } from '../../../../services/shared/memo-export';
import type {
  MemoEntry,
  MemoReportDetail,
  MemoReportSummary,
} from '../../../../services/shared/memo-view';
import type { TimelinePhoto } from '../../../../services/shared/timeline-view-model';
import {
  formatCaptionDate,
  formatCaptionTime,
} from '../captions/caption-format';
import { PhotoGalleryProvider } from '../timeline/PhotoGallery';
import { PhotoGrid } from '../timeline/TimelineScreen';
import { downloadMemoExport } from './memo-download';
import { memoReportDetail, memoReports } from './memo-fixture';

const ENTRY_TIME = new Intl.DateTimeFormat('ja-JP', {
  timeZone: 'America/Los_Angeles',
  month: 'numeric',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

const PRINT_CSS = `
@media print {
  header, footer, nav, aside, [data-print-hide] { display: none !important; }
  [data-testid="memo-report-print"] { display: block !important; }
}
`;

function entryTime(entry: MemoEntry): string {
  return ENTRY_TIME.format(new Date(entry.at));
}

function toTimelinePhoto(entry: MemoEntry): TimelinePhoto {
  return {
    id: `memo:${entry.id}`,
    entryId: entry.id,
    blobKey: entry.photo?.$blob,
    type: entry.photo?.type ?? 'image/jpeg',
    alt: entry.caption || '写真',
    caption: entry.caption,
    start: entry.at,
    end: entry.at,
    cover: false,
  };
}

function MemoList({
  reports,
  selectedId,
  onSelect,
}: {
  reports: MemoReportSummary[];
  selectedId: string;
  onSelect: (id: string) => void;
}) {
  return (
    <VStack gap={3} data-testid="memo-list">
      <HStack gap={2} vAlign="center" hAlign="between" wrap="wrap">
        <Heading level={2}>メモレポート</Heading>
        <Text size="sm" color="secondary" hasTabularNumbers>
          {`${reports.length}件`}
        </Text>
      </HStack>
      {reports.length === 0 ? (
        <Center minHeight={160} padding={4}>
          <Text color="secondary" data-testid="memo-list-empty">
            レポートはまだありません。
          </Text>
        </Center>
      ) : (
        <List density="balanced" hasDividers>
          {reports.map((report) => (
            <ListItem
              key={report.id}
              align="start"
              isSelected={report.id === selectedId}
              onClick={() => onSelect(report.id)}
              data-testid={`memo-report-${report.id}`}
              label={
                <VStack gap={1}>
                  <Text weight="semibold" textWrap="pretty" wordBreak="break-word">
                    {report.title}
                  </Text>
                  <Text size="sm" color="secondary" hasTabularNumbers>
                    {`更新 ${formatCaptionDate(report.updatedAt)} ${formatCaptionTime(report.updatedAt)}`}
                  </Text>
                  <Text size="sm" color="secondary" hasTabularNumbers>
                    {`エントリー ${report.entryCount}件 · 写真 ${report.photoCount}枚`}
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

function EntryItem({ entry, photos }: { entry: MemoEntry; photos: TimelinePhoto[] }) {
  const photoIndex = photos.findIndex((photo) => photo.entryId === entry.id);
  return (
    <ListItem
      align="start"
      data-testid={`memo-entry-${entry.id}`}
      data-kind={entry.kind}
      data-at={String(entry.at)}
      label={
        <VStack gap={1}>
          <Text
            size="sm"
            color="secondary"
            hasTabularNumbers
            data-testid={`memo-entry-time-${entry.id}`}
          >
            {entryTime(entry)}
          </Text>
          {entry.kind === 'text' ? (
            <Text
              textWrap="pretty"
              wordBreak="break-word"
              style={{ whiteSpace: 'pre-wrap' }}
              data-testid={`memo-entry-text-${entry.id}`}
            >
              {entry.text || '（本文なし）'}
            </Text>
          ) : (
            <VStack gap={1}>
              <PhotoGrid
                photos={[toTimelinePhoto(entry)]}
                testId={`memo-entry-photos-${entry.id}`}
                galleryPhotos={photos}
                galleryIndex={photoIndex < 0 ? 0 : photoIndex}
              />
              <Text
                size="sm"
                color="secondary"
                textWrap="pretty"
                wordBreak="break-word"
                data-testid={`memo-entry-caption-${entry.id}`}
              >
                {entry.caption || '（キャプションなし）'}
              </Text>
            </VStack>
          )}
        </VStack>
      }
    />
  );
}

function MemoDetail({
  detail,
  desktop,
  onBack,
}: {
  detail: MemoReportDetail;
  desktop: boolean;
  onBack: () => void;
}) {
  const [exporting, setExporting] = useState<MemoExportFormat>();
  const [status, setStatus] = useState('');
  const photos = useMemo(
    () =>
      detail.entries
        .filter((entry) => entry.kind === 'photo' && entry.photo)
        .map(toTimelinePhoto),
    [detail],
  );

  const runExport = async (format: MemoExportFormat) => {
    setExporting(format);
    setStatus('');
    try {
      await downloadMemoExport(detail, format);
      setStatus('書き出しました。');
    } catch {
      setStatus('書き出しに失敗しました。');
    } finally {
      setExporting(undefined);
    }
  };

  return (
    <VStack gap={4} data-testid="memo-detail" data-report-id={detail.id}>
      {!desktop && (
        <HStack data-print-hide>
          <Button
            label="メモ一覧"
            variant="ghost"
            icon={<Icon icon={ArrowLeftIcon} size="sm" />}
            onClick={onBack}
            data-testid="memo-back"
          />
        </HStack>
      )}

      <VStack gap={3} data-testid="memo-report-print">
        <VStack gap={1}>
          <Heading level={2} data-testid="memo-report-title">
            {detail.title}
          </Heading>
          <Text size="sm" color="secondary" hasTabularNumbers>
            {`作成: ${formatCaptionDate(detail.createdAt)} ${formatCaptionTime(detail.createdAt)}`}
          </Text>
          <Text size="sm" color="secondary" hasTabularNumbers>
            {`更新: ${formatCaptionDate(detail.updatedAt)} ${formatCaptionTime(detail.updatedAt)}`}
          </Text>
          <Text size="sm" color="secondary" hasTabularNumbers data-testid="memo-counts">
            {`エントリー ${detail.entryCount}件 · 写真 ${detail.photoCount}枚`}
          </Text>
        </VStack>

        <VStack gap={2}>
          <Heading level={3}>エントリー</Heading>
          {detail.entries.length === 0 ? (
            <Center minHeight={120} padding={4}>
              <Text color="secondary" data-testid="memo-entries-empty">
                このレポートにはエントリーがありません。
              </Text>
            </Center>
          ) : (
            <List density="balanced" hasDividers data-testid="memo-entries">
              {detail.entries.map((entry) => (
                <EntryItem key={entry.id} entry={entry} photos={photos} />
              ))}
            </List>
          )}
        </VStack>
      </VStack>

      <VStack gap={2} data-print-hide>
        <Text size="sm" color="secondary" data-testid="memo-readonly-note">
          読み取り専用です。メモの追加・編集・削除は今後のタスクで実装します。
        </Text>
        <HStack gap={2} vAlign="center" wrap="wrap">
          <Button
            label="AIレポート"
            variant="secondary"
            icon={<Icon icon={SparklesIcon} size="sm" />}
            isDisabled
            data-testid="memo-ai-report"
          />
          <Text size="sm" color="secondary" data-testid="memo-ai-note">
            AIレポートはまだ使えません
          </Text>
        </HStack>
        <HStack gap={2} vAlign="center" wrap="wrap">
          <Button
            label="Markdown"
            variant="secondary"
            icon={<Icon icon={DocumentTextIcon} size="sm" />}
            isDisabled={exporting !== undefined}
            onClick={() => void runExport('markdown')}
            data-testid="memo-export-markdown"
          />
          <Button
            label="JSON"
            variant="secondary"
            icon={<Icon icon={CodeBracketIcon} size="sm" />}
            isDisabled={exporting !== undefined}
            onClick={() => void runExport('json')}
            data-testid="memo-export-json"
          />
          <Button
            label="HTML"
            variant="secondary"
            icon={<Icon icon={ArrowDownTrayIcon} size="sm" />}
            isDisabled={exporting !== undefined}
            onClick={() => void runExport('html')}
            data-testid="memo-export-html"
          />
        </HStack>
        <Text size="sm" color="secondary" aria-live="polite" data-testid="memo-export-status">
          {exporting === 'html' ? 'HTMLを作成中…' : status}
        </Text>
      </VStack>
    </VStack>
  );
}

/**
 * T-053 memo reports. Read-only list/detail over the synthetic backup
 * fixture: phone list -> detail/back, desktop two-pane. Local Markdown,
 * backup-compatible JSON, and self-contained HTML downloads are generated in
 * the browser; there is no add/edit/delete, AI call, AWS, network, or storage.
 */
export function MemosScreen({ desktop }: { desktop: boolean }) {
  const [selectedId, setSelectedId] = useState(memoReports[0]?.id ?? '');
  const [phoneDetail, setPhoneDetail] = useState(false);

  const selected =
    memoReports.find((report) => report.id === selectedId) ?? memoReports[0];
  const detail = selected ? memoReportDetail(selected.id) : undefined;

  const openReport = (id: string) => {
    setSelectedId(id);
    if (!desktop) setPhoneDetail(true);
  };

  const list = (
    <MemoList reports={memoReports} selectedId={selected?.id ?? ''} onSelect={openReport} />
  );

  return (
    <PhotoGalleryProvider>
      <style>{PRINT_CSS}</style>
      {desktop ? (
        <Layout
          height="fill"
          start={
            <LayoutPanel
              width="36%"
              hasDivider
              padding={4}
              label="メモレポート一覧"
              data-print-hide="true"
            >
              {list}
            </LayoutPanel>
          }
          content={
            <LayoutContent padding={5}>
              {detail ? (
                <MemoDetail key={detail.id} detail={detail} desktop onBack={() => {}} />
              ) : (
                <Center minHeight={240} padding={4}>
                  <Text color="secondary" data-testid="memo-no-selection">
                    表示できるレポートがありません。
                  </Text>
                </Center>
              )}
            </LayoutContent>
          }
        />
      ) : (
        <LayoutContent padding={3}>
          {phoneDetail && detail ? (
            <MemoDetail
              key={detail.id}
              detail={detail}
              desktop={false}
              onBack={() => setPhoneDetail(false)}
            />
          ) : (
            list
          )}
        </LayoutContent>
      )}
    </PhotoGalleryProvider>
  );
}