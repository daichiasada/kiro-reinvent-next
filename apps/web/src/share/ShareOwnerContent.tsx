import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Heading } from '@astryxdesign/core/Heading';
import { Selector } from '@astryxdesign/core/Selector';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Switch } from '@astryxdesign/core/Switch';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { useCallback, useEffect, useState } from 'react';
import {
  DEFAULT_SHARE_DOC_CATEGORIES,
  type SharePreview as SharePreviewModel,
  type SharePublishOptions,
  type SharePublishResult,
  type ShareRecord,
  type ShareService,
} from '../../../../services/shared/share-service';
import type { ShareCategories } from '../../../../services/shared/types';
import { AiAccessSection } from './AiAccessSection';
import { CopyButton } from './CopyButton';
import { SharePreview } from './SharePreview';
import {
  CATEGORY_LABELS,
  EXPIRY_OPTIONS,
  SHARE_STATE_LABELS,
  absoluteShareUrl,
  expiryLabel,
  expiryToTimestamp,
  formatDateTime,
  passcodeHint,
  type ExpiryValue,
} from './share-format';

const CATEGORY_ORDER = [
  'sessions',
  'photos',
  'memos',
  'summaries',
  'places',
  'history',
  'captionText',
] as const;

type ConfirmAction =
  | { kind: 'revoke'; id: string; title: string }
  | { kind: 'purge'; id: string; title: string }
  | { kind: 'purge-expired'; count: number };

function stateVariant(state: ShareRecord['state']) {
  if (state === 'active') return 'success' as const;
  if (state === 'revoked') return 'error' as const;
  return 'warning' as const;
}

/**
 * The whole owner flow: options -> exact preview -> publish -> share list ->
 * per-share AI token management. It uses only the ShareService interface, so
 * the same UI can later be wired to the backend implementation.
 */
