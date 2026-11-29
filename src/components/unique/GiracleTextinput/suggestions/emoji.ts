import type { EditorView } from "prosemirror-view";
import { createSignal } from "solid-js";
import {
  emojiDB,
  storeCustomEmoji,
  useStoreCustomEmoji,
} from "~/stores/CustomEmoji.store.ts";
import type { IMentionMenuItem } from "../MentionMenu.tsx";
import { pmSchema } from "../pmSchema.ts";
import { type ISearchContext, insertChip } from "./common.ts";

/** メニュー左に出す絵文字の表示データ(コード→画像URL or Unicode) */
type TEmojiIcon = { url: string } | { unicode: string };

/** 解決して保持する絵文字数の上限(メニューの可視範囲の先頭から埋める) */
const MAX_EMOJI_ICONS = 20;

// 解決済みの絵文字表示。signal なのは MentionMenu の再描画トリガを兼ねるため
const [emojiIcons, setEmojiIcons] = createSignal<Record<string, TEmojiIcon>>(
  {},
);

/**
 * 候補の先頭 MAX_EMOJI_ICONS 件の絵文字を解決する(解決済みは再取得しない)
 * 候補はメニュー表示順なので、可視範囲の上位からアイコンが埋まる
 */
const resolveEmojiIcons = (codes: string[]): void => {
  const resolved = emojiIcons();
  for (const code of codes.slice(0, MAX_EMOJI_ICONS)) {
    if (code in resolved) continue;

    useStoreCustomEmoji
      .getEmoji(code)
      .then((emoji) => {
        if (!emoji) return;

        const icon: TEmojiIcon =
          "url" in emoji ? { url: emoji.url } : { unicode: emoji.unicode };
        setEmojiIcons((prev) => {
          if (code in prev) return prev;

          const next = { ...prev, [code]: icon };
          // 古い解決結果から捨てて保持件数を上限内に保つ。
          // 負の end は slice が末尾基準になるため、超過時だけ削除する
          const keys = Object.keys(next);
          if (keys.length > MAX_EMOJI_ICONS) {
            for (const key of keys.slice(0, keys.length - MAX_EMOJI_ICONS)) {
              delete next[key];
            }
          }
          return next;
        });
      })
      .catch(() => {
        // 解決失敗は `:` バッジのまま(次の検索で再試行される)
      });
  }
};

/**
 * カスタム絵文字と標準絵文字を emoji-picker-element の DB で検索し state へ反映する。
 * 標準絵文字は code を持たないため shortcode を code として使う
 * (受信側も `:<shortcode>` を emojiDB で解決する)。
 */
export const searchEmojiCodes = (query: string, ctx: ISearchContext): void => {
  // 空クエリは getEmojiBySearchQuery が throw するため、カスタム絵文字全件を出す
  if (query === "") {
    const emojiCodes = storeCustomEmoji.map((e) => e.code);
    resolveEmojiIcons(emojiCodes);
    ctx.apply("emoji", query, {
      emojiCodes,
      selectIndex: 0,
      isSearching: false,
    });
    return;
  }

  emojiDB
    .getEmojiBySearchQuery(query)
    .then((emojis) => {
      // カスタムは name、標準は shortcodes がコード。標準の幾つかは code 無しで落とす
      const emojiCodes = emojis
        .slice(0, MAX_EMOJI_ICONS)
        .map((e) => e.shortcodes?.[0] ?? ("name" in e ? e.name : undefined))
        .filter((code): code is string => code !== undefined);
      resolveEmojiIcons(emojiCodes);
      ctx.apply("emoji", query, {
        emojiCodes,
        selectIndex: 0,
        isSearching: false,
      });
    })
    .catch((e) => {
      console.error("EMOJI_SEARCH :: e->", e);
      // isSearching を戻さないと Enter が握りつぶされ続ける
      ctx.apply("emoji", query, {
        emojiCodes: [],
        selectIndex: 0,
        isSearching: false,
      });
    });
};

export const emojiMenuItem = (code: string): IMentionMenuItem => {
  const icon = emojiIcons()[code];
  // バッジ側で `:` を出すため、ラベルは素のコード名にする(二重コロン回避)
  if (icon && "url" in icon) return { id: code, name: code, iconUrl: icon.url };
  return { id: code, name: code, fallbackGlyph: icon?.unicode ?? ":" };
};

/**
 * カーソル直前の `:query` を絵文字 atom + NBSP へ置換する
 * (描画は pmEmojiNodeView、送信時は getMessageText が `:<code>` に戻す)
 */
export const insertEmoji = (view: EditorView, code: string): void => {
  insertChip(view, pmSchema.nodes.emoji.create({ code }));
};
