import { IconHash } from "@tabler/icons-solidjs";
import { createEffect, createSignal, For, on, Show } from "solid-js";
import { api } from "~/api";
import type { IChannel } from "~/types/Channel";
import { Badge } from "../ui/badge";

type TCompactChannel = Omit<IChannel, "ChannelViewableRole">;

export default function ChannelInputter(props: {
  onUpdate?: (channels: TCompactChannel[]) => void;
}) {
  const [channels, setChannels] = createSignal<TCompactChannel[]>([]);
  const [searchResult, setSearchResult] = createSignal<TCompactChannel[]>([]);
  const [query, setQuery] = createSignal("");

  const searchChannel = () => {
    if (query().length <= 1) {
      return;
    }

    api.channel
      .search({ query: query() })
      .then((r) => {
        console.log("ChannelInputter :: searchChannel : r", r);
        setSearchResult(r.data);
      })
      .catch((e) => console.error("e", e));
  };

  const bindChannel = (channelValue: TCompactChannel) => {
    setChannels((prev) => [...prev, channelValue]);
    setQuery("");
    setSearchResult([]);

    props.onUpdate?.(channels());
  };

  let boundary = false;
  const resetBoundaryFunc = () => {
    boundary = false;
    searchChannel();
  };
  let resetBoundaryTimeout = setTimeout(resetBoundaryFunc, 300);

  createEffect(
    on(query, (value) => {
      console.log(
        "ChannelInputter :: searchChannel(createEffect) : value",
        value,
      );

      if (boundary) {
        clearTimeout(resetBoundaryTimeout);
        resetBoundaryTimeout = setTimeout(resetBoundaryFunc, 300);
        return;
      }

      console.log(
        "ChannelInputter :: searchChannel(createEffect) : 検索します",
      );
      boundary = true;
      resetBoundaryTimeout = setTimeout(resetBoundaryFunc, 300);
    }),
  );

  //検索結果一覧表示に使う検索inputフォーカス値
  const [isFocused, setIsFocused] = createSignal(false);

  return (
    <div class="relative flex flex-wrap gap-2 p-2 border rounded-md">
      <For each={channels()}>
        {(channel, _) => <Badge variant={"outline"}>{channel.name}</Badge>}
      </For>

      <input
        type="text"
        onInput={(e) => setQuery(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (query() === "" && e.key === "Backspace") {
            setChannels((prev) => prev.slice(0, -1));
          }
        }}
        value={query()}
        class="bg-inherit focus-visible:outline-none grow max-w-1/2"
        onFocus={() => setIsFocused(true)}
        onBlur={() => setIsFocused(false)}
      />

      {/* チャンネル検索結果表示 */}
      <Show when={isFocused() && searchResult().length > 0}>
        <div class="absolute border rounded-md p-2 bg-background w-full top-full overflow-y-auto left-0 max-h-32 z-10 flex flex-col gap-1">
          <For each={searchResult()}>
            {(channel, _) => (
              <button
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  bindChannel(channel);
                }}
                class="p-2 hover:bg-border rounded-md w-full cursor-pointer flex items-center gap-2 text-truncate"
                type="button"
              >
                <IconHash class="text-current shrink-0" />
                <p class="shrink text-truncate text-ellipsis line-clamp-1">
                  {channel.name}
                </p>
              </button>
            )}
          </For>
        </div>
      </Show>
    </div>
  );
}
