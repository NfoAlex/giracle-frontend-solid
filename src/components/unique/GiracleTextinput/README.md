# GiracleTextinput — メンション入力

ProseMirror ベースのテキスト入力。`@` / `#` / `:` でユーザー・チャンネル・絵文字（標準＋カスタム）の候補を出し、
選択すると確定する。表示は `@名前` / `#名前` / 絵文字画像（標準は Unicode）、送信時は
`@<user-id>` / `#<channel-id>` / `:<code>` にシリアライズする。

プロジェクト仕様として装飾は「メンション」と「URL の下線」だけ。スキーマに `marks` を定義して
いないため、太字・斜体などのリッチ書式は構造的に流入できない。

依存は `prosemirror-model` / `prosemirror-state` / `prosemirror-view` /
`prosemirror-history` / `prosemirror-commands` / `prosemirror-keymap`。
`baseKeymap` だけを keymap に載せる（段落結合・Ctrl+A 等の編集キー）。
schema-basic は使わない（スキーマは自前定義）。

## ProseMirror の基本（このコードを読むための前提）

### 1. スキーマとドキュメント

- 文書構造は `Schema` で定義する（`pmSchema.ts`）。ここでは `doc → block+`、`paragraph → inline*`、
  `inline` グループに `text` と `mention` / `channelMention` / `emoji` だけ。
- `mention`（ユーザー）・`channelMention`（チャンネル）・`emoji`（絵文字）は `atom: true`（内部を
  持たない 1 単位のインラインノード）。`selectable: false` なので
  クリック・矢印でノード選択にならず、キャレットは前後どちらかに落ちる。DOM 上は
  `contenteditable="false"` の span になり、**Backspace 1 回でノードごと消える**（自前の
  Backspace 分岐は無い。ブラウザ既定の編集を ProseMirror が取り込む）。
- 各ノード型は `toDOM`（DOM 生成）と `parseDOM`（HTML からの取り込み、ペースト・ドロップ経路）を持つ。
  `mention` の `parseDOM` は `span[data-mention-user-id]` を受け、`userId` を `/^[a-f0-9-]{1,64}$/`
  で検証し、`name` から制御文字を除去して 128 文字に切り詰める（受信側 `mentionPattern` と同じ文字種）。

### 2. State / Transaction / dispatch

- `EditorState` は不変のスナップショット（doc + selection + plugin state）。
- 変更は `state.tr`（Transaction）に積み、`view.dispatch(tr)` で適用する。
- `index.tsx` は `dispatchTransaction` を自前実装しており、`view.state.apply` → `view.updateState` する。**状態の反映点はここ 1 箇所**。
  適用後に `getTriggerQuery` を読んでメニュー状態を更新する（再帰的に transaction を投げない）。
- 座標は「ノード境界＝1 位置」で数える。text ノードは 1 文字 1 位置、`mention` も 1 位置。

### 3. Plugin

- `urlUnderlinePlugin`（`pmUrlUnderline.ts`）は plugin state に `DecorationSet` を持ち、
  `tr.docChanged` のときだけ段落単位で `Decoration.inline(..., { class: "underline" })` を張り直す。
  デコレーションは表示専用で doc を書き換えないため、送信文字列に影響しない。
- IME 変換中でも transaction は飛ぶが、`prosemirror-view` は構成中のノードの DOM を保持するため
  デコレーション再計算で変換が壊れない。

### 4. contentDOM とキー入力

- `EditorView` はマウント先の div の中に `contenteditable` な contentDOM を作る。
  `attributes` で `id="messageInput"` と class を付けており、**id はこの contentDOM が持つ**。
- キー処理は `handleKeyDown` 1 個に集約している（編集系キーと Undo/Redo は keymap プラグイン、送信・確定・メニューは handleKeyDown）。先頭で
  `view.composing` を検査し、IME 変換中は一切横取りしない。これがスマホ Firefox での
  変換中断を避けるための要。

## データの流れ

