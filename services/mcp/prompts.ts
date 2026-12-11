/**
 * MCP prompts for the read-only server (T-030).
 *
 * `write_trip_report` tells the client how to use the read-only tools and how
 * to write a Japanese trip report that cites source ids. The prompt never
 * grants write access and never embeds user data; the client fetches data
 * through the authenticated tools.
 */

export const WRITE_TRIP_REPORT_PROMPT = 'write_trip_report';

export interface McpPromptArgument {
  name: string;
  description: string;
  required: boolean;
}

export interface McpPromptDefinition {
  name: string;
  description: string;
  arguments: McpPromptArgument[];
}

export class McpPromptInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'McpPromptInputError';
  }
}

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export const PROMPT_DEFINITIONS: readonly McpPromptDefinition[] = [
  {
    name: WRITE_TRIP_REPORT_PROMPT,
    description:
      '読み取り専用 MCP ツールで記録を集め、出典 id 付きの日本語出張レポートを書きます。',
    arguments: [
      {
        name: 'from',
        description: '対象開始日 (YYYY-MM-DD)。省略時は全期間。',
        required: false,
      },
      {
        name: 'to',
        description: '対象終了日 (YYYY-MM-DD)。省略時は全期間。',
        required: false,
      },
    ],
  },
];

function isValidDay(value: string): boolean {
  if (!DAY_PATTERN.test(value)) return false;
  const parsed = Date.parse(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === value;
}

function promptArguments(rawArgs: unknown): { from?: string; to?: string } {
  if (rawArgs === undefined) return {};
  if (typeof rawArgs !== 'object' || rawArgs === null || Array.isArray(rawArgs)) {
    throw new McpPromptInputError('Prompt arguments must be a JSON object');
  }
  const args = rawArgs as Record<string, unknown>;
  for (const key of Object.keys(args)) {
    if (key !== 'from' && key !== 'to') {
      throw new McpPromptInputError(`Unknown prompt argument: ${key}`);
    }
  }
  const readDay = (key: 'from' | 'to'): string | undefined => {
    if (!Object.prototype.hasOwnProperty.call(args, key)) return undefined;
    const value = args[key];
    if (typeof value !== 'string' || !isValidDay(value)) {
      throw new McpPromptInputError(`${key} must be a real date in YYYY-MM-DD form`);
    }
    return value;
  };
  const from = readDay('from');
  const to = readDay('to');
  if (from !== undefined && to !== undefined && from > to) {
    throw new McpPromptInputError('from must be on or before to');
  }
  return {
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
  };
}

function reportInstruction(from: string | undefined, to: string | undefined): string {
  const period = from || to ? `${from ?? '全期間'} 〜 ${to ?? '全期間'}` : '全期間';
  return [
    'あなたは re:Invent の記録から日本語の出張レポートを書くアシスタントです。',
    'MCP サーバーは読み取り専用です。記録の追加・更新・削除や、外部への送信はしないでください。',
    '',
    `対象期間: ${period}`,
    '',
    '進め方:',
    '1. get_backup_status でバックアップ作成日時と件数を確認する。',
    '2. list_days と get_day で対象期間の記録を把握する。',
    '3. 必要に応じて get_memo_report / get_caption_run / get_conversation / search / get_markdown_summary を使う。',
    '4. nextCursor が返った場合は、必要な範囲で cursor を渡して続きを読む。',
    '5. 事実だけを書き、推測で補わない。データがない項目は「記録なし」と書く。',
    '6. 各項目に出典 id（reportId / entryId / captionId / conversationId）とタイムスタンプを添える。',
    '7. hidden: true の項目は所有者の非表示指定として扱い、レポートに含める場合は「非表示」と明記する。',
    '',
    '出力形式:',
    '- 日本語の Markdown。',
    '- 「概要」「日別の学び」「印象に残った会話」「次のアクション」の見出し。',
    '- 最後に「出典」セクションを作り、使用した id とタイムスタンプを列挙する。',
  ].join('\n');
}

export function listPrompts(): { prompts: McpPromptDefinition[] } {
  return { prompts: PROMPT_DEFINITIONS.map((prompt) => ({ ...prompt })) };
}

export function getPrompt(
  name: string,
  rawArgs?: unknown,
): {
  description: string;
  messages: Array<{ role: 'user'; content: { type: 'text'; text: string } }>;
} {
  if (name !== WRITE_TRIP_REPORT_PROMPT) {
    throw new McpPromptInputError(`Unknown prompt: ${name}`);
  }
  const { from, to } = promptArguments(rawArgs);
  return {
    description: '読み取り専用ツールで記録を集め、出典 id 付きの日本語レポートを書く。',
    messages: [
      {
        role: 'user',
        content: { type: 'text', text: reportInstruction(from, to) },
      },
    ],
  };
}