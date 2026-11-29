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

/** チャンネル候補を大文字小文字無視の名前部分一致で絞り込み、必要最小限の形式へ射影する */
const filterChannels = (
  source: readonly TChannelCandidate[],
  query: string,
): TChannelCandidate[] => {
  const lower = query.toLowerCase();
  return source
    .filter((c) => c.name.toLowerCase().includes(lower))
    .map((c) => ({ id: c.id, name: c.name }));
};

/**
 * チャンネル候補の検索器を作る
 * debounce のタイマーをインスタンスごとに閉じ込めるためファクトリにする
 */
export const createChannelSearch = (ctx: ISearchContext) => {
  let searchTimer: ReturnType<typeof setTimeout> | undefined;

  /** 候補を state へ反映する(候補0件でも送信は妨げない) */
  const search = (query: string, channelId: string | undefined) => {
    const apply = (source: readonly TChannelCandidate[]) => {
      ctx.apply("channel", query, {
        channels: filterChannels(source, query),
        selectIndex: 0,
        isSearching: false,
      });
    };

    // 取得前だけ共有ストアで即時表示する
    apply(Object.values(storeChannelInfo));
    clearTimeout(searchTimer);
    // 入力毎のAPI発火を避けるため200msでdebounceする
    searchTimer = setTimeout(() => {
      // 切替後の channelId と異なる = 古いチャンネル向けの検索なので破棄
      if (ctx.channelId() !== channelId) return;

      api.channel
        .list()
        // API 成功時は一覧を正とする(ストアを混ぜない＝削除・改名が反映される)
        .then((r) => apply(r.data))
        .catch((e) => console.error("MENTION_CHANNEL_LIST :: e->", e));
    }, 200);
  };

  const dispose = () => {
    clearTimeout(searchTimer);
  };

  return { search, dispose };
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
