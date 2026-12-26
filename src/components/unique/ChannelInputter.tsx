import { createEffect, createSignal, For, on } from "solid-js";
import { IChannel } from "~/types/Channel";
import { Badge } from "../ui/badge";
import { api } from "~/api";

export default function ChannelInputter(props: { onUpdate?: () => void }) {
  const [channels, setChannels] = createSignal<
    Omit<IChannel, "ChannelViewableRole">[]
  >([]);
  const [query, setQuery] = createSignal("");

  const searchChannel = () => {
    if (query().length <= 1) {
      return;
    }

    api.channel
      .search({ query: query() })
      .then((r) => {
        console.log("ChannelInputter :: searchChannel : r", r);
        setChannels(r.data);
      })
      .catch((e) => console.error("e", e));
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
        resetBoundaryTimeout = setTimeout(resetBoundaryFunc, 200);
        return;
      }

      console.log(
        "ChannelInputter :: searchChannel(createEffect) : 検索します",
      );
      boundary = true;
      resetBoundaryTimeout = setTimeout(resetBoundaryFunc, 200);
    }),
  );

  return (
    <div class="flex flex-wrap gap-2 p-2 border rounded-md">
      <For each={channels()}>
        {(channel, _) => <Badge variant={"outline"}>{channel.name}</Badge>}
      </For>

      <input
        type="text"
        onInput={(e) => setQuery(e.currentTarget.value)}
        value={query()}
        class="bg-inherit focus-visible:outline-none"
      />
    </div>
  );
}
