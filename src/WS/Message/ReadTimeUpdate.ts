import { produce } from "solid-js/store";
import { setStoreHasNewMessage } from "~/stores/HasNewMessage.store.ts";
import { storeMyUserinfo } from "~/stores/MyUserinfo.store.ts";
import { applyReadTimeForward } from "~/stores/Readtime.store.ts";

/**
 * 既読時間と新着を更新する
 * @param dat
 * @constructor
 */
export default function WSReadTimeUpdate(dat: {
  userId: string;
  channelId: string;
  readTime: string;
}) {
  //console.log("WSReadTimeUpdate :: triggered dat->", dat);

  //他人の既読なら自未読を消さないため何もしない
  if (dat.userId !== storeMyUserinfo.id) return;

  //既読時間は前進のみ反映(巻き戻りエコーは無視。既読線の位置は動かさない)
  const advanced = applyReadTimeForward(dat.channelId, dat.readTime, {
    preserveReadTimeBefore: true,
  });
  if (!advanced) return;

  //新着Storeを更新
  setStoreHasNewMessage(
    produce((prev) => {
      prev[dat.channelId] = false;
      return prev;
    }),
  );
}
