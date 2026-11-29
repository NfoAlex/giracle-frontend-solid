import { A } from "@solidjs/router";
import { createMemo, For, type JSX } from "solid-js";
import UserinfoModalWrapper from "~/components/unique/UserinfoModalWrapper.tsx";
import { useStoreChannelInfo } from "~/stores/ChannelInfo.store.ts";
import { storeMyUserinfo } from "~/stores/MyUserinfo.store.ts";
import { useStoreUserinfo } from "~/stores/Userinfo.store.ts";
import MessageEmoji from "./MessageTextRender/MessageEmoji";
import MessageLink from "./MessageTextRender/MessageLink";

const urlPattern =
  /(\b(https?|ftp|file):\/\/[-A-Z0-9+&@#/%?=~_|!:,.;]*[-A-Z0-9+&@#/%=~_|])/gi;
const messageLinkPattern = /&<([a-f0-9-]+):([a-f0-9-]+)>/g;
const mentionPattern = /@<([a-f0-9-]+)>/g;
const channelPattern = /#<([a-f0-9-]+)>/g;
const inlineCodePattern = /`([^`]+)`/g;
// 本文の絵文字記法は `:<code>`。`.` や空白を含むコードはサジェスト側のトリガー文字集合外なので素テキストのまま
const emojiPattern = /:<([A-Za-z0-9_+-]+)>/g;

type TMatchType =
  | "link"
  | "messageLink"
  | "userId"
  | "channel"
  | "inlineCode"
  | "emoji";
interface IMatchObject {
  context: string;
  type: TMatchType;
  index: number;
  idOrValue: string; // パース後の値 (URL, ID, コード内容)
}

export default function MessageTextRender(props: { content: string }) {
  // props.content や依存するストアの値が変わった時だけ再計算されるメモを作成
  const parsedContent = createMemo<JSX.Element[]>(() => {
    // console.log("Running linkify logic for content:", props.content); // デバッグ用

    const contentObjectIndex: IMatchObject[] = [];

    // 表示コンテンツパターンのマッチを判別、追加するヘルパー関数
    const findMatches = (regex: RegExp, type: TMatchType) => {
      for (const match of props.content.matchAll(regex)) {
        let idOrValue: string;
        switch (type) {
          case "link":
            idOrValue = match[0]; // リンクはそのまま
            break;
          case "messageLink":
            idOrValue = `${match[1]}/${match[2]}`; // キャプチャグループ1 (チャンネルId) + "/" + キャプチャグループ2 (メッセージId)
            break;
          case "userId":
          case "channel":
            idOrValue = match[1]; // キャプチャグループ1 (チャンネルId)
            break;
          case "inlineCode":
            idOrValue = match[1]; // キャプチャグループ1 (コード内容)
            break;
          case "emoji":
            idOrValue = match[1]; // キャプチャグループ1 (コロンなしの絵文字コード)
            break;
          default:
            idOrValue = match[0]; // フォールバック
        }
        contentObjectIndex.push({
          context: match[0], // マッチした元の文字列
          type: type,
          index: match.index,
          idOrValue: idOrValue,
        });
      }
      regex.lastIndex = 0;
    };

    // パターンを検索
    findMatches(urlPattern, "link");
    findMatches(inlineCodePattern, "inlineCode");
    findMatches(messageLinkPattern, "messageLink");
    findMatches(mentionPattern, "userId");
    findMatches(channelPattern, "channel");
    findMatches(emojiPattern, "emoji");

    // インデックスでソート（同一起点は長いマッチ優先: インラインコードが内側の絵文字に勝つ）
    contentObjectIndex.sort(
      (a, b) => a.index - b.index || b.context.length - a.context.length,
    );

    //レンダーするJSX用配列
    const messageRenderingFinal: JSX.Element[] = [];
    //処理をした文字位置
    let lastProcessedIndex = 0;

    // テキストとマッチ部分を交互に処理
    for (const obj of contentObjectIndex) {
      // 先行マッチに内包される部分（インラインコード内の絵文字など）は捨てる
      if (obj.index < lastProcessedIndex) continue;

      // マッチまでのテキスト部分を追加
      if (obj.index > lastProcessedIndex) {
        const textSegment = props.content.slice(lastProcessedIndex, obj.index);
        // textSegment を改行文字 (\n) で分割し、それぞれを span でラップするか、
        // 単一の span に white-space: pre-wrap を適用する
        messageRenderingFinal.push(
          <span class="whitespace-pre-wrap break-words">{textSegment}</span>,
        );
      }

      // マッチ部分をタイプに応じてJSXに変換
      switch (obj.type) {
        case "link":
          messageRenderingFinal.push(
            <a
              href={obj.idOrValue}
              target="_blank"
              rel="noopener noreferrer"
              class="underline whitespace-pre-wrap break-words text-blue-500"
            >
              {obj.idOrValue}
            </a>,
          );
          break;

        case "messageLink": {
          const channelId = obj.idOrValue.split("/")[0];
          const messageId = obj.idOrValue.split("/")[1];

          messageRenderingFinal.push(
            <MessageLink channelId={channelId} messageId={messageId} />,
          );
          break;
        }

        case "userId": {
          // createMemo 内でリアクティブな値を参照すると、その値の変更時にメモが再計算される
          const userInfo = useStoreUserinfo.getterUserinfo(obj.idOrValue);
          const isMe = () => storeMyUserinfo.id === obj.idOrValue; // storeMyUserinfo.id もリアクティブに追跡
          messageRenderingFinal.push(
            <UserinfoModalWrapper userId={userInfo.id} class="cursor-pointer">
              <span
                class={`${isMe() ? "bg-primary text-primary-foreground" : "bg-border"} hover:underline my-auto mx-px align-baseline inline-flex rounded px-1`}
              >
                @{userInfo?.name ?? obj.idOrValue}
              </span>
            </UserinfoModalWrapper>,
          );
          break;
        }

        case "channel": {
          const channelInfo = useStoreChannelInfo.directGetterChannelInfo(
            obj.idOrValue,
          );
          messageRenderingFinal.push(
            <A
              href={`/app/channel/${channelInfo.id}`}
              class="rounded-md px-2 border font-medium cursor-pointer hover:underline mx-px"
            >
              <span># {channelInfo?.name ?? obj.idOrValue}</span>
            </A>,
          );
          break;
        }

        case "inlineCode":
          messageRenderingFinal.push(
            <code class="bg-gray-200 dark:bg-gray-700 rounded px-1 py-0.5 text-sm font-mono mx-px">
              {obj.idOrValue}
            </code>,
          );
          break;

        case "emoji":
          messageRenderingFinal.push(<MessageEmoji code={obj.idOrValue} />);
          break;
      }
      lastProcessedIndex = obj.index + obj.context.length;
    }

    // 最後のマッチ以降の残りのテキストを追加
    if (lastProcessedIndex < props.content.length) {
      const remainingText = props.content.slice(lastProcessedIndex);
      messageRenderingFinal.push(
        <span class="whitespace-pre-wrap break-words">{remainingText}</span>,
      );
    }

    // 空のコンテンツの場合のフォールバック
    if (messageRenderingFinal.length === 0 && props.content === "") {
      return []; // or [<span />] など、必要に応じて
    }

    // 計算結果（JSX要素の配列）を返す
    return messageRenderingFinal;
  });

  // biome-ignore lint/correctness/useJsxKeyInIterable: SolidのForは通常Keyなしで効率的
  return (
    <div class="w-full">
      <For each={parsedContent()}>{(el) => el}</For>
    </div>
  );
}
