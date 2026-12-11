import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { Layout, LayoutContent, LayoutPanel } from '@astryxdesign/core/Layout';
import { List, ListItem } from '@astryxdesign/core/List';
import { Section } from '@astryxdesign/core/Section';
import { VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { useState } from 'react';
import { NAV_BY_ID, type NavId, type TimelineTarget } from '../navigation';
import { CaptionsScreen } from '../captions/CaptionsScreen';
import { ConversationsScreen } from '../conversations/ConversationsScreen';
import { MapScreen } from '../map/MapScreen';
import { TimelineScreen } from '../timeline/TimelineScreen';

const MEMO_ITEMS = [
  { id: 'day-1', title: '1日目レポート', meta: '下書き', body: 'メモ本文のプレースホルダーです。実装は T-053 で行います。' },
  { id: 'day-2', title: '2日目レポート', meta: '下書き', body: 'レポートの本文をここに表示します。' },
] as const;

function Detail({ testid, title, meta, body }: { testid: string; title: string; meta: string; body: string }) {
  return (
    <VStack gap={2} data-testid={testid}>
      <Heading level={2} data-testid={`${testid}-title`}>{title}</Heading>
      <Text color="secondary">{meta}</Text>
      <Text>{body}</Text>
    </VStack>
  );
}

/** Memos keeps the T-011 placeholder master/detail until T-053. */
function MemosScreen({ desktop }: { desktop: boolean }) {
  const [selectedId, setSelectedId] = useState<string>(MEMO_ITEMS[0].id);
  const selected = MEMO_ITEMS.find((item) => item.id === selectedId) ?? MEMO_ITEMS[0];

  const list = (
    <VStack gap={2} data-testid="memos-list">
      <Heading level={2}>メモ一覧</Heading>
      <List density="balanced" hasDividers>
        {MEMO_ITEMS.map((item) => (
          <ListItem
            key={item.id}
            label={item.title}
            description={item.meta}
            isSelected={item.id === selected.id}
            onClick={() => setSelectedId(item.id)}
            data-testid={`memos-item-${item.id}`}
          />
        ))}
      </List>
    </VStack>
  );

  const detail = (
    <Detail testid="memos-detail" title={selected.title} meta={selected.meta} body={selected.body} />
  );

  if (!desktop) {
    return (
      <LayoutContent padding={4}>
        <VStack gap={5}>
          {list}
          {detail}
        </VStack>
      </LayoutContent>
    );
  }

  return (
    <Layout
      height="fill"
      start={
        <LayoutPanel width="34%" hasDivider padding={4} label="メモ一覧">
          {list}
        </LayoutPanel>
      }
      content={<LayoutContent padding={5}>{detail}</LayoutContent>}
    />
  );
}

function SimpleScreen({ id }: { id: NavId }) {
  const item = NAV_BY_ID[id];
  return (
    <LayoutContent padding={4}>
      <Section maxWidth={960}>
        <VStack gap={3} data-testid={`screen-${id}`}>
          <Heading level={2}>{item.label}</Heading>
          <Text color="secondary">{item.description}</Text>
          <Card variant="muted">
            <Text>この画面は T-011 のプレースホルダーです。データはまだありません。</Text>
          </Card>
        </VStack>
      </Section>
    </LayoutContent>
  );
}

export function Screen({
  id,
  desktop,
  captionRunId,
  timelineTarget,
  onOpenCaptionRun,
  onOpenTimelinePhoto,
}: {
  id: NavId;
  desktop: boolean;
  captionRunId?: string;
  timelineTarget?: TimelineTarget;
  onOpenCaptionRun: (id: string) => void;
  onOpenTimelinePhoto: (dayKey: string, rowId: string) => void;
}) {
  if (id === 'timeline') {
    return (
      <TimelineScreen
        desktop={desktop}
        requestedTarget={timelineTarget}
        onOpenCaptionRun={onOpenCaptionRun}
      />
    );
  }
  if (id === 'memos') return <MemosScreen desktop={desktop} />;
  if (id === 'captions') {
    return <CaptionsScreen desktop={desktop} requestedRunId={captionRunId} />;
  }
  if (id === 'conversations') return <ConversationsScreen desktop={desktop} />;
  if (id === 'map') {
    return <MapScreen desktop={desktop} onOpenTimelinePhoto={onOpenTimelinePhoto} />;
  }
  return <SimpleScreen id={id} />;
}
