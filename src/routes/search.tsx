import { A } from "@solidjs/router";
import { IconArrowRight, IconSearch } from "@tabler/icons-solidjs";
import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import { api } from "~/api/index.ts";
import MessageRender from "~/components/Channel/ChannelContent/MessageDisplay/MessageRender.tsx";
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
} from "~/components/ui/avatar.tsx";
import { Button } from "~/components/ui/button.tsx";
import { Card } from "~/components/ui/card.tsx";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select.tsx";
import { TextField, TextFieldInput } from "~/components/ui/text-field.tsx";
import BotBadge from "~/components/unique/BotBadge.tsx";
import SidebarTriggerWithDot from "~/components/unique/SidebarTriggerWithDot.tsx";
import UserinfoModalWrapper from "~/components/unique/UserinfoModalWrapper.tsx";
import { useStoreChannelInfo } from "~/stores/ChannelInfo.store.ts";
import { storeMyUserinfo } from "~/stores/MyUserinfo.store.ts";
import { useStoreUserinfo } from "~/stores/Userinfo.store.ts";
import type { IMessage } from "~/types/Message.ts";

const SEARCH_PAGE_SIZE = 30;
const CHANNEL_FILTER_ALL = "__all__";

type TSearchSortOrder = "asc" | "desc";
type TSearchFileFilter = "any" | "with_file" | "without_file";
const sortOptions: TSearchSortOrder[] = ["desc", "asc"];
const fileFilterOptions: TSearchFileFilter[] = [
  "any",
  "with_file",
  "without_file",
];
const sortLabels: Record<TSearchSortOrder, string> = {
  desc: "新しい順",
  asc: "古い順",
};
const fileFilterLabels: Record<TSearchFileFilter, string> = {
  any: "指定なし",
  with_file: "添付あり",
  without_file: "添付なし",
};

