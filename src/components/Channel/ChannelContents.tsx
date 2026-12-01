import { useBeforeLeave, useParams } from "@solidjs/router";
import { IconArrowDown } from "@tabler/icons-solidjs";
import {
  createEffect,
  createSignal,
  For,
  on,
  onCleanup,
  onMount,
  Show,
} from "solid-js";
import { storeClientConfig } from "~/stores/ClientConfig.store.ts";
import { setStoreHistory, storeHistory } from "~/stores/History.store.ts";
import { storeMyUserinfo } from "~/stores/MyUserinfo.store.ts";
import { storeMessageReadTime } from "~/stores/Readtime.store.ts";
import type { IMessage } from "~/types/Message.tsx";
import FetchHistory from "~/utils/FethchHistory.ts";
import UpdateReadTimeOnRemoteAndStore from "~/utils/UpdateReadTimeOnRemoteAndStore.util.ts";
import { Button } from "../ui/button.tsx";
import { showToast } from "../ui/toast.tsx";
import MessageDisplay from "./ChannelContent/MessageDisplay.tsx";
import SkeletonLoader from "./ChannelContent/SkeletonLoader.tsx";

const channelScrollPos: Map<string, number> = new Map();

export default function ChannelContents() {
  const param = useParams();
  const [_, setIsWindowFocused] = createSignal(true);
  const [currentChannelId, setCurrentChannelId] = createSignal<string>(
    param.channelId ?? "",
  );
  const [editingMsgId, setEditingMsgId] = createSignal("");

  const historyElementId = "history";
  const [stateFetchingHistory, setStateFetchingHistory] = createSignal(false);
  let globalStateChannelMoveDone = false;
  //条件確認の再入防止(取得中の要求はpendingとして1回だけ後追いする)
  let checkingHistoryCondition = false;
  let pendingHistoryConditionCheck = false;
  //component破棄後のscroll/DOM操作を止める
  let componentDisposed = false;

  const FnBrowserApis = {
    getHistoryElement: () => {
      const container = document.getElementById(
        historyElementId,
      ) as HTMLElement | null;
      if (!container) return null;

      return container;
    },

    /**
     * 履歴表示上で画面上部に近いかどうか
     * @param container 履歴表示要素
     * @param thresholdPx 画面上部からの距離
     * @returns
     */
    isScrolledToNearTop: (thresholdPx: number = 350) => {
      const container = FnBrowserApis.getHistoryElement();
      if (!container) return null;

      // flex-col-reverse 前提: scrollTop=0 が「下（最新側）」、最大が「上（古い側）」
      const maxScrollTop = container.scrollHeight - container.clientHeight;
      const distanceToVisualTop = maxScrollTop - Math.abs(container.scrollTop);
      return distanceToVisualTop <= thresholdPx;
    },

    /**
     * 履歴表示上で画面下部に近いかどうか
     * @param container 履歴表示要素
     * @param thresholdPx 画面下部からの距離
     * @returns
     */
    isScrolledToVisualBottom: (thresholdPx: number = 350) => {
      const container = FnBrowserApis.getHistoryElement();
      if (!container) return null;

      // flex-col-reverse 前提: scrollTop=0 が「下（最新側）」
      const distanceToVisualBottom = Math.abs(container.scrollTop);
      return distanceToVisualBottom <= thresholdPx;
    },

    waitForDomToSettle: async () => {
      await new Promise((r) => setTimeout(r, 0));
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      await new Promise((r) => requestAnimationFrame(() => r(null)));
    },

    /**
     * 履歴スクロール前のメッセージIdと移動量をアンカーとして書き出す
     */
    captureScrollAnchor: (): {
      id: string;
      offsetTopInContainer: number;
    } | null => {
      const container = FnBrowserApis.getHistoryElement();
      if (!container) return null;

      const containerRect = container.getBoundingClientRect();
      const candidates = container.querySelectorAll<HTMLElement>(
        "[id^='messageId::']",
      );
      if (candidates.length === 0) return null;

      let bestMessageEl: HTMLElement | null = null;
      let bestDistance = Number.POSITIVE_INFINITY;

      for (const el of candidates) {
        const rect = el.getBoundingClientRect();
        const intersects =
          rect.bottom > containerRect.top && rect.top < containerRect.bottom;
        if (!intersects) continue;

        const distance = Math.abs(rect.top - containerRect.top);
        if (distance < bestDistance) {
          bestDistance = distance;
          bestMessageEl = el;
        }
      }

      if (!bestMessageEl) return null;
      const bestRect = bestMessageEl.getBoundingClientRect();
      return {
        id: bestMessageEl.id,
        offsetTopInContainer: bestRect.top - containerRect.top,
      };
    },

    /**
     * 履歴表示コンテナ上のスクロール位置を指定メッセージIdと移動量をもとにスクロールさせる
     */
    restoreScrollFromAnchor: async (
      anchor: { id: string; offsetTopInContainer: number } | null,
    ) => {
      if (!anchor) return;
      //await FnBrowserApis.waitForDomToSettle();

      const container = FnBrowserApis.getHistoryElement();
      if (!container) return;
      const anchorEl = document.getElementById(anchor.id) as HTMLElement | null;
      if (!anchorEl) return;

      const containerRect = container.getBoundingClientRect();
      const anchorRect = anchorEl.getBoundingClientRect();
      const newOffset = anchorRect.top - containerRect.top;
      const delta = newOffset - anchor.offsetTopInContainer;
      container.scrollTop += delta;
    },

    /**
     * 指定のメッセージを点滅させる
     * @param messageId
     */
    blinkTargetMessage: async (messageId: string) => {
      const targetEl = document.getElementById(
        `messageId::${messageId}::content`,
      ) as HTMLElement | null;
      if (!targetEl) return;

      targetEl.classList.add(
        "bg-accent",
        "transition-colors",
        "duration-1000",
        "rounded",
      );
      setTimeout(
        () =>
          targetEl.classList.remove(
            "bg-accent",
            "transition-colors",
            "duration-500",
          ),
        500,
      );
      setTimeout(
        () =>
          targetEl.classList.add(
            "bg-accent",
            "transition-colors",
            "duration-500",
            "rounded",
          ),
        1000,
      );
      setTimeout(
        () =>
          targetEl.classList.remove(
            "bg-accent",
            "transition-colors",
            "duration-1000",
          ),
        1500,
      );
      setTimeout(
        () =>
          targetEl.classList.add(
            "bg-accent",
            "transition-colors",
            "duration-500",
            "rounded",
          ),
        2000,
      );
      setTimeout(
        () =>
          targetEl.classList.remove(
            "bg-accent",
            "transition-colors",
            "duration-1000",
          ),
        3000,
      );
    },
  };

  let fetchFalingCount = 0;
  let retryFetchTimer: ReturnType<typeof setTimeout> | undefined;
  const FnHistoryControllers = {
    /**
     * 履歴の取得、挿入
     */
    fetchHistory: async (
      _channelId: string,
      _dat: {
        messageIdFrom?: string | undefined;
        messageTimeFrom?: string | undefined;
        fetchLength?: number | undefined;
      },
      _direction: "older" | "newer" = "older",
      _scrollToNewMessageLine: boolean = false, //新着線にスクロールさせる
    ) => {
      if (stateFetchingHistory()) return;
      setStateFetchingHistory(true);

      //3回以上試行しているなら３秒待機
      if (fetchFalingCount >= 3) {
        console.error(
          "ChannelContents :: FnHistoryControllers.fetchHistory : 履歴が取得に失敗しています...",
        );
        retryFetchTimer = setTimeout(() => {
          retryFetchTimer = undefined;
          fetchFalingCount = 0;
          setStateFetchingHistory(false);
          FnExecutor.checkConditionToFecthHistory();
        }, 3000);
        return;
      }

      //スクロール位置は差し替え前のDOMから記録する
      const anchor = FnBrowserApis.captureScrollAnchor();
      let fetchSucceeded = false;

      try {
        const fetched = await FetchHistory(_channelId, _dat, _direction);
        if (fetched === false) {
          if (!componentDisposed) fetchFalingCount++;
          return;
        }

        fetchSucceeded = true;
        if (!componentDisposed) fetchFalingCount = 0;
        if (componentDisposed || currentChannelId() !== _channelId) return;

        //新着線へ移動させる
        if (_scrollToNewMessageLine) {
          await FnBrowserApis.waitForDomToSettle();
          const newLine = document.querySelector("#NEW_LINE");
          if (newLine) {
            //smooth 中に他経路の restoreScrollFromAnchor が scrollTop を上書きして中断されるため即時移動（auto は CSS の scroll-behavior 依存）
            newLine.scrollIntoView({ behavior: "instant", block: "center" });
            return; //移動できたらここで停止
          }
        }

        await FnBrowserApis.waitForDomToSettle();
        FnBrowserApis.restoreScrollFromAnchor(anchor);
      } finally {
        setStateFetchingHistory(false);

        //失敗時（未取得）は後追い再帰しない
        if (!fetchSucceeded) {
          pendingHistoryConditionCheck = false;
        }

        //取得中に来た条件確認を1回だけ後追いする
        if (
          fetchSucceeded &&
          pendingHistoryConditionCheck &&
          !checkingHistoryCondition &&
          !componentDisposed
        ) {
          pendingHistoryConditionCheck = false;
          await FnExecutor.checkConditionToFecthHistory();
        }
      }
    },

    /**
     * 画面内にメッセージがあればそこにスクロールする
     */
    scrollToMessage: (messageId: string) => {
      const messageElement = document.getElementById(`messageId::${messageId}`);
      if (!messageElement) return;
      requestAnimationFrame(() => {
        messageElement.scrollIntoView({ behavior: "smooth", block: "center" });
      });
    },
  };

  const FnGiracleServices = {
    /**
     * 既読時間を更新する
     */
    tryUpdateReadTime: async () => {
      if (storeHistory[currentChannelId()]?.atEnd === false) return;
      if (!document.hasFocus()) return;
      if (!FnBrowserApis.isScrolledToVisualBottom()) return;

      //既読時間Storeの時間と最新メッセージの時間を比較
      const latestMessageTime =
        storeHistory[currentChannelId()]?.history[0]?.createdAt;
      if (latestMessageTime === undefined) return;

      UpdateReadTimeOnRemoteAndStore(currentChannelId(), latestMessageTime);
    },
  };

  interface IExecutorOptionInput {
    tryUpdateReadTime: Parameters<typeof FnGiracleServices.tryUpdateReadTime>;
    fetchHistory: Parameters<typeof FnHistoryControllers.fetchHistory>;
    scrollToMessage: Parameters<typeof FnHistoryControllers.scrollToMessage>;
    waitToDraw: [];
  }
  type TExecutorQueueItem = {
    [K in keyof IExecutorOptionInput]: {
      action: K;
      option?: IExecutorOptionInput[K];
    };
  }[keyof IExecutorOptionInput];

  const FnExecutor = {
    execute: async (queue: TExecutorQueueItem[]) => {
      for (const q of queue) {
        switch (q.action) {
          case "tryUpdateReadTime":
            await FnGiracleServices.tryUpdateReadTime();
            break;

          case "fetchHistory":
            if (q.option === undefined) {
              console.error(
                "ChannelContent :: FnExecutor(fetchHistory) : エラー[optionが関数にあっていません]",
                q,
              );
              break;
            }
            await FnHistoryControllers.fetchHistory(
              q.option[0], //channelId
              q.option[1], //dat
              q.option[2], //direction
              q.option[3], //scrollToNewMessageLine
            );
            break;

          case "scrollToMessage":
            if (q.option === undefined) {
              console.error(
                "ChannelContent :: FnExecutor(scrollToMessage) : エラー[optionが関数にあっていません]",
                q,
              );
              break;
            }
            FnHistoryControllers.scrollToMessage(
              q.option[0], //messageId
            );
            break;

          case "waitToDraw":
            await FnBrowserApis.waitForDomToSettle();
            break;
        }
      }
    },

    checkConditionToFecthHistory: async () => {
      if (!globalStateChannelMoveDone || componentDisposed) return;

      //取得中・確認中は捨てずに後追い1回へ集約する
      if (checkingHistoryCondition || stateFetchingHistory()) {
        pendingHistoryConditionCheck = true;
        return;
      }

      checkingHistoryCondition = true;
      pendingHistoryConditionCheck = false;

      let attemptedFetch = false;
      let fetchedChannelId = "";
      let beforeOldestId: string | undefined;
      let beforeNewestId: string | undefined;
      let beforeAtTop = false;
      let beforeAtEnd = false;
      let beforeLength = 0;

      try {
        const currentChannelIdNow = currentChannelId();
        const historyState = storeHistory[currentChannelIdNow];
        if (!historyState) return;

        fetchedChannelId = currentChannelIdNow;
        beforeOldestId = historyState.history.at(-1)?.id;
        beforeNewestId = historyState.history[0]?.id;
        beforeAtTop = historyState.atTop;
        beforeAtEnd = historyState.atEnd;
        beforeLength = historyState.history.length;

        //履歴Storeが初期化されたうえでの取得判別だと既読時間から取って終わり
        if (
          !historyState.atEnd &&
          !historyState.atTop &&
          historyState.history.length === 0
        ) {
          attemptedFetch = true;
          await FnExecutor.executePreset.fetchFromLastRead();
          return;
        }

        if (!historyState.atTop && FnBrowserApis.isScrolledToNearTop()) {
          attemptedFetch = true;
          const oldest = historyState.history.at(-1);
          await FnExecutor.execute([
            {
              action: "fetchHistory",
              option: [
                currentChannelIdNow,
                { messageIdFrom: oldest?.id },
                "older",
              ],
            },
            { action: "waitToDraw" },
          ]);
        }

        //older 取得中にチャンネルが変わった、または待機・破棄状態なら newer を撃たない
        if (
          currentChannelId() !== currentChannelIdNow ||
          stateFetchingHistory() ||
          componentDisposed
        ) {
          return;
        }

        const latestState = storeHistory[currentChannelIdNow];
        if (!latestState) return;

        if (!latestState.atEnd && FnBrowserApis.isScrolledToVisualBottom()) {
          attemptedFetch = true;
          const newest = latestState.history[0];
          await FnExecutor.execute([
            {
              action: "fetchHistory",
              option: [
                currentChannelIdNow,
                { messageIdFrom: newest?.id },
                "newer",
              ],
            },
            { action: "waitToDraw" },
            { action: "tryUpdateReadTime" },
          ]);
        } else if (FnBrowserApis.isScrolledToVisualBottom()) {
          await FnExecutor.execute([
            { action: "waitToDraw" },
            { action: "tryUpdateReadTime" },
          ]);
        }
      } finally {
        checkingHistoryCondition = false;

        //取得前後で境界・件数が変わらない（未取得・無進捗）なら後追い再帰しない
        const afterState = fetchedChannelId
          ? storeHistory[fetchedChannelId]
          : undefined;
        const unchangedAfterFetch =
          attemptedFetch &&
          currentChannelId() === fetchedChannelId &&
          afterState?.history.at(-1)?.id === beforeOldestId &&
          afterState?.history[0]?.id === beforeNewestId &&
          afterState?.atTop === beforeAtTop &&
          afterState?.atEnd === beforeAtEnd &&
          afterState?.history.length === beforeLength;

        if (unchangedAfterFetch) {
          pendingHistoryConditionCheck = false;
        }

        //実行中に積まれた確認を1回だけ処理する(自己再帰はしない)
        if (
          pendingHistoryConditionCheck &&
          globalStateChannelMoveDone &&
          !stateFetchingHistory() &&
          !componentDisposed
        ) {
          pendingHistoryConditionCheck = false;
          await FnExecutor.checkConditionToFecthHistory();
        }
      }
    },

    executePreset: {
      /**
       * 最新位置へ表示履歴を移動
       */
      moveToNewest: () => {
        setStoreHistory((prev) => {
          const newStore = { ...prev };
          newStore[currentChannelId()] = {
            atEnd: false,
            atTop: false,
            history: [],
          };
          return newStore;
        });

        FnExecutor.execute([
          {
            action: "fetchHistory",
            option: [
              currentChannelId(),
              { messageIdFrom: "", fetchLength: 20 },
              "older",
            ],
          },
        ]);
      },

      /**
       * 既読時間から履歴を取得する
       */
      fetchFromLastRead: async () => {
        setStoreHistory((prev) => {
          const newStore = { ...prev };
          newStore[currentChannelId()] = {
            atEnd: false,
            atTop: false,
            history: [],
          };
          return newStore;
        });

        const readTime = storeMessageReadTime[currentChannelId()]?.readTime;

        await FnExecutor.execute([
          {
            action: "fetchHistory",
            option: [
              currentChannelId(),
              { messageTimeFrom: readTime, fetchLength: 20 },
              "older",
              true, //新着線にスクロールさせる
            ],
          },
          { action: "waitToDraw" },
        ]);
      },

      /**
       * 特定のメッセージへ履歴を移動してスクロールする
       *
       * @param messageId 移動先のメッセージID
       */
      moveToTargetMessage: async (messageId: string) => {
        //今のStoreにあるか調べてあるなら移動して終了
        const messageElement = document.getElementById(
          `messageId::${messageId}`,
        );
        if (messageElement) {
          await FnExecutor.execute([
            { action: "scrollToMessage", option: [messageId] },
          ]);
          FnBrowserApis.blinkTargetMessage(messageId);
          return;
        }

        setStoreHistory((prev) => {
          const newStore = { ...prev };
          newStore[currentChannelId()] = {
            atEnd: false,
            atTop: false,
            history: [],
          };
          return newStore;
        });

        await FnExecutor.execute([
          {
            action: "fetchHistory",
            option: [currentChannelId(), { messageIdFrom: messageId }, "older"],
          },
          { action: "waitToDraw" },
          {
            action: "fetchHistory",
            option: [currentChannelId(), { messageIdFrom: messageId }, "newer"],
          },
          { action: "waitToDraw" },
          { action: "scrollToMessage", option: [messageId] },
        ]);
        //もしメッセージが見つからなかった場合既読時間から取り返す
        if (
          !storeHistory[currentChannelId()].history.some(
            (m) => m.id === messageId,
          )
        ) {
          showToast({
            title: "エラー",
            variant: "error",
            description:
              "対象のメッセージを取得できませんでした。削除された可能性があります。",
          });
          FnExecutor.executePreset.fetchFromLastRead();
          return;
        }
        FnBrowserApis.blinkTargetMessage(messageId);
      },
    },
  };

  /**
   * 一つ次のメッセージ(新しい方が)が同じ送信者であるかどうか
   * @param index
   */
  const sameSenderAsNext = (index: number): boolean => {
    //メッセオブジェクト取得
    const msgHere = storeHistory[currentChannelId()].history[index];
    const msgBehind: IMessage | undefined =
      storeHistory[currentChannelId()].history[index + 1];
    //5分を比較するための変数(ミリ秒)
    const msFiveMin = 1000 * 60 * 5;

    if (msgBehind === undefined) return false; //次のメッセージがない場合
    if (
      new Date(msgHere.createdAt).valueOf() -
        new Date(msgBehind.createdAt).valueOf() >
      msFiveMin
    )
      //5分以上の差がある場合
      return false;
    if (storeHistory[currentChannelId()].history === undefined) return false; //履歴がない場合(一応のエラーcatch)
    if (storeHistory[currentChannelId()].history.length === index + 1)
      return false; //最後のメッセージの場合

    //最後に送信者が同じかどうか
    return (
      storeHistory[currentChannelId()].history[index].userId ===
      storeHistory[currentChannelId()].history[index + 1].userId
    );
  };

  /**
   * ブラウザでの入力系のEventListener用関数群
   */
  const BrowserEventHandlers = {
    /**
     * 上矢印キーリスナー。編集モードショートカット
     */
    KeyArrowUp: (event: KeyboardEvent) => {
      if (event.key === "ArrowUp" && editingMsgId() === "") {
        //もしテキストが入力された状態なら停止
        const inputEl = document.getElementById("messageInput");
        //旧式入力も含めた対応、将来削除予定
        const inputText =
          inputEl instanceof HTMLTextAreaElement ||
          inputEl instanceof HTMLInputElement
            ? inputEl.value
            : (inputEl?.textContent ?? "");
        if (inputText.trim() !== "") return;

        //一番近い自分のメッセージを探して編集モードにする
        const history = storeHistory[currentChannelId()]?.history;
        if (!history) return;
        for (let i = 0; i < history.length; i++) {
          if (history[i].userId === storeMyUserinfo.id) {
            event.preventDefault(); // スクロールを防ぐ
            setEditingMsgId(history[i].id);
            return;
          }
        }
      }
    },

    ScrollFns: {
      handler: (() => {
        let timer: number;
        return (_: Event) => {
          clearTimeout(timer);
          timer = window.setTimeout(async () => {
            await FnExecutor.execute([{ action: "tryUpdateReadTime" }]);
            FnExecutor.checkConditionToFecthHistory();
          }, 100);
        };
      })(),
    },

    /**
     * Windowのフォーカス操作
     */
    windowFocusFns: {
      setTrue: () => {
        //もしフォーカスされていたらスクロール位置を確認して履歴を取得させる
        //let flagWasFocused = false;
        //if (!isWindowFocused()) flagWasFocused = true;

        setIsWindowFocused(true);
        //console.log("ChannelContents :: toggleWindowFocus : isFocused->", isFocused());

        //if (flagWasFocused) FnExecutor.checkConditionToFecthHistory();
        //FnExecutor.checkConditionToFecthHistory();
        FnExecutor.execute([
          { action: "waitToDraw" },
          { action: "tryUpdateReadTime" },
        ]);
      },
      setFalse: () => {
        setIsWindowFocused(false);
        //console.log("ChannelContents :: toggleWindowFocus : isFocused->", isFocused());
      },
    },
  };

  //履歴の最古部分更新監視
  createEffect(
    on(
      () => storeHistory[currentChannelId()]?.history.at(-1)?.id,
      async () => {
        //console.log("ChannelContent :: createEffect(storeHistory[currentChannelId()]?.history.at(-1)?.id) : トリガー");
        // 新着メッセージ到着時 → 既読時間更新のみ
        setTimeout(async () => {
          await FnExecutor.checkConditionToFecthHistory();
          await FnGiracleServices.tryUpdateReadTime();
        });
      },
      { defer: true },
    ),
  );

  //チャンネルから離れるときにスクロール位置を保存
  useBeforeLeave(() => {
    globalStateChannelMoveDone = false; //チャンネル移動完了フラグ初期化

    const target = FnBrowserApis.getHistoryElement();
    if (target) {
      channelScrollPos.set(currentChannelId(), target.scrollTop);
    }
  });

  //チャンネル移動監視
  createEffect(
    on(
      () => [param.channelId, param.messageId],
      async ([currentChId, currentMsgId], prevArgs) => {
        //console.log("ChannelContent :: createEffect : currentChId", currentChId, currentMsgId, prevArgs);
        if (currentChId === undefined) return;

        setCurrentChannelId(currentChId);

        //メッセージId指定があれば移動して完了
        if (currentMsgId) {
          await FnExecutor.executePreset.moveToTargetMessage(currentMsgId);
          globalStateChannelMoveDone = true;
          return;
        }

        //同じチャンネルIdでの移動の場合ここで停止
        {
          const previousChannelId = prevArgs?.[0];
          if (previousChannelId && currentChId === previousChannelId) {
            globalStateChannelMoveDone = true;
            return;
          }
        }

        const el = FnBrowserApis.getHistoryElement();
        //スクロール位置復元
        if (channelScrollPos.has(currentChannelId()) && el !== null) {
          await FnExecutor.execute([{ action: "waitToDraw" }]);
          el.scrollTop = channelScrollPos.get(currentChannelId()) ?? 0;
        }

        //履歴が無い場合既読時間から取得してみる
        if (
          !storeHistory[currentChId]?.atEnd &&
          !storeHistory[currentChId]?.atTop &&
          (storeHistory[currentChId]?.history?.length ?? 0) === 0
        ) {
          await FnExecutor.executePreset.fetchFromLastRead();
        }

        //チャンネル移動完了フラグを立てて履歴取得トリガー確認
        globalStateChannelMoveDone = true;
        FnExecutor.checkConditionToFecthHistory();
      },
    ),
  );

  onMount(() => {
    const el = FnBrowserApis.getHistoryElement();
    if (el === null) return;
    el.addEventListener("scroll", BrowserEventHandlers.ScrollFns.handler);

    window.addEventListener(
      "focus",
      BrowserEventHandlers.windowFocusFns.setTrue,
    );
    window.addEventListener(
      "blur",
      BrowserEventHandlers.windowFocusFns.setFalse,
    );
    window.addEventListener("keydown", BrowserEventHandlers.KeyArrowUp);
  });

  onCleanup(() => {
    componentDisposed = true;
    clearTimeout(retryFetchTimer);

    const el = FnBrowserApis.getHistoryElement();
    if (el)
      el.removeEventListener("scroll", BrowserEventHandlers.ScrollFns.handler);

    window.removeEventListener(
      "focus",
      BrowserEventHandlers.windowFocusFns.setTrue,
    );
    window.removeEventListener(
      "blur",
      BrowserEventHandlers.windowFocusFns.setFalse,
    );
    window.removeEventListener("keydown", BrowserEventHandlers.KeyArrowUp);
  });

  return (
    <div class="relative w-full overflow-y-auto grow">
      <div
        id="history"
        class={`h-full w-full overflow-y-auto flex flex-col-reverse gap-${storeClientConfig.display.messageGapLevel}`}
      >
        <Show when={!storeHistory[currentChannelId()]?.atEnd}>
          <div class="flex flex-col gap-4">
            <SkeletonLoader />
            <SkeletonLoader />
            <SkeletonLoader />
          </div>
        </Show>

        <For each={storeHistory[currentChannelId()]?.history}>
          {(h, index) => (
            <MessageDisplay
              message={h}
              messageArrayIndex={index()}
              stateEdit={[editingMsgId, setEditingMsgId]}
              displayAvatar={!sameSenderAsNext(index())}
            />
          )}
        </For>

        <Show when={!storeHistory[currentChannelId()]?.atTop}>
          <div class="flex flex-col gap-4">
            <SkeletonLoader />
            <SkeletonLoader />
            <SkeletonLoader />
          </div>
        </Show>

        <Show when={storeHistory[currentChannelId()]?.atTop}>
          <p>履歴の末端まで到達しました。</p>
        </Show>
      </div>

      {
        //最新に戻るボタン
        !storeHistory[currentChannelId()]?.atEnd && (
          <div class="absolute bottom-10 right-10 z-10">
            <Button
              onClick={FnExecutor.executePreset.moveToNewest}
              class="w-16 h-16"
              disabled={stateFetchingHistory()}
            >
              <IconArrowDown style="height:28px; width:28px;" />
            </Button>
          </div>
        )
      }
    </div>
  );
}
