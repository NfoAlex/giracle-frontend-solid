import type {
  Server as HttpServer,
  IncomingMessage,
  ServerResponse,
} from "node:http";
import type { Plugin } from "vite";
import { cookieToken, type MockCtx, type MockRoute, text } from "./http.ts";
import { routes as botRoutes } from "./routes/bot.ts";
import { routes as channelRoutes } from "./routes/channel.ts";
import { routes as messageRoutes } from "./routes/message.ts";
import { routes as notificationRoutes } from "./routes/notification.ts";
import { routes as roleRoutes } from "./routes/role.ts";
import { routes as serverRoutes } from "./routes/server.ts";
import { routes as userRoutes } from "./routes/user.ts";
import {
  hasRoleTerm,
  hub,
  recordRequestLog,
  store,
  userById,
} from "./store.ts";
import { attachMockWs } from "./ws.ts";

const ROUTES: MockRoute[] = [
  ...userRoutes,
  ...roleRoutes,
  ...channelRoutes,
  ...messageRoutes,
  ...serverRoutes,
  ...botRoutes,
  ...notificationRoutes,
];

const readBody = async (
  req: IncomingMessage,
): Promise<{
  body: unknown;
  rawBody?: { buffer: Buffer; contentType: string };
}> => {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  if (chunks.length === 0) return { body: undefined };
  const buffer = Buffer.concat(chunks);
  const contentType = req.headers["content-type"] ?? "";
  if (contentType.includes("application/json")) {
    try {
      return { body: JSON.parse(buffer.toString("utf8")) };
    } catch {
      return { body: undefined };
    }
  }
  return { body: undefined, rawBody: { buffer, contentType } };
};

const handle = async (req: IncomingMessage, res: ServerResponse, url: URL) => {
  const method = req.method ?? "GET";
  let actorUserId: string | null = null;

  res.on("finish", () => {
    if (method === "OPTIONS" || res.statusCode === 429) return;
    recordRequestLog({
      userId: actorUserId,
      method,
      path: url.pathname.replace(/^\/api/, "") || "/",
      status: res.statusCode,
      createdAt: new Date().toISOString(),
    });
  });

  const { body, rawBody } = await readBody(req);

  const matched = ROUTES.map((route) => {
    if (route.method !== method) return undefined;
    const m = route.pattern.exec(url.pathname);
    return m === null ? undefined : { route, params: m.slice(1) };
  }).find((x) => x !== undefined);

  if (matched === undefined) {
    text(res, 404, "Not implemented in mock");
    return;
  }

  const token = cookieToken(req.headers.cookie) ?? "";
  const session =
    token !== "" ? store.sessions.find((s) => s.token === token) : undefined;

  let userId = "";
  if (!matched.route.public) {
    if (session === undefined) {
      text(res, 401, "Invalid token");
      return;
    }
    if (new Date(session.expiresAt).valueOf() <= Date.now()) {
      store.sessions = store.sessions.filter((s) => s.token !== session.token);
      text(res, 401, "Invalid token");
      return;
    }
    const user = userById(session.userId);
    if (user === undefined || user.isDeleted) {
      text(res, 401, "Invalid token");
      return;
    }
    if (user.isBanned) {
      text(res, 401, "User is banned");
      return;
    }
    userId = user.id;
    actorUserId = user.id;

    if (
      matched.route.roleTerm !== undefined &&
      !hasRoleTerm(userId, matched.route.roleTerm)
    ) {
      text(res, 401, "Role level not enough");
      return;
    }
  } else if (session !== undefined) {
    actorUserId = session.userId;
  }

  const ctx: MockCtx = {
    res,
    url,
    body,
    rawBody,
    params: matched.params,
    userId,
    token: session?.token ?? "",
    store,
    hub,
  };
  await matched.route.handler(ctx);
};

export default function mockApi(): Plugin {
  return {
    name: "giracle-mock-api",
    configureServer(server) {
      if (server.httpServer) {
        attachMockWs(server.httpServer as unknown as HttpServer, store);
      }

      server.middlewares.use((req, res, next) => {
        const url = new URL(req.url ?? "/", "http://localhost");
        if (!url.pathname.startsWith("/api/")) {
          next();
          return;
        }
        handle(req, res, url).catch((error) => {
          console.error("[mock] handler error", error);
          if (!res.headersSent) text(res, 500, String(error));
          else res.end();
        });
      });
    },
  };
}