```mermaid
flowchart LR
  A["入力: @user / #channel / :emoji"] --> B["dispatchTransaction<br/>→ syncSuggestionState"]
  B --> C{未確定トリガー?}
  C -- なし --> D["state = EMPTY_SUGGESTION_STATE"]
  C -- あり --> E["state = {isEnabled, kind, query, channelId,<br/>候補空, isSearching: kind===user}"]
  E --> F["user: searchUser 200ms debounce<br/>emoji: createEmojiSearch 200ms debounce<br/>channel: store 即時 + リスト再取得"]
  F --> G["api.user.list({username, joinedChannel})<br/>api.channel.list()"]
  G --> H["state.users / channels / emojis"]
  H --> I["MentionMenu 表示"]
  X["channelId 変更<br/>(createEffect)"] --> D
  I --> J{"Enter / クリック"}
  J --> K["trigger → mention / channelMention / emoji ノード + 空白"]
  K --> L["getMessageText<br/>mention → @&lt;user-id&gt; / channelMention → #&lt;channel-id&gt; / emoji → :&lt;code&gt;"]
```

状態は `ISuggestionState`（`isEnabled` / `kind` / `query` / `users` / `channels` / `emojis` /
`selectIndex` / `channelId` / `isSearching`）1 つだけ。`index.tsx` が signal を持ち、
`dispatchTransaction` が更新する。`channelId` は候補を調べた時点のチャンネル（切替検出用）で、
`createEffect` が切替時に即 `EMPTY_SUGGESTION_STATE` へ戻す。`isSearching` を立てるのは `user` だけで、
`channel`（ストア同期フィルタ＋一覧の再取得）と `emoji`（DB 検索）は立てない
（候補 0 件でも送信を妨げない）。

## ファイルごとの役割

### `pmSchema.ts`

- `pmSchema` — `doc` / `paragraph` / `text` / `mention` / `channelMention` / `emoji` のみ。`marks` 無し。
- `createEmptyDoc()` — 空段落 1 個の doc（初期状態・送信後クリア・`clear()` で使用）。
- `getMessageText(doc)` — トップレベルのブロックを `\n` で結合。`mention` は `@<user-id>`、
  `channelMention` は `#<channel-id>`、`emoji` は `:<code>`。素テキスト中の `@<` / `#<` は `@\u200B<` / `#\u200B<`
  （ゼロ幅スペース）にエスケープし、受信側で偽メンションとして描画されるのを防ぐ。
- `getTriggerQuery(state, disabledSuggests?)` — カーソル直前の未確定トリガーを
  `{ kind, query, from, to }`（doc 座標）で返す。`kind` は `"user"` / `"channel"` / `"emoji"`。
  `disabledSuggests`（`TTriggerKind[]`）に含まれる種別はパターン照合ごとスキップする。
  トリガー文字自体は素テキストとして入力・送信される
  （`disabledSuggests={["user"]}` なら `@foo` はメニューを出さずそのまま本文になる）。
  - 選択が collapsed な text cursor のときだけ。
  - 段落内のカーソル前テキストを `textBetween` で取り、チップ（atom）は 1 文字分の空白として扱う。
    これによりトリガー文字の後ろにチップが挟まる場合は検出されない。
  - パターンは `@(\S*)$` / `#(\S*)$` / `:([A-Za-z0-9_+-]*)$`。複数該当した場合はカーソルに
    最も近い（末尾にマッチした）1 件だけを返す。
  - 確定済み `@<` / `#<` は除外。トリガー直前が ASCII 英数字/`_` のケース（`foo@bar`・`12:30`・
    `https://` のコロン）も除外。CJK は対象外なので `こんにちは@田中` / `こんにちは#一般` /
    `こんにちは:code:` は検出される。
- `URL_PATTERN_SOURCE` / `findUrlRanges(text)` — `MessageTextRender.tsx` の `urlPattern` と同一ソース。
  `g` フラグは共有せず、必要なたび `RegExp` を作る（`lastIndex` 残留を避ける）。

### `pmEmojiNodeView.ts`

`emoji` atom の NodeView。`useStoreCustomEmoji.getEmoji(code)` で emojiDB から非同期解決し、
カスタムは画像、標準は Unicode を本文表示（`MessageEmoji.tsx`）と同じ寸法・位置で描く。
未知コード・解決失敗は `:<code>` の素テキストのまま。非同期に書き換える子要素を
`ignoreMutation: () => true` で PM に doc 変更として読ませない。

### `pmUrlUnderline.ts`

URL 範囲に `underline` クラス（Tailwind の `underline`）を付ける Plugin。
段落全文（`mention` は 1 文字の代替文字）から範囲を求め、`pos + 1 + offset` で doc 座標に変換する。
受信側と同じ URL パターンなので、エディタの下線範囲と送信後のリンク範囲が一致する。

### `MentionMenu.tsx`

