import { createStore } from "solid-js/store";
import type { IMessage } from "~/types/Message.ts";

export const [storeHistory, setStoreHistory] = createStore<{
  [key: string]: {
    history: IMessage[];
    atTop: boolean;
    atEnd: boolean;
  };
}>({});

export const [storeImageDimensions, setStoreImageDimensions] = createStore<{
  [fileId: string]: {
    width: number;
    height: number;
  };
}>({});

// 履歴取得(リセット〜応答)の間に届いたメッセージの保留領域
const pendingMessages: { [channelId: string]: IMessage[] } = {};

// 保持する履歴の上限と、超過時に残す新しい側の件数
const HISTORY_LIMIT = 120;
const HISTORY_TRIM_TO_NEWER = 90;

export namespace useStoreHistory {
  /**
   * 履歴Storeに挿入する
   * @param channelId 挿入先チャンネル
   * @param history 取得した履歴(新しい順)
   */
  export const insertHistory = (channelId: string, history: IMessage[]) => {
    const current = storeHistory[channelId]?.history ?? [];
    const pending = pendingMessages[channelId] ?? [];
    delete pendingMessages[channelId];

    //挿入方向(挿入する履歴が現在保持するものより新しいかどうかで順序を選ぶ
    const insertDirection =
      history.length > 0 &&
      history[0].createdAt.valueOf() >
        (current.at(-1)?.createdAt.valueOf() || 0)
        ? "newer"
        : "older";

    let merged: IMessage[];
    if (current.length === 0) {
      merged = [...history];
    } else if (insertDirection === "newer") {
      //最後だけ切る
      merged = [...history.slice(0, -1), ...current];
    } else {
      //先頭だけ切る
      merged = [...current, ...history.slice(1)];
    }

    // 保留分は末端(新しい側)を含む応答でのみ結合する。
    // older ページの応答しか無い間は次の取得まで保持しておく
    const currentIsAtEnd =
      current.length === 0 || storeHistory[channelId]?.atEnd === true;
    const responseHasEnd = history.length === 0 || insertDirection === "newer";
    if (pending.length > 0) {
      if (currentIsAtEnd && responseHasEnd) {
        merged = [...pending, ...merged];
      } else {
        pendingMessages[channelId] = pending;
      }
    }

    // 同じ id は1件だけ残し、表示中の実体を優先する
    const existingById = new Map(current.map((m) => [m.id, m]));
    const seen = new Set<string>();
    const deduped: IMessage[] = [];
    for (const message of merged) {
      if (seen.has(message.id)) continue;
      seen.add(message.id);
      deduped.push(existingById.get(message.id) ?? message);
    }
    merged = deduped;

    if (storeHistory[channelId] === undefined) {
      setStoreHistory(channelId, {
        history: merged,
        atTop: true,
        atEnd: true,
      });
      return;
    }

    if (insertDirection === "newer") {
      //古い履歴を削る
      if (merged.length >= HISTORY_LIMIT) {
        merged = merged.slice(0, HISTORY_TRIM_TO_NEWER);
        setStoreHistory(channelId, "atTop", false);
      }
    } else {
      //新しい方の履歴を削る
      if (merged.length >= HISTORY_LIMIT) {
        merged = merged.slice(30);
        setStoreHistory(channelId, "atEnd", false);
      }
    }

    setStoreHistory(channelId, "history", merged);
  };

  /**
   * メッセージ単体の追加
   * @param message 挿入するメッセージ
   * @returns
   */
  export const addMessage = (message: IMessage) => {
    //メッセージひな形(バックエンドとバージョン違う時のデータ不足対策用)
    const messageTemplate: IMessage = {
      channelId: "",
      content: "",
      isEdited: false,
      isPinned: false,
      createdAt: "",
      id: "",
      isSystemMessage: false,
      userId: "",
      MessageUrlPreview: [],
      MessageFileAttached: [],
      reactionSummary: [],
      replyingMessageId: null,
    };

    if (message === undefined)
      console.error("History :: addMessage : message is undefined");
    if (storeHistory[message.channelId] === undefined) return;

    const prepared: IMessage = { ...messageTemplate, ...message };

    //履歴リセット中は取得応答へ結合できるよう保留する
    if (storeHistory[message.channelId].atEnd === false) {
      pendingMessages[message.channelId] ??= [];
      const bucket = pendingMessages[message.channelId];
      if (!bucket.some((m) => m.id === prepared.id)) bucket.push(prepared);
      return;
    }

    if (
      storeHistory[message.channelId].history.some((m) => m.id === prepared.id)
    )
      return;

    //格納(上限超過時は古い側を刈り込む)
    let next = [prepared, ...storeHistory[message.channelId].history];
    if (next.length >= HISTORY_LIMIT) {
      next = next.slice(0, HISTORY_TRIM_TO_NEWER);
      setStoreHistory(message.channelId, "atTop", false);
    }
    setStoreHistory(message.channelId, "history", next);
  };

  /**
   * 履歴上の位置情報を更新する
   * @param _channelId 更新する履歴位置のチャンネルid
   * @param dat
   */
  export const updateHistoryPosition = (
    _channelId: string,
    dat: { atEnd: boolean; atTop: boolean },
  ) => {
    const current = storeHistory[_channelId];
    if (current === undefined) {
      setStoreHistory(_channelId, {
        history: [],
        atTop: dat.atTop,
        atEnd: dat.atEnd,
      });
      return;
    }

    if (!current.atTop) setStoreHistory(_channelId, "atTop", dat.atTop);
    if (!current.atEnd) setStoreHistory(_channelId, "atEnd", dat.atEnd);
  };
}
