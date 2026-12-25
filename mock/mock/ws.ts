import type { Server as HttpServer } from "node:http";
import { WebSocket, WebSocketServer } from "ws";
import { cookieToken } from "./http.ts";
import { hub, type IMockStore, userById } from "./store.ts";

export function attachMockWs(httpServer: HttpServer, store: IMockStore) {
  const wss = new WebSocketServer({ noServer: true });
  const clients = new Map<WebSocket, string>();

  const sendPayload = (ws: WebSocket, signal: string, data: unknown) => {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ signal, data }));
    }
  };

  hub.broadcast = (signal, data) => {
    for (const ws of clients.keys()) sendPayload(ws, signal, data);
  };

  hub.toUser = (userId, signal, data) => {
    for (const [ws, id] of clients) {
      if (id === userId) sendPayload(ws, signal, data);
    }
  };

  // 実 backend は channel::<id> トピックへ publish するため、参加者だけへ送る
  hub.toChannel = (channelId, signal, data) => {
    for (const [ws, id] of clients) {
      if (store.joins.some((j) => j.userId === id && j.channelId === channelId))
        sendPayload(ws, signal, data);
    }
  };

  hub.disconnectUser = (userId) => {
    for (const [ws, id] of [...clients.entries()]) {
      if (id !== userId) continue;
      sendPayload(ws, "ERROR", "token not valid");
      ws.close();
      clients.delete(ws);
    }
    if (store.online.delete(userId)) {
      hub.broadcast("user::Disconnected", userId);
    }
  };

  httpServer.on("upgrade", (req, socket, head) => {
    const { pathname } = new URL(req.url ?? "/", "http://localhost");
    // Vite の HMR など他 upgrade は素通し。フロントは /api/ws へ接続する（/ws も互換維持）
    if (pathname !== "/api/ws" && pathname !== "/ws") return;

    wss.handleUpgrade(req, socket, head, (ws) => {
      const token = cookieToken(req.headers.cookie);
      const session = token
        ? store.sessions.find((s) => s.token === token)
        : undefined;
      if (session === undefined) {
        sendPayload(ws, "ERROR", "token not valid");
        ws.close();
        return;
      }

      if (new Date(session.expiresAt).valueOf() <= Date.now()) {
        store.sessions = store.sessions.filter((s) => s.token !== token);
        sendPayload(ws, "ERROR", "token is expired");
        ws.close();
        return;
      }

      const user = userById(session.userId);
      if (user === undefined || user.isBanned || user.isDeleted) {
        sendPayload(ws, "ERROR", "token not valid");
        ws.close();
        return;
      }

      const userId = user.id;
      clients.set(ws, userId);
      if (!store.online.has(userId)) {
        store.online.add(userId);
        hub.broadcast("user::Connected", userId);
      }

      ws.on("message", (raw) => {
        try {
          const parsed = JSON.parse(raw.toString()) as {
            signal?: string;
            data?: unknown;
          };
          if (parsed.signal === "ping") sendPayload(ws, "pong", "pong");
        } catch {
          // フロントは ping 以外送らないため無視
        }
      });

      ws.on("error", () => ws.close());

      ws.on("close", () => {
        clients.delete(ws);
        const stillOnline = [...clients.values()].includes(userId);
        if (!stillOnline && store.online.delete(userId)) {
          hub.broadcast("user::Disconnected", userId);
        }
      });
    });
  });
}
