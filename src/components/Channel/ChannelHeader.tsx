import { useParams } from "@solidjs/router";
import { IconBell, IconBellOff, IconLock } from "@tabler/icons-solidjs";
import { createEffect, createSignal, Match, Show, Switch } from "solid-js";
import { api } from "~/api/index.ts";
import {
  storeChannelFetchStatus,
  useStoreChannelInfo,
} from "~/stores/ChannelInfo.store.ts";
import {
  setStoreMutedChannels,
  storeMutedChannels,
  useStoreNotification,
} from "~/stores/Notification.store.ts";
import type { IChannel } from "~/types/Channel.ts";
import { Button } from "../ui/button.tsx";
import { Card } from "../ui/card.tsx";
import { Dialog, DialogContent, DialogHeader } from "../ui/dialog.tsx";
import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from "../ui/hover-card.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../ui/tabs.tsx";
import { showToast } from "../ui/toast.tsx";
import SidebarTriggerWithDot from "../unique/SidebarTriggerWithDot.tsx";
import ChannelInfo from "./ChannelHeader/ChannelManage/ChannelInfos.tsx";
import ChannelMembers from "./ChannelHeader/ChannelManage/ChannelMembers.tsx";
import ChannelPins from "./ChannelHeader/ChannelManage/ChannelPins.tsx";

