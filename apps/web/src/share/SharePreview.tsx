import { Badge } from '@astryxdesign/core/Badge';
import { CodeBlock } from '@astryxdesign/core/CodeBlock';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import type { CSSProperties } from 'react';
import type { SharePreview as SharePreviewModel } from '../../../../services/shared/share-service';
import { formatDateTime } from './share-format';

const THUMBNAIL_STYLE: CSSProperties = {
  display: 'block',
  width: '100%',
  aspectRatio: '1 / 1',
  objectFit: 'cover',
  borderRadius: 'var(--radius-element)',
};

function time(value: number): string {
  return Number.isFinite(value) ? formatDateTime(value) : '時刻不明';
}

/**
 * Exact owner-facing preview. It renders the safe SnapshotDoc returned by
 * the shared builder and only the thumbnails the service projected from
 * shareable photo rows. It never receives the raw owner source.
 */
export function SharePreview({
  preview,
  includeMarkdown = true,
}: {
  preview: SharePreviewModel;
  includeMarkdown?: boolean;
}) {
  const { doc, photos } = preview;
  return (
    <VStack gap={3} data-testid="share-preview">
      <HStack gap={2} vAlign="center" wrap="wrap">
        <Heading level={3}>プレビュー</Heading>
        <Badge label={`${doc.counts.sessions} セッション`} />
        <Badge label={`${doc.counts.photos} 写真`} />
        <Badge label={`${doc.counts.memos} メモ`} />
      </HStack>
      <Text size="sm" color="secondary" textWrap="pretty">
        発行と同じ buildSnapshotDoc で生成しています。写真はサムネイルのみで、元の写真・座標・非表示・ごみ箱の記録は含みません。
      </Text>

      {doc.days.length === 0 ? (
        <EmptyState
          title="共有対象の記録がありません"
          description="カテゴリを変更するか、共有する記録を追加してください。"
          isCompact
        />
      ) : (
        doc.days.map((day) => (
          <VStack key={day.date} gap={2} data-testid={`share-preview-day-${day.date}`}>
            <Heading level={4}>{day.date === 'unknown' ? '日付不明' : day.date}</Heading>

            {day.sessions.map((session) => (
              <VStack key={session.id} gap={0.5} data-testid="share-preview-session">
                <HStack gap={2} wrap="wrap" vAlign="center">
                  <Text size="sm" color="secondary" hasTabularNumbers>
                    {time(session.start)}
                  </Text>
                  <Text weight="semibold" textWrap="pretty">
                    {session.title || '(無題のセッション)'}
                  </Text>
                </HStack>
                {session.room && (
                  <Text size="sm" color="secondary">
                    会場: {session.room}
                  </Text>
                )}
              </VStack>
            ))}

            {day.summaries.map((summary) => (
              <VStack key={summary.id} gap={0.5} data-testid="share-preview-summary">
                <Text weight="semibold">字幕の要約</Text>
                {summary.overview && <Text textWrap="pretty">{summary.overview}</Text>}
                {summary.points.map((point, index) => (
                  <Text key={index} size="sm" textWrap="pretty">
                    ・{point}
                  </Text>
                ))}
                {summary.notes.map((note, index) => (
                  <Text key={index} size="sm" color="secondary" textWrap="pretty">
                    {note}
                  </Text>
                ))}
              </VStack>
            ))}

            {day.memos.map((memo) => (
              <VStack key={memo.id} gap={0.5} data-testid="share-preview-memo">
                <HStack gap={2} wrap="wrap" vAlign="center">
                  <Text size="sm" color="secondary" hasTabularNumbers>
                    {time(memo.at)}
                  </Text>
                  <Text weight="semibold" textWrap="pretty">
                    {memo.title || '(無題のメモ)'}
                  </Text>
                </HStack>
                {memo.text && <Text textWrap="pretty">{memo.text}</Text>}
              </VStack>
            ))}

            {day.photos.length > 0 && (
              <VStack gap={1}>
                <Text weight="semibold">写真</Text>
                <HStack gap={2} wrap="wrap" vAlign="start">
                  {day.photos.map((photo) => {
                    const src = photos[photo.id];
                    return (
                      <VStack key={photo.id} gap={1} width={96} data-testid="share-preview-photo-row">
                        {src ? (
                          <img
                            src={src}
                            alt={photo.title || '共有する写真のサムネイル'}
                            loading="lazy"
                            decoding="async"
                            style={THUMBNAIL_STYLE}
                            data-testid="share-preview-photo"
                          />
                        ) : (
                          <Text size="sm" color="secondary">
                            サムネイルなし
                          </Text>
                        )}
                        <Text size="sm" textWrap="pretty">
                          {photo.caption || photo.title || '(無題の写真)'}
                        </Text>
                      </VStack>
                    );
                  })}
                </HStack>
              </VStack>
            )}

            {day.places.map((place) => (
              <HStack key={place.id} gap={2} wrap="wrap" data-testid="share-preview-place">
                <Text size="sm" color="secondary" hasTabularNumbers>
                  {time(place.start)}
                </Text>
                <Text>{place.name || '(名称不明)'}</Text>
              </HStack>
            ))}

            {day.captionText.map((run) => (
              <VStack key={run.id} gap={0.5} data-testid="share-preview-caption-text">
                <Text weight="semibold">字幕の全文</Text>
                {run.lines.map((line, index) => (
                  <Text key={index} size="sm" textWrap="pretty">
                    {line.en} / {line.ja}
                  </Text>
                ))}
              </VStack>
            ))}

            {day.conversations.map((conversation) => (
              <VStack key={conversation.id} gap={0.5} data-testid="share-preview-history">
                <Text weight="semibold">{conversation.title || '会話の履歴'}</Text>
                {conversation.lines.map((line, index) => (
                  <Text key={index} size="sm" textWrap="pretty">
                    {line.original} → {line.translated}
                  </Text>
                ))}
              </VStack>
            ))}
          </VStack>
        ))
      )}

      {includeMarkdown && preview.markdown && (
        <VStack gap={2}>
          <Heading level={4}>AI Markdown プレビュー</Heading>
          <Text size="sm" color="secondary">
            写真の画像データを含まない、発行時と同じ Markdown です。
          </Text>
          <CodeBlock
            code={preview.markdown}
            language="markdown"
            title="index.md"
            isWrapped
            maxHeight={240}
            data-testid="share-preview-markdown"
          />
        </VStack>
      )}
    </VStack>
  );
}