import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { LayoutContent } from '@astryxdesign/core/Layout';
import { Section } from '@astryxdesign/core/Section';
import { VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { NAV_BY_ID, type NavId, type TimelineTarget } from '../navigation';
import { CaptionsScreen } from '../captions/CaptionsScreen';
import { ConversationsScreen } from '../conversations/ConversationsScreen';
import { HandsOnScreen } from '../handson/HandsOnScreen';
import { MapScreen } from '../map/MapScreen';
import { MemosScreen } from '../memos/MemosScreen';
import { TimelineScreen } from '../timeline/TimelineScreen';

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
  if (id === 'hands-on') return <HandsOnScreen desktop={desktop} />;
  if (id === 'map') {
    return <MapScreen desktop={desktop} onOpenTimelinePhoto={onOpenTimelinePhoto} />;
  }
  return <SimpleScreen id={id} />;
}