表示専用コンポーネント。`items` / `selectIndex` / `onSelect` / `kind` を受け取るだけ。
`kind` は上限案内文（先頭 30 件まで表示している旨）を出すかの判定にだけ使う。
`onMouseDown` で `preventDefault` し、クリック時にエディタからフォーカスが外れないようにしている。

### `suggestions/`

トリガー種別（ドメイン）ごとの「検索・メニュー項目・確定挿入」。`index.tsx` は signal とその
反映口 `ISearchContext` だけを持ち、検索・状態判定・挿入はここへ置く。

- `common.ts` — `ISuggestionState` / `EMPTY_SUGGESTION_STATE` / `candidateCount(state)`、
  チップ（`mention` / `channelMention` / `emoji`）+ NBSP へ置換する `insertChip(view, node)`、そして
  検索結果の反映口 `ISearchContext`（`channelId()` と `apply(kind, query, patch)`）。
  古い応答・チャンネル切替後の結果を捨てる判定は `index.tsx` の `searchContext.apply` 1 か所。
- `user.ts` — `createUserSearch(ctx)` がインスタンスごとのタイマーを持つ検索器
  `{ search(query, channelId), dispose() }` を返す（200ms debounce・3 秒 watchdog・
  古いチャンネル向けの破棄）。`userMenuItem` / `insertUserMention`。
- `channel.ts` — `createChannelSearch(ctx)` がインスタンスごとのタイマーを持つ検索器
  `{ search(query, channelId), dispose() }` を返す（`storeChannelInfo` を名前部分一致で即時表示し、
  200ms debounce 後に `api.channel.list()` で再取得、成功時は一覧APIを正とする＝
  削除・改名が反映され、古い応答は `ctx.apply` の一致判定で捨てられる）。
  一覧APIは `ChannelViewableRole` 等を持たない軽量 DTO なので **共有ストアへは入れず**、
  候補の `id` / `name` だけを使う（`ChannelButtons` は `ChannelViewableRole` を
  無条件に読むため、部分データをストアへ入れると落ちる）。`channelMenuItem` / `insertChannelMention`.
- `emoji.ts` — `createEmojiSearch(ctx)` がインスタンスごとのタイマーを持つ検索器
  `{ search(query, channelId), dispose() }` を返す（通常クエリは 200ms debounce 後に
  `emoji-picker-element` の DB で標準＋カスタムを検索し、空クエリや `_` のみのクエリは
  `storeCustomEmoji` を同期フィルタして即座に返す。いずれも `EMOJI_CODE_PATTERN` 適合コードのみ対象とし、
  小文字化したコードでカスタム優先の先勝ち重複排除を行い、解決済みの `url` / `unicode` を持つ先頭 30 件
  （`MAX_EMOJI_ICONS`）を `state.emojis` に入れる）/
  `emojiMenuItem`（`url` があれば左アイコン、なければ `unicode` バッジへ射影）/ `insertEmoji`（`emoji` atom + 空白）。

トリガー種別を増やすときは、このディレクトリに `<domain>.ts`（`search<Kind>s(query, ctx)` と
`*MenuItem` / `insert*`）を追加し、`common.ts` の `ISuggestionState` に候補配列を、
`pmSchema.ts` の `TRIGGER_PATTERNS` に検出パターンを 1 行足す。`index.tsx` 側は
`syncSuggestionState` の分岐に 1 行呼び出しを足すだけで済む。

### `index.tsx`

- `EditorView` の生成・破棄。plugin は `history()`、Undo/Redo 用の `keymap({ "Mod-z": undo, "Shift-Mod-z": redo, "Mod-y": redo })`、`keymap(baseKeymap)`（段落結合・Ctrl+A 等の標準キー）、`urlUnderlinePlugin()`。
  `nodeViews` に `emojiNodeView`（`pmEmojiNodeView.ts`）を登録し、`emoji` atom を絵文字として描く。
  `handleKeyDown`（コンポーネント直下の prop）は plugin より先に評価されるため、composition ガードが常に最優先。
- `suggestionState` signal と `menuItems`（`createMemo`）。`menuItems` は `kind` で
  `suggestions/*` の `*MenuItem` に委譲する。
- `searchContext` — ドメイン検索が結果を反映する唯一の口。種別・クエリ・`channelId` が現在の
  state と一致するときだけ patch を適用する（古い応答・切替後の結果はここで捨てる）。
- `userSearch` / `channelSearch` / `emojiSearch`（`create*Search(searchContext)`）— debounce
  （`user` は watchdog も）のタイマーは各インスタンスが持ち、`onCleanup` で `dispose()` する。
