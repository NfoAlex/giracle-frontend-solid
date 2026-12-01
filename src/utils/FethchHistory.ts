import { produce } from "solid-js/store";
import { api } from "~/api/index.ts";
import {
  setStoreImageDimensions,
  useStoreHistory,
} from "~/stores/History.store.ts";

//履歴取得キュー:取得中のリクエストをchannel/direction/anchor/lengthが完全一致する場合のみ合流させる
const fetchQueue = new Map<string, Promise<boolean>>();
//channel/directionごとの最新request key(古い応答を適用しないための番人)
const latestFetchKeys = new Map<string, string>();

/**
 * 履歴の取得を行う
 * @param _channelId チャンネルId
 * @param _dat メッセージIdとメッセージ時間指定
 * @param _direction 取得方向
 * @returns 取得に成功したか(古い応答として破棄した場合も true)
 */
export default function FetchHistory(
  _channelId: string,
  _dat: {
    messageIdFrom?: string | undefined;
    messageTimeFrom?: string | undefined;
    fetchLength?: number | undefined;
  },
  _direction: "older" | "newer" = "older",
): Promise<boolean> {
  const baseKey = `${_channelId}:${_direction}`;
  const key = JSON.stringify([
    _channelId,
    _direction,
    _dat.messageIdFrom ?? null,
    _dat.messageTimeFrom ?? null,
    _dat.fetchLength ?? null,
  ]);

  //同一requestが進行中なら新規発行せずその完了へ合流させる
  const running = fetchQueue.get(key);
  if (running) return running;

  //このrequestが同じchannel/directionの最新であることを記録する
  latestFetchKeys.set(baseKey, key);

  const task = (async (): Promise<boolean> => {
    try {
      const response = await api.channel.getHistory({
        channelId: _channelId,
        messageIdFrom: _dat.messageIdFrom,
        messageTimeFrom: _dat.messageTimeFrom,
        fetchLength: _dat.fetchLength,
        fetchDirection: _direction,
      });

      //待っている間に別requestが最新になった場合、古いスナップショットは適用しない
      if (latestFetchKeys.get(baseKey) !== key) return true;

      useStoreHistory.updateHistoryPosition(_channelId, {
        atEnd: response.data.atEnd,
        atTop: response.data.atTop,
      });
      setStoreImageDimensions(
        produce((prev) => Object.assign(prev, response.data.ImageDimensions)),
      );
      useStoreHistory.insertHistory(_channelId, response.data.history);
      return true;
    } catch (error) {
      console.error("ChannelContent :: fetchHistory : エラー->", _dat, error);
      return false;
    } finally {
      // エラー発生時も解除を保証して重複取得ブロックの固着を防ぐ
      fetchQueue.delete(key);
    }
  })();

  fetchQueue.set(key, task);
  return task;
}
