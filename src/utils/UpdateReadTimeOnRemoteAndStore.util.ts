import { api } from "~/api/index.ts";
import { setStoreHasNewMessage } from "~/stores/HasNewMessage.store.ts";
import {
  applyReadTimeForward,
  storeMessageReadTime,
} from "~/stores/Readtime.store.ts";

//連投時のPOSTをまとめる(タイマー発火時に最新の既読時間を送る)
const READTIME_POST_DEBOUNCE_MS = 1000;
const pendingReadTimePosts: { [channelId: string]: true } = {};

function scheduleReadTimePost(channelId: string) {
  //保留中ならタイマーは触らない(発火時に最新の既読時間を読む)
  if (pendingReadTimePosts[channelId]) return;

  pendingReadTimePosts[channelId] = true;
  setTimeout(() => {
    delete pendingReadTimePosts[channelId];

    const readTime = storeMessageReadTime[channelId]?.readTime;
    if (readTime === undefined) return;

    api.message.updateReadTime({ channelId, readTime }).catch((err) => {
      console.error("UpdateReadTimeOnRemoteAndStore :: err->", err);
    });
  }, READTIME_POST_DEBOUNCE_MS);
}

/**
 * 既読時間をローカルStoreとサーバーで更新させる
 * @param dat 更新に参照するメッセージデータ
 */
export default function UpdateReadTimeOnRemoteAndStore(
  channelId: string,
  messageCreatedAt: string,
  option?: { copyToReadTimeBefore: boolean },
) {
  //ローカルがすでに新しいなら何もしない
  if (!applyReadTimeForward(channelId, messageCreatedAt, option)) return;

  //既読が前進した時点で未読フラグを落とす(同値WSエコーは巻き戻りガードで無視される)
  setStoreHasNewMessage(channelId, false);

  scheduleReadTimePost(channelId);
}