- 検索の実行は `syncSuggestionState` から各ドメイン（`userSearch.search` /
  `channelSearch.search` / `emojiSearch.search`）へ 1 行ずつ委譲するだけ。
- `handleKeyDown` の分岐（上から順）:
  1. `view.composing` なら `false`（IME 変換中のキーは一切触らない）。
  2. `Enter` — メニュー有効かつ候補ありなら `kind` ごとに確定（`user` / `channel` はチップ + 空白、
     `emoji` は `emoji` atom + 空白の挿入）。候補 0 件でも `isSearching`（`user` 検索中）の間は `Enter` を消費して
     誤送信を防ぐ（`isSearching` が false なら通常送信へ流す）。未消費の `Enter` は送信: Shift+Enter は `splitBlock` で改行（選択範囲削除・scrollIntoView 付き）、`sendWithCtrlKey()` が
     true なら Ctrl 必須、本文が空白のみで `canSendEmpty()` が false なら何もしない。送信後は
     無条件に本文をクリアする（`ChannelTextInput` の `sendMsg` と同じ）。
  3. `ArrowUp` / `ArrowDown` — メニュー有効かつ `kind` の候補（`users` / `channels` / `emojis`）が
     1 件以上のときだけ選択移動。それ以外は `false` を
     返し、親（`ChannelContents`）の ArrowUp 編集ショートカットへ流す。
  4. `Escape` — メニューを閉じる。
  5. Undo/Redo は `handleKeyDown` ではなく keymap プラグインの `Mod-z` / `Shift-Mod-z` / `Mod-y` が担う。
     `Ctrl+B/I/U` はスキーマに marks が無いため何も起きない。
- `handleDOMEvents.paste` — 既定動作は使わず `preventDefault` して plain text だけを挿入する
  （PM 既定は `text/html` を優先し、`<br>` を段落内の改行文字・`<li>` を区切りの無い連結にするため、
  表示と送信文字列が食い違う）。クリップボードにファイルがあれば `onPasteFiles` へ渡す。
  複数行は段落 Slice に分割して `replaceSelection` する（CRLF も改行として扱う）。
  自前コピーの判定は `data-pm-slice` と `data-mention-user-id` / `data-channel-id` の両立条件。
  ドロップも paste 同様に plain text の段落 Slice へ変換する（ファイルは既定処理）。ただし
  同一エディタ内のドラッグ移動（`view.dragging` が非 null）と `data-pm-slice` を含む HTML は
  PM の既定処理（move / `parseDOM`）に任せる。
- `ref(handle)` — `getText()` は `getMessageText(view.state.doc)`、`clear()` は doc を空段落へ置換、
  `focus()` は `view.focus()`。
- `onCleanup` で debounce/watchdog タイマーを止め、`view.destroy()` する。

## 使い方

```tsx
import GiracleTextinput from "~/components/unique/GiracleTextinput/index.tsx";

<GiracleTextinput channelId={channelId()} onEnter={(text) => api.message.send({ channelId: channelId(), message: text, fileIds: [] })} />
```

- `channelId` を渡すと `api.user.list` の `joinedChannel` に載り、そのチャンネル参加者に絞られる。省略時は全ユーザー検索。
- `onEnter` に渡るのは `getMessageText(doc)` の戻り値（`@名前` → `@<user-id>` 変換済みの送信文字列）。コールバック後、コンポーネントが本文をクリアする（エディタは外に出さない）。
- `onPasteFiles(files)`: クリップボードにファイルがある場合に呼ばれる（テキスト挿入は通常どおり継続）。
- `disabledSuggests`: 候補メニューを出さない種別（`"user"` / `"channel"` / `"emoji"`）。省略時は全部有効。
  あくまでサジェストの停止で、`mention` / `channelMention` ノードのスキーマ登録を外すものではない
  （自前チップのコピペは `parseDOM` で復元され得る。下記「落とし穴」参照）。
- `sendWithCtrlKey()`: true を返す間は Ctrl+Enter でのみ送信する。
- `canSendEmpty()`: true を返す間は本文が空でも Enter を `onEnter("")` へ流す（添付のみ送信用）。
- `ref(handle)`: `{ getText(), clear(), focus() }` を受け取る。送信ボタン等から本文取得・クリア・フォーカスに使う。

## 落とし穴

