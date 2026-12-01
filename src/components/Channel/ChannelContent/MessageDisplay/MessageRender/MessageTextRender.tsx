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

type TMessageSegment =
  | { type: "text"; value: string }
  | { type: "link"; value: string }
  | { type: "messageLink"; channelId: string; messageId: string }
  | { type: "userId"; userId: string }
  | { type: "channel"; channelId: string }
  | { type: "inlineCode"; value: string }
  | { type: "emoji"; code: string };

/**
 * 本文文字列をストア非依存のセグメント配列へトークナイズする
 */
function tokenizeMessage(content: string): TMessageSegment[] {
  const contentObjectIndex: IMatchObject[] = [];

  // 表示コンテンツパターンのマッチを判別、追加するヘルパー関数
  const findMatches = (regex: RegExp, type: TMatchType) => {
    for (const match of content.matchAll(regex)) {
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

  const segments: TMessageSegment[] = [];
  //処理をした文字位置
  let lastProcessedIndex = 0;

  // テキストとマッチ部分を交互に処理
  for (const obj of contentObjectIndex) {
    // 先行マッチに内包される部分（インラインコード内の絵文字など）は捨てる
    if (obj.index < lastProcessedIndex) continue;

    // マッチまでのテキスト部分を追加
    if (obj.index > lastProcessedIndex) {
      segments.push({
        type: "text",
        value: content.slice(lastProcessedIndex, obj.index),
      });
    }

    switch (obj.type) {
      case "link":
        segments.push({ type: "link", value: obj.idOrValue });
        break;
      case "messageLink": {
        const [channelId, messageId] = obj.idOrValue.split("/");
        segments.push({ type: "messageLink", channelId, messageId });
        break;
      }
      case "userId":
        segments.push({ type: "userId", userId: obj.idOrValue });
        break;
      case "channel":
        segments.push({ type: "channel", channelId: obj.idOrValue });
        break;
      case "inlineCode":
        segments.push({ type: "inlineCode", value: obj.idOrValue });
        break;
      case "emoji":
        segments.push({ type: "emoji", code: obj.idOrValue });
        break;
    }
    lastProcessedIndex = obj.index + obj.context.length;
  }

  // 最後のマッチ以降の残りのテキストを追加
  if (lastProcessedIndex < content.length) {
    segments.push({
      type: "text",
      value: content.slice(lastProcessedIndex),
    });
  }

  // 空のコンテンツの場合のフォールバック
  if (segments.length === 0 && content === "") {
    return [];
  }

  return segments;
}

function MessageMention(props: { userId: string }) {
  const userInfo = () => useStoreUserinfo.getterUserinfo(props.userId);
  const isMe = () => storeMyUserinfo.id === props.userId;

  return (
    <UserinfoModalWrapper userId={props.userId} class="cursor-pointer">
      <span
        class={`${isMe() ? "bg-primary text-primary-foreground" : "bg-border"} hover:underline my-auto mx-px align-baseline inline-flex rounded px-1`}
      >
        @{userInfo()?.name ?? props.userId}
      </span>
    </UserinfoModalWrapper>
  );
}

function MessageChannelLink(props: { channelId: string }) {
  const channelInfo = () =>
    useStoreChannelInfo.directGetterChannelInfo(props.channelId);

  return (
    <A
      href={`/app/channel/${props.channelId}`}
      class="rounded-md px-2 border font-medium cursor-pointer hover:underline mx-px"
    >
      <span># {channelInfo()?.name ?? props.channelId}</span>
    </A>
  );
}

function renderSegment(segment: TMessageSegment): JSX.Element {
  switch (segment.type) {
    case "text":
      return (
        <span class="whitespace-pre-wrap break-words">{segment.value}</span>
      );
    case "link":
      return (
        <a
          href={segment.value}
          target="_blank"
          rel="noopener noreferrer"
          class="underline whitespace-pre-wrap break-words text-blue-500"
        >
          {segment.value}
        </a>
      );
    case "messageLink":
      return (
        <MessageLink
          channelId={segment.channelId}
          messageId={segment.messageId}
        />
      );
    case "userId":
      return <MessageMention userId={segment.userId} />;
    case "channel":
      return <MessageChannelLink channelId={segment.channelId} />;
    case "inlineCode":
      return (
        <code class="bg-gray-200 dark:bg-gray-700 rounded px-1 py-0.5 text-sm font-mono mx-px">
          {segment.value}
        </code>
      );
    case "emoji":
      return <MessageEmoji code={segment.code} />;
  }
}

export default function MessageTextRender(props: { content: string }) {
  // props.content が変わった時だけ再トークナイズし、名前解決は子コンポーネント側で追従する
  const segments = createMemo(() => tokenizeMessage(props.content));

  return (
    <div class="w-full">
      <For each={segments()}>{(segment) => renderSegment(segment)}</For>
    </div>
  );
}
