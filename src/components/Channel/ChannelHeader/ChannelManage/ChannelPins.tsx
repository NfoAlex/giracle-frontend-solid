import { useNavigate } from "@solidjs/router";
import { IconPinnedOff, IconPlus, IconRefresh } from "@tabler/icons-solidjs";
import { createSignal, For, onMount, Show } from "solid-js";
import { api } from "~/api/index.ts";
import { Avatar, AvatarImage } from "~/components/ui/avatar.tsx";
import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card.tsx";
import { showToast } from "~/components/ui/toast.tsx";
import { useStoreUserinfo } from "~/stores/Userinfo.store.ts";
import type { IMessageWithPinInfo } from "~/types/Message.ts";
import MessageTextRender from "../../ChannelContent/MessageDisplay/MessageRender/MessageTextRender.tsx";

const PIN_PAGE_SIZE = 30;

export default function ChannelPins(props: {
  channelId: string;
  onJump?: () => void;
}) {
  const nav = useNavigate();
  const [processing, setProcessing] = createSignal(false);
  const [pins, setPins] = createSignal<IMessageWithPinInfo[]>([]);
  const [hasMore, setHasMore] = createSignal(false);

  const fetchPins = async (cursorMessageId?: string, reset = false) => {
    if (reset === false && cursorMessageId === undefined) {
      setHasMore(false);
      return;
    }
    setProcessing(true);

    await api.message
      .pinList({
        channelId: props.channelId,
        cursorMessageId: cursorMessageId,
        fetchLength: PIN_PAGE_SIZE,
      })
      .then((r) => {
        if (reset) {
          setPins(r.data);
        } else {
          setPins([...pins(), ...r.data]);
        }

        if (r.data.length === PIN_PAGE_SIZE) {
          setHasMore(true);
        } else {
          setHasMore(false);
        }
      })
      .catch((e) => {
        console.error("ChannelPins :: fetchPins : e", e);
        showToast({ title: "ピン一覧の取得に失敗しました", variant: "error" });
      })
      .finally(() => setProcessing(false));
  };

  const Unpin = async (messageId: string) => {
    setProcessing(true);
    await api.message
      .pinRemove({ messageId })
      .then(() => {
        setPins((prev) => prev.filter((msg) => msg.id !== messageId));
      })
      .catch((e) => {
        console.error("ChannelPins :: Unpin : e", e);
        showToast({ title: "ピンを外せませんでした", variant: "error" });
      })
      .finally(() => setProcessing(false));
  };

  const jumpToMessage = (messageId: string) => {
    nav(`/app/channel/${props.channelId}/${messageId}`);
    props.onJump?.();
  };

  const getTrimmedContent = (content: string) => {
    const lines = content.split("\n");
    if (lines.length >= 5) return `${lines.slice(0, 5).join("\n")}...`;

    if (content.length >= 300) {
      return content.slice(0, 300);
    }

    return content;
  };

  onMount(() => fetchPins(undefined, true));

  return (
    <div class="h-full min-h-0 flex flex-col gap-2">
      <span class="flex items-center">
        <Button
          onClick={() => fetchPins(undefined, true)}
          variant={"secondary"}
          size={"sm"}
          class="w-fit"
          disabled={processing()}
        >
          <IconRefresh />
          再取得
        </Button>
        <Show when={processing()}>
          <p class="text-center ml-auto">取得中...</p>
        </Show>
      </span>

      {/* ピン一覧Card */}
      <Card class={"min-h-0 flex-1 p-2 flex flex-col gap-2 overflow-y-auto"}>
        <For each={pins()}>
          {(msg, _) => (
            <Card
              class="p-2 flex flex-col gap-2 rounded-md"
              role="button"
              tabIndex={0}
              onClick={() => jumpToMessage(msg.id)}
              onKeyDown={(e) => {
                if (e.target !== e.currentTarget) return;
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  jumpToMessage(msg.id);
                }
              }}
            >
              <span class="w-full flex items-center gap-2">
                <Avatar class="w-auto h-6">
                  <AvatarImage src={`/api/user/icon/${msg.userId}`} />
                </Avatar>
                <p>{useStoreUserinfo.getterUserinfo(msg.userId).name}</p>
                <p class="ml-auto">
                  {new Date(msg.createdAt).toLocaleString()}
                </p>
              </span>
              <hr />
              <MessageTextRender
                content={(() => getTrimmedContent(msg.content))()}
              />
              <span class="flex items-center">
                <Button
                  onClick={(e) => {
                    e.stopPropagation();
                    Unpin(msg.id);
                  }}
                  disabled={processing()}
                  variant={"outline"}
                  size={"sm"}
                  class="ml-auto"
                >
                  <IconPinnedOff />
                  ピンを外す
                </Button>
              </span>
            </Card>
          )}
        </For>
        <Show when={hasMore()}>
          <Button
            onClick={() => fetchPins(pins().at(-1)?.id)}
            variant={"secondary"}
            class="mt-auto"
          >
            <IconPlus />
            さらに取得
          </Button>
        </Show>
      </Card>
    </div>
  );
}
