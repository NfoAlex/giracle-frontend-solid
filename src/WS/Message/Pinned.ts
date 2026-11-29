import { setStoreHistory } from "~/stores/History.store.ts";
import { useStoreMessageFetchCache } from "~/stores/MessageFetchCache.store";
import type { IMessage } from "~/types/Message";

/**
 * メッセージのピン留め状態更新
 * @param dat
 */
export default function WSPinned(dat: {
  messageId: string;
  channelId: string;
}) {
  //console.log("WSPinned :: triggered dat->", dat);

  let msgDataHolder: IMessage | undefined;

  setStoreHistory((prev) => {
    if (prev[dat.channelId] === undefined) {
      return prev;
    }

    //メッセージのピン留めを有効
    const newHistory = prev[dat.channelId].history.map((message) => {
      if (message.id === dat.messageId) {
        msgDataHolder = { ...message, isPinned: true };
        return { ...msgDataHolder };
      } else {
        return message;
      }
    });

    return {
      ...prev,
      [dat.channelId]: {
        ...prev[dat.channelId],
        history: newHistory,
      },
    };
  });

  //キャッシュ更新
  if (msgDataHolder) useStoreMessageFetchCache.updateMessage(msgDataHolder);
}
