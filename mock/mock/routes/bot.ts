import { json, type MockRoute, obj, parseMultipart, text } from "../http.ts";
import { type IMockBot, type IMockUser, userById, uuid } from "../store.ts";

const ALLOWED_IMAGE_TYPES = new Set(["image/png", "image/gif", "image/jpeg"]);
const MAX_ICON_SIZE = 10 * 1024 * 1024;
const DUPLICATE_NAME_MESSAGE = "Requested name is used by other bot or user";

const serializeBotListItem = (bot: IMockBot, includeToken: boolean) => {
  const remoteUser = userById(bot.remoteUserId);
  const base = {
    id: bot.id,
    remoteUserId: bot.remoteUserId,
    createdBy: bot.createdBy,
    isApproved: bot.isApproved,
    createdAt: bot.createdAt,
    remoteUserName: remoteUser?.name ?? null,
  };
  return includeToken ? { ...base, tokenCode: bot.tokenCode } : base;
};

export const routes: MockRoute[] = [
  // 静的パス (/list, /all, /change-icon) は /:remoteUserId より前に置く
  {
    method: "GET",
    pattern: /^\/api\/bot\/list$/,
    handler: (ctx) => {
      const q = ctx.url.searchParams;
      const rawLength = Number(q.get("length") ?? 30);
      const length =
        Number.isFinite(rawLength) && rawLength >= 1
          ? Math.min(50, Math.floor(rawLength))
          : 30;
      const cursorBotId = q.get("cursorBotId");
      const query = q.get("query");

      let list = ctx.store.bots
        .filter((b) => b.createdBy === ctx.userId)
        .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));

      if (cursorBotId !== null && cursorBotId !== "") {
        const idx = list.findIndex((b) => b.id === cursorBotId);
        if (idx === -1) {
          text(ctx.res, 404, "Cursor bot not found");
          return;
        }
        list = list.slice(idx + 1);
      }
      if (query !== null && query !== "") {
        const prefix = query.toLowerCase();
        list = list.filter((b) =>
          (userById(b.remoteUserId)?.name ?? "")
            .toLowerCase()
            .startsWith(prefix),
        );
      }
      json(
        ctx.res,
        "Bot list fetched",
        list.slice(0, length).map((b) => serializeBotListItem(b, true)),
      );
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/bot\/all$/,
    roleTerm: "manageServer",
    handler: (ctx) => {
      const q = ctx.url.searchParams;
      const rawLength = Number(q.get("length") ?? 30);
      const length =
        Number.isFinite(rawLength) && rawLength >= 1
          ? Math.min(50, Math.floor(rawLength))
          : 30;
      const cursorBotId = q.get("cursorBotId");
      const query = q.get("query");

      let list = [...ctx.store.bots].sort(
        (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
      );

      if (cursorBotId !== null && cursorBotId !== "") {
        const idx = list.findIndex((b) => b.id === cursorBotId);
        if (idx === -1) {
          text(ctx.res, 404, "Cursor bot not found");
          return;
        }
        list = list.slice(idx + 1);
      }
      if (query !== null && query !== "") {
        const prefix = query.toLowerCase();
        list = list.filter((b) =>
          (userById(b.remoteUserId)?.name ?? "")
            .toLowerCase()
            .startsWith(prefix),
        );
      }
      json(
        ctx.res,
        "Bot list fetched",
        list.slice(0, length).map((b) => serializeBotListItem(b, false)),
      );
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/bot\/change-icon$/,
    handler: (ctx) => {
      const parts = parseMultipart(ctx.rawBody);
      const botId =
        parts
          .find((p) => p.name === "botId")
          ?.data.toString("utf8")
          .trim() ?? "";
      const iconPart = parts.find((p) => p.name === "icon");
      const bot = ctx.store.bots.find((b) => b.id === botId);
      if (bot === undefined) {
        text(ctx.res, 404, "Bot not found");
        return;
      }
      if (bot.createdBy !== ctx.userId) {
        text(ctx.res, 400, "This is not your bot");
        return;
      }
      if (iconPart === undefined) {
        text(ctx.res, 400, "File type is invalid");
        return;
      }
      if (iconPart.data.length > MAX_ICON_SIZE) {
        text(ctx.res, 400, "File size is too large");
        return;
      }
      if (!ALLOWED_IMAGE_TYPES.has(iconPart.contentType)) {
        text(ctx.res, 400, "File type is invalid");
        return;
      }
      ctx.store.userIcons.set(bot.remoteUserId, {
        buffer: iconPart.data,
        contentType: iconPart.contentType,
      });
      json(ctx.res, "Bot icon changed");
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/bot\/([^/]+)$/,
    handler: (ctx) => {
      const bot = ctx.store.bots.find((b) => b.remoteUserId === ctx.params[0]);
      if (bot === undefined) {
        text(ctx.res, 404, "Bot not found");
        return;
      }
      const { tokenCode: _, ...publicBot } = bot;
      json(ctx.res, "Bot info", publicBot);
    },
  },
  {
    method: "PUT",
    pattern: /^\/api\/bot$/,
    handler: (ctx) => {
      const b = obj(ctx.body);
      const name = typeof b.name === "string" ? b.name : "";
      const introduction =
        typeof b.introduction === "string" ? b.introduction : "";
      if (name.length < 1 || name.length > 32) {
        text(ctx.res, 400, "Invalid bot name");
        return;
      }
      if (introduction.length > 128) {
        text(ctx.res, 400, "Introduction is too long");
        return;
      }
      if (ctx.store.users.some((u) => u.name === name)) {
        text(ctx.res, 400, DUPLICATE_NAME_MESSAGE);
        return;
      }
      const now = new Date().toISOString();
      const remoteUser: IMockUser = {
        id: uuid(),
        name,
        isBanned: false,
        isBot: true,
        isDeleted: false,
        createdAt: now,
        selfIntroduction: introduction,
        ChannelJoin: [],
        RoleLink: [{ roleId: "BOT" }],
      };
      ctx.store.users.push(remoteUser);
      const bot: IMockBot = {
        id: uuid(),
        remoteUserId: remoteUser.id,
        createdBy: ctx.userId,
        tokenCode: `mock-bot-${uuid().replace(/-/g, "")}`,
        isApproved: false,
        createdAt: now,
      };
      ctx.store.bots.push(bot);
      json(ctx.res, "Bot created", {
        remoteUser: {
          id: remoteUser.id,
          name: remoteUser.name,
          isBot: remoteUser.isBot,
        },
        bot: serializeBotListItem(bot, true),
      });
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/bot$/,
    handler: (ctx) => {
      const b = obj(ctx.body);
      const botId = String(b.botId ?? "");
      const name = typeof b.name === "string" ? b.name : undefined;
      const selfIntroduction =
        typeof b.selfIntroduction === "string" ? b.selfIntroduction : undefined;
      if (name === undefined && selfIntroduction === undefined) {
        text(ctx.res, 400, "Name or self introduction is essential");
        return;
      }
      const bot = ctx.store.bots.find((item) => item.id === botId);
      if (bot === undefined) {
        text(ctx.res, 404, "Bot not found");
        return;
      }
      if (bot.createdBy !== ctx.userId) {
        text(ctx.res, 400, "This is not your bot");
        return;
      }
      const remoteUser = userById(bot.remoteUserId);
      if (remoteUser === undefined) {
        text(ctx.res, 404, "Bot not found");
        return;
      }
      const nameChanged = name !== undefined && name !== remoteUser.name;
      if (name !== undefined) {
        if (name.length < 2 || name.length > 32) {
          text(ctx.res, 400, "Invalid bot name");
          return;
        }
        if (
          ctx.store.users.some((u) => u.name === name && u.id !== remoteUser.id)
        ) {
          text(ctx.res, 400, DUPLICATE_NAME_MESSAGE);
          return;
        }
        remoteUser.name = name;
      }
      if (selfIntroduction !== undefined) {
        if (selfIntroduction.length > 128) {
          text(ctx.res, 400, "Self introduction is too long");
          return;
        }
        remoteUser.selfIntroduction = selfIntroduction;
      }
      if (nameChanged) {
        bot.isApproved = false;
        ctx.hub.disconnectUser(bot.remoteUserId);
      }
      json(ctx.res, "Bot user updated", remoteUser);
    },
  },
  {
    method: "DELETE",
    pattern: /^\/api\/bot$/,
    handler: (ctx) => {
      const botId = String(obj(ctx.body).botId ?? "");
      const idx = ctx.store.bots.findIndex((b) => b.id === botId);
      if (idx === -1 || ctx.store.bots[idx].createdBy !== ctx.userId) {
        text(ctx.res, 404, "Bot not found");
        return;
      }
      const [deleted] = ctx.store.bots.splice(idx, 1);
      const remoteUser = userById(deleted.remoteUserId);
      if (remoteUser !== undefined) {
        remoteUser.RoleLink = remoteUser.RoleLink.filter(
          (l) => l.roleId !== "BOT",
        );
        remoteUser.isDeleted = true;
      }
      ctx.hub.disconnectUser(deleted.remoteUserId);
      json(ctx.res, "Bot deleted");
    },
  },
];
