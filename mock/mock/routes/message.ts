import { Buffer } from "node:buffer";
import type {
  IInbox,
  IMessage,
  IMessageFileAttached,
} from "../../../src/types/Message.ts";
import { json, type MockRoute, obj, parseMultipart, text } from "../http.ts";
import {
  canViewChannel,
  type IMockPin,
  serializeMessage,
  userById,
  uuid,
} from "../store.ts";

const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

export const routes: MockRoute[] = [
  {
    method: "POST",
    pattern: /^\/api\/message\/send$/,
    handler: (ctx) => {
      const b = obj(ctx.body);
      const channelId = String(b.channelId ?? "");
      const content = typeof b.message === "string" ? b.message : "";
      const replyingMessageId =
        typeof b.replyingMessageId === "string" && b.replyingMessageId !== ""
          ? b.replyingMessageId
          : null;
      const fileIds = Array.isArray(b.fileIds)
        ? b.fileIds.filter((f): f is string => typeof f === "string")
        : [];

      const id = uuid();
      const message: IMessage = {
        id,
        channelId,
        content,
        userId: ctx.userId,
        createdAt: new Date().toISOString(),
        isEdited: false,
        isPinned: false,
        isSystemMessage: false,
        replyingMessageId,
        MessageUrlPreview: [],
        MessageFileAttached: fileIds
          .map((fileId) => ctx.store.files[fileId])
          .filter((f): f is IMessageFileAttached => f !== undefined)
          .map((f) => ({ ...f, messageId: id, channelId })),
        reactionSummary: [],
      };
      ctx.store.messages.push(message);
      ctx.hub.toChannel(
        channelId,
        "message::SendMessage",
        serializeMessage(message, ""),
      );

      const happendAt = new Date().toISOString();
      const notified = new Set<string>();
      for (const match of content.matchAll(/@<([a-f0-9-]+)>/g)) {
        const uid = match[1];
        if (uid === ctx.userId || userById(uid) === undefined) continue;
        if (notified.has(uid)) continue;
        notified.add(uid);
        const inboxItem: IInbox = {
          type: "mention",
          userId: uid,
          messageId: message.id,
          Message: message,
          happendAt,
        };
        ctx.store.inbox.push(inboxItem);
        ctx.hub.toUser(uid, "inbox::Added", {
          type: "mention",
          message: serializeMessage(message, uid),
        });
      }

      const replied =
        replyingMessageId === null
          ? undefined
          : ctx.store.messages.find((m) => m.id === replyingMessageId);
      if (
        replied !== undefined &&
        replied.userId !== ctx.userId &&
        !notified.has(replied.userId)
      ) {
        ctx.store.inbox.push({
          type: "reply",
          userId: replied.userId,
          messageId: message.id,
          Message: message,
          happendAt,
        });
        ctx.hub.toUser(replied.userId, "inbox::Added", {
          type: "reply",
          message: serializeMessage(message, replied.userId),
        });
      }

      json(ctx.res, "Message sent", serializeMessage(message, ctx.userId));
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/message\/edit$/,
    handler: (ctx) => {
      const b = obj(ctx.body);
      const message = ctx.store.messages.find((m) => m.id === b.messageId);
      if (message === undefined) {
        text(ctx.res, 404, "Message not found");
        return;
      }
      if (typeof b.message === "string") message.content = b.message;
      message.isEdited = true;
      ctx.hub.toChannel(message.channelId, "message::UpdateMessage", {
        id: message.id,
        content: message.content,
        channelId: message.channelId,
        userId: message.userId,
        isEdited: true,
        MessageUrlPreview: [],
      });
      json(ctx.res, "Message edited", serializeMessage(message, ctx.userId));
    },
  },
  {
    method: "DELETE",
    pattern: /^\/api\/message\/delete$/,
    handler: (ctx) => {
      const messageId = String(obj(ctx.body).messageId ?? "");
      const message = ctx.store.messages.find((m) => m.id === messageId);
      if (message === undefined) {
        text(ctx.res, 404, "Message not found");
        return;
      }
      ctx.store.messages = ctx.store.messages.filter((m) => m.id !== messageId);
      ctx.store.reactions = ctx.store.reactions.filter(
        (r) => r.messageId !== messageId,
      );
      ctx.store.inbox = ctx.store.inbox.filter(
        (i) => i.messageId !== messageId,
      );
      ctx.store.pins = ctx.store.pins.filter((p) => p.messageId !== messageId);
      // 実 backend は GLOBAL へ publish する（未参加でも履歴保持者に削除を届ける）
      ctx.hub.broadcast("message::MessageDeleted", {
        messageId,
        channelId: message.channelId,
      });
      json(ctx.res, "Message deleted", messageId);
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/message\/emoji-reaction$/,
    handler: (ctx) => {
      const b = obj(ctx.body);
      const messageId = String(b.messageId ?? "");
      const channelId = String(b.channelId ?? "");
      const emojiCode = String(b.emojiCode ?? "");
      const existing = ctx.store.reactions.find(
        (r) =>
          r.messageId === messageId &&
          r.userId === ctx.userId &&
          r.emojiCode === emojiCode,
      );
      const reaction = existing ?? {
        id: uuid(),
        userId: ctx.userId,
        channelId,
        messageId,
        emojiCode,
      };
      if (existing === undefined) {
        ctx.store.reactions.push(reaction);
        ctx.hub.toChannel(channelId, "message::AddReaction", reaction);
      }
      json(ctx.res, "Message reacted.", reaction);
    },
  },
  {
    method: "DELETE",
    pattern: /^\/api\/message\/delete-emoji-reaction$/,
    handler: (ctx) => {
      const b = obj(ctx.body);
      const messageId = String(b.messageId ?? "");
      const emojiCode = String(b.emojiCode ?? "");
      const index = ctx.store.reactions.findIndex(
        (r) =>
          r.messageId === messageId &&
          r.userId === ctx.userId &&
          r.emojiCode === emojiCode,
      );
      if (index === -1) {
        text(ctx.res, 404, "Reaction not found");
        return;
      }
      const [reaction] = ctx.store.reactions.splice(index, 1);
      ctx.hub.toChannel(
        reaction.channelId,
        "message::DeleteReaction",
        reaction,
      );
      json(ctx.res, "Message reacted.", reaction);
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/message\/get-new$/,
    handler: (ctx) => {
      const data: Record<string, boolean> = {};
      for (const channel of ctx.store.channels) {
        const messages = ctx.store.messages.filter(
          (m) => m.channelId === channel.id,
        );
        if (messages.length === 0) continue;
        const readTime = ctx.store.readTimes.find(
          (r) => r.userId === ctx.userId && r.channelId === channel.id,
        );
        data[channel.id] =
          readTime === undefined
            ? true
            : messages.some(
                (m) => Date.parse(m.createdAt) > Date.parse(readTime.readTime),
              );
      }
      json(ctx.res, "Fetched news", data);
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/message\/read-time\/update$/,
    handler: (ctx) => {
      const b = obj(ctx.body);
      const channelId = String(b.channelId ?? "");
      const readTime = String(b.readTime ?? "");
      const existing = ctx.store.readTimes.find(
        (r) => r.userId === ctx.userId && r.channelId === channelId,
      );
      if (existing === undefined) {
        ctx.store.readTimes.push({ userId: ctx.userId, channelId, readTime });
      } else {
        existing.readTime = readTime;
      }
      ctx.hub.toUser(ctx.userId, "message::ReadTimeUpdated", {
        userId: ctx.userId,
        channelId,
        readTime,
      });
      json(ctx.res, "Message sent", {});
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/message\/read-time\/get$/,
    handler: (ctx) => {
      json(
        ctx.res,
        "Fetched read time",
        ctx.store.readTimes
          .filter((r) => r.userId === ctx.userId)
          .map((r) => ({
            userId: r.userId,
            channelId: r.channelId,
            readTime: r.readTime,
          })),
      );
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/message\/inbox$/,
    handler: (ctx) => {
      json(
        ctx.res,
        "Fetched inbox",
        ctx.store.inbox
          .filter((i) => i.userId === ctx.userId)
          .map((i) => ({
            ...i,
            Message: serializeMessage(i.Message, i.userId),
          })),
      );
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/message\/inbox\/read$/,
    handler: (ctx) => {
      const messageId = String(obj(ctx.body).messageId ?? "");
      ctx.store.inbox = ctx.store.inbox.filter(
        (i) => !(i.userId === ctx.userId && i.messageId === messageId),
      );
      json(ctx.res, "Inbox read", messageId);
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/message\/who-reacted$/,
    handler: (ctx) => {
      const messageId = ctx.url.searchParams.get("messageId");
      const emojiCode = ctx.url.searchParams.get("emojiCode");
      const data = [
        ...new Set(
          ctx.store.reactions
            .filter(
              (r) => r.messageId === messageId && r.emojiCode === emojiCode,
            )
            .map((r) => r.userId),
        ),
      ];
      json(ctx.res, "Fetched reactions", data);
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/message\/search$/,
    handler: (ctx) => {
      const q = ctx.url.searchParams;
      const content = q.get("content");
      const channelId = q.get("channelId");
      const userId = q.get("userId");
      const hasUrlPreview = q.get("hasUrlPreview");
      const hasFileAttachment = q.get("hasFileAttachment");
      const sort = q.get("sort");
      // フロントは loadIndex を 1 始まりで送る。ページサイズは src/routes/search.tsx と一致させる
      const loadIndex = Number(q.get("loadIndex") ?? 0) || 0;
      const offset = loadIndex > 0 ? (loadIndex - 1) * 30 : 0;
      const data = ctx.store.messages
        .filter((m) => {
          const channel = ctx.store.channels.find((c) => c.id === m.channelId);
          if (channel === undefined || !canViewChannel(ctx.userId, channel))
            return false;
          return (
            (content === null ||
              m.content.toLowerCase().includes(content.toLowerCase())) &&
            (channelId === null || m.channelId === channelId) &&
            (userId === null || m.userId === userId) &&
            (hasUrlPreview === null ||
              m.MessageUrlPreview.length > 0 === (hasUrlPreview === "true")) &&
            (hasFileAttachment === null ||
              m.MessageFileAttached.length > 0 ===
                (hasFileAttachment === "true"))
          );
        })
        .sort((a, b) => {
          const diff =
            new Date(a.createdAt).valueOf() - new Date(b.createdAt).valueOf();
          return sort === "asc" ? diff : -diff;
        })
        .slice(offset, offset + 30)
        .map((m) => serializeMessage(m, ctx.userId));
      json(ctx.res, "Searched messages", data);
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/message\/file\/upload$/,
    handler: (ctx) => {
      const id = uuid();
      const parts = parseMultipart(ctx.rawBody);
      const file = parts.find((p) => p.name === "file");
      ctx.store.files[id] = {
        id,
        userId: ctx.userId,
        channelId: "",
        messageId: null,
        actualFileName: file?.filename ?? "uploaded-file",
        savedFileName: id,
        size: file?.data.length ?? 0,
        type: file?.contentType ?? "application/octet-stream",
      };
      ctx.res.statusCode = 200;
      ctx.res.setHeader("Content-Type", "application/json; charset=utf-8");
      ctx.res.end(
        JSON.stringify({
          result: "success",
          message: "File uploaded",
          data: { fileId: { id } },
        }),
      );
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/message\/url-thumbnail$/,
    handler: (ctx) => {
      ctx.res.statusCode = 200;
      ctx.res.setHeader("Content-Type", "image/png");
      ctx.res.end(PNG_1X1);
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/message\/file\/([^/]+)$/,
    handler: (ctx) => {
      ctx.res.statusCode = 200;
      ctx.res.setHeader("Content-Type", "image/png");
      ctx.res.end(PNG_1X1);
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/message\/pin$/,
    handler: (ctx) => {
      const messageId = String(obj(ctx.body).messageId ?? "");
      const message = ctx.store.messages.find((m) => m.id === messageId);
      if (message === undefined) {
        text(ctx.res, 404, "Not found");
        return;
      }
      const channel = ctx.store.channels.find(
        (c) => c.id === message.channelId,
      );
      if (channel === undefined || !canViewChannel(ctx.userId, channel)) {
        text(ctx.res, 404, "Not found");
        return;
      }
      if (ctx.store.pins.some((p) => p.messageId === messageId)) {
        text(ctx.res, 400, "Already pinned");
        return;
      }
      const pin: IMockPin = {
        id: ctx.store.nextPinId++,
        messageId,
        channelId: message.channelId,
        pinnedBy: ctx.userId,
        createdAt: new Date().toISOString(),
      };
      ctx.store.pins.push(pin);
      ctx.hub.toChannel(message.channelId, "message::Pinned", {
        messageId,
        channelId: message.channelId,
      });
      json(ctx.res, "Message pinned", pin);
    },
  },
  {
    method: "DELETE",
    pattern: /^\/api\/message\/pin$/,
    handler: (ctx) => {
      const messageId = String(obj(ctx.body).messageId ?? "");
      const message = ctx.store.messages.find((m) => m.id === messageId);
      if (message === undefined) {
        text(ctx.res, 404, "Not found");
        return;
      }
      const channel = ctx.store.channels.find(
        (c) => c.id === message.channelId,
      );
      if (channel === undefined || !canViewChannel(ctx.userId, channel)) {
        text(ctx.res, 404, "Not found");
        return;
      }
      const index = ctx.store.pins.findIndex((p) => p.messageId === messageId);
      if (index === -1) {
        text(ctx.res, 400, "Message is not pinned");
        return;
      }
      const [pin] = ctx.store.pins.splice(index, 1);
      ctx.hub.toChannel(message.channelId, "message::Unpinned", {
        messageId,
        channelId: message.channelId,
      });
      json(ctx.res, "Message unpinned", pin);
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/message\/pin$/,
    handler: (ctx) => {
      const q = ctx.url.searchParams;
      const channelId = q.get("channelId");
      const channel =
        channelId === null || channelId === ""
          ? undefined
          : ctx.store.channels.find((c) => c.id === channelId);
      if (channel === undefined || !canViewChannel(ctx.userId, channel)) {
        text(ctx.res, 404, "Channel not found");
        return;
      }
      const rawLength = Number(q.get("fetchLength") ?? 30);
      const fetchLength =
        Number.isInteger(rawLength) && rawLength >= 1 && rawLength <= 30
          ? rawLength
          : 30;
      const cursorMessageId = q.get("cursorMessageId");
      if (cursorMessageId !== null) {
        const cursor = ctx.store.pins.find(
          (p) => p.messageId === cursorMessageId,
        );
        if (cursor === undefined || cursor.channelId !== channelId) {
          text(ctx.res, 404, "Message cursor position not found");
          return;
        }
      }
      const sorted = ctx.store.pins
        .filter((p) => p.channelId === channelId)
        .sort((a, b) => {
          const diff = Date.parse(b.createdAt) - Date.parse(a.createdAt);
          return diff !== 0 ? diff : b.id - a.id;
        });
      const start =
        cursorMessageId === null
          ? 0
          : sorted.findIndex((p) => p.messageId === cursorMessageId) + 1;
      const data = sorted.slice(start, start + fetchLength).flatMap((pin) => {
        const message = ctx.store.messages.find((m) => m.id === pin.messageId);
        return message === undefined
          ? []
          : [
              {
                ...serializeMessage(message, ctx.userId),
                isPinned: true,
                pinnedBy: pin.pinnedBy,
                pinnedAt: pin.createdAt,
              },
            ];
      });
      json(ctx.res, "Fetched pinned messages", data);
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/message\/([a-f0-9-]+)$/,
    handler: (ctx) => {
      const message = ctx.store.messages.find((m) => m.id === ctx.params[0]);
      if (message === undefined) {
        text(ctx.res, 404, "Message not found");
        return;
      }
      const channel = ctx.store.channels.find(
        (c) => c.id === message.channelId,
      );
      if (channel === undefined || !canViewChannel(ctx.userId, channel)) {
        text(ctx.res, 404, "Message not found");
        return;
      }
      json(ctx.res, "Fetched message", serializeMessage(message, ctx.userId));
    },
  },
];
