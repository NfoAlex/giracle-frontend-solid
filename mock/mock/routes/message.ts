import { Buffer } from "node:buffer";
import path from "node:path";
import type {
  IInbox,
  IMessage,
  IMessageFileAttached,
} from "../../../src/types/Message.ts";
import {
  binary,
  isBlankString,
  json,
  type MockRoute,
  obj,
  parseMultipart,
  text,
} from "../http.ts";
import {
  canViewChannel,
  hasRoleTerm,
  type IMockPin,
  type IMockReaction,
  isJoined,
  serializeMessage,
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

      if (isBlankString(content) && fileIds.length === 0) {
        text(ctx.res, 400, "Message is empty");
        return;
      }
      if (content.length > ctx.store.config.MessageMaxLength) {
        text(
          ctx.res,
          400,
          `Message is too long. Maximum length is ${ctx.store.config.MessageMaxLength}`,
        );
        return;
      }
      if (!isJoined(ctx.userId, channelId)) {
        text(ctx.res, 400, "You are not joined this channel");
        return;
      }

      const replied =
        replyingMessageId === null
          ? undefined
          : ctx.store.messages.find((m) => m.id === replyingMessageId);
      if (replyingMessageId !== null) {
        if (replied === undefined) {
          text(ctx.res, 400, "Replying message not found");
          return;
        }
        if (replied.channelId !== channelId) {
          text(ctx.res, 400, "Replying message not found in this channel");
          return;
        }
      }

      const attachedFiles: IMessageFileAttached[] = [];
      for (const fileId of fileIds) {
        const file = ctx.store.files[fileId];
        if (file === undefined) {
          text(ctx.res, 400, "Attached file not found");
          return;
        }
        if (
          file.userId !== ctx.userId ||
          file.channelId !== channelId ||
          file.messageId !== null
        ) {
          text(ctx.res, 400, "Invalid file attachment");
          return;
        }
        attachedFiles.push(file);
      }

      const id = uuid();
      for (const file of attachedFiles) {
        file.messageId = id;
      }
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
        MessageFileAttached: attachedFiles.map((f) => ({ ...f })),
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
      for (const match of content.matchAll(/@<([\w-]+)>/g)) {
        const uid = match[1];
        if (uid === ctx.userId || notified.has(uid)) continue;
        if (!isJoined(uid, channelId)) continue;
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

      if (
        replied !== undefined &&
        replied.userId !== ctx.userId &&
        !notified.has(replied.userId) &&
        isJoined(replied.userId, channelId)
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
      const nextContent = typeof b.message === "string" ? b.message : "";
      if (isBlankString(nextContent)) {
        text(ctx.res, 400, "Message is empty");
        return;
      }
      if (nextContent.length > ctx.store.config.MessageMaxLength) {
        text(
          ctx.res,
          400,
          `Message is too long. Maximum length is ${ctx.store.config.MessageMaxLength}`,
        );
        return;
      }
      const message = ctx.store.messages.find((m) => m.id === b.messageId);
      if (message === undefined) {
        text(ctx.res, 404, "Message not found");
        return;
      }
      if (message.userId !== ctx.userId) {
        text(ctx.res, 403, "You are not sender of this message");
        return;
      }
      if (message.content === nextContent) {
        text(ctx.res, 400, "Message is already same");
        return;
      }
      message.content = nextContent;
      message.isEdited = true;
      const serialized = serializeMessage(message, ctx.userId);
      ctx.hub.toChannel(
        message.channelId,
        "message::UpdateMessage",
        serialized,
      );
      json(ctx.res, "Message edited", serialized);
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
      if (
        message.userId !== ctx.userId &&
        !hasRoleTerm(ctx.userId, "manageServer")
      ) {
        text(ctx.res, 403, "You are not owner of this message");
        return;
      }
      for (const file of message.MessageFileAttached) {
        delete ctx.store.files[file.id];
        ctx.store.attachedFileBlobs.delete(file.id);
      }
      ctx.store.messages = ctx.store.messages.filter((m) => m.id !== messageId);
      ctx.store.reactions = ctx.store.reactions.filter(
        (r) => r.messageId !== messageId,
      );
      ctx.store.inbox = ctx.store.inbox.filter(
        (i) => i.messageId !== messageId,
      );
      ctx.store.pins = ctx.store.pins.filter((p) => p.messageId !== messageId);
      ctx.hub.toChannel(message.channelId, "message::MessageDeleted", {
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
      const channel = ctx.store.channels.find((c) => c.id === channelId);
      if (channel === undefined || !canViewChannel(ctx.userId, channel)) {
        text(ctx.res, 404, "Message not found");
        return;
      }
      const message = ctx.store.messages.find(
        (m) => m.id === messageId && m.channelId === channelId,
      );
      if (message === undefined) {
        text(ctx.res, 404, "Message not found");
        return;
      }
      const ownReactions = ctx.store.reactions.filter(
        (r) => r.messageId === messageId && r.userId === ctx.userId,
      );
      if (ownReactions.some((r) => r.emojiCode === emojiCode)) {
        text(ctx.res, 400, "You already reacted this message");
        return;
      }
      if (ownReactions.length >= 10) {
        text(ctx.res, 400, "You can't react more than 10 times");
        return;
      }
      const reaction: IMockReaction = {
        id: uuid(),
        userId: ctx.userId,
        channelId,
        messageId,
        emojiCode,
        reactedAt: new Date().toISOString(),
      };
      ctx.store.reactions.push(reaction);
      ctx.hub.toChannel(channelId, "message::AddReaction", reaction);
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
      if (!ctx.store.messages.some((m) => m.id === messageId)) {
        text(ctx.res, 404, "Message not found");
        return;
      }
      const index = ctx.store.reactions.findIndex(
        (r) =>
          r.messageId === messageId &&
          r.userId === ctx.userId &&
          r.emojiCode === emojiCode,
      );
      if (index === -1) {
        text(ctx.res, 404, "Reaction does not exist");
        return;
      }
      const [reaction] = ctx.store.reactions.splice(index, 1);
      ctx.hub.toChannel(
        reaction.channelId,
        "message::DeleteReaction",
        reaction,
      );
      json(ctx.res, "Reaction deleted", reaction);
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/message\/get-new$/,
    handler: (ctx) => {
      const data: Record<string, boolean> = {};
      const joinedChannelIds = ctx.store.joins
        .filter((j) => j.userId === ctx.userId)
        .map((j) => j.channelId);
      for (const channelId of joinedChannelIds) {
        const messages = ctx.store.messages.filter(
          (m) => m.channelId === channelId,
        );
        if (messages.length === 0) continue;
        const latest = Math.max(
          ...messages.map((m) => Date.parse(m.createdAt)),
        );
        const readTime = ctx.store.readTimes.find(
          (r) => r.userId === ctx.userId && r.channelId === channelId,
        );
        data[channelId] =
          readTime === undefined
            ? false
            : latest > Date.parse(readTime.readTime);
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
      if (!ctx.store.channels.some((c) => c.id === channelId)) {
        text(ctx.res, 404, "Channel not found");
        return;
      }
      const parsed = Date.parse(readTime);
      if (Number.isNaN(parsed)) {
        text(ctx.res, 400, "Invalid readTime");
        return;
      }
      const existing = ctx.store.readTimes.find(
        (r) => r.userId === ctx.userId && r.channelId === channelId,
      );
      if (existing !== undefined && Date.parse(existing.readTime) > parsed) {
        text(ctx.res, 400, "Read time is already newer");
        return;
      }
      const record = { userId: ctx.userId, channelId, readTime };
      if (existing === undefined) {
        ctx.store.readTimes.push(record);
      } else {
        existing.readTime = readTime;
      }
      ctx.hub.toUser(ctx.userId, "message::ReadTimeUpdated", record);
      json(ctx.res, "Updated read time", record);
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
      const before = ctx.store.inbox.length;
      ctx.store.inbox = ctx.store.inbox.filter(
        (i) => !(i.userId === ctx.userId && i.messageId === messageId),
      );
      if (ctx.store.inbox.length === before) {
        text(ctx.res, 404, "Inbox not found");
        return;
      }
      ctx.hub.toUser(ctx.userId, "inbox::Deleted", {
        messageId,
        type: "mention",
      });
      json(ctx.res, "Inbox read", messageId);
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/message\/inbox\/clear$/,
    handler: (ctx) => {
      ctx.store.inbox = ctx.store.inbox.filter((i) => i.userId !== ctx.userId);
      ctx.hub.toUser(ctx.userId, "inbox::Clear", null);
      json(ctx.res, "Inbox cleared", null);
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/message\/who-reacted$/,
    handler: (ctx) => {
      const messageId = ctx.url.searchParams.get("messageId") ?? "";
      const emojiCode = ctx.url.searchParams.get("emojiCode") ?? "";
      const rawCursor = Number(ctx.url.searchParams.get("cursor") ?? 1);
      const cursor =
        Number.isInteger(rawCursor) && rawCursor >= 1 ? rawCursor : 1;
      const message = ctx.store.messages.find((m) => m.id === messageId);
      if (message === undefined) {
        text(ctx.res, 400, "Message not found or is private");
        return;
      }
      const channel = ctx.store.channels.find(
        (c) => c.id === message.channelId,
      );
      if (channel === undefined || !canViewChannel(ctx.userId, channel)) {
        text(ctx.res, 400, "Message not found or is private");
        return;
      }
      const offset = (cursor - 1) * 30;
      const data = ctx.store.reactions
        .filter((r) => r.messageId === messageId && r.emojiCode === emojiCode)
        .slice(offset, offset + 30)
        .map((r) => r.userId);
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
      if (channelId !== null && channelId !== "") {
        const targetChannel = ctx.store.channels.find(
          (c) => c.id === channelId,
        );
        if (
          targetChannel === undefined ||
          !canViewChannel(ctx.userId, targetChannel)
        ) {
          text(ctx.res, 403, "You are not allowed to view this channel");
          return;
        }
      }
      // フロントは loadIndex を 1 始まりで送る
      const loadIndex = Number(q.get("loadIndex") ?? 1) || 1;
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
      const parts = parseMultipart(ctx.rawBody);
      const filePart = parts.find((p) => p.name === "file");
      const channelId =
        parts
          .find((p) => p.name === "channelId")
          ?.data.toString("utf8")
          .trim() ?? "";
      if (filePart === undefined) {
        text(ctx.res, 400, "File is required");
        return;
      }
      if (channelId === "" || !isJoined(ctx.userId, channelId)) {
        text(ctx.res, 400, "You are not joined to this channel");
        return;
      }
      if (filePart.data.length > ctx.store.config.MessageMaxFileSize) {
        text(ctx.res, 400, "File size is too large");
        return;
      }
      const id = uuid();
      const safeName = path
        .basename(filePart.filename ?? "uploaded-file")
        .replace(/[/\\]/g, "_");
      ctx.store.files[id] = {
        id,
        userId: ctx.userId,
        channelId,
        messageId: null,
        actualFileName: safeName,
        savedFileName: id,
        size: filePart.data.length,
        type: filePart.contentType,
      };
      ctx.store.attachedFileBlobs.set(id, {
        buffer: filePart.data,
        contentType: filePart.contentType,
      });
      json(ctx.res, "File uploaded", { fileId: { id } });
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/message\/url-thumbnail$/,
    handler: (ctx) => {
      binary(ctx.res, 200, PNG_1X1, "image/png", {
        "Cache-Control": "public, max-age=604800",
        "Content-Disposition": "attachment",
        "X-Content-Type-Options": "nosniff",
      });
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/message\/file\/([^/]+)$/,
    handler: (ctx) => {
      const fileId = ctx.params[0];
      const fileData = ctx.store.files[fileId];
      if (fileData === undefined) {
        text(ctx.res, 404, "File not found");
        return;
      }
      const channel = ctx.store.channels.find(
        (c) => c.id === fileData.channelId,
      );
      if (channel === undefined || !canViewChannel(ctx.userId, channel)) {
        text(ctx.res, 400, "This file is hidden in private channel");
        return;
      }
      const blob = ctx.store.attachedFileBlobs.get(fileId) ?? {
        buffer: PNG_1X1,
        contentType: fileData.type || "application/octet-stream",
      };
      binary(ctx.res, 200, blob.buffer, blob.contentType, {
        "Cache-Control": "private, max-age=604800",
        "Content-Disposition": "attachment",
        "X-Content-Type-Options": "nosniff",
      });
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
