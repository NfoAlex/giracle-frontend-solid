import { json, type MockCtx, type MockRoute, obj, text } from "../http.ts";
import { canViewChannel } from "../store.ts";

const VALID_MODES = new Set(["off", "mention", "all"]);
const VALID_PLATFORMS = new Set(["web", "android", "ios"]);

const notificationOf = (ctx: MockCtx) => {
  const current = ctx.store.notifications[ctx.userId];
  if (current !== undefined) return current;
  return {
    userId: ctx.userId,
    enabled: true,
    mode: "mention" as const,
  };
};

export const routes: MockRoute[] = [
  {
    method: "GET",
    pattern: /^\/api\/notification\/vapid-public-key$/,
    public: true,
    handler: (ctx) => {
      text(ctx.res, 503, "Web push is not configured on this server");
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/notification\/config$/,
    handler: (ctx) => {
      json(ctx.res, "Fetched notification config", notificationOf(ctx));
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/notification\/config$/,
    handler: (ctx) => {
      const b = obj(ctx.body);
      if (
        b.mode !== undefined &&
        (typeof b.mode !== "string" || !VALID_MODES.has(b.mode))
      ) {
        text(ctx.res, 400, "Invalid mode");
        return;
      }
      const config = notificationOf(ctx);
      if (typeof b.enabled === "boolean") config.enabled = b.enabled;
      if (b.mode === "off" || b.mode === "mention" || b.mode === "all") {
        config.mode = b.mode;
      }
      ctx.store.notifications[ctx.userId] = config;
      json(ctx.res, "Updated notification config", config);
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/notification\/device\/register$/,
    handler: (ctx) => {
      const b = obj(ctx.body);
      const token = typeof b.token === "string" ? b.token : "";
      const platform = typeof b.platform === "string" ? b.platform : "";
      const keys =
        b.keys !== null && typeof b.keys === "object"
          ? (b.keys as { p256dh?: unknown; auth?: unknown })
          : undefined;
      if (token.length < 1) {
        text(ctx.res, 400, "Invalid token");
        return;
      }
      if (!VALID_PLATFORMS.has(platform)) {
        text(ctx.res, 400, "Invalid platform");
        return;
      }
      if (
        platform === "web" &&
        (typeof keys?.p256dh !== "string" ||
          keys.p256dh === "" ||
          typeof keys?.auth !== "string" ||
          keys.auth === "")
      ) {
        text(ctx.res, 400, "Missing keys for web platform");
        return;
      }
      const existing = ctx.store.notificationDevices.find(
        (d) => d.token === token,
      );
      if (existing !== undefined && existing.userId !== ctx.userId) {
        text(ctx.res, 403, "Cannot register another user's device");
        return;
      }
      if (existing !== undefined) {
        existing.platform = platform as "web" | "android" | "ios";
        existing.keys =
          keys !== undefined
            ? { p256dh: String(keys.p256dh), auth: String(keys.auth) }
            : undefined;
        existing.deviceName =
          typeof b.deviceName === "string" ? b.deviceName : undefined;
        json(ctx.res, "Device registered", { id: existing.id });
        return;
      }
      const device = {
        id: ctx.store.nextDeviceId++,
        userId: ctx.userId,
        token,
        platform: platform as "web" | "android" | "ios",
        keys:
          keys !== undefined
            ? { p256dh: String(keys.p256dh), auth: String(keys.auth) }
            : undefined,
        deviceName: typeof b.deviceName === "string" ? b.deviceName : undefined,
        createdAt: new Date().toISOString(),
      };
      ctx.store.notificationDevices.push(device);
      json(ctx.res, "Device registered", { id: device.id });
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/notification\/device\/unregister$/,
    handler: (ctx) => {
      const token = String(obj(ctx.body).token ?? "");
      const idx = ctx.store.notificationDevices.findIndex(
        (d) => d.token === token,
      );
      if (idx === -1) {
        text(ctx.res, 400, "Device not found");
        return;
      }
      if (ctx.store.notificationDevices[idx].userId !== ctx.userId) {
        text(ctx.res, 403, "Cannot unregister another user's device");
        return;
      }
      ctx.store.notificationDevices.splice(idx, 1);
      json(ctx.res, "Device unregistered", { token });
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/notification\/muted-channels$/,
    handler: (ctx) => {
      json(
        ctx.res,
        "Fetched muted channels",
        ctx.store.muted
          .filter((m) => m.userId === ctx.userId)
          .map((m) => ({ channelId: m.channelId, mutedAt: m.mutedAt })),
      );
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/notification\/mute-channel$/,
    handler: (ctx) => {
      const channelId = String(obj(ctx.body).channelId ?? "");
      const channel = ctx.store.channels.find((c) => c.id === channelId);
      if (channel === undefined || !canViewChannel(ctx.userId, channel)) {
        text(ctx.res, 404, "Channel not found");
        return;
      }
      const existing = ctx.store.muted.find(
        (m) => m.userId === ctx.userId && m.channelId === channelId,
      );
      const entry = existing ?? {
        userId: ctx.userId,
        channelId,
        mutedAt: new Date().toISOString(),
      };
      if (existing === undefined) ctx.store.muted.push(entry);
      json(ctx.res, "Channel muted", entry);
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/notification\/unmute-channel$/,
    handler: (ctx) => {
      const channelId = String(obj(ctx.body).channelId ?? "");
      ctx.store.muted = ctx.store.muted.filter(
        (m) => !(m.userId === ctx.userId && m.channelId === channelId),
      );
      json(ctx.res, "Channel unmuted", { channelId });
    },
  },
];
