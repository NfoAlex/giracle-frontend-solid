import { useNavigate } from "@solidjs/router";
import { createEffect, type JSX, on, Show } from "solid-js";
import { storeAppStatus } from "~/stores/AppStatus.store.ts";
import { useStoreHasNewMessage } from "~/stores/HasNewMessage.store.ts";

export default function AuthGuard(props: { children?: JSX.Element }) {
  const navi = useNavigate();

  //未認証ならログイン画面へ（loggedIn の変化を監視）
  createEffect(() => {
    if (storeAppStatus.loggedIn) return;
    navi(`/auth?redirect=${location.pathname}`);
  });

  //新着状態監視用
  createEffect(
    on(
      () => useStoreHasNewMessage.HasAnythingNew(),
      () => {
        //タブのテキストとfaviconを変更
        if (useStoreHasNewMessage.HasAnythingNew()) {
          document.title = "(*) Giracle";
          const link = document.getElementById("favicon") as HTMLLinkElement;
          if (link) link.href = "/favicon_dot.svg";
        } else {
          document.title = "Giracle";
          const link = document.getElementById("favicon") as HTMLLinkElement;
          if (link) link.href = "/favicon.svg";
        }
      },
    ),
  );

  return (
    <Show when={storeAppStatus.loggedIn} fallback={null}>
      <div class="w-full h-screen">{props.children}</div>
    </Show>
  );
}
