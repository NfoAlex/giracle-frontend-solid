import { createResource, Show } from "solid-js";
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
    ([code]) => useStoreCustomEmoji.getEmoji(code),
  );

  const plainText = () => `:<${props.code}>`;

  return (
    <Show when={emoji()} fallback={<span>{plainText()}</span>}>
      {(data) => {
        const emojiData = data();

        if ("url" in emojiData) {
          return (
            <img
              src={emojiData.url}
              alt={props.code}
              class="mx-px inline-block h-5 w-5 align-[-0.15em]"
            />
          );
        }

        return (
          <span
            class="mx-px inline-block h-4 w-4 text-center align-[-0.05em]"
            style="font-size:18px;"
          >
            {emojiData.unicode}
          </span>
        );
      }}
    </Show>
  );
}
