import { useState } from 'react';
import { DesktopShell } from './components/DesktopShell';
import { PhoneShell } from './components/PhoneShell';
import { useDesktop } from './lib/useDesktop';
import type { NavId } from './navigation';

export function App() {
  const desktop = useDesktop();
  const [tab, setTab] = useState<NavId>('timeline');
  // Simple in-app navigation state: a timeline caption row asks the Captions
  // screen to open the same saved run. Clearing on normal tab changes keeps
  // the next Captions visit on its list.
  const [captionRunId, setCaptionRunId] = useState<string>();

  const changeTab = (id: NavId) => {
    setCaptionRunId(undefined);
    setTab(id);
  };

  const openCaptionRun = (id: string) => {
    setCaptionRunId(id);
    setTab('captions');
  };

  // One app, two shells. Only the matching shell is mounted, so there is never
  // a hidden desktop sidebar or bottom bar left in the DOM.
  return desktop ? (
    <DesktopShell
      tab={tab}
      onTab={changeTab}
      captionRunId={captionRunId}
      onOpenCaptionRun={openCaptionRun}
    />
  ) : (
    <PhoneShell
      tab={tab}
      onTab={changeTab}
      captionRunId={captionRunId}
      onOpenCaptionRun={openCaptionRun}
    />
  );
}
