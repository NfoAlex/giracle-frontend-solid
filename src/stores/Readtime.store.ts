import { createStore } from "solid-js/store";

//既読時間
export const [storeMessageReadTime, setStoreMessageReadTime] = createStore<{
  [channelId: string]: {
    readTime: string;
    readTimeBefore: string;
  };
}>({});

/**
 * readTime を前進方向のみ反映する（巻き戻りは無視）
 * @param option copyToReadTimeBefore: 既読線を消す(両方新値) /
 *   preserveReadTimeBefore: 既存の既読線位置を動かさない(WSエコー用)
 * @returns 前進したかどうか（既存値 >= 新値なら false）
 */
export function applyReadTimeForward(
  channelId: string,
  readTime: string,
  option?: {
    copyToReadTimeBefore?: boolean;
    preserveReadTimeBefore?: boolean;
  },
): boolean {
  const existing = storeMessageReadTime[channelId];

  if (existing === undefined) {
    //既読時間が無いチャンネルは新規追加
    setStoreMessageReadTime(channelId, {
      readTime,
      readTimeBefore: option?.preserveReadTimeBefore ? "" : readTime,
    });
    return true;
  }

  if (new Date(existing.readTime).valueOf() >= new Date(readTime).valueOf())
    return false;

  if (!option?.preserveReadTimeBefore) {
    //既読線の位置は前回の既読時間
    const nextReadTimeBefore = option?.copyToReadTimeBefore
      ? readTime
      : existing.readTime;
    setStoreMessageReadTime(channelId, {
      readTime,
      readTimeBefore: nextReadTimeBefore,
    });
  } else {
    setStoreMessageReadTime(channelId, "readTime", readTime);
  }
  return true;
}