- 受信側の `mentionPattern`（`/@<([a-f0-9-]+)>/g`）は `[a-f0-9-]` のみ受け付ける。`u1` のような ID を挿入しても、送信後の本文はメンションとして描画されず素テキストになる。
- 段落結合は `\n`（単一）。送信経路が素の textarea（`ChannelTextInput.tsx`）と同じ形式で、受信側は `whitespace-pre-wrap` 描画のため。
- contentDOM の class から `whitespace-pre-wrap` を外してはいけない。ペースト・ドロップの改行は段落 Slice として別段落に分割されるが、IME 変換や AI 入力など text ノード内に `\n` を含む経路が残るため、`pre-wrap` がないと表示上1行に折り畳まれる（送信文字列には `\n` が残るので表示と送信が食い違う）。旧 Lexical は `insertRawText` が `\n` を LineBreak(`<br>`)ノードに変換していたため不要だった。
- ZWSP エスケープは本文・保存・通知文にそのまま残る。不可視で表示に影響はない。もしサーバ側が本文の `@<id>` を通知トリガーにしているなら、エスケープ済みテキストはトリガーにならない（偽装防止として意図通り）。
- メンションは atom なので内部にキャレットが入らない。Backspace はブラウザ既定の contentEditable 編集でノードごと消え、その DOM 変更を ProseMirror が取り込む。
 - メンション確定時に直後へ入れる空白は **NBSP**。通常の空白だと段落末で Chrome が折り畳み、次の 1 文字入力でその空白が置換される（メンションと本文がくっつく）。NBSP は送信データでも保持し、入力欄とメッセージ表示の折り返しを一致させる（NBSP は改行不可のため。直後 URL の `\b` 境界は保たれる）。
 - Chrome はメンション隣の空白も NBSP に置換する。doc 内の NBSP を transaction で書き換える補正は入れない（書き換え後の次の入力がその 1 文字を置換してしまい逆効果だった）。
- メンション検索の API が応答しない(ハング)場合、Enter は最大 3 秒握りつぶされる。watchdog（`searchUser` 内）が `isSearching` を戻せば通常動作に復帰する。
- コピー時のテキスト化は `clipboardTextSerializer` を明示している。PM 既定の `Fragment.textBetween` は atom を空文字にするため、指定しないとコピーしたチップがテキストから消える（HTML 側には残る）。
- ペーストは基本的に plain text 固定（`<br>`・`<li>` の取りこぼし回避）。ただし HTML に `data-pm-slice` と `data-mention-user-id` / `data-channel-id` を含む場合（＝自前のコピー）だけは PM にパースさせ、`parseDOM` でチップへ戻す。
- `disabledSuggests` はトリガー検出だけを止める。`insertChip` / `insertEmoji`（`suggestions/*`）は `view.state` からトリガーを**引き直す**際に `disabledSuggests` を渡しておらず、自前チップのコピペは `parseDOM` で mention / channelMention ノードに復元される。欄ごとにチップを構造的に禁止したい場合は、スキーマからノードを外した別 `Schema`（`createEmptyDoc` / `insert*` / `getMessageText` もそのスキーマから引く）か、paste 時の strip が必要。
- 巨大ペースト対策の上限が 3 つある。URL 下線は段落 `content.size` が 20,000 超の段落に付かず、装飾総数が 1,000 を超えるとそのメッセージ全体で付かない（`pmUrlUnderline.ts`。装飾のみで機能に影響しない。総数上限は実測で 10,000 装飾 ≒ 100ms/キーになるため）。トリガー検出はカーソル直前 128 文字だけを見る（`getTriggerQuery`。それ以上のクエリは候補名に一致しないため、窓先頭で切れた場合は未検出扱い）。
- contentDOM は `id="messageInput"` を保つこと。`ChannelContents`（↑ キーで編集モード、入力有無は `textContent` で判定）と `EditMessage`（編集の保存・キャンセル後のフォーカス復帰）が `document.getElementById("messageInput")` で参照している。`<textarea>` 前提の `.value` 判定は div では常に `undefined` になりガードが効かない。
- 送信・確定・メニューのキー処理は handleKeyDown に集約し 1 個にまとめること。`handleKeyDown` は plugin より先に評価され、先頭の composition ガードが IME 変換中の誤送信・誤挿入を防いでいる。`keymap(baseKeymap)` と Undo/Redo の keymap は編集系キー専用。
- スキーマに `marks` を足すと、ペースト経路や Ctrl+B で書式が流入する。装飾を増やす場合も `Decoration`（表示のみ）で行うこと。
