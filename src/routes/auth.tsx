import { useNavigate, useSearchParams } from "@solidjs/router";
import { createSignal, onMount, Show } from "solid-js";
import { api } from "~/api/index.ts";
import Login from "~/components/Auth/Login.tsx";
import Register from "~/components/Auth/Register.tsx";
import { Button } from "~/components/ui/button.tsx";
import { Card, CardContent } from "~/components/ui/card.tsx";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "~/components/ui/tabs.tsx";
import { storeServerinfo } from "~/stores/Serverinfo.store.ts";
import InitLoad from "~/utils/InitLoad.ts";

export default function Auth() {
  const navi = useNavigate();
  const [searchParams] = useSearchParams<{
    redirect?: string;
    isKicked?: string;
  }>();

  //サーバー情報の取得状態管理用変数群
  const [tempServerinfoLoaded, setTempServerinfoLoaded] = createSignal(false);
  const [tempServerinfo, setTempServerinfo] = createSignal(storeServerinfo);
  const [errorFetchingServerinfo, setErrorFetchingServerinfo] =
    createSignal(false);

  //Cookie認証トライとサーバー情報取得
  const firstTrigger = async () => {
    setErrorFetchingServerinfo(false);
    setTempServerinfoLoaded(false);

    if (searchParams.isKicked === "1") {
      //キック直後の1回だけ自動検証を止める。以後のリロードは通常経路へ戻す
      const params = new URLSearchParams();
      if (searchParams.redirect) params.set("redirect", searchParams.redirect);
      const query = params.toString();
      navi(`/auth${query ? `?${query}` : ""}`, { replace: true });
    } else {
      //Token検証を試みる
      await api.user
        .verifyToken()
        .then((r) => {
          InitLoad(r.data.userId, true);
          //もともと行こうとしていた場所を指定
          const redirect = searchParams.redirect;
          if (
            typeof redirect === "string" &&
            redirect.startsWith("/") &&
            !redirect.startsWith("//")
          ) {
            navi(redirect);
          } else {
            navi("/app");
          }
        })
        .catch((_) => {
          console.error("auth :: Cookie認証失敗");
        });
    }

    //サーバー情報を取得(タイムアウトは api.server.config 側が担う)
    try {
      const r = await api.server.config();
      setTempServerinfo({ ...tempServerinfo(), ...r.data });
      setTempServerinfoLoaded(true);
      setErrorFetchingServerinfo(false);
    } catch (e) {
      console.error("Auth :: firstTrigger : e->", e);
      setErrorFetchingServerinfo(true);
    }
  };

  onMount(firstTrigger);

  return (
    <div class="py-5 px-2 max-w-[500px] w-full min-h-svh mx-auto flex flex-col gap-4 md:justify-center">
      <p class="text-2xl">{tempServerinfo().name || "Giracle"}</p>
      <Card class="w-full mx-auto py-4">
        <CardContent class="gap-3 p-6">
          {
            //情報取得エラー時の表示
            errorFetchingServerinfo() ? (
              <div class="flex flex-col gap-4">
                <p>
                  インスタンス情報を取得できませんでした。
                  しばらくしてからもう一度お試しください。
                </p>
                <Button onClick={firstTrigger} class="w-full">
                  再取得する
                </Button>
              </div>
            ) : (
              <Tabs defaultValue="login">
                <TabsList class="grid w-full grid-cols-2">
                  <TabsTrigger value="login">ログイン</TabsTrigger>
                  <TabsTrigger
                    value="register"
                    disabled={!tempServerinfo().RegisterAvailable}
                  >
                    新規登録
                  </TabsTrigger>
                </TabsList>
                <Show
                  when={tempServerinfoLoaded()}
                  fallback={<p class={"text-center"}>loading...</p>}
                >
                  <TabsContent value="login">
                    <Login />
                  </TabsContent>
                  <TabsContent value="register">
                    <Register />
                  </TabsContent>
                </Show>
              </Tabs>
            )
          }
        </CardContent>
      </Card>

      <Card class={"justify-self-end md:mt-auto p-4 px-4 flex items-center"}>
        <p class={"font-bold"}>Giracle</p>
        <p class={"ml-auto"}>
          {
            //@ts-expect-error: __VERSION__はvite.config.tsで定義されている
            __VERSION__
          }
        </p>
      </Card>
    </div>
  );
}
