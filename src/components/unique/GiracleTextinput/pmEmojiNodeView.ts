import type { Node as PMNode } from "prosemirror-model";
import type { NodeView } from "prosemirror-view";
import { useStoreCustomEmoji } from "~/stores/CustomEmoji.store.ts";

const IMG_CLASS = "h-5 w-5 inline-block align-[-0.15em]";
const UNICODE_CLASS = "h-5 w-5 inline-block text-center align-[-0.15em]";

/**
 * 入力欄の絵文字 atom を、本文表示(MessageEmoji)と同じ見た目で描く NodeView。
 * emojiDB の解決が非同期なので toDOM ではなくこちらで描画する。
 * 未知コード・解決失敗は素テキスト `:<code>` のまま。
 */
export function emojiNodeView(initialNode: PMNode): NodeView {
  const dom = document.createElement("span");
  dom.className = "mx-px inline-block align-[-0.15em]";
  dom.contentEditable = "false";

  let code = "";
  let requestId = 0;

  const paint = (nextCode: string) => {
    code = nextCode;
    const id = ++requestId;
    dom.textContent = `:<${nextCode}>`;
    dom.title = `:${nextCode}:`;

    useStoreCustomEmoji
      .getEmoji(nextCode)
      .then((emoji) => {
        if (id !== requestId || !emoji) return;
        dom.textContent = "";

        if ("url" in emoji) {
          const img = document.createElement("img");
          img.src = emoji.url;
          img.alt = nextCode;
          img.draggable = false;
          img.className = IMG_CLASS;
          dom.append(img);
          return;
        }

        const span = document.createElement("span");
        span.className = UNICODE_CLASS;
        span.style.fontSize = "18px";
        span.textContent = emoji.unicode;
        dom.append(span);
      })
      .catch(() => {
        // 素テキストのまま。キャッシュ側が失敗を捨てるので次の再解決は可能
      });
  };

  paint(initialNode.attrs.code);

  return {
    dom,
    // 非同期的に書き換えた子要素を doc 変更として PM に読ませない
    ignoreMutation: () => true,
    update: (node) => {
      if (node.type.name !== "emoji") return false;
      if (node.attrs.code !== code) paint(node.attrs.code);
      return true;
    },
  };
}
