import { useRef, useState } from 'react';
import { DesktopShell } from './components/DesktopShell';
import { PhoneShell } from './components/PhoneShell';
import { useDesktop } from './lib/useDesktop';
import type { NavId, TimelineTarget } from './navigation';

export function App() {
  const desktop = useDesktop();
  const [tab, setTab] = useState<NavId>('timeline');
  // Simple in-app navigation state: a timeline caption row asks the Captions
  // screen to open the same saved run. Clearing on normal tab changes keeps
  // the next Captions visit on its list.
  const [captionRunId, setCaptionRunId] = useState<string>();
  // T-052: a photo on the map asks Timeline to select its day and row. The
  // nonce makes a repeated request for the same photo re-apply.
  const [timelineTarget, setTimelineTarget] = useState<TimelineTarget>();
  const nonce = useRef(0);

  const changeTab = (id: NavId) => {
    setCaptionRunId(undefined);
    setTimelineTarget(undefined);
    setTab(id);
  };

  const openCaptionRun = (id: string) => {
    setCaptionRunId(id);
    setTab('captions');
  };

  const openTimelinePhoto = (dayKey: string, rowId: string) => {
    nonce.current += 1;
    setCaptionRunId(undefined);
    setTimelineTarget({ dayKey, rowId, nonce: nonce.current });
    setTab('timeline');
  };

  // One app, two shells. Only the matching shell is mounted, so there is never
  // a hidden desktop sidebar or bottom bar left in the DOM.
  return desktop ? (
    <DesktopShell
      tab={tab}
      onTab={changeTab}
      captionRunId={captionRunId}
      timelineTarget={timelineTarget}
      onOpenCaptionRun={openCaptionRun}
      onOpenTimelinePhoto={openTimelinePhoto}
    />
  ) : (
    <PhoneShell
      tab={tab}
      onTab={changeTab}
      captionRunId={captionRunId}
      timelineTarget={timelineTarget}
      onOpenCaptionRun={openCaptionRun}
      onOpenTimelinePhoto={openTimelinePhoto}
    />
  );
}
