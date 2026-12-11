import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Badge } from '@astryxdesign/core/Badge';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Code } from '@astryxdesign/core/Code';
import { CodeBlock } from '@astryxdesign/core/CodeBlock';
import { Heading } from '@astryxdesign/core/Heading';
import { List, ListItem } from '@astryxdesign/core/List';
import { Selector } from '@astryxdesign/core/Selector';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { useCallback, useEffect, useState } from 'react';
import type {
  ShareRecord,
  ShareService,
  ShareTokenView,
} from '../../../../services/shared/share-service';
import { CopyButton } from './CopyButton';
import {
  EXPIRY_OPTIONS,
  TOKEN_STATE_LABELS,
  expiryLabel,
  expiryToTimestamp,
  formatDateTime,
  type ExpiryValue,
} from './share-format';

interface MintedToken {
  shareId: string;
  token: string;
  config: string;
}

interface TokenConfirm {
  tokenId: string;
  label: string;
}

function tokenBadgeVariant(state: ShareTokenView['state']) {
  if (state === 'active') return 'success' as const;
  if (state === 'revoked') return 'error' as const;
  return 'warning' as const;
}

function configSnippet(share: ShareRecord, token: string): string {
  return JSON.stringify(
    {
      mcpServers: {
        'reinvent-share': {
          url: `${share.url}/mcp`,
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      },
    },
    null,
    2,
  );
}

/**
 * AI access is deliberately separate from the publish form. Tokens are
 * per-share, hashed at rest, and the raw value is held in component state
 * only for the one-time reveal below.
 */
export function AiAccessSection({
  service,
  shares,
}: {
  service: ShareService;
  shares: ShareRecord[];
}) {
  const [tokens, setTokens] = useState<Record<string, ShareTokenView[]>>({});
  const [labels, setLabels] = useState<Record<string, string>>({});
  const [expiries, setExpiries] = useState<Record<string, ExpiryValue>>({});
  const [minted, setMinted] = useState<MintedToken | null>(null);
  const [mintingId, setMintingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<TokenConfirm | null>(null);

  const refresh = useCallback(async () => {
    const next: Record<string, ShareTokenView[]> = {};
    for (const share of shares) next[share.id] = await service.listTokens(share.id);
    setTokens(next);
  }, [service, shares]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const next: Record<string, ShareTokenView[]> = {};
      for (const share of shares) next[share.id] = await service.listTokens(share.id);
      if (!cancelled) setTokens(next);
    })();
    return () => {
      cancelled = true;
    };
  }, [service, shares]);

  const mint = async (share: ShareRecord) => {
    setMintingId(share.id);
    setError(null);
    try {
      const expiry = expiries[share.id] ?? '30';
      const result = await service.mintAiToken(
        share.id,
        labels[share.id] ?? '',
        expiryToTimestamp(expiry, Date.now()),
      );
      setMinted({
        shareId: share.id,
        token: result.token,
        config: configSnippet(share, result.token),
      });
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'AI トークンを発行できませんでした。');
    } finally {
      setMintingId(null);
    }
  };

  const revoke = async () => {
    if (!confirm) return;
    await service.revokeToken(confirm.tokenId);
    setConfirm(null);
    await refresh();
  };

  return (
    <VStack gap={3} data-testid="ai-section">
      <VStack gap={0.5}>
        <Heading level={3}>AI アクセス</Heading>
        <Text size="sm" color="secondary" textWrap="pretty">
          共有ごとに読み取り専用の AI トークンを発行できます。トークンはハッシュのみ保存されるため、発行後の再表示・復元はできません。
        </Text>
      </VStack>

      {error && <Banner status="error" title={error} />}

      {shares.length === 0 ? (
        <Text color="secondary" data-testid="ai-empty">
          共有リンクを発行すると、AI トークンを発行できます。
        </Text>
      ) : (
        shares.map((share) => {
          const shareTokens = tokens[share.id] ?? [];
          const expiry = expiries[share.id] ?? '30';
          return (
            <Card key={share.id} variant="muted">
              <VStack gap={3} data-testid={`ai-share-${share.id}`}>
                <HStack gap={2} vAlign="center" wrap="wrap">
                  <Heading level={4}>{share.title}</Heading>
                  <Badge label={share.state === 'active' ? '有効な共有' : '共有は無効'} />
                </HStack>

                {shareTokens.length === 0 ? (
                  <Text size="sm" color="secondary" data-testid="ai-tokens-empty">
                    AI トークンはまだありません。
                  </Text>
                ) : (
                  <List density="balanced" hasDividers>
                    {shareTokens.map((token) => (
                      <ListItem
                        key={token.id}
                        data-testid="ai-token-row"
                        align="start"
                        label={
                          <HStack gap={2} vAlign="center" wrap="wrap">
                            <Text weight="medium">{token.label}</Text>
                            <Badge
                              variant={tokenBadgeVariant(token.state)}
                              label={TOKEN_STATE_LABELS[token.state]}
                            />
                          </HStack>
                        }
                        description={
                          <VStack gap={0.5} data-testid="ai-token-meta">
                            <Text size="sm" color="secondary">
                              作成: {formatDateTime(token.createdAt)} / {expiryLabel(token.expiresAt)}
                            </Text>
                            <Text size="sm" color="secondary" data-testid="ai-token-state">
                              状態: {TOKEN_STATE_LABELS[token.state]}
                              {token.state === 'blocked' ? '（共有リンクの取り消しまたは期限切れ）' : ''}
                            </Text>
                          </VStack>
                        }
                        endContent={
                          <Button
                            label="トークンを取り消し"
                            variant="destructive"
                            isDisabled={token.state === 'revoked'}
                            onClick={() => setConfirm({ tokenId: token.id, label: token.label })}
                            data-testid="ai-revoke-token"
                          />
                        }
                      />
                    ))}
                  </List>
                )}

                <VStack gap={2}>
                  <TextInput
                    label="トークンのラベル"
                    value={labels[share.id] ?? ''}
                    onChange={(value) => setLabels((current) => ({ ...current, [share.id]: value }))}
                    placeholder="例: Kiro on the owner laptop"
                    width="100%"
                    data-testid="ai-token-label"
                  />
                  <Selector
                    label="トークンの有効期限"
                    options={EXPIRY_OPTIONS.map((option) => ({
                      value: option.value,
                      label: option.label,
                    }))}
                    value={expiry}
                    onChange={(value) => {
                      if (value) {
                        setExpiries((current) => ({
                          ...current,
                          [share.id]: value as ExpiryValue,
                        }));
                      }
                    }}
                    width="100%"
                    data-testid="ai-token-expiry"
                  />
                  <HStack>
                    <Button
                      label="AI トークンを発行"
                      variant="primary"
                      isLoading={mintingId === share.id}
                      isDisabled={share.state !== 'active'}
                      onClick={() => void mint(share)}
                      data-testid="ai-mint"
                    />
                  </HStack>
                </VStack>

                {minted?.shareId === share.id && (
                  <Banner
                    status="success"
                    title="AI トークンを発行しました（この画面でのみ表示）"
                    description="このトークンは再表示できません。今すぐコピーし、安全な場所に保存してください。"
                    collapsible={false}
                  >
                    <VStack gap={3} data-testid="ai-token-reveal">
                      <VStack gap={1}>
                        <Text size="sm" weight="medium">
                          トークン（1 回限り）
                        </Text>
                        <Code data-testid="ai-token-raw">{minted.token}</Code>
                        <HStack>
                          <CopyButton
                            text={minted.token}
                            label="トークンをコピー"
                            testid="ai-copy-token"
                          />
                        </HStack>
                      </VStack>
                      <VStack gap={1}>
                        <Text size="sm" weight="medium">
                          Kiro / Claude 設定例（ローカルモック）
                        </Text>
                        <Text size="sm" color="secondary" textWrap="pretty">
                          URL は予約済みの .invalid ドメインで、実際の MCP 接続先ではありません。バックエンド接続後に置き換えてください。
                        </Text>
                        <CodeBlock
                          code={minted.config}
                          language="json"
                          title="mcp.json"
                          isWrapped
                          data-testid="ai-config-snippet"
                        />
                      </VStack>
                    </VStack>
                  </Banner>
                )}
              </VStack>
            </Card>
          );
        })
      )}

      <Text size="sm" color="secondary" textWrap="pretty" data-testid="ai-token-once-note">
        発行済みのトークンはハッシュのみ保存されます。紛失した場合は取り消して再発行してください。取り消した共有リンクのトークンはブロックされます。
      </Text>

      <AlertDialog
        isOpen={confirm !== null}
        onOpenChange={(open) => {
          if (!open) setConfirm(null);
        }}
        title="AI トークンを取り消しますか？"
        description={`「${confirm?.label ?? ''}」を直ちに使用できなくします。この操作は元に戻せません。`}
        actionLabel="取り消す"
        cancelLabel="キャンセル"
        onAction={() => void revoke()}
      />
    </VStack>
  );
}