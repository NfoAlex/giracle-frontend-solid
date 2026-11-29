import { IconPin } from "@tabler/icons-solidjs";
import {
  type Accessor,
  createEffect,
  createSignal,
  on,
  onCleanup,
  type Setter,
  Show,
} from "solid-js";
import { storeHistory } from "~/stores/History.store.ts";
import { storeMyUserinfo } from "~/stores/MyUserinfo.store.ts";
import { storeMessageReadTime } from "~/stores/Readtime.store.ts";
import type { IMessage } from "~/types/Message.ts";
import { Avatar, AvatarFallback, AvatarImage } from "../../ui/avatar.tsx";
import { Badge } from "../../ui/badge.tsx";
import UserinfoModalWrapper from "../../unique/UserinfoModalWrapper.tsx";
import DisplayReply from "./MessageDisplay/DisplayReply.tsx";
import EditMessage from "./MessageDisplay/EditMessage.tsx";
import HoverMenu from "./MessageDisplay/HoverMenu.tsx";
import MentionReadWrapper from "./MessageDisplay/MentionReadWrapper.tsx";
import MessageRender from "./MessageDisplay/MessageRender.tsx";
import NewMessageLine from "./MessageDisplay/NewMessageLine.tsx";

export default function MessageDisplay(props: {
  messageArrayIndex: number;
  message: IMessage;
  displayAvatar: boolean;
  stateEdit: [Accessor<string>, Setter<string>];
}) {
  let messageRef: HTMLDivElement | undefined;
  const [hovered, setHovered] = createSignal(false);
  const [reacting, setReacting] = createSignal(false);
  const editing = () => props.stateEdit[0]() === props.message.id;

  //新着線表示用の既読時間取得
  const targetMessageReadTimeBefore = () => {
    return storeMessageReadTime.find(
      (c) => c.channelId === props.message.channelId,
    )?.readTimeBefore;
  };

  const displayDateLine = () => {
    const previousMessage =
      storeHistory[props.message.channelId]?.history[
        props.messageArrayIndex + 1
      ];
    if (previousMessage === undefined) return true;

    const prevDate = new Date(previousMessage.createdAt);
    const currDate = new Date(props.message.createdAt);
    //日付線は日単位の比較（getDate/getDayだけだと月を跨ぐ境界で誤判定）
    return prevDate.toDateString() !== currDate.toDateString();
  };

  //要素の外クリック処理、ホバーを解除する
  const handleClickOutside = (e: MouseEvent) => {
    if (messageRef && !messageRef.contains(e.target as Node)) {
      setHovered(false);
      document.removeEventListener("click", handleClickOutside);
    }
  };

  //ホバー状態で外クリック検知を有効化
  createEffect(
    on(
      () => hovered(),
      () => {
        if (hovered()) {
          document.addEventListener("click", handleClickOutside);
          onCleanup(() =>
            document.removeEventListener("click", handleClickOutside),
          );
        }
      },
    ),
  );

  return (
    <div
      ref={messageRef}
      data-index={props.message.id}
      id={`messageId::${props.message.id}`}
      class={"w-full"}
    >
      {/* 日付線 */}
      <Show when={displayDateLine()}>
        <div class="flex justify-center items-center gap-3 py-1">
          <hr class={"grow"} />
          <Badge class={"shrink-0"} variant={"secondary"}>
            {new Date(props.message.createdAt).toLocaleDateString()}
          </Badge>
          <hr class={"grow"} />
        </div>
      </Show>

      {
        //ピン留め
        props.message.isPinned && (
          <div
            class="px-2 ml-auto mt-1 flex items-center gap-2 font-bold"
            style={"width: calc(100% - 45px);"}
          >
            <IconPin size={"16"} />
            <p>ピン留めされたメッセージ</p>
          </div>
        )
      }

      {
        //返信先の表示
        props.message.replyingMessageId !== null && (
          <div class="ml-auto mt-1" style={"width: calc(100% - 45px);"}>
            <DisplayReply
              replyingMessageId={props.message.replyingMessageId}
              channelId={props.message.channelId}
            />
          </div>
        )
      }

      <div class="flex flex-row items-start">
        {
          //メッセージ表示
          !props.message.isSystemMessage ? ( //システムメッセージかどうか
            <>
              {/* アイコン表示部分 */}
              <div class="w-[40px] shrink-0">
                <Show when={props.displayAvatar}>
                  <UserinfoModalWrapper userId={props.message.userId}>
                    <Avatar class="mx-auto">
                      <AvatarImage
                        src={`/api/user/icon/${props.message.userId}`}
                      />
                      <AvatarFallback>
                        {props.message.userId.slice(0, 2)}
                      </AvatarFallback>
                    </Avatar>
                  </UserinfoModalWrapper>
                </Show>
              </div>

              {/* ホバー判定部分 */}
              <article
                id={`messageId::${props.message.id}::content`}
                class={`relative shrink-0 grow-0 rounded-md px-2 ml-auto ${hovered() ? "hover:bg-accent" : ""} ${props.message.content.includes(`@<${storeMyUserinfo.id}>`) && "border-2"}`}
                style="width:calc(100% - 45px)"
                onmouseenter={() => setHovered(true)}
                onmouseleave={() => setHovered(false)}
                on:touchend={() => setHovered(true) /* スマホ用 */}
              >
                {
                  //メッセージ表示部分。編集モードか否かで表示を変える
                  editing() ? (
                    <EditMessage
                      messageId={props.message.id}
                      content={props.message.content}
                      onCancelEdit={() => {
                        props.stateEdit[1]("");
                      }}
                    />
                  ) : (
                    <MentionReadWrapper messageId={props.message.id}>
                      <MessageRender
                        message={props.message}
                        displayUserName={props.displayAvatar}
                      />
                    </MentionReadWrapper>
                  )
                }
                {
                  //ホバーメニュー(リアクション用の絵文字選択途中も表示を残す)
                  (hovered() || reacting()) && (
                    <div
                      class={"absolute right-1 z-50"}
                      style={"bottom:calc(100% - 15px);"}
                    >
                      <HoverMenu
                        message={props.message}
                        onEditMode={(msgId) => {
                          setHovered(false);
                          props.stateEdit[1](msgId);
                        }}
                        onReacting={(mode) => {
                          setReacting(mode);
                        }}
                      />
                    </div>
                  )
                }
              </article>
            </>
          ) : (
            <MessageRender message={props.message} displayUserName={false} />
          )
        }
      </div>

      {/* 新着線の表示 */}
      {targetMessageReadTimeBefore() === //一つ古い既読時間
        props.message.createdAt.valueOf() && //メッセージの時間
        props.messageArrayIndex !== 0 && ( //最新メッセージ以外条件
          <NewMessageLine />
        )}
    </div>
  );
}
