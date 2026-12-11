/**
 * T-053 local memo exports: Markdown, backup-compatible JSON, and a
 * self-contained HTML document.
 *
 * Pure builders. No DOM, network, storage, clock (unless `exportedAt` is
 * omitted), AWS, or AI dependency. The input is the already-filtered
 * `MemoReportDetail` from `memo-view.ts`, so hidden/trash entries never reach
 * an export. Only explicit public fields are copied, which keeps
 * `photoOriginal`, coordinates, hashes, timeline flags and unknown internal
 * keys out of every format. User text is escaped at render time.
 */

import type { MemoEntry, MemoReportDetail, MemoReportSummary } from './memo-view.js';

export const MEMO_MARKDOWN_CONTENT_TYPE = 'text/markdown;charset=utf-8';
export const MEMO_JSON_CONTENT_TYPE = 'application/json;charset=utf-8';
export const MEMO_HTML_CONTENT_TYPE = 'text/html;charset=utf-8';

export type MemoExportFormat = 'markdown' | 'json' | 'html';

const EXPORT_TIME = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'America/Los_Angeles',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

const SAFE_FILE_PART = /[^A-Za-z0-9._-]+/g;
// Only raster image data URLs generated from the synthetic fixture/canvas
// are accepted. SVG and HTML data URLs are deliberately rejected.
const DATA_IMAGE = /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/;

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function formatMemoExportTime(epochMs: number): string {
  return finite(epochMs) ? EXPORT_TIME.format(new Date(epochMs)) : '';
}

function cleanText(value: unknown): string {
  return String(value ?? '')
    .replace(/\r\n?/g, '\n')
    // Keep ordinary line breaks/tabs; drop other control/bidi formatting.
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, '');
}