export default function Search() {
  const [query, setQuery] = createSignal("");
  const [searchResults, setSearchResults] = createSignal<IMessage[]>([]);
  const [searchedOnce, setSearchedOnce] = createSignal(false);
  const [loadIndex, setLoadIndex] = createSignal(1);
  const [processing, setProcessing] = createSignal(false);
  const [selectedChannelId, setSelectedChannelId] =
    createSignal(CHANNEL_FILTER_ALL);
  const [sortOrder, setSortOrder] = createSignal<TSearchSortOrder>("desc");
  const [fileFilter, setFileFilter] = createSignal<TSearchFileFilter>("any");
  const [lastFetchedRawCount, setLastFetchedRawCount] = createSignal(0);
  // 条件変更後に「もっと読み込む」で別条件を混ぜないため、直近検索条件を記録する
  const [lastSearchedConditionKey, setLastSearchedConditionKey] =
    createSignal("");

  const channelOptions = createMemo(() => [
    CHANNEL_FILTER_ALL,
    ...new Set(storeMyUserinfo.ChannelJoin.map((cj) => cj.channelId)),
  ]);

  createEffect(() => {
    if (!channelOptions().includes(selectedChannelId())) {
      setSelectedChannelId(CHANNEL_FILTER_ALL);
    }
  });

  const getChannelFilterLabel = (channelId: string): string => {
    if (channelId === CHANNEL_FILTER_ALL) return "すべてのチャンネル";
    return useStoreChannelInfo.directGetterChannelInfo(channelId).name;
  };

  const currentSearchCondition = createMemo(() => {
    return {
      content: query(),
      channelId:
        selectedChannelId() === CHANNEL_FILTER_ALL
          ? undefined
          : selectedChannelId(),
      sort: sortOrder(),
      hasFileAttachment:
        fileFilter() === "any" ? undefined : fileFilter() === "with_file",
    };
  });

  const currentSearchConditionKey = createMemo(() =>
    JSON.stringify(currentSearchCondition()),
  );

  const buildSearchParams = (nextLoadIndex: number) => {
    return {
      ...currentSearchCondition(),
      loadIndex: nextLoadIndex,
    };
  };

  const canLoadMore = () => {
    return (
      searchedOnce() &&
      lastFetchedRawCount() === SEARCH_PAGE_SIZE &&
      lastSearchedConditionKey() === currentSearchConditionKey()
    );
  };

  const searchIt = (insertMode: boolean = false) => {
    if (processing()) return;
    const nextLoadIndex = insertMode ? loadIndex() + 1 : 1;
    const searchConditionKey = currentSearchConditionKey();
    setProcessing(true);
    api.message
      .search(buildSearchParams(nextLoadIndex))
      .then((r) => {
        setLastFetchedRawCount(r.data.length);
        //システムメッセージを除外
        const result = r.data.filter((msg) => msg.userId !== "SYSTEM");

        //console.log("Search :: search :: r ->", r);
        //挿入かどうかで処理を分ける
        if (insertMode) {
          // offset ページングは新着で境界がずれて同一メッセージが再取得されるため id で排除する
          setSearchResults((prev) => {
            const seen = new Set(prev.map((m) => m.id));
            return [...prev, ...result.filter((m) => !seen.has(m.id))];
          });
          setLoadIndex(nextLoadIndex);
        } else {
          setLoadIndex(1); //リセット
          setSearchResults(result);
        }
        setLastSearchedConditionKey(searchConditionKey);
        setSearchedOnce(true);
      })
      .catch((e) => console.error("Search :: search :: e ->", e))
      .finally(() => setProcessing(false));
  };

  return (
    <div class="h-svh pt-2 px-2 overflow-y-hidden flex flex-col">
      <Card class="w-full py-3 px-5 flex items-center gap-2">
        <SidebarTriggerWithDot />
        <p>メッセージ検索</p>
      </Card>

      <span class="mx-auto w-full flex items-center gap-2 mt-2">
        <TextField class="grow">
          <TextFieldInput
            value={query()}
            placeholder="メッセージ文を検索"
            onChange={(e) => setQuery(e.currentTarget.value)}
            class="h-12 md:h-10"
          ></TextFieldInput>
        </TextField>

        <Button
          onClick={() => searchIt(false)}
          size={"icon"}
          class="md:w-10 md:h-10 h-12 w-12"
          disabled={processing()}
        >
          <IconSearch />
        </Button>
      </span>

      <div class="mt-2 grid grid-cols-1 md:grid-cols-3 gap-2">
        <Select
          options={channelOptions()}
          value={selectedChannelId()}
          onChange={(value) =>
            setSelectedChannelId(value ?? CHANNEL_FILTER_ALL)
          }
          itemComponent={(props) => (
            <SelectItem item={props.item}>
              {getChannelFilterLabel(props.item.rawValue)}
            </SelectItem>
          )}
        >
          <SelectTrigger aria-label="search-channel-filter">
            <SelectValue<string>>
              {(state) => (
                <p>
                  {getChannelFilterLabel(
                    state.selectedOption() ?? CHANNEL_FILTER_ALL,
                  )}
                </p>
              )}
            </SelectValue>
          </SelectTrigger>
          <SelectContent />
        </Select>

        <Select
          options={sortOptions}
          value={sortOrder()}
          onChange={(value) => value && setSortOrder(value)}
          itemComponent={(props) => (
            <SelectItem item={props.item}>
              {sortLabels[props.item.rawValue]}
            </SelectItem>
          )}
        >
          <SelectTrigger aria-label="search-sort-order">
            <SelectValue<TSearchSortOrder>>
              {(state) => <p>{sortLabels[state.selectedOption() ?? "desc"]}</p>}
            </SelectValue>
          </SelectTrigger>
          <SelectContent />
        </Select>

        <Select
          options={fileFilterOptions}
          value={fileFilter()}
          onChange={(value) => value && setFileFilter(value)}
          itemComponent={(props) => (
            <SelectItem item={props.item}>
              {fileFilterLabels[props.item.rawValue]}
            </SelectItem>
          )}
        >
          <SelectTrigger aria-label="search-file-filter">
            <SelectValue<TSearchFileFilter>>
              {(state) => (
                <p>{fileFilterLabels[state.selectedOption() ?? "any"]}</p>
              )}
            </SelectValue>
          </SelectTrigger>
          <SelectContent />
        </Select>
      </div>

      <hr class=" mt-2" />

      <div class="w-full grow overflow-y-auto pt-2 pb-4">
        <span class="flex flex-col gap-6 md:gap-2 overflow-y-auto overflow-x-hidden">
          {!searchedOnce() && (
            <p class="text-center">メッセージ文を検索してください。</p>
          )}
          {searchedOnce() && searchResults().length === 0 && (
            <p class="text-center">結果が見つかりませんでした...</p>
          )}
          <For each={searchResults()}>
            {(message) => (
              <Card class="p-3 flex flex-col gap-3">
                <span>
                  <UserinfoModalWrapper
                    userId={message.userId}
                    class="flex flex-row items-center gap-2 hover:underline"
                  >
                    <Avatar class="w-10 h-10">
                      <AvatarImage src={"/api/user/icon/" + message.userId} />
                      <AvatarFallback>
                        {
                          useStoreUserinfo.getterUserinfo(message.userId)
                            .name[0]
                        }
                      </AvatarFallback>
                    </Avatar>
                    <p>
                      {useStoreUserinfo.getterUserinfo(message.userId).name}
                    </p>
                    <Show
                      when={
                        useStoreUserinfo.getterUserinfo(message.userId).isBot
                      }
                    >
                      <BotBadge />
                    </Show>
                  </UserinfoModalWrapper>
                </span>
                <span class={"grow"}>
                  <MessageRender message={message} displayUserName={false} />
                </span>
                <hr />
                <div class="flex flex-row gap-2 items-center">
                  <span class="shrink-0 text-sm text-gray-500">
                    {new Date(message.createdAt).toLocaleString()}
                  </span>
                  <span>・</span>
                  <span class="shrink text-sm text-gray-500 truncate">
                    #
                    {
                      useStoreChannelInfo.directGetterChannelInfo(
                        message.channelId,
                      ).name
                    }
                  </span>

                  <Button
                    as={A}
                    href={`/app/channel/${message.channelId}/${message.id}`}
                    variant={"secondary"}
                    size={"icon"}
                    class="shrink-0 ml-auto"
                  >
                    <IconArrowRight />
                  </Button>
                </div>
              </Card>
            )}
          </For>

          {canLoadMore() && (
            <Button
              onClick={() => searchIt(true)}
              variant={"secondary"}
              disabled={processing()}
            >
              もっと読み込む
            </Button>
          )}
        </span>
      </div>
    </div>
  );
}
