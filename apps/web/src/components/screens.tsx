import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { Layout, LayoutContent, LayoutPanel } from '@astryxdesign/core/Layout';
import { List, ListItem } from '@astryxdesign/core/List';
import { Section } from '@astryxdesign/core/Section';
import { VStack, HStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { useState } from 'react';
import { NAV_BY_ID, type NavId } from '../navigation';
import { ShareOwnerSheet } from '../share/ShareOwnerSheet';

/** Placeholder records only. T-011 has no storage, network, or device access. */
const TIMELINE_ITEMS = [
  { id: 'keynote', title: 'Keynote: opening notes', meta: '12月2日 09:00', body: 'キーノートの要点をここに表示します。実装は T-050 で行います。' },
  { id: 'session', title: 'Session: serverless patterns', meta: '12月2日 13:30', body: 'セッションのメモと写真をここに表示します。' },
  { id: 'walk', title: 'Expo walk', meta: '12月2日 17:15', body: '会場で撮った写真と場所をここに表示します。' },
] as const;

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

/**
 * Timeline and Memos use a desktop master/detail: list on the left, detail on
 * the right. On phones the same placeholders stack in one column, so no
 * desktop-only pane appears in the mobile layout.
 */
function MasterDetail({
  desktop,
  kind,
}: {
  desktop: boolean;
  kind: 'timeline' | 'memos';
}) {
  const items = kind === 'timeline' ? TIMELINE_ITEMS : MEMO_ITEMS;
  const [selectedId, setSelectedId] = useState<string>(items[0].id);
  const [shareOpen, setShareOpen] = useState(false);
  const selected = items.find((item) => item.id === selectedId) ?? items[0];
  const label = kind === 'timeline' ? 'タイムライン' : 'メモ';

  const list = (
    <VStack gap={2} data-testid={`${kind}-list`}>
      <HStack gap={2} vAlign="center" hAlign="between" wrap="wrap">
        <Heading level={2}>{label}一覧</Heading>
        {kind === 'timeline' && (
          <Button
            label="共有リンク"
            variant="primary"
            onClick={() => setShareOpen(true)}
            data-testid="timeline-share-open"
          />
        )}
      </HStack>
      <List density="balanced" hasDividers>
        {items.map((item) => (
          <ListItem
            key={item.id}
            label={item.title}
            description={item.meta}
            isSelected={item.id === selected.id}
            onClick={() => setSelectedId(item.id)}
            data-testid={`${kind}-item-${item.id}`}
          />
        ))}
      </List>
    </VStack>
  );

  const detail = (
    <Detail
      testid={`${kind}-detail`}
      title={selected.title}
      meta={selected.meta}
      body={selected.body}
    />
  );

  const body = !desktop ? (
    <LayoutContent padding={4}>
      <VStack gap={5}>
        {list}
        {detail}
      </VStack>
    </LayoutContent>
  ) : (
    <Layout
      height="fill"
      start={
        <LayoutPanel width="34%" hasDivider padding={4} label={`${label}一覧`}>
          {list}
        </LayoutPanel>
      }
      content={<LayoutContent padding={5}>{detail}</LayoutContent>}
    />
  );

  return (
    <>
      {body}
      {kind === 'timeline' && (
        <ShareOwnerSheet isOpen={shareOpen} onOpenChange={setShareOpen} desktop={desktop} />
      )}
    </>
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

export function Screen({ id, desktop }: { id: NavId; desktop: boolean }) {
  if (id === 'timeline' || id === 'memos') return <MasterDetail desktop={desktop} kind={id} />;
  return <SimpleScreen id={id} />;
}
