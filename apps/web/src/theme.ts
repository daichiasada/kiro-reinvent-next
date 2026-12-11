import { defineTheme } from '@astryxdesign/core/theme';
import { neutralTheme } from '@astryxdesign/theme-neutral/built';

/**
 * App theme: neutral Astryx with 44px minimum control/navigation targets.
 * The default Astryx scale tops out at 36px (size="lg"), which is too small
 * for one-handed phone use and fails the shell's tap-target check. Spacing
 * step 11 is 44px, so no raw pixel value is needed. The text-input override
 * keeps the T-021 search field at the same 44px target.
 */
export const appTheme = defineTheme({
  name: 'reinvent-next',
  extends: neutralTheme,
  components: {
    button: {
      base: { minHeight: 'var(--spacing-11)' },
    },
    'side-nav-item': {
      base: { minHeight: 'var(--spacing-11)' },
    },
    tab: {
      base: { minHeight: 'var(--spacing-11)' },
    },
    'text-input': {
      base: { minHeight: 'var(--spacing-11)' },
    },
    selector: {
      base: { minHeight: 'var(--spacing-11)' },
    },
    'checkbox-input': {
      base: { minHeight: 'var(--spacing-11)' },
    },
    switch: {
      base: { minHeight: 'var(--spacing-11)' },
    },
    'text-area': {
      base: { minHeight: 'var(--spacing-11)' },
    },
  },
});
