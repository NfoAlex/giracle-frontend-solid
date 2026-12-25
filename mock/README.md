# Mock プレビュー環境

バックエンドなしでフロントエンドの挙動を確認するためのモック環境。
既存の `index.html` / `src/` / Tailwind 設定をそのまま使い、`/api/*` と `/api/ws`（互換で `/ws` も受付）を
Vite dev server 上のモック（connect middleware + WebSocket）で同一オリジンに供給する。
`src/` には一切手を入れていない。

## 起動

リポジトリルートで実行する（Tailwind の `content` glob が CWD 基準のため）。

```sh
pnpm vite --config mock/vite.config.ts
# → http://localhost:4444
```

ポートは `4444` 固定（`strictPort`）。PWA / Service Worker は干渉防止のため無効。

## ログイン

ユーザーは 6 人（＋内部 `SYSTEM` ユーザーとサンプル Bot 2 体）、通常ユーザーのパスワードは全員 `pass`。

| ユーザー | ロール | 参加チャンネル |
|---|---|---|
| `alice` | HOST（全権限） | 全 5 チャンネル（初期バナーあり） |
| `bob` | MEMBER | 一般 / 雑談 / 開発談義 / アナウンス |
| `carol` | — (MEMBER) | 一般 / 雑談 / 開発談義 |
| `dave` | — (MEMBER) | 一般 / アナウンス |
| `eve` | — (MEMBER) | 一般 / 雑談 |
| `frank` | — (MEMBER) | 一般 |

別ユーザーでの確認はシークレットウィンドウなど、Cookie が分かれる環境で行う
（`token` Cookie は HttpOnly / SameSite=Lax）。

## 構成

```
mock/
  README.md
  vite.config.ts        # root=リポジトリルート, port 4444, モック plugin を登録
  mock/
    server.ts           # /api/* ルーティング・Cookie認証・roleTerm検証・RequestLogger
    ws.ts               # /api/ws (/ws) の WebSocket モック（期限/BAN/削除チェック・ping/pong）
    http.ts             # Ctx / Route 型と JSON・バイナリ・Cookie・SVG ヘルパ
    store.ts            # インメモリ DB・権限/可視性判定・システムメッセージ送信
    data.ts             # シードデータ（SYSTEM, Bot 2体, 招待 2件, JST 7日分ログ等）
    routes/
      user.ts           # /api/user/*（認証・プロフィール・メディア・セッション・管理）
      role.ts           # /api/role/*（検索・一覧・CRUD・リンク/解除）
      channel.ts        # /api/channel/*（検索・一覧・履歴・参加/退出/招待/キック・CRUD）
      message.ts        # /api/message/*（送受信・リアクション・ピン・Inbox・添付・検索）
      server.ts         # /api/server/*（設定・バナー・招待・絵文字・ログ・Bot承認・容量）
      bot.ts            # /api/bot/*（一覧・作成・更新・アイコン・削除）
      notification.ts   # /api/notification/*（通知設定・端末登録・ミュート・VAPID）
```

- 成功応答は `{ message, data }`、失敗はプレーンテキストまたは `{ message }` JSON + 非 2xx
  （バックエンド `../giracle-backend/src` とフロント `src/api/FETCH_CLIENT.ts` の契約に準拠）。
- 認証は Cookie `token`。認証不要（public）なエンドポイントは次の 5 つのみ:
  - `POST /api/user/sign-in`
  - `PUT /api/user/sign-up`
  - `GET /api/server/config`
  - `GET /api/server/banner`
  - `GET /api/notification/vapid-public-key`（常に `503`）
- 権限が必要なルートは `roleTerm`（`manageServer` / `manageChannel` / `manageRole` / `manageUser` / `manageEmoji`）で `401 "Role level not enough"` を返す。
- 更新系 API は `src/WS/WScontroller.ts` と同じ signal 名で WS に配信する
  （`message::SendMessage` / `message::UpdateMessage` / `message::MessageDeleted` /
  `message::AddReaction` / `message::DeleteReaction` / `message::ReadTimeUpdated` /
  `inbox::Added` / `inbox::Deleted` / `inbox::Clear` / `channel::Join` / `channel::Left` /
  `channel::UpdateChannel` / `channel::Deleted` / `role::Created` / `role::Updated` /
  `role::Deleted` / `server::ConfigUpdate` / `server::CustomEmojiUploaded` /
  `server::CustomEmojiDeleted` / `user::ProfileUpdate` / `user::Deleted` 等）。
- `role::Deleted` の WS ペイロードはフロント `src/WS/Role/RoleDeleted.ts` との互換のため `{ roleId }` を維持している。
- `GET /api/server/config` はフロント型互換のため `defaultJoinChannel` を含み、初期値は `BotEnabled: true`。
- WS はクライアントの `ping` に `{ signal: "pong", data: "pong" }` を返す。無効 token / BAN / 削除済みには
  `{"signal":"ERROR","data":"token not valid"}`、期限切れには `{"signal":"ERROR","data":"token is expired"}` を送って切断する。

## シード内容

- `SYSTEM` ユーザーおよび Bot 2 体（`HelperBot`: 承認済み / `PendingBot`: 未承認）。
- 招待コード 2 件（`WELCOME2025`: 上限 5・使用済 1 / `UNLIMITED`: 無制限 `-1`）。
- チャンネル 5 個（一般 / 雑談 / 開発談義 / アナウンス / イベント）。
  アナウンスは MEMBER 以上、イベントは HOST のみ閲覧可。
- メッセージは各チャンネル 30 件以上。通常文・長文・改行・英日混在・編集済み・返信・
  システムメッセージ・URL プレビュー・画像/PDF 添付・リアクション・メンションを含む。
- 直近 7 日分の JST リクエストログ約 40 件（200 / 4xx / 5xx 混在）。以降は実際のリクエストも自動記録される。
- ユーザーバナーは `alice` のみ初期 SVG を保持（未設定ユーザーはバックエンド同様 `404`）。

## 制約

- データはメモリのみ。dev server 再起動（`mock/` 配下のファイル編集による Vite の
  自動再起動を含む）で初期化され、ログインセッションも消える。
- アップロードされたアイコン / バナー / カスタム絵文字 / 添付ファイルはメモリにバイナリ保持する。
- Web Push（`/api/notification/vapid-public-key`）は未設定のサーバーとして `503` を返す。
- Bot 外部 API（`/ext/*`, `/ext/ws`）は対象外。
- モックに無い `/api/*` は 404 `Not implemented in mock` を返す。
