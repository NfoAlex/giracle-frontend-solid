import { IconPinnedOff, IconPlus, IconRefresh } from "@tabler/icons-solidjs";
import { createSignal, For, onMount, Show } from "solid-js";
import { api } from "~/api/index.ts";
import { Avatar, AvatarImage } from "~/components/ui/avatar.tsx";
import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card.tsx";
import { useStoreUserinfo } from "~/stores/Userinfo.store.ts";
import type { IMessageWithPinInfo } from "~/types/Message.ts";
import MessageTextRender from "../../ChannelContent/MessageDisplay/MessageRender/MessageTextRender.tsx";

export default function ChannelPins(props: { channelId: string }) {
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
      })
      .then((r) => {
        if (reset) {
          setPins(r.data);
        } else {
          setPins([...pins(), ...r.data]);
        }

        if (r.data.length === 30) {
          setHasMore(true);
        } else {
          setHasMore(false);
        }
      })
      .catch((e) => console.error("ChannePins :: fetchPins : e", e))
      .finally(() => setProcessing(false));
  };

  onMount(() => fetchPins(undefined, true));

  return (
    <div class="h-full min-h-0 flex flex-col gap-2">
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

      <Card class={"min-h-0 flex-1 p-2 flex flex-col gap-2 overflow-y-auto"}>
        <Show when={processing()}>
          <p class="text-center">取得中...</p>
        </Show>

        <For each={pins()}>
          {(msg, _) => (
            <Card class="p-2 flex flex-col gap-2 rounded" role="button">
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
              <MessageTextRender content={msg.content} />
              <span class="flex items-center">
                <Button variant={"outline"} size={"sm"} class="ml-auto">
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
