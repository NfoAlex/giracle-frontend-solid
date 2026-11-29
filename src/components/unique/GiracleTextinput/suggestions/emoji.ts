import type { EditorView } from "prosemirror-view";
import { storeCustomEmoji } from "~/stores/CustomEmoji.store.ts";
import type { IMentionMenuItem } from "../MentionMenu.tsx";
import { pmSchema } from "../pmSchema.ts";
import { type ISearchContext, insertChip } from "./common.ts";

/** カスタム絵文字候補を state へ反映する(コード部分一致・大小無視・同期のみ) */
export const searchEmojiCodes = (query: string, ctx: ISearchContext): void => {
  const lower = query.toLowerCase();
  ctx.apply("emoji", query, {
    emojiCodes: storeCustomEmoji
      .filter((e) => e.code.toLowerCase().includes(lower))
      .map((e) => e.code),
    selectIndex: 0,
    isSearching: false,
  });
};

export const emojiMenuItem = (code: string): IMentionMenuItem => ({
  id: code,
  // バッジ側で `:` を出すため、ラベルは素のコード名にする(二重コロン回避)
  name: code,
  fallbackGlyph: ":",
});

/**
 * カーソル直前の `:query` を絵文字 atom + NBSP へ置換する
 * (描画は pmEmojiNodeView、送信時は getMessageText が `:<code>` に戻す)
 */
export const insertEmoji = (view: EditorView, code: string): void => {
  insertChip(view, pmSchema.nodes.emoji.create({ code }));
};
