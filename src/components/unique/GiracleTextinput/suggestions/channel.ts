import type { EditorView } from "prosemirror-view";
import { api } from "~/api/index.ts";
import { storeChannelInfo } from "~/stores/ChannelInfo.store.ts";
import type { IMentionMenuItem } from "../MentionMenu.tsx";
import { pmSchema } from "../pmSchema.ts";
import {
  type ISearchContext,
  insertChip,
  type TChannelCandidate,
} from "./common.ts";

/** チャンネル候補を state へ反映する(ストア同期フィルタ・候補0件でも送信は妨げない) */
export const searchChannels = (query: string, ctx: ISearchContext): void => {
  const lower = query.toLowerCase();
  const apply = (extra: TChannelCandidate[]) => {
    const seen = new Set<string>();
    const channels: TChannelCandidate[] = [];
    // 共有ストア(完全な情報)を優先し、一覧APIの結果で補完する
    for (const c of [...Object.values(storeChannelInfo), ...extra]) {
      if (seen.has(c.id) || !c.name.toLowerCase().includes(lower)) continue;
      seen.add(c.id);
      channels.push({ id: c.id, name: c.name });
    }
    ctx.apply("channel", query, {
      channels,
      selectIndex: 0,
      isSearching: false,
    });
  };
  apply([]);
  // 毎回取得し直す(チャンネルの新設・改名・削除をキャッシュ無しで反映する)。
  // 古い応答は ctx.apply の kind/query/channelId 一致判定が捨てる
  api.channel
    .list()
    .then((r) => apply(r.data.map((c) => ({ id: c.id, name: c.name }))))
    .catch((e) => console.error("MENTION_CHANNEL_LIST :: e->", e));
};

export const channelMenuItem = (
  channel: TChannelCandidate,
): IMentionMenuItem => ({
  id: channel.id,
  name: channel.name,
  fallbackGlyph: "#",
});

export const insertChannelMention = (
  view: EditorView,
  channel: TChannelCandidate,
): void => {
  insertChip(
    view,
    pmSchema.nodes.channelMention.create({
      channelId: channel.id,
      name: channel.name,
    }),
  );
};