export function ShareOwnerContent({ service }: { service: ShareService }) {
  const [title, setTitle] = useState('re:Invent 2026 共有 (synthetic)');
  const [description, setDescription] = useState('合成データだけで作る共有プレビューです。');
  const [categories, setCategories] = useState<ShareCategories>({
    ...DEFAULT_SHARE_DOC_CATEGORIES,
  });
  const [extraConfirmed, setExtraConfirmed] = useState(false);
  const [extraDialogOpen, setExtraDialogOpen] = useState(false);
  const [passcode, setPasscode] = useState('');
  const [expiry, setExpiry] = useState<ExpiryValue>('none');
  const [aiMarkdown, setAiMarkdown] = useState(true);
  const [preview, setPreview] = useState<SharePreviewModel | null>(null);
  const [published, setPublished] = useState<SharePublishResult | null>(null);
  const [shares, setShares] = useState<ShareRecord[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmAction | null>(null);

  const refresh = useCallback(async () => {
    setShares(await service.listShares());
  }, [service]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const extraEnabled = categories.history || categories.captionText;
  const markdownAllowed = passcode.length === 0;

  const buildOptions = (): SharePublishOptions => ({
    title,
    description,
    categories,
    confirmExtra: extraEnabled ? extraConfirmed : false,
    expiresAt: expiryToTimestamp(expiry, Date.now()),
    passcode: passcode.length > 0 ? passcode : undefined,
    markdown: aiMarkdown && markdownAllowed,
  });

  const ensureExtrasConfirmed = (): boolean => {
    if (extraEnabled && !extraConfirmed) {
      setExtraDialogOpen(true);
      return false;
    }
    return true;
  };

  const toggleCategory = (category: keyof ShareCategories, value: boolean) => {
    setCategories((current) => ({ ...current, [category]: value }));
    if ((category === 'history' || category === 'captionText') && value) {
      // Re-arm the explicit confirmation for the newly enabled category.
      setExtraConfirmed(false);
    }
  };

  const runPreview = async () => {
    if (!ensureExtrasConfirmed()) return;
    setBusy(true);
    setError(null);
    try {
      setPreview(await service.preview(buildOptions()));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'プレビューを作成できませんでした。');
    } finally {
      setBusy(false);
    }
  };

  const runPublish = async () => {
    if (!ensureExtrasConfirmed()) return;
    setBusy(true);
    setError(null);
    try {
      const result = await service.publish(buildOptions());
      setPublished(result);
      setPasscode('');
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '共有リンクを発行できませんでした。');
    } finally {
      setBusy(false);
    }
  };

  const runConfirmedAction = async () => {
    if (!confirm) return;
    if (confirm.kind === 'revoke') {
      await service.revoke(confirm.id);
    } else if (confirm.kind === 'purge') {
      await service.purge(confirm.id);
      if (published?.id === confirm.id) setPublished(null);
    } else {
      await service.purgeExpired();
    }
    setConfirm(null);
    await refresh();
  };

  const expiredCount = shares.filter(
    (share) => share.state === 'expired' || share.state === 'purge-pending',
  ).length;

  return (
    <VStack gap={4} padding={4} data-testid="share-sheet">
      <Banner
        status="info"
        title="ローカルモックです"
        description="AWS・ネットワーク・実際のトークン発行は行いません。共有とトークンはこの端末の localStorage にだけ保存されます。"
      />

      <VStack gap={3}>
        <Heading level={3}>共有内容</Heading>
        <TextInput
          label="タイトル"
          value={title}
          onChange={setTitle}
          width="100%"
          data-testid="share-title"
        />
        <TextArea
          label="説明"
          value={description}
          onChange={setDescription}
          rows={3}
          isOptional
          width="100%"
          data-testid="share-description"
        />

        <VStack gap={2}>
          <Text weight="medium">カテゴリ</Text>
          {CATEGORY_ORDER.map((category) => (
            <Switch
              key={category}
              label={CATEGORY_LABELS[category]}
              value={categories[category]}
              onChange={(value) => toggleCategory(category, value)}
              data-testid={`share-category-${category}`}
            />
          ))}
        </VStack>

        {extraEnabled && (
          <VStack gap={2}>
            <Banner
              status="warning"
              title="追加カテゴリには明示的な確認が必要です"
              description="会話の履歴には相手の発言、字幕の全文には発表内容が含まれます。共有する権限がある内容だけを選んでください。"
            />
            <CheckboxInput
              label="会話の履歴・字幕の全文を含めることを確認しました"
              value={extraConfirmed}
              onChange={(checked) => {
                if (checked) {
                  setExtraDialogOpen(true);
                } else {
                  setExtraConfirmed(false);
                }
              }}
              data-testid="share-extra-confirm"
            />
          </VStack>
        )}

        <TextInput
          label="パスコード（任意）"
          type="password"
          value={passcode}
          onChange={setPasscode}
          isOptional
          width="100%"
          autoComplete="new-password"
          data-testid="share-passcode"
        />
        <Text size="sm" color="secondary" data-testid="share-passcode-hint">
          {passcodeHint(passcode)}
        </Text>

        <Selector
          label="有効期限"
          options={EXPIRY_OPTIONS.map((option) => ({
            value: option.value,
            label: option.label,
          }))}
          value={expiry}
          onChange={(value) => {
            if (value) setExpiry(value as ExpiryValue);
          }}
          width="100%"
          data-testid="share-expiry"
        />

        <Switch
          label="AI Markdown / llms.txt を発行する"
          description="同じスナップショットから AI 向けの URL も作ります。"
          value={aiMarkdown && markdownAllowed}
          onChange={setAiMarkdown}
          isDisabled={!markdownAllowed}
          data-testid="share-ai-markdown"
        />
        {!markdownAllowed && (
          <Text size="sm" color="secondary" data-testid="share-passcode-no-markdown">
            パスコード付き共有では AI Markdown / llms.txt を発行しません。
          </Text>
        )}
      </VStack>

      {error && <Banner status="error" title={error} />}
      {published && (
        <Banner
          status="success"
          title="共有リンクを発行しました"
          description={absoluteShareUrl(published.url)}
          data-testid="share-published"
        />
      )}

      <HStack gap={2} wrap="wrap">
        <Button
          label="プレビュー"
          onClick={() => void runPreview()}
          isLoading={busy}
          data-testid="share-preview-button"
        />
        <Button
          label="共有リンクを発行"
          variant="primary"
          onClick={() => void runPublish()}
          isLoading={busy}
          data-testid="share-publish"
        />
      </HStack>

      {preview && <SharePreview preview={preview} includeMarkdown={markdownAllowed} />}

      <VStack gap={3} data-testid="share-list">
        <HStack gap={2} vAlign="center" hAlign="between" wrap="wrap">
          <Heading level={3}>発行済みの共有リンク</Heading>
          <Button
            label="期限切れを完全削除"
            variant="destructive"
            isDisabled={expiredCount === 0}
            onClick={() => setConfirm({ kind: 'purge-expired', count: expiredCount })}
            data-testid="share-purge-expired"
          />
        </HStack>

        {shares.length === 0 ? (
          <EmptyState
            title="共有リンクはまだありません"
            description="上のフォームで内容を確認し、共有リンクを発行してください。"
            isCompact
          />
        ) : (
          shares.map((share) => (
            <Card key={share.id} variant="muted">
              <VStack gap={2} data-testid={`share-row-${share.id}`}>
                <HStack gap={2} vAlign="center" wrap="wrap">
                  <Heading level={4}>{share.title}</Heading>
                  <Badge
                    variant={stateVariant(share.state)}
                    label={SHARE_STATE_LABELS[share.state]}
                    data-testid={`share-state-${share.id}`}
                  />
                  {share.passcodeProtected && <Badge label="パスコードあり" />}
                </HStack>
                <Text size="sm" color="secondary">
                  作成: {formatDateTime(share.createdAt)} / {expiryLabel(share.expiresAt)}
                </Text>
                <VStack gap={0.5}>
                  <Text size="sm" weight="medium">
                    共有 URL
                  </Text>
                  <Text
                    type="code"
                    size="sm"
                    wordBreak="break-all"
                    data-testid={`share-url-${share.id}`}
                  >
                    {absoluteShareUrl(share.url)}
                  </Text>
                  {share.aiMarkdown && share.indexUrl && (
                    <>
                      <Text size="sm" weight="medium">
                        AI index (llms.txt)
                      </Text>
                      <Text
                        type="code"
                        size="sm"
                        wordBreak="break-all"
                        data-testid={`share-index-url-${share.id}`}
                      >
                        {absoluteShareUrl(share.indexUrl)}
                      </Text>
                    </>
                  )}
                </VStack>
                <HStack gap={2} wrap="wrap">
                  <CopyButton
                    text={absoluteShareUrl(share.url)}
                    label="URL をコピー"
                    testid={`share-copy-url-${share.id}`}
                  />
                  {share.aiMarkdown && share.markdownUrl && (
                    <CopyButton
                      text={absoluteShareUrl(share.markdownUrl)}
                      label="AI Markdown URL をコピー"
                      testid={`share-copy-markdown-${share.id}`}
                    />
                  )}
                  <Button
                    label="取り消し"
                    variant="destructive"
                    isDisabled={share.state === 'revoked'}
                    onClick={() => setConfirm({ kind: 'revoke', id: share.id, title: share.title })}
                    data-testid={`share-revoke-${share.id}`}
                  />
                  <Button
                    label="完全削除"
                    variant="destructive"
                    onClick={() => setConfirm({ kind: 'purge', id: share.id, title: share.title })}
                    data-testid={`share-delete-${share.id}`}
                  />
                </HStack>
              </VStack>
            </Card>
          ))
        )}
      </VStack>

      <AiAccessSection service={service} shares={shares} />

      <AlertDialog
        isOpen={extraDialogOpen}
        onOpenChange={setExtraDialogOpen}
        title="会話の履歴・字幕の全文を含めますか？"
        description="相手の発言や発表内容が共有リンクに含まれます。共有する権限がある場合のみ続行してください。"
        actionLabel="含める"
        cancelLabel="キャンセル"
        onAction={() => {
          setExtraConfirmed(true);
          setExtraDialogOpen(false);
        }}
      />

      <AlertDialog
        isOpen={confirm !== null}
        onOpenChange={(open) => {
          if (!open) setConfirm(null);
        }}
        title={
          confirm?.kind === 'revoke'
            ? '共有リンクを取り消しますか？'
            : confirm?.kind === 'purge'
              ? '共有リンクを完全に削除しますか？'
              : '期限切れの共有リンクを完全に削除しますか？'
        }
        description={
          confirm?.kind === 'revoke'
            ? `「${confirm.title}」を直ちに無効化し、関連する AI トークンもブロックします。元に戻せません。`
            : confirm?.kind === 'purge'
              ? `「${confirm.title}」と関連する AI トークンをこの端末から完全に削除します。元に戻せません。`
              : `期限切れの共有リンク ${confirm?.count ?? 0} 件と関連する AI トークンを完全に削除します。元に戻せません。`
        }
        actionLabel={confirm?.kind === 'revoke' ? '取り消す' : '完全に削除する'}
        cancelLabel="キャンセル"
        onAction={() => void runConfirmedAction()}
      />
    </VStack>
  );
}