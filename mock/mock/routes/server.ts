import {
  binary,
  json,
  type MockRoute,
  makeSvg,
  obj,
  parseMultipart,
  text,
} from "../http.ts";
import { buildServerConfig, uuid } from "../store.ts";

const ALLOWED_IMAGE_TYPES = new Set(["image/png", "image/gif", "image/jpeg"]);
const MAX_BANNER_SIZE = 15 * 1024 * 1024;
const MAX_EMOJI_SIZE = 8 * 1024 * 1024;
const DAY_MS = 24 * 60 * 60 * 1000;

const toJstDateString = (date: Date) =>
  date.toLocaleDateString("sv-SE", { timeZone: "Asia/Tokyo" });

const jstMidnight = (dateStr: string) => new Date(`${dateStr}T00:00:00+09:00`);

export const routes: MockRoute[] = [
  {
    method: "GET",
    pattern: /^\/api\/server\/config$/,
    public: true,
    handler: (ctx) => {
      json(ctx.res, "Server config fetched", buildServerConfig());
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/server\/banner$/,
    public: true,
    handler: (ctx) => {
      if (ctx.store.serverBanner !== null) {
        binary(
          ctx.res,
          200,
          ctx.store.serverBanner.buffer,
          ctx.store.serverBanner.contentType,
        );
        return;
      }
      text(ctx.res, 404, "Banner not found");
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/server\/change-banner$/,
    roleTerm: "manageServer",
    handler: (ctx) => {
      const part = parseMultipart(ctx.rawBody).find((p) => p.name === "banner");
      if (part === undefined) {
        text(ctx.res, 400, "File type is invalid");
        return;
      }
      if (part.data.length > MAX_BANNER_SIZE) {
        text(ctx.res, 400, "File size is too large");
        return;
      }
      if (!ALLOWED_IMAGE_TYPES.has(part.contentType)) {
        text(ctx.res, 400, "File type is invalid");
        return;
      }
      ctx.store.serverBanner = {
        buffer: part.data,
        contentType: part.contentType,
      };
      json(ctx.res, "Server banner changed");
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/server\/change-info$/,
    roleTerm: "manageServer",
    handler: (ctx) => {
      const b = obj(ctx.body);
      const name = typeof b.name === "string" ? b.name : "";
      const introduction =
        typeof b.introduction === "string" ? b.introduction : "";
      if (name.length < 1 || introduction.length < 1) {
        text(ctx.res, 400, "Name and introduction are required");
        return;
      }
      ctx.store.config.name = name;
      ctx.store.config.introduction = introduction;
      const payload = buildServerConfig();
      ctx.hub.broadcast("server::ConfigUpdate", payload);
      json(ctx.res, "Server info updated", payload);
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/server\/change-config$/,
    roleTerm: "manageServer",
    handler: (ctx) => {
      const b = obj(ctx.body);
      if (typeof b.RegisterAvailable === "boolean") {
        ctx.store.config.RegisterAvailable = b.RegisterAvailable;
      }
      if (typeof b.RegisterInviteOnly === "boolean") {
        ctx.store.config.RegisterInviteOnly = b.RegisterInviteOnly;
      }
      if (typeof b.RegisterAnnounceChannelId === "string") {
        ctx.store.config.RegisterAnnounceChannelId =
          b.RegisterAnnounceChannelId;
      }
      if (typeof b.MessageMaxLength === "number") {
        ctx.store.config.MessageMaxLength = b.MessageMaxLength;
      }
      if (typeof b.MessageMaxFileSize === "number") {
        ctx.store.config.MessageMaxFileSize = b.MessageMaxFileSize;
      }
      if (typeof b.BotEnabled === "boolean") {
        ctx.store.config.BotEnabled = b.BotEnabled;
        if (!b.BotEnabled) {
          for (const bot of ctx.store.bots) {
            ctx.hub.disconnectUser(bot.remoteUserId);
          }
        }
      }
      if (Array.isArray(b.DefaultJoinChannel)) {
        ctx.store.defaultJoinChannelIds = b.DefaultJoinChannel.filter(
          (id): id is string => typeof id === "string",
        );
      }
      const payload = buildServerConfig();
      ctx.hub.broadcast("server::ConfigUpdate", payload);
      json(ctx.res, "Server config updated", payload);
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/server\/get-invite$/,
    roleTerm: "manageServer",
    handler: (ctx) => {
      json(ctx.res, "Server invites fetched", ctx.store.invites);
    },
  },
  {
    method: "PUT",
    pattern: /^\/api\/server\/create-invite$/,
    roleTerm: "manageServer",
    handler: (ctx) => {
      const b = obj(ctx.body);
      const inviteCode = typeof b.inviteCode === "string" ? b.inviteCode : "";
      if (inviteCode.length < 1) {
        text(ctx.res, 400, "Invite code is required");
        return;
      }
      if (ctx.store.invites.some((inv) => inv.inviteCode === inviteCode)) {
        text(ctx.res, 400, "Invite code already exists");
        return;
      }
      const rawMax = typeof b.maxUsage === "number" ? b.maxUsage : 5;
      const maxUsage = rawMax < -1 ? -1 : Math.min(9999, Math.floor(rawMax));
      const newInvite = {
        id: ctx.store.nextInviteId++,
        inviteCode,
        isActive: true,
        createdUserId: ctx.userId,
        usedCount: 0,
        maxUsage,
        createdAt: new Date().toISOString(),
      };
      ctx.store.invites.push(newInvite);
      json(ctx.res, "Server invite created", newInvite);
    },
  },
  {
    method: "DELETE",
    pattern: /^\/api\/server\/delete-invite$/,
    roleTerm: "manageServer",
    handler: (ctx) => {
      const inviteId = Number(obj(ctx.body).inviteId);
      const idx = ctx.store.invites.findIndex((inv) => inv.id === inviteId);
      if (idx !== -1) ctx.store.invites.splice(idx, 1);
      json(ctx.res, "Server invite deleted", { id: inviteId });
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/server\/custom-emoji$/,
    handler: (ctx) => {
      json(ctx.res, "Custom emojis fetched", ctx.store.customEmojis);
    },
  },
  {
    method: "PUT",
    pattern: /^\/api\/server\/custom-emoji\/upload$/,
    roleTerm: "manageEmoji",
    handler: (ctx) => {
      const parts = parseMultipart(ctx.rawBody);
      const emojiPart = parts.find((p) => p.name === "emoji");
      const code =
        parts.find((p) => p.name === "emojiCode")?.data.toString("utf8") ?? "";
      if (emojiPart === undefined) {
        text(ctx.res, 400, "File type is invalid");
        return;
      }
      if (emojiPart.data.length > MAX_EMOJI_SIZE) {
        text(ctx.res, 400, "Emoji's file size is too large");
        return;
      }
      if (!ALLOWED_IMAGE_TYPES.has(emojiPart.contentType)) {
        text(ctx.res, 400, "File type is invalid");
        return;
      }
      if (code.length < 1 || code.includes(" ")) {
        text(ctx.res, 400, "Emoji code cannot contain spaces");
        return;
      }
      if (/[^ -~]/.test(code)) {
        text(ctx.res, 400, "Emoji code cannot contain full-width characters");
        return;
      }
      if (ctx.store.customEmojis.some((e) => e.code === code)) {
        text(ctx.res, 400, "Emoji code already exists");
        return;
      }
      const emoji = {
        id: uuid(),
        code,
        uploadedUserId: ctx.userId,
      };
      ctx.store.customEmojis.push(emoji);
      ctx.store.customEmojiFiles.set(emoji.id, {
        buffer: emojiPart.data,
        contentType: emojiPart.contentType,
      });
      ctx.hub.broadcast("server::CustomEmojiUploaded", emoji);
      json(ctx.res, "Emoji uploaded", emoji);
    },
  },
  {
    method: "DELETE",
    pattern: /^\/api\/server\/custom-emoji\/delete$/,
    roleTerm: "manageEmoji",
    handler: (ctx) => {
      const code = String(obj(ctx.body).emojiCode ?? "");
      const index = ctx.store.customEmojis.findIndex((e) => e.code === code);
      if (index === -1) {
        text(ctx.res, 404, "Custom emoji not found");
        return;
      }
      const [emoji] = ctx.store.customEmojis.splice(index, 1);
      ctx.store.customEmojiFiles.delete(emoji.id);
      ctx.hub.broadcast("server::CustomEmojiDeleted", emoji);
      json(ctx.res, "Emoji deleted", emoji);
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/server\/custom-emoji\/([^/]+)$/,
    handler: (ctx) => {
      const code = ctx.params[0];
      const emoji = ctx.store.customEmojis.find((e) => e.code === code);
      if (emoji === undefined) {
        text(ctx.res, 404, "Custom emoji not found");
        return;
      }
      const stored = ctx.store.customEmojiFiles.get(emoji.id);
      if (stored !== undefined) {
        binary(ctx.res, 200, stored.buffer, stored.contentType, {
          "Cache-Control": "public, max-age=259200",
        });
        return;
      }
      binary(ctx.res, 200, makeSvg(64, 64, code.slice(0, 1)), "image/svg+xml", {
        "Cache-Control": "public, max-age=259200",
      });
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/server\/storage-usage$/,
    roleTerm: "manageServer",
    handler: (ctx) => {
      let totalSize = 0;
      for (const media of ctx.store.attachedFileBlobs.values()) {
        totalSize += media.buffer.length;
      }
      json(ctx.res, "Server storage usage fetched", totalSize);
    },
  },
  {
    method: "DELETE",
    pattern: /^\/api\/server\/delete-old-files$/,
    roleTerm: "manageServer",
    handler: (ctx) => {
      const rawDate = obj(ctx.body).deleteOlderThan;
      const olderThan = new Date(
        typeof rawDate === "string" || typeof rawDate === "number"
          ? rawDate
          : Number.NaN,
      );
      if (Number.isNaN(olderThan.getTime())) {
        text(ctx.res, 400, "Invalid date");
        return;
      }
      const threshold = olderThan.getTime();
      const targets: string[] = [];
      for (const [fid, f] of Object.entries(ctx.store.files)) {
        const msg =
          f.messageId !== null
            ? ctx.store.messages.find((m) => m.id === f.messageId)
            : undefined;
        if (msg !== undefined && Date.parse(msg.createdAt) < threshold) {
          targets.push(fid);
        }
      }
      const batch = targets.slice(0, 100);
      for (const fid of batch) {
        delete ctx.store.files[fid];
        ctx.store.attachedFileBlobs.delete(fid);
      }
      json(ctx.res, "Files deleted", { hasMoreFiles: targets.length > 100 });
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/server\/log$/,
    roleTerm: "manageServer",
    handler: (ctx) => {
      const q = ctx.url.searchParams;
      const targetDateParam = q.get("targetDate") ?? "";
      const targetDate = new Date(targetDateParam);
      if (targetDateParam === "" || Number.isNaN(targetDate.getTime())) {
        text(ctx.res, 400, "Invalid date");
        return;
      }
      const dashed = toJstDateString(targetDate);
      const dayStart = new Date(`${dashed}T00:00:00+09:00`).getTime();
      const dayEnd = new Date(`${dashed}T23:59:59.999+09:00`).getTime();

      const cursorLogId = q.get("cursorLogId");
      let cursorLog: (typeof ctx.store.requestLogs)[number] | undefined;
      if (cursorLogId !== null && cursorLogId !== "") {
        cursorLog = ctx.store.requestLogs.find((l) => l.id === cursorLogId);
        if (cursorLog === undefined) {
          text(ctx.res, 400, "Invalid cursorLogId");
          return;
        }
        const cursorMs = Date.parse(cursorLog.createdAt);
        if (cursorMs < dayStart || cursorMs > dayEnd) {
          text(ctx.res, 400, "cursorLogId is out of the target date range");
          return;
        }
      }

      let logs = ctx.store.requestLogs
        .filter((l) => {
          const ms = Date.parse(l.createdAt);
          return ms >= dayStart && ms <= dayEnd;
        })
        .sort((a, b) => {
          const diff = Date.parse(b.createdAt) - Date.parse(a.createdAt);
          return diff !== 0 ? diff : b.id.localeCompare(a.id);
        });

      if (cursorLog !== undefined) {
        const idx = logs.findIndex((l) => l.id === cursorLog.id);
        if (idx !== -1) logs = logs.slice(idx + 1);
      }

      json(ctx.res, "Fetched request logs", logs.slice(0, 50));
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/server\/log-group$/,
    roleTerm: "manageServer",
    handler: (ctx) => {
      const q = ctx.url.searchParams;
      const type = q.get("type");
      const userId = q.get("userId");
      const cursorLogDate = q.get("cursorLogDate");
      const includeFirstLogs = q.get("includeFirstLogs") === "true";

      const todayMidnight = jstMidnight(toJstDateString(new Date()));
      const weekStart =
        cursorLogDate !== null && cursorLogDate !== ""
          ? jstMidnight(cursorLogDate)
          : new Date(todayMidnight.getTime() - 6 * DAY_MS);
      const weekEndMs = weekStart.getTime() + 7 * DAY_MS;

      const buckets = new Map<
        string,
        {
          date: string;
          successCount: number;
          errorCount: number;
          otherCount: number;
        }
      >();
      for (let i = 0; i < 7; i++) {
        const dateStr = toJstDateString(
          new Date(weekStart.getTime() + i * DAY_MS),
        );
        buckets.set(dateStr, {
          date: dateStr,
          successCount: 0,
          errorCount: 0,
          otherCount: 0,
        });
      }

      for (const log of ctx.store.requestLogs) {
        const ms = Date.parse(log.createdAt);
        if (ms < weekStart.getTime() || ms >= weekEndMs) continue;
        if (userId !== null && userId !== "" && log.userId !== userId) continue;
        if (type === "success" && log.status !== 200) continue;
        if (type === "error" && log.status < 500) continue;
        const dateStr = toJstDateString(new Date(ms));
        const bucket = buckets.get(dateStr);
        if (bucket === undefined) continue;
        if (log.status === 200) bucket.successCount++;
        else if (log.status >= 500) bucket.errorCount++;
        else bucket.otherCount++;
      }

      const firstDayStart = weekStart.getTime();
      const firstDayEnd = firstDayStart + DAY_MS - 1;
      const firstDayLog = includeFirstLogs
        ? ctx.store.requestLogs
            .filter((l) => {
              const ms = Date.parse(l.createdAt);
              return ms >= firstDayStart && ms <= firstDayEnd;
            })
            .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
            .slice(0, 50)
        : undefined;

      json(ctx.res, "Fetched request log counts by day", {
        group: [...buckets.values()],
        firstDayLog,
      });
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/server\/bot\/set-approve$/,
    roleTerm: "manageServer",
    handler: (ctx) => {
      const b = obj(ctx.body);
      const botId = String(b.botId ?? "");
      const isApproved = Boolean(b.isApproved);
      const bot = ctx.store.bots.find((item) => item.id === botId);
      if (bot === undefined) {
        text(ctx.res, 404, "Bot not found");
        return;
      }
      bot.isApproved = isApproved;
      if (!bot.isApproved) {
        ctx.hub.disconnectUser(bot.remoteUserId);
      }
      const { tokenCode: _, ...publicBot } = bot;
      json(ctx.res, "Bot updated", publicBot);
    },
  },
];