export default function ChannelHeader() {
  const params = useParams();
  const [currentChannelId, setCurrentChannelId] = createSignal<string>(
    params.channelId ?? params.id ?? "",
  );
  const [currentChannelInfo, setCurrentChannelInfo] =
    createSignal<IChannel | null>(null);
  const [modalManageOpen, setModalManageOpen] = createSignal(false);

  createEffect(() => {
    if (params.channelId !== undefined) {
      setCurrentChannelId(params.channelId);
      setCurrentChannelInfo(
        useStoreChannelInfo.directGetterChannelInfo(params.channelId),
      );
    }
  });

  const [muteBusy, setMuteBusy] = createSignal(false);
  const toggleMute = async (e: MouseEvent) => {
    e.stopPropagation();
    const cid = currentChannelId();
    if (!cid || muteBusy()) return;
    setMuteBusy(true);
    const currentlyMuted = useStoreNotification.isChannelMuted(cid);
    try {
      if (currentlyMuted) {
        await api.notification.unmuteChannel({ channelId: cid });
        setStoreMutedChannels("ids", (prev) => prev.filter((id) => id !== cid));
      } else {
        await api.notification.muteChannel({ channelId: cid });
        setStoreMutedChannels("ids", (prev) =>
          prev.includes(cid) ? prev : [...prev, cid],
        );
      }
    } catch (err) {
      showToast({
        title: "ミュート状態の更新に失敗しました",
        variant: "destructive",
      });
      console.error(err);
    } finally {
      setMuteBusy(false);
    }
  };

  return (
    <>
      {/* チャンネル情報モーダル */}
      <Dialog open={modalManageOpen()} onOpenChange={setModalManageOpen}>
        <DialogContent
          class={"flex flex-col gap-0 pt-10 w-full h-5/6 md:h-3/4"}
        >
          <DialogHeader>
            <p class={"ml-2"}>チャンネル情報</p>
          </DialogHeader>
          <div
            class={
              "overflow-x-hidden mt-2 md:px-2 w-full grow min-h-0 flex flex-col"
            }
          >
            <Tabs defaultValue="info" class="w-full grow min-h-0 flex flex-col">
              <TabsList class="w-full md:w-fit">
                <TabsTrigger class="w-1/3 md:w-fit" value="info">
                  概要
                </TabsTrigger>
                <TabsTrigger class="w-1/3 md:w-fit" value="pins">
                  ピン留め
                </TabsTrigger>
                <TabsTrigger class="w-1/3 md:w-fit" value="users">
                  参加者
                </TabsTrigger>
              </TabsList>

              <TabsContent value="info" class="grow">
                <ChannelInfo channelId={currentChannelId()} />
              </TabsContent>
              <TabsContent value="pins" class="grow min-h-0 flex flex-col">
                <ChannelPins
                  channelId={currentChannelId()}
                  onJump={() => setModalManageOpen(false)}
                />
              </TabsContent>
              <TabsContent value="users" class="grow">
                <ChannelMembers channelId={currentChannelId()} />
              </TabsContent>
            </Tabs>
          </div>
        </DialogContent>
      </Dialog>

      {/* チャンネルヘッダー */}
      <Switch
        fallback={<div>{storeChannelFetchStatus[currentChannelId()]}</div>}
      >
        <Match when={storeChannelFetchStatus[currentChannelId()] === "LOADING"}>
          <Card class="py-3 px-5 flex items-center w-full gap-2">
            <SidebarTriggerWithDot />
            <span class={"shrink line-clamp-1"}>
              <p>ロード中...</p>
            </span>
          </Card>
        </Match>

        <Match
          when={storeChannelFetchStatus[currentChannelId()] === "AVAILABLE"}
        >
          <Card
            onClick={() => setModalManageOpen(true)}
            class="py-3 px-5 flex items-center w-full gap-2 cursor-pointer hover:bg-muted has-[button:hover]:bg-transparent has-[button:hover]:dark:bg-transparent"
          >
            <span class="shrink-0" onClick={(e) => e.stopPropagation()}>
              <SidebarTriggerWithDot />
            </span>

            {/* チャンネルの閲覧権限がある時の錠前アイコン */}
            <Show when={currentChannelInfo()?.ChannelViewableRole.length !== 0}>
              <HoverCard>
                <HoverCardTrigger>
                  <IconLock class={"shrink-0 cursor-help"} size={"18"} />
                </HoverCardTrigger>
                <HoverCardContent>
                  ロールによる閲覧制限がかかっているチャンネルです
                </HoverCardContent>
              </HoverCard>
            </Show>

            <span class={"shrink max-w-1/3 line-clamp-1"}>
              <p class={"truncate"}>{currentChannelInfo()?.name}</p>
            </span>
            <p class="text-gray-400 mx-1"> | </p>
            <span
              class={
                "shrink-[2] md:shrink max-w-1/2 line-clamp-1 md:max-w-full"
              }
            >
              <p class={"truncate"}>{currentChannelInfo()?.description}</p>
            </span>

            {/* ミュートトグル */}
            <div class="ml-auto shrink-0" onClick={(e) => e.stopPropagation()}>
              <HoverCard>
                <HoverCardTrigger>
                  <Button
                    size="icon"
                    variant="ghost"
                    onClick={toggleMute}
                    disabled={muteBusy()}
                    aria-label={
                      storeMutedChannels.ids.includes(currentChannelId())
                        ? "ミュート解除"
                        : "ミュート"
                    }
                  >
                    <Show
                      when={storeMutedChannels.ids.includes(currentChannelId())}
                      fallback={<IconBell size={"18"} />}
                    >
                      <IconBellOff size={"18"} />
                    </Show>
                  </Button>
                </HoverCardTrigger>
                <HoverCardContent>
                  <Show
                    when={storeMutedChannels.ids.includes(currentChannelId())}
                    fallback={<>このチャンネルをミュート</>}
                  >
                    このチャンネルのミュートを解除
                  </Show>
                </HoverCardContent>
              </HoverCard>
            </div>
          </Card>
        </Match>

        <Match
          when={storeChannelFetchStatus[currentChannelId()] === "NOT_FOUND"}
        >
          <Card class="py-3 px-5 flex items-center w-full gap-2">
            <SidebarTriggerWithDot />
            <span class={"shrink line-clamp-1"}>
              <p class="italic">チャンネルが見つかりません</p>
            </span>
          </Card>
        </Match>
      </Switch>
    </>
  );
}
