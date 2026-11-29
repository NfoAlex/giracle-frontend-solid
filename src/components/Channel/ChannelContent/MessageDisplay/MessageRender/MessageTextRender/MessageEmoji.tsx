import { createResource, Show } from "solid-js";
import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from "~/components/ui/hover-card";
import {
  storeCustomEmoji,
  useStoreCustomEmoji,
} from "~/stores/CustomEmoji.store.ts";

/**
 * 本文中の :<code> をインライン絵文字で表示する
 * @param props code はコロンなしの絵文字コード
 */
export default function MessageEmoji(props: { code: string }) {
  // カスタム絵文字の追加・削除後にも再解決させるため length を source に含める
  const [emoji] = createResource(
    () => [props.code, storeCustomEmoji.length] as const,
    // 絵文字解決の失敗(IndexedDB障害等)は素テキスト表示にフォールバックさせる
    ([code]) => useStoreCustomEmoji.getEmoji(code).catch(() => null),
  );

  const plainText = () => `:<${props.code}>`;

  return (
    <Show when={emoji()} fallback={<span>{plainText()}</span>}>
      {(data) => {
        const emojiData = data();

        if ("url" in emojiData) {
          return (
            <HoverCard>
              <HoverCardTrigger>
                <img
                  src={emojiData.url}
                  alt={props.code}
                  class="mx-px inline-block h-5 w-5 align-[-0.15em]"
                />
              </HoverCardTrigger>
              <HoverCardContent class="flex items-center gap-2 w-fit max-w-1/3">
                <img
                  src={emojiData.url}
                  alt={props.code}
                  class="rounded mx-px inline-block h-10 w-10 align-[-0.15em]"
                />
                <code>{props.code}</code>
              </HoverCardContent>
            </HoverCard>
          );
        }

        return (
          <HoverCard>
            <HoverCardTrigger>
              <span
                class="mx-px inline-block h-4 w-4 text-center align-[-0.05em]"
                style="font-size:18px;"
              >
                {emojiData.unicode}
              </span>
            </HoverCardTrigger>
            <HoverCardContent class="flex items-center gap-2 w-fit max-w-1/3">
              <span class="inline-block text-center " style="font-size:24px;">
                {emojiData.unicode}
              </span>
              <code>{props.code}</code>
            </HoverCardContent>
          </HoverCard>
        );
      }}
    </Show>
  );
}
