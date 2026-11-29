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

/** /api/channel/list 由来の候補(id/name のみ。共有ストアへは入れない) */
let listChannels: TChannelCandidate[] = [];
let listRequest: Promise<void> | undefined;

/**
 * チャンネル一覧を取得する
 * (成功後は再送しない。失敗時は次回の検索で再試行する)
 */
const ensureChannelList = (): Promise<void> => {
  if (!listRequest) {
    listRequest = api.channel
      .list()
      .then((r) => {
        // 一覧APIは ChannelViewableRole を持たない軽量 DTO を返す。
        // 共有ストアへ入れると ChannelButtons が ChannelViewableRole を読んで落ちるため、
        // 候補の id/name だけを保持する
        listChannels = r.data.map((c) => ({ id: c.id, name: c.name }));
      })
      .catch((e) => {
        // 失敗時は次回の検索で再試行できるよう破棄する
        listRequest = undefined;
        throw e;
      });
  }
  return listRequest;
};

/** チャンネル候補を state へ反映する(ストア同期フィルタ・候補0件でも送信は妨げない) */
export const searchChannels = (query: string, ctx: ISearchContext): void => {
  const lower = query.toLowerCase();
  const apply = () => {
    const seen = new Set<string>();
    const channels: TChannelCandidate[] = [];
    // 共有ストア(完全な情報)を優先し、一覧APIの結果で補完する
    for (const c of [...Object.values(storeChannelInfo), ...listChannels]) {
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
  apply();
  // 成功後は再送なし・失敗時は次回再試行。応答後にもう一度絞り直す
  ensureChannelList()
    .catch((e) => console.error("MENTION_CHANNEL_LIST :: e->", e))
    .finally(apply);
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
