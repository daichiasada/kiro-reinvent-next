import { Button } from '@astryxdesign/core/Button';
import { useClipboard } from '@astryxdesign/core/hooks';

/** Shared copy affordance with a polite announcement and transient label. */
export function CopyButton({
  text,
  label,
  testid,
  isDisabled,
}: {
  text: string;
  label: string;
  testid: string;
  isDisabled?: boolean;
}) {
  const { copy, isCopied } = useClipboard({ announce: 'クリップボードにコピーしました' });
  return (
    <Button
      label={isCopied ? 'コピーしました' : label}
      onClick={() => void copy(text)}
      isDisabled={isDisabled}
      data-testid={testid}
    />
  );
}