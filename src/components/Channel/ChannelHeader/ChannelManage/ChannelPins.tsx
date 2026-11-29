import { IconPinnedOff } from "@tabler/icons-solidjs";
import { createSignal, For, onMount } from "solid-js";
import { api } from "~/api/index.ts";
import { Avatar, AvatarImage } from "~/components/ui/avatar.tsx";
import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card.tsx";
import { useStoreUserinfo } from "~/stores/Userinfo.store.ts";
import type { IMessageWithPinInfo } from "~/types/Message.ts";
import MessageTextRender from "../../ChannelContent/MessageDisplay/MessageRender/MessageTextRender.tsx";

export default function ChannelPins(props: { channelId: string }) {
  const [pins, setPins] = createSignal<IMessageWithPinInfo[]>([]);

  const fetchPins = async (cursorMessageId?: string, reset = false) => {
    await api.message
      .pinList({
        channelId: props.channelId,
        cursorMessageId: cursorMessageId,
      })
      .then((r) => {
        setPins(r.data);
      })
      .catch((e) => console.error("ChannePins :: fetchPins : e", e));
  };

  onMount(() => fetchPins(undefined, true));

  return (
    <div class="h-full flex flex-col gap-2">
      <Card class={"h-full p-2 flex flex-col gap-2"}>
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
      </Card>
    </div>
  );
}
