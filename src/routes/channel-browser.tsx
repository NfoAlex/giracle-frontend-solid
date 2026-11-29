import { A } from "@solidjs/router";
import { IconArchiveFilled, IconReload } from "@tabler/icons-solidjs";
import { createSignal, For, onMount, Show } from "solid-js";
import { api } from "~/api/index.ts";
import CreateChannel from "~/components/ChannelBrowser/CreateChannel.tsx";
import DeleteChannel from "~/components/ChannelBrowser/DeleteChannel.tsx";
import { Button } from "~/components/ui/button.tsx";
import { Card } from "~/components/ui/card.tsx";
import {
  Switch,
  SwitchControl,
  SwitchLabel,
  SwitchThumb,
} from "~/components/ui/switch.tsx";
import SidebarTriggerWithDot from "~/components/unique/SidebarTriggerWithDot.tsx";
import {
  setStoreMyUserinfo,
  storeMyUserinfo,
  useStoreMyUserinfo,
} from "~/stores/MyUserinfo.store.ts";
import type { IChannel } from "~/types/Channel.ts";

export default function ChannelBrowser() {
  const [processing, setProcessing] = createSignal(true);
  const [channels, setChannels] = createSignal<
    Omit<IChannel, "ChannelViewableRole">[]
  >([]);
  const [displayArchived, setDisplayArchived] = createSignal(false);

  /**
   * チャンネルへ参加する
   * @param channelId 参加するチャンネルId
   */
  const joinChannel = (channelId: string) => {
    api.channel
      .join({ channelId })
      .then((r) => {
        //console.log("ChannelBrowser :: joinChannel :: r ->", r);
      })
      .catch((err) =>
        console.error("ChannelBrowser :: joinChannel :: err ->", err),
      );
  };

  /**
   * チャンネルから退出する
   * @param channelId 退出するチャンネルId
   */
  const leaveChannel = (channelId: string) => {
    api.channel
      .leave({ channelId })
      .then((r) => {
        //console.log("ChannelBrowser :: leaveChannel :: r ->", r);
        //StoreからチャンネルIdをを削除
        setStoreMyUserinfo((prev) => ({
          ...prev,
          ChannelJoin: prev.ChannelJoin.filter(
            (cj) => cj.channelId !== channelId,
          ),
        }));
      })
      .catch((err) =>
        console.error("ChannelBrowser :: leaveChannel :: err ->", err),
      );
  };

  /**
   * チャンネル一覧を取得する
   */
  const fetchChannels = () => {
    setProcessing(true); //ローディング中
    setChannels([]); //初期化
    api.channel
      .list()
      .then((r) => {
        setChannels(r.data);
        setProcessing(false);
      })
      .catch((err) => {
        console.error("ChannelBrowser :: fetchChannels : err ->", err);
      });
  };

  onMount(async () => {
    fetchChannels();
  });

  return (
    <div class="w-full pt-2 px-2 flex flex-col h-full">
      <Card class="w-full py-3 px-5 flex items-center gap-2">
        <SidebarTriggerWithDot />
        <p>チャンネルブラウザ</p>
      </Card>

      <div class="flex items-center gap-2 mt-3">
        <Switch
          class="flex items-center space-x-2"
          checked={displayArchived()}
          onChange={setDisplayArchived}
        >
          <SwitchControl>
            <SwitchThumb />
          </SwitchControl>
          <SwitchLabel>アーカイブされたチャンネルも表示する</SwitchLabel>
        </Switch>

        <Button
          onClick={fetchChannels}
          disabled={processing()}
          class="ml-auto"
          variant="outline"
          size={"icon"}
        >
          <IconReload />
        </Button>
      </div>

      <hr class="mt-3" />

      <div class="w-full flex flex-col gap-2 pt-2 pb-28 overflow-y-auto">
        <Show when={processing()}>
          <p class="mx-auto">ロード中...</p>
        </Show>
        <For each={channels()}>
          {(channel) => (
            <Show when={!channel.isArchived || displayArchived()}>
              <Card class="w-full py-5 md:py-3 px-5 flex items-center gap-2">
                <A
                  href={`/app/channel/${channel.id}`}
                  class="shrink max-w-[1/2] line-clamp-1 hover:underline"
                >
                  <p class={"truncate"}>{channel.name}</p>
                </A>
                {channel.description && <p class="font-thin"> | </p>}
                <p class="shrink max-w-[1/3] line-clamp-2 truncate">
                  {channel.description}
                </p>
                <div class="ml-auto flex items-center gap-2">
                  {channel.isArchived && <IconArchiveFilled color="orange" />}

                  {storeMyUserinfo.ChannelJoin.some(
                    (cj) => cj.channelId === channel.id,
                  ) ? (
                    <Button
                      onclick={() => leaveChannel(channel.id)}
                      variant={"outline"}
                    >
                      退出
                    </Button>
                  ) : (
                    <Button onclick={() => joinChannel(channel.id)}>
                      参加
                    </Button>
                  )}

                  {useStoreMyUserinfo.getRolePower("manageChannel") && (
                    <DeleteChannel
                      fetchChannels={fetchChannels}
                      channel={channel}
                    />
                  )}
                </div>
              </Card>
            </Show>
          )}
        </For>
      </div>

      {/* チャンネル作成FAB */}
      {useStoreMyUserinfo.getRolePower("manageChannel") && (
        <CreateChannel fetchChannels={fetchChannels} />
      )}
    </div>
  );
}
