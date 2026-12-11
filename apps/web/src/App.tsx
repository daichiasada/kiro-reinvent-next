import { useState } from 'react';
import { DesktopShell } from './components/DesktopShell';
import { PhoneShell } from './components/PhoneShell';
import { useDesktop } from './lib/useDesktop';
import type { NavId } from './navigation';

export function App() {
  const desktop = useDesktop();
  const [tab, setTab] = useState<NavId>('timeline');

  // One app, two shells. Only the matching shell is mounted, so there is never
  // a hidden desktop sidebar or bottom bar left in the DOM.
  return desktop ? <DesktopShell tab={tab} onTab={setTab} /> : <PhoneShell tab={tab} onTab={setTab} />;
}
