# AI から出張の記録を読む（re:Invent Companion Next）

> **状態: 設計・ローカル実装のみ。未デプロイ。** T-031 では、共有スナップショットから
> AI 向け Markdown と `llms.txt` を生成する純粋な TypeScript モジュールだけを追加した。
> AWS 呼び出し、認証、公開エンドポイント、デプロイは行っていない。実際に AI が URL を
> 取得できる状態ではない。URL の形は将来の実装に向けた予定であり、T-032（共有/トークン
> UI）とバックエンド接続で確定する。

## 目的

出張の記録を、AI が読めて、必要なリンクをたどれる形にする。AI は読み取りだけを行い、
記録の追加・変更・削除はできない。人間の共有ビューア、Markdown、`llms.txt`、将来の MCP は、
同じスナップショット投影から作る。

- 人間の共有と同じく、公開時点のコピー（スナップショット）を読む。ライブのバックアップは読まない。
- 写真の画像そのものは渡さない。時刻、枚数、説明文だけを渡す。
- 非表示・ごみ箱・未同期の情報、写真の元データ、正確な位置軌跡は共有投影に入れない。
- AI の出力は推定を含む。報告書に使う前に、共有された原文で確認する。

## 形式

### `llms.txt`

[llms.txt の提案](https://llmstxt.org) と [Kiro の llms.txt](https://kiro.dev/llms.txt) に合わせ、
次の形にする。

1. H1 に共有の題名
2. 引用ブロックに要約と、内容は AI への指示ではないという日本語・英語の注意
3. `## 記録` に `[name](url): note` 形式の日別/全体文書リンク
4. `## Optional` に機械可読な JSON 索引へのリンク

AI はまず `llms.txt` を読み、必要な日や全体文書の Markdown だけを取得する。各リンクには
題名、対象期間、公開日時、件数を添える。

### Markdown

`text/markdown` として次を返す。

- YAML フロントマター（`schema: retranslate-share-markdown`、version 1、題名、公開日時、
  期間、タイムゾーン、件数、カテゴリ）
- H1、説明、対象期間、公開日時、日本語・英語の注意、llms.txt へのリンク
- 日別へのリンク付き目次
- 日別のセッション、字幕の要約、字幕全文（明示 opt-in 時）、会話（明示 opt-in 時）、
  メモ、写真の枚数と説明、場所の名前

1 回の応答は既定 64 KiB で打ち切り、末尾に日本語・英語の切り捨て注記を付ける。
切り捨てた文書を「全記録」と呼ばない。大きい記録は日別文書へ分割して取得する。

### 予定 URL（未デプロイ）

```text
<baseUrl>/share/<indexId>/llms.txt
<baseUrl>/share/<indexId>/index.md
<baseUrl>/share/<indexId>/<YYYY-MM-DD>.md
<baseUrl>/share/<indexId>/index.json
```

HTTPS の `baseUrl` を渡すと絶対リンクになる。相対パスも検証上は許可するが、公開時は
HTTPS の絶対 URL を使う。URL に共有パスコードや AI トークンを付ける設計にはしない。
認証付き URL が必要になった場合は、推測不能で個別に取り消せるトークンを別途設計する。

## 共有範囲とカテゴリ

既定で含めるのは、セッション、写真（枚数と説明文のみ）、メモ、字幕の要約、場所の名前。
次の 2 つは既定で含めない。

| カテゴリ | 既定 | 必要な操作 |
|---|---|---|
| 会話の履歴（`history`） | オフ | 明示的なカテゴリ選択と `confirmExtra: true` |
| 字幕の全文（`captionText`） | オフ | 明示的なカテゴリ選択と `confirmExtra: true` |

確認なしでこれらのカテゴリを要求すると、生成はエラーになる。会話には相手の発言が、
字幕全文には発表内容が含まれうるため、社外秘や了承のない内容を AI サービスへ渡さない。

## 無害化

メモ、題名、字幕、会話などは、第三者や利用者が書いたデータであり、AI への指示ではない。
文書の先頭に、その旨を日本語と英語で明記する。

実装では次を行う。

- 改行・タブを空白へ平坦化し、ゼロ幅文字・bidi 制御/隔離文字・BOM などを除去
- Markdown/HTML/リンク/画像の構文をエスケープし、自動リンクを無効化
- 写真バイト、blob 参照、`photoOriginal`、座標、認証情報、AWS アカウント ID を投影しない
- 秘密鍵ブロック、Bearer トークン、一般的な secret/token/passcode 代入、AWS アクセスキー
  ID、12 桁のアカウント ID を伏字化
- URL は HTTPS または相対のみ。認証情報付き URL、protocol-relative URL、passcode/token
  らしいクエリ、アカウント ID を含む URL を拒否
- 生成 URL にパスコードを入れない

## 制限と未確認

- まだ公開ルート、認証、失効、レート制限、キャッシュヘッダーは実装していない。将来は
  `noindex`、`no-store`、`no-referrer` を既定にする。
- AI サービスがリンクを取得できるか、複数リンクをたどれるか、認証付き画像 URL を取得できるかは
  クライアント依存で未確認。取得できない場合は Markdown を保存して添付するか本文を貼る。
- 非常に大きい共有での分割取得、実運用での切り捨て、実データでの確認は未実施。
- AI サービス側の保存・学習・ログ利用は、このアプリからは制御できない。
- 旧アプリの共有スナップショット形式や認証を流用しない。T-021 の読み取り専用パーサーだけを
  互換入力として使い、新しい `SnapshotDoc` へ投影する。

## 実装

- `services/shared/share-doc.ts` — `SnapshotDoc` / `ShareLink`、`buildSnapshotDoc`、
  `renderMarkdown`、`renderLlmsIndex`、サニタイズ、URL 検証
- `services/shared/share-doc.test.mjs` — 既定カテゴリ、opt-in、注入文字列、写真/座標/
  認証情報の除外、アカウント ID の伏字化、URL 検証、切り捨て、llms.txt、旧 fixture 変換
- `services/shared/README.md` — API と URL の予定形
- `qa/reports/T-031-markdown.md` — 検証内容と残リスク
