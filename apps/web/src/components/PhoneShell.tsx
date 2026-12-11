import { AppShell } from '@astryxdesign/core/AppShell';
import { BottomSheet } from '@astryxdesign/core/BottomSheet';
import { Heading } from '@astryxdesign/core/Heading';
import { Icon } from '@astryxdesign/core/Icon';
import { Layout, LayoutFooter, LayoutHeader } from '@astryxdesign/core/Layout';
import { List, ListItem } from '@astryxdesign/core/List';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { EllipsisHorizontalIcon } from '@heroicons/react/24/outline';
import { useState } from 'react';
import { isNavId, NAV_BY_ID, NAV_ITEMS, PHONE_PRIMARY_IDS, type NavId, type TimelineTarget } from '../navigation';
import { Screen } from './screens';

const MORE_ITEMS = NAV_ITEMS.filter(
  (item) => !(PHONE_PRIMARY_IDS as readonly string[]).includes(item.id),
);

/**
 * Phone shell: a compact header, the active screen, and a bottom tab bar.
 * Primary tabs stay one tap away; the remaining destinations live in the
 * その他 bottom sheet, matching the existing app.
 */
export function PhoneShell({
  tab,
  onTab,
  captionRunId,
  timelineTarget,
  onOpenCaptionRun,
  onOpenTimelinePhoto,
}: {
  tab: NavId;
  onTab: (id: NavId) => void;
  captionRunId?: string;
  timelineTarget?: TimelineTarget;
  onOpenCaptionRun: (id: string) => void;
  onOpenTimelinePhoto: (dayKey: string, rowId: string) => void;
}) {
  const [moreOpen, setMoreOpen] = useState(false);
  const current = NAV_BY_ID[tab];

  const open = (id: NavId) => {
    onTab(id);
    setMoreOpen(false);
  };

  return (
    <AppShell contentPadding={0}>
      <Layout
        height="fill"
        header={
          <LayoutHeader padding={4} hasDivider data-print-hide="true">
            <HStack gap={2} vAlign="center">
              <Icon icon={current.icon} size="md" />
              <Heading level={1} data-testid="screen-title">{current.label}</Heading>
            </HStack>
          </LayoutHeader>
        }
        content={
          <Screen
            id={tab}
            desktop={false}
            captionRunId={captionRunId}
            timelineTarget={timelineTarget}
            onOpenCaptionRun={onOpenCaptionRun}
            onOpenTimelinePhoto={onOpenTimelinePhoto}
          />
        }
        footer={
          <LayoutFooter padding={0} data-print-hide="true">
            <VStack data-testid="bottom-nav">
              <TabList
                value={tab}
                onChange={(value) => {
                  if (value === 'more') {
                    setMoreOpen(true);
                  } else if (isNavId(value)) {
                    open(value);
                  }
                }}
                layout="fill"
                size="lg"
              >
                {PHONE_PRIMARY_IDS.map((id) => {
                  const item = NAV_BY_ID[id];
                  return (
                    <Tab
                      key={id}
                      value={id}
                      label={item.label}
                      icon={<Icon icon={item.icon} size="sm" />}
                      data-testid={`nav-${id}`}
                    />
                  );
                })}
                <Tab
                  value="more"
                  label="その他"
                  icon={<Icon icon={EllipsisHorizontalIcon} size="sm" />}
                  data-testid="nav-more"
                />
              </TabList>
            </VStack>
          </LayoutFooter>
        }
      />
      <BottomSheet
        isOpen={moreOpen}
        onOpenChange={setMoreOpen}
        label="その他のメニュー"
        height="hug"
        padding={2}
      >
        <List density="spacious" hasDividers={false}>
          {MORE_ITEMS.map((item) => (
            <ListItem
              key={item.id}
              label={item.label}
              startContent={<Icon icon={item.icon} size="md" />}
              isSelected={tab === item.id}
              onClick={() => open(item.id)}
              data-testid={`nav-${item.id}`}
            />
          ))}
        </List>
      </BottomSheet>
    </AppShell>
  );
}
