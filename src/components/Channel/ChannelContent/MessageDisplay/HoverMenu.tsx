import {
  IconCornerUpLeft,
  IconLink,
  IconMoodHappy,
  IconPencil,
  IconPin,
  IconPinnedOff,
  IconTrash,
} from "@tabler/icons-solidjs";
import { createSignal } from "solid-js";
import { api } from "~/api/index.ts";
import { Button } from "~/components/ui/button.tsx";
import { Card } from "~/components/ui/card.tsx";
import { showToast } from "~/components/ui/toast.tsx";
import {
  storeMyUserinfo,
  useStoreMyUserinfo,
} from "~/stores/MyUserinfo.store.ts";
import storeReplyingMessageId from "~/stores/ReplyingMessageId.store.ts";
import type { IMessage } from "~/types/Message.ts";
import EmojiPicker from "./HoverMenu/EmojiPicker.tsx";

export default function HoverMenu(props: {
  message: IMessage;
  onEditMode: (id: string) => void;
  onReacting: (mode: boolean) => void;
}) {
  const [openEmoji, setOpenEmoji] = createSignal(false);
  const [pinProcessing, setPinProcessing] = createSignal(false);

  /**
   * メッセージの削除
   */
  const deleteMessage = () => {
    api.message
      .delete({ messageId: props.message.id })
      .then(() => {
        //console.log("DELETE_MESSAGE_DELETE :: r->", r);
      })
      .catch((e) => {
        console.error("DELETE_MESSAGE_DELETE :: e->", e);
      });
  };

  /**
   * 編集モードに入る
   */
  const enterEditMode = () => {
    props.onEditMode(props.message.id);
  };

  /**
   * リアクション画面表示を切り替える、また親コンポにも伝える
   */
  const toggleOpenEmoji = () => {
    if (openEmoji()) {
      setOpenEmoji(false);
      props.onReacting(false);
    } else {
      setOpenEmoji(true);
      props.onReacting(true);
    }
  };

  const updatePin = async () => {
    if (pinProcessing()) return;
    setPinProcessing(true);

    try {
      if (props.message.isPinned) {
        await api.message.pinRemove({ messageId: props.message.id });
      } else {
        await api.message.pinIt({ messageId: props.message.id });
      }
    } catch (e) {
      console.error("HoverMenu :: updatePin : e", e);
      showToast({
        title: "ピン操作に失敗しました",
        description: "再試行してください。",
        variant: "error",
      });
    } finally {
      setPinProcessing(false);
    }
  };

  return (
    <Card class={"p-2 flex items-center"}>
      <p class={"text-sm font-extralight mr-2"}>
        {new Date(props.message.createdAt).toLocaleString()}
      </p>

      <div class={"md:relative"}>
        <Button
          onClick={() => toggleOpenEmoji()}
          variant={"ghost"}
          class={"w-8 h-8"}
        >
          <IconMoodHappy />
        </Button>
        {openEmoji() && (
          <EmojiPicker
            message={props.message}
            onClicked={() => {
              setOpenEmoji(false);
              props.onReacting(false);
            }}
          />
        )}
      </div>
      <Button
        onClick={() =>
          (storeReplyingMessageId[props.message.channelId] = props.message.id)
        }
        size="icon"
        variant={"ghost"}
        class={"w-8 h-8"}
      >
        <IconCornerUpLeft />
      </Button>
      <Button
        onClick={updatePin}
        size="icon"
        variant={"ghost"}
        class={"w-8 h-8"}
        title={props.message.isPinned ? "ピン留めを外す" : "ピン留めする"}
        disabled={pinProcessing()}
      >
        {props.message.isPinned ? <IconPinnedOff /> : <IconPin />}
      </Button>
      <Button
        onClick={() => {
          const link = `&<${props.message.channelId}:${props.message.id}>`;
          navigator.clipboard.writeText(link);
        }}
        size="icon"
        variant={"ghost"}
        class={"w-8 h-8"}
        title="リンクをコピー"
      >
        <IconLink />
      </Button>
      {storeMyUserinfo.id === props.message.userId && (
        <Button onclick={enterEditMode} variant={"ghost"} class={"w-8 h-8"}>
          <IconPencil />
        </Button>
      )}
      {
        //削除ボタン
        (useStoreMyUserinfo.getRolePower("manageUser") ||
          storeMyUserinfo.id === props.message.userId) && (
          <Button
            ondblclick={deleteMessage}
            variant={"ghost"}
            class={"w-8 h-8"}
          >
            <IconTrash color={"hsl(var(--destructive))"} />
          </Button>
        )
      }
    </Card>
  );
}
