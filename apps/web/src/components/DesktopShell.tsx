import { AppShell } from '@astryxdesign/core/AppShell';
import { Icon } from '@astryxdesign/core/Icon';
import { Layout, LayoutHeader } from '@astryxdesign/core/Layout';
import {
  SideNav,
  SideNavHeading,
  SideNavItem,
  SideNavSection,
} from '@astryxdesign/core/SideNav';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Heading } from '@astryxdesign/core/Heading';
import { NAV_BY_ID, NAV_ITEMS, type NavId, type TimelineTarget } from '../navigation';
import { Screen } from './screens';

/**
 * Desktop shell: left sidebar with every destination, a header with the
 * current screen heading, and a content frame. Mounted only when useDesktop()
 * is true, so a landscape phone never renders the sidebar.
 */
export function DesktopShell({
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
  const current = NAV_BY_ID[tab];
  const item = (id: NavId) => {
    const nav = NAV_BY_ID[id];
    return (
      <SideNavItem
        key={id}
        label={nav.label}
        size="lg"
        icon={nav.icon}
        isSelected={tab === id}
        onClick={() => onTab(id)}
        data-testid={`nav-${id}`}
      />
    );
  };

  return (
    <AppShell
      contentPadding={0}
      sideNav={
        <SideNav
          aria-label="メインメニュー"
          data-print-hide="true"
          header={
            <SideNavHeading
              heading="re:Invent Companion"
              subheading="Next (T-011)"
              icon={<Icon icon={NAV_BY_ID.timeline.icon} size="md" />}
            />
          }
        >
          <SideNavSection title="メイン">
            {NAV_ITEMS.filter((nav) => nav.section === 'main').map((nav) => item(nav.id))}
          </SideNavSection>
          <SideNavSection title="ツール">
            {NAV_ITEMS.filter((nav) => nav.section === 'tools').map((nav) => item(nav.id))}
          </SideNavSection>
        </SideNav>
      }
    >
      <VStack height="100%" data-testid="desk-shell">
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
              desktop
              captionRunId={captionRunId}
              timelineTarget={timelineTarget}
              onOpenCaptionRun={onOpenCaptionRun}
              onOpenTimelinePhoto={onOpenTimelinePhoto}
            />
          }
        />
      </VStack>
    </AppShell>
  );
}
