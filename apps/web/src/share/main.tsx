import { Theme } from '@astryxdesign/core/theme';
import '@astryxdesign/core/reset.css';
import '@astryxdesign/core/astryx.css';
import '@astryxdesign/theme-neutral/theme.css';
import '@astryxdesign/theme-neutral/fonts.css';
import { createRoot } from 'react-dom/client';
import { useMemo } from 'react';
import { appTheme } from '../theme';
import { ShareApp } from './ShareApp';
import { createFixtureFetch } from './fixtures';

/**
 * Static read-only share bundle. The only data source is the injected fetch:
 * a same-origin fetch in normal use, or the synthetic fixture map when
 * `?fixture=<name>` is present for tests/development. No AWS SDK, auth,
 * storage, microphone, analytics, or third-party resource is loaded.
 */
function Root() {
  const fixtureName = new URLSearchParams(window.location.search).get('fixture');
  const fetcher = useMemo(
    () => (fixtureName !== null ? createFixtureFetch(fixtureName) : undefined),
    [fixtureName],
  );
  return (
    <Theme theme={appTheme} mode="light">
      <ShareApp fetcher={fetcher} fixtureName={fixtureName} />
    </Theme>
  );
}

createRoot(document.getElementById('root')!).render(<Root />);
