import { BottomSheet } from '@astryxdesign/core/BottomSheet';
import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import type { ShareService } from '../../../../services/shared/share-service';
import { getShareService } from './share-service';
import { ShareOwnerContent } from './ShareOwnerContent';

export interface ShareOwnerSheetProps {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  desktop: boolean;
  service?: ShareService;
}

/**
 * Phone: a tall BottomSheet. Desktop: a form Dialog. Both are modal, keep
 * focus inside, close on Escape, and mount the content only while open so a
 * one-time raw token is not retained after the sheet closes.
 */
export function ShareOwnerSheet({
  isOpen,
  onOpenChange,
  desktop,
  service,
}: ShareOwnerSheetProps) {
  const activeService = service ?? getShareService();

  if (desktop) {
    return (
      <Dialog
        isOpen={isOpen}
        onOpenChange={onOpenChange}
        width={920}
        maxHeight="90dvh"
        padding={0}
        purpose="form"
      >
        <DialogHeader
          title="共有リンク"
          subtitle="公開時点の読み取り専用スナップショット"
          onOpenChange={onOpenChange}
        />
        {isOpen && <ShareOwnerContent service={activeService} />}
      </Dialog>
    );
  }

  return (
    <BottomSheet
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      label="共有リンク"
      height="tall"
      padding={0}
      purpose="form"
    >
      {isOpen && (
        <VStack gap={0}>
          <HStack padding={4} vAlign="center" hAlign="between" gap={2}>
            <VStack gap={0.5}>
              <Heading level={2}>共有リンク</Heading>
              <Text size="sm" color="secondary">
                公開時点の読み取り専用スナップショット
              </Text>
            </VStack>
            <Button
              label="閉じる"
              variant="ghost"
              onClick={() => onOpenChange(false)}
              data-testid="share-close"
            />
          </HStack>
          <ShareOwnerContent service={activeService} />
        </VStack>
      )}
    </BottomSheet>
  );
}