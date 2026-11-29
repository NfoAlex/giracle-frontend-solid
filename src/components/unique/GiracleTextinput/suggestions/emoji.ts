import type { Emoji } from "emoji-picker-element/shared.js";
import type { EditorView } from "prosemirror-view";
import { emojiDB, storeCustomEmoji } from "~/stores/CustomEmoji.store.ts";
import type { IMentionMenuItem } from "../MentionMenu.tsx";
import { EMOJI_CODE_PATTERN, pmSchema } from "../pmSchema.ts";
import {
  type ISearchContext,
  insertChip,
  type TEmojiCandidate,
} from "./common.ts";

/** 候補として表示する絵文字数の上限 */
export const MAX_EMOJI_ICONS = 30;

const EMOJI_SEARCH_DEBOUNCE_MS = 200;

/**
 * emojiDB.getEmojiBySearchQuery がトークン空配列で TypeError を投げるクエリ
 * (空文字や `_` のみ)かどうかを判定する
 */
export const isSyncOnlyEmojiQuery = (query: string): boolean =>
  !/[A-Za-z0-9+-]/.test(query);

/**
 * カスタム絵文字一覧から有効コードのみを小文字重複排除・部分一致で絞り込む
 */
export const filterCustomEmojis = (
  source: readonly { code: string }[],
  query: string,
): TEmojiCandidate[] => {
  const emojis: TEmojiCandidate[] = [];
  const seen = new Set<string>();
  for (const e of source) {
    if (!EMOJI_CODE_PATTERN.test(e.code)) continue;
    const key = e.code.toLowerCase();
    if (query !== "" && !key.includes(query.toLowerCase())) continue;
    if (seen.has(key)) continue;
    seen.add(key);

    emojis.push({ code: e.code, url: `/api/server/custom-emoji/${e.code}` });
    if (emojis.length === MAX_EMOJI_ICONS) break;
  }
  return emojis;
};

/**
 * emojiDB の検索結果から有効コードを取り、小文字重複排除して先頭 MAX_EMOJI_ICONS 件へ絞る
 * (カスタムは標準ショートコードを上書きできるため同名コードが2件返る。先勝ちで除く)
 */
export const pickEmojiCandidates = (
  results: readonly Emoji[],
): TEmojiCandidate[] => {
  const emojis: TEmojiCandidate[] = [];
  const seen = new Set<string>();
  for (const e of results) {
    const code = e.shortcodes?.find((s) => EMOJI_CODE_PATTERN.test(s));
    if (!code) continue;
    const key = code.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    emojis.push(
      "url" in e ? { code, url: e.url } : { code, unicode: e.unicode },
    );
    if (emojis.length === MAX_EMOJI_ICONS) break;
  }
  return emojis;
};

/**
 * 絵文字候補の検索器を作る
 * debounce のタイマーをインスタンスごとに閉じ込めるためファクトリにする
 */
export const createEmojiSearch = (ctx: ISearchContext) => {
  let searchTimer: ReturnType<typeof setTimeout> | undefined;

  /**
   * カスタム絵文字と標準絵文字を検索し state へ反映する。
   * 標準絵文字は code を持たないため shortcode を code として使う
   * (受信側も `:<shortcode>` を emojiDB で解決する)。
   */
  const search = (query: string, channelId: string | undefined): void => {
    clearTimeout(searchTimer);

    // 空クエリや `_` のみは getEmojiBySearchQuery が throw するため同期でカスタム絵文字を出す
    if (isSyncOnlyEmojiQuery(query)) {
      ctx.apply("emoji", query, {
        emojis: filterCustomEmojis(storeCustomEmoji, query),
        selectIndex: 0,
        isSearching: false,
      });
      return;
    }

    searchTimer = setTimeout(() => {
      // 切替後の channelId と異なる = 古いチャンネル向けの検索なので破棄
      if (ctx.channelId() !== channelId) return;

      emojiDB
        .getEmojiBySearchQuery(query)
        .then((results) => {
          ctx.apply("emoji", query, {
            emojis: pickEmojiCandidates(results),
            selectIndex: 0,
            isSearching: false,
          });
        })
        .catch((e) => {
          console.error("EMOJI_SEARCH :: e->", e);
          // isSearching を戻さないと Enter が握りつぶされ続ける
          ctx.apply("emoji", query, {
            emojis: [],
            selectIndex: 0,
            isSearching: false,
          });
        });
    }, EMOJI_SEARCH_DEBOUNCE_MS);
  };

  const dispose = (): void => {
    clearTimeout(searchTimer);
  };

  return { search, dispose };
};

export const emojiMenuItem = (emoji: TEmojiCandidate): IMentionMenuItem => {
  // バッジ側で `:` を出すため、ラベルは素のコード名にする(二重コロン回避)
  if ("url" in emoji) {
    return { id: emoji.code, name: emoji.code, iconUrl: emoji.url };
  }
  return { id: emoji.code, name: emoji.code, fallbackGlyph: emoji.unicode };
};

/**
 * カーソル直前の `:query` を絵文字 atom + NBSP へ置換する
 * (描画は pmEmojiNodeView、送信時は getMessageText が `:<code>` に戻す)
 */
export const insertEmoji = (view: EditorView, code: string): void => {
  insertChip(view, pmSchema.nodes.emoji.create({ code }));
};
