import { Theme } from '@astryxdesign/core/theme';
import '@astryxdesign/core/reset.css';
import '@astryxdesign/core/astryx.css';
import '@astryxdesign/theme-neutral/theme.css';
import '@astryxdesign/theme-neutral/fonts.css';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { appTheme } from './theme';

// reset.css and astryx.css are imported exactly once, here in the entry point.
// No network, storage, device, auth, or AWS setup happens in T-011.
createRoot(document.getElementById('root')!).render(
  <Theme theme={appTheme} mode="light">
    <App />
  </Theme>,
);
