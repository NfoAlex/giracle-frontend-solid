import { useNavigate } from "@solidjs/router";
import { createEffect, type JSX, on, onCleanup, Show } from "solid-js";
import { storeAppStatus } from "~/stores/AppStatus.store.ts";
import { useStoreHasNewMessage } from "~/stores/HasNewMessage.store.ts";

//タブのテキストとfaviconを新着状態に合わせる
const setTabBadge = (hasNew: boolean) => {
  document.title = hasNew ? "(*) Giracle" : "Giracle";
  const links = document.querySelectorAll<HTMLLinkElement>('link[rel~="icon"]');
  for (const link of links) {
    link.href = hasNew ? "/favicon_dot.svg" : "/favicon.svg";
  }
};

export default function AuthGuard(props: { children?: JSX.Element }) {
  const navi = useNavigate();

  //未認証ならログイン画面へ（loggedIn の変化のみを監視し、kicked の消費で再発火させない）
  createEffect(
    on(
      () => storeAppStatus.loggedIn,
      (loggedIn) => {
        if (loggedIn) return;
        const params = new URLSearchParams({ redirect: location.pathname });
        if (storeAppStatus.kicked) {
          params.set("isKicked", "1");
          storeAppStatus.kicked = false;
        }
        navi(`/auth?${params.toString()}`);
      },
    ),
  );

  //新着状態監視用
  createEffect(
    on(
      () => storeAppStatus.loggedIn && useStoreHasNewMessage.HasAnythingNew(),
      setTabBadge,
    ),
  );

  //ログアウト後も未読マークが残らないように戻す
  onCleanup(() => setTabBadge(false));

  return (
    <Show when={storeAppStatus.loggedIn} fallback={null}>
      <div class="w-full h-svh">{props.children}</div>
    </Show>
  );
}
