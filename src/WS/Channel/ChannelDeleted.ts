import { produce } from "solid-js/store";
import {
  setStoreHasNewMessage,
  storeHasNewMessage,
} from "~/stores/HasNewMessage.store.ts";
import { setStoreHistory, storeHistory } from "~/stores/History.store.ts";
import {
  setStoreMyUserinfo,
  storeMyUserinfo,
} from "~/stores/MyUserinfo.store.ts";
import { ExternalNavigater } from "~/utils/ExternalNavigater.ts";
import GetCurrentChannelId from "~/utils/GetCurrentChannelId.ts";

export default function WSChannelDeleted(dat: { channelId: string }) {
  //履歴初期化(削除済みチャンネルでも安全に参照できる空状態にする)
  if (storeHistory[dat.channelId] !== undefined) {
    setStoreHistory(dat.channelId, {
      history: [],
      atTop: false,
      atEnd: false,
    });
  }

  //新着削除
  if (storeHasNewMessage[dat.channelId] !== undefined) {
    setStoreHasNewMessage(
      produce((prev) => {
        delete prev[dat.channelId];
      }),
    );
  }

  //閲覧中のチャンネルならチャンネル画面から戻す
  if (GetCurrentChannelId() === dat.channelId) {
    ExternalNavigater.navi({ to: "/app" });
  }

  //未参加なら更新不要
  if (!storeMyUserinfo.ChannelJoin.some((cj) => cj.channelId === dat.channelId))
    return;

  setStoreMyUserinfo("ChannelJoin", (prev) =>
    prev.filter((cj) => cj.channelId !== dat.channelId),
  );
}