/** Escape text for HTML text nodes and quoted attributes. */
export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeMarkdownLine(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/[\\`*_{}[\]()#+\-.!|~]/g, '\\$&');
}

function escapeMarkdownBlock(value: unknown): string {
  return cleanText(value)
    .split('\n')
    .map(escapeMarkdownLine)
    .join('\n');
}

function yamlString(value: unknown): string {
  // JSON quoting is valid YAML and prevents newline/quote injection.
  return JSON.stringify(escapeMarkdownLine(cleanText(value)));
}

function safeFilePart(value: unknown): string {
  const part = String(value ?? '')
    .normalize('NFKC')
    .replace(SAFE_FILE_PART, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return part || 'report';
}

export function memoExportFilename(
  report: Pick<MemoReportSummary, 'id'>,
  format: MemoExportFormat,
): string {
  const extension = format === 'markdown' ? 'md' : format;
  return `memo-${safeFilePart(report.id)}.${extension}`;
}

export function memoExportContentType(format: MemoExportFormat): string {
  if (format === 'markdown') return MEMO_MARKDOWN_CONTENT_TYPE;
  if (format === 'json') return MEMO_JSON_CONTENT_TYPE;
  return MEMO_HTML_CONTENT_TYPE;
}

// ---------------------------------------------------------------------------
// Markdown
// ---------------------------------------------------------------------------

function markdownEntry(entry: MemoEntry): string {
  const time = formatMemoExportTime(entry.at);
  const lines = [`## ${time}${entry.kind === 'photo' ? ' 写真' : ''}`];
  if (entry.kind === 'photo') {
    const caption = cleanText(entry.caption).trim();
    lines.push('', `写真: ${caption ? escapeMarkdownBlock(caption) : '（キャプションなし）'}`);
  } else {
    const text = escapeMarkdownBlock(entry.text);
    lines.push('', text || '（本文なし）');
  }
  return lines.join('\n');
}

/**
 * Markdown with YAML front matter and counts. Photo bytes/blob keys,
 * coordinates, hidden flags, and `photoOriginal` are never read.
 */
export function buildMemoMarkdown(detail: MemoReportDetail): string {
  const frontMatter = [
    '---',
    `schema: ${yamlString('reinvent-memo-report')}`,
    'version: 1',
    `reportId: ${yamlString(detail.id)}`,
    `title: ${yamlString(detail.title)}`,
    `createdAt: ${yamlString(formatMemoExportTime(detail.createdAt))}`,
    `updatedAt: ${yamlString(formatMemoExportTime(detail.updatedAt))}`,
    `entryCount: ${detail.entryCount}`,
    `photoCount: ${detail.photoCount}`,
    '---',
  ];
  const body = [
    `# ${escapeMarkdownLine(cleanText(detail.title))}`,
    '',
    `- 作成: ${formatMemoExportTime(detail.createdAt)}`,
    `- 更新: ${formatMemoExportTime(detail.updatedAt)}`,
    `- エントリー: ${detail.entryCount}件`,
    `- 写真: ${detail.photoCount}枚`,
    '',
    ...detail.entries.map(markdownEntry),
    '',
  ];
  return `${frontMatter.join('\n')}\n${body.join('\n')}`;
}

// ---------------------------------------------------------------------------
// Backup-compatible JSON
// ---------------------------------------------------------------------------

function jsonEntry(entry: MemoEntry): Record<string, unknown> {
  const row: Record<string, unknown> = {
    id: entry.id,
    reportId: entry.reportId,
    at: entry.at,
    kind: entry.kind,
  };
  if (entry.text !== undefined) row.text = entry.text;
  if (entry.caption !== undefined) row.caption = entry.caption;
  if (entry.photo !== undefined) {
    row.photo = { $blob: entry.photo.$blob, type: entry.photo.type };
  }
  if (entry.rev !== undefined) row.rev = entry.rev;
  if (entry.rotation !== undefined) row.rotation = entry.rotation;
  if (entry.takenAt !== undefined) row.takenAt = entry.takenAt;
  return row;
}

export interface MemoJsonOptions {
  /** Backup `createdAt` value (epoch ms). Defaults to now. */
  exportedAt?: number;
}

/**
 * A small `retranslate-backup` document with only this report and its visible
 * entries, so `parseBackup` can read it later. Photo bytes are not embedded;
 * the row keeps the original backup blob reference.
 */
export function buildMemoJson(
  detail: MemoReportDetail,
  options: MemoJsonOptions = {},
): string {
  const createdAt = finite(options.exportedAt) ? options.exportedAt : Date.now();
  const document = {
    schema: 'retranslate-backup',
    version: 1,
    createdAt,
    main: {
      reports: [
        {
          id: detail.id,
          title: detail.title,
          createdAt: detail.createdAt,
          updatedAt: detail.updatedAt,
        },
      ],
      entries: detail.entries.map(jsonEntry),
    },
  };
  return `${JSON.stringify(document, null, 2)}\n`;
}

// ---------------------------------------------------------------------------
// Self-contained HTML
// ---------------------------------------------------------------------------

export interface MemoHtmlOptions {
  /** entry id -> thumbnail data URL. Non-image/data-URL values are ignored. */
  photos?: Record<string, string>;
  /** Footer timestamp (epoch ms). Defaults to now. */
  generatedAt?: number;
}

export function isSafeMemoImageDataUrl(value: unknown): value is string {
  return typeof value === 'string' && DATA_IMAGE.test(value);
}

function htmlEntry(entry: MemoEntry, photos: Record<string, string>): string {
  const time = escapeHtml(formatMemoExportTime(entry.at));
  if (entry.kind === 'photo') {
    const caption = cleanText(entry.caption).trim();
    const dataUrl = photos[entry.id];
    const image = isSafeMemoImageDataUrl(dataUrl)
      ? `<img src="${escapeHtml(dataUrl)}" alt="${escapeHtml(caption || '写真')}" loading="lazy" decoding="async">`
      : '';
    return `<li class="entry photo"><time>${time}</time>${image}<p class="caption">写真: ${escapeHtml(caption || '（キャプションなし）')}</p></li>`;
  }
  return `<li class="entry text"><time>${time}</time><p class="text">${escapeHtml(cleanText(entry.text))}</p></li>`;
}

/**
 * A self-contained, print-friendly HTML report. All user text is escaped,
 * CSS is inline, and images must already be data URLs (the UI supplies
 * downscaled thumbnails). No scripts, external URLs, coordinates, hidden
 * flags, or `photoOriginal` are emitted.
 */
export function buildMemoHtml(
  detail: MemoReportDetail,
  options: MemoHtmlOptions = {},
): string {
  const photos = options.photos ?? {};
  const generatedAt = finite(options.generatedAt) ? options.generatedAt : Date.now();
  const title = escapeHtml(detail.title);
  const entries = detail.entries.map((entry) => htmlEntry(entry, photos)).join('\n');
  return `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body { margin: 0; background: #f4f4f5; color: #18181b; font-family: system-ui, -apple-system, "Hiragino Sans", "Yu Gothic", sans-serif; line-height: 1.6; }
  main { max-width: 760px; margin: 0 auto; padding: 32px 20px 48px; background: #fff; min-height: 100vh; }
  h1 { font-size: 1.6rem; line-height: 1.35; margin: 0 0 12px; overflow-wrap: anywhere; }
  .meta { color: #52525b; font-size: .9rem; margin: 0 0 4px; }
  .counts { font-weight: 600; margin: 12px 0 24px; }
  .entries { list-style: none; padding: 0; margin: 0; display: grid; gap: 16px; }
  .entry { border-top: 1px solid #d4d4d8; padding-top: 16px; break-inside: avoid; }
  time { color: #52525b; font-size: .85rem; font-variant-numeric: tabular-nums; }
  .text { white-space: pre-wrap; overflow-wrap: anywhere; margin: 6px 0 0; }
  .caption { overflow-wrap: anywhere; margin: 8px 0 0; }
  img { display: block; width: auto; max-width: min(100%, 320px); max-height: 320px; margin-top: 8px; border-radius: 8px; }
  .footer { color: #71717a; font-size: .75rem; margin-top: 32px; }
  @media print {
    body { background: #fff; }
    main { padding: 0; max-width: none; min-height: 0; }
    .no-print { display: none !important; }
    img { max-width: 180px; max-height: 180px; }
  }
</style>
</head>
<body>
<main data-testid="memo-report-print">
<h1>${title}</h1>
<p class="meta">作成: ${escapeHtml(formatMemoExportTime(detail.createdAt))}</p>
<p class="meta">更新: ${escapeHtml(formatMemoExportTime(detail.updatedAt))}</p>
<p class="counts">エントリー ${detail.entryCount}件 · 写真 ${detail.photoCount}枚</p>
<ol class="entries">
${entries}
</ol>
<p class="footer">re:Invent Companion Next のローカル書き出し · ${escapeHtml(formatMemoExportTime(generatedAt))}</p>
</main>
</body>
</html>
`;
}