/// <reference lib="webworker" />

type PushPayload = {
  title?: string;
  body?: string;
  icon?: string;
  badge?: string;
  tag?: string;
  data?: {
    type?: string;
    messageId?: string;
    channelId?: string;
    [key: string]: unknown;
  };
};

const sw = self as unknown as ServiceWorkerGlobalScope;

sw.addEventListener("install", () => {
  sw.skipWaiting();
});

sw.addEventListener("activate", (event) => {
  event.waitUntil(sw.clients.claim());
});

// PWA インストール要件を満たすための fetch ハンドラー(パススルー)
sw.addEventListener("fetch", () => {
  // 何もせずブラウザ既定処理に委ねる
});

const ALIVE_TIMEOUT_MS = 500;
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// タブへ WS の生存を問い合わせる。返信が無ければ(タブ無し/固まった)死んでいる扱い。
const isWsAlive = (client: Client): Promise<boolean> => {
  const { promise, resolve } = Promise.withResolvers<boolean>();
  const channel = new MessageChannel();
  const timer = setTimeout(() => {
    channel.port1.close();
    resolve(false);
  }, ALIVE_TIMEOUT_MS);

  channel.port1.onmessage = (ev) => {
    clearTimeout(timer);
    channel.port1.close();
    resolve((ev.data as { alive?: boolean } | null)?.alive === true);
  };

  client.postMessage({ type: "sw:ws-alive" }, [channel.port2]);

  return promise;
};

sw.addEventListener("push", (event) => {
  if (!event.data) return;

  let payload: PushPayload;
  try {
    payload = event.data.json();
  } catch {
    payload = { title: "Giracle", body: event.data.text() };
  }

  const { title, body, icon, badge, tag, data } = payload;
  const safeTitle = typeof title === "string" && title ? title : "Giracle";
  const safeBody = typeof body === "string" ? body : "";

  event.waitUntil(
    (async () => {
      // 同一 origin のタブが WS 接続を保っている間はそのタブが通知を出すので
      // SW 側は通知しない(二重通知防止)。WS が切れているタブしか無ければ通知する。
      const windowClients = (
        await sw.clients.matchAll({ type: "window", includeUncontrolled: true })
      ).filter((c) => {
        try {
          return new URL(c.url).origin === sw.location.origin;
        } catch {
          return false;
        }
      });
      const alive = await Promise.all(windowClients.map(isWsAlive));
      if (alive.some(Boolean)) return;

      await sw.registration.showNotification(safeTitle, {
        body: safeBody,
        icon: icon ?? "/favicon.svg",
        badge: badge ?? "/favicon.svg",
        tag,
        data,
      });
    })(),
  );
});

sw.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const channelId = (event.notification.data as { channelId?: string } | null)
    ?.channelId;
  const targetPath =
    channelId && UUID_RE.test(channelId) ? `/app/channel/${channelId}` : "/app";

  event.waitUntil(
    (async () => {
      const clientsList = await sw.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });

      for (const client of clientsList) {
        const url = new URL(client.url);
        if (url.origin === sw.location.origin) {
          await client.focus();
          if ("navigate" in client) {
            try {
              await (client as WindowClient).navigate(targetPath);
            } catch {
              // ignore
            }
          }
          return;
        }
      }

      if (sw.clients.openWindow) {
        await sw.clients.openWindow(targetPath);
      }
    })(),
  );
});
