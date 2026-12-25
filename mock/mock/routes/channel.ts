import type { IChannel } from "../../../src/types/Channel.ts";
import { json, type MockRoute, NAME_MAX_LENGTH, obj, text } from "../http.ts";
import {
  canViewChannel,
  channelMessages,
  isJoined,
  sendSystemMessage,
  serializeMessage,
  userById,
  uuid,
} from "../store.ts";

export const routes: MockRoute[] = [
  {
    method: "GET",
    pattern: /^\/api\/channel\/search$/,
    handler: (ctx) => {
      const query = ctx.url.searchParams.get("query") ?? "";
      const cursorChannelId = ctx.url.searchParams.get("cursorChannelId");
      if (query.length < 1 || query.length > 100) {
        text(ctx.res, 400, "Invalid query");
        return;
      }
      const viewable = ctx.store.channels.filter((c) =>
        canViewChannel(ctx.userId, c),
      );
      if (viewable.length === 0) {
        json(ctx.res, "Searched channels", []);
        return;
      }
      let cursorName: string | undefined;
      if (cursorChannelId !== null && cursorChannelId !== "") {
        const cursorCh = viewable.find((c) => c.id === cursorChannelId);
        if (cursorCh === undefined) {
          text(ctx.res, 400, "Cursor channel does not exist");
          return;
        }
        cursorName = cursorCh.name;
      }
      const prefix = query.toLowerCase();
      const sorted = viewable
        .filter((c) => c.name.toLowerCase().startsWith(prefix))
        .sort((a, b) =>
          a.name.localeCompare(b.name, undefined, { sensitivity: "accent" }),
        );
      const filtered =
        cursorName === undefined
          ? sorted
          : sorted.filter(
              (c) => c.name.toLowerCase() > cursorName.toLowerCase(),
            );
      json(ctx.res, "Searched channels", filtered.slice(0, 50));
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/channel\/list$/,
    handler: (ctx) => {
      const list = ctx.store.channels
        .filter((c) => canViewChannel(ctx.userId, c))
        .map(({ ChannelViewableRole: _, ...rest }) => rest);
      json(ctx.res, "Channel list ready", list);
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/channel\/get-info\/([^/]+)$/,
    handler: (ctx) => {
      const channel = ctx.store.channels.find((c) => c.id === ctx.params[0]);
      if (channel === undefined || !canViewChannel(ctx.userId, channel)) {
        text(ctx.res, 404, "Channel not found");
        return;
      }
      json(ctx.res, "Channel info ready", channel);
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/channel\/get-history\/([^/]+)$/,
    handler: (ctx) => {
      const channelId = ctx.params[0];
      const channel = ctx.store.channels.find((c) => c.id === channelId);
      // 実 backend は権限不足も存在不明と同じ 404
      if (channel === undefined || !canViewChannel(ctx.userId, channel)) {
        text(ctx.res, 404, "Channel not found");
        return;
      }
      const b = obj(ctx.body);
      const list = channelMessages(channelId); // 新しい順
      const rawLen = Number(b.fetchLength ?? 30);
      const fetchLength =
        Number.isFinite(rawLen) && rawLen >= 1
          ? Math.min(30, Math.floor(rawLen))
          : 30;
      const fetchDirection = b.fetchDirection === "newer" ? "newer" : "older";

      const messageTimeFrom =
        typeof b.messageTimeFrom === "string" && b.messageTimeFrom !== ""
          ? b.messageTimeFrom
          : undefined;
      if (
        messageTimeFrom !== undefined &&
        Number.isNaN(Date.parse(messageTimeFrom))
      ) {
        text(ctx.res, 400, "Invalid time format");
        return;
      }

      const messageIdFrom =
        typeof b.messageIdFrom === "string" && b.messageIdFrom !== ""
          ? b.messageIdFrom
          : undefined;
      let timeFrom: number | undefined;
      if (messageIdFrom !== undefined) {
        const cursorMsg = ctx.store.messages.find(
          (m) => m.id === messageIdFrom,
        );
        if (cursorMsg === undefined || cursorMsg.channelId !== channelId) {
          text(ctx.res, 404, "Message cursor position not found");
          return;
        }
        timeFrom = Date.parse(cursorMsg.createdAt);
      } else if (messageTimeFrom !== undefined) {
        timeFrom = Date.parse(messageTimeFrom);
      }

      const fetchNewer = fetchDirection === "newer" && timeFrom !== undefined;
      let history: typeof list;
      if (fetchNewer && timeFrom !== undefined) {
        const asc = [...list].reverse();
        history = asc
          .filter((m) => Date.parse(m.createdAt) >= timeFrom)
          .slice(0, fetchLength)
          .reverse();
      } else if (timeFrom !== undefined) {
        history = list
          .filter((m) => Date.parse(m.createdAt) <= timeFrom)
          .slice(0, fetchLength);
      } else {
        history = list.slice(0, fetchLength);
      }

      const oldest = list.at(-1);
      const newest = list[0];
      let atTop = false;
      let atEnd = false;
      if (fetchDirection === "newer") {
        if (history.length === 0 && oldest !== undefined) atTop = false;
        else if (history[0] !== undefined && oldest !== undefined) {
          atTop = oldest.id === history.at(-1)?.id;
        } else {
          atTop = true;
        }
        atEnd = history.length < fetchLength;
      } else {
        if (history.length === 0 && newest !== undefined) atEnd = false;
        else if (history[0] !== undefined && newest !== undefined) {
          atEnd = newest.id === history[0].id;
        } else {
          atEnd = true;
        }
        atTop = history.length < fetchLength;
      }

      const imageDimensions = Object.fromEntries(
        history
          .flatMap((m) => m.MessageFileAttached)
          .filter((f) => f.type.startsWith("image/"))
          .map((f) => [f.id, { width: 800, height: 600 }]),
      );

      json(ctx.res, "History fetched", {
        history: history.map((m) => serializeMessage(m, ctx.userId)),
        ImageDimensions: imageDimensions,
        atTop,
        atEnd,
      });
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/channel\/join$/,
    handler: (ctx) => {
      const channelId = String(obj(ctx.body).channelId ?? "");
      if (isJoined(ctx.userId, channelId)) {
        text(ctx.res, 400, "Already joined");
        return;
      }
      const channel = ctx.store.channels.find((c) => c.id === channelId);
      if (channel === undefined || !canViewChannel(ctx.userId, channel)) {
        text(ctx.res, 404, "Channel not found");
        return;
      }
      ctx.store.joins.push({ userId: ctx.userId, channelId });
      sendSystemMessage(channelId, ctx.userId, "CHANNEL_JOIN");
      ctx.hub.toUser(ctx.userId, "channel::Join", { channelId });
      json(ctx.res, "Channel joined", { channelId });
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/channel\/leave$/,
    handler: (ctx) => {
      const channelId = String(obj(ctx.body).channelId ?? "");
      if (!isJoined(ctx.userId, channelId)) {
        text(ctx.res, 404, "You are not joined this channel");
        return;
      }
      ctx.store.readTimes = ctx.store.readTimes.filter(
        (r) => !(r.userId === ctx.userId && r.channelId === channelId),
      );
      ctx.store.joins = ctx.store.joins.filter(
        (j) => !(j.userId === ctx.userId && j.channelId === channelId),
      );
      sendSystemMessage(channelId, ctx.userId, "CHANNEL_LEFT");
      ctx.hub.toUser(ctx.userId, "channel::Left", { channelId });
      json(ctx.res, "Channel left");
    },
  },
  {
    method: "PUT",
    pattern: /^\/api\/channel\/create$/,
    roleTerm: "manageChannel",
    handler: (ctx) => {
      const b = obj(ctx.body);
      const channelName =
        typeof b.channelName === "string" ? b.channelName : "";
      if (channelName.length < 1 || channelName.length > NAME_MAX_LENGTH) {
        text(ctx.res, 400, "Invalid channel name");
        return;
      }
      const channel: IChannel = {
        id: uuid(),
        name: channelName,
        description: typeof b.description === "string" ? b.description : "",
        createdUserId: ctx.userId,
        isArchived: false,
        ChannelViewableRole: [],
      };
      ctx.store.channels.push(channel);
      ctx.store.joins.push({ userId: ctx.userId, channelId: channel.id });
      json(ctx.res, "Channel created", { channelId: channel.id });
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/channel\/update$/,
    roleTerm: "manageChannel",
    handler: (ctx) => {
      const b = obj(ctx.body);
      const channelId = String(b.channelId ?? "");
      const channel = ctx.store.channels.find((c) => c.id === channelId);
      if (channel === undefined || !canViewChannel(ctx.userId, channel)) {
        text(ctx.res, 404, "Channel not found");
        return;
      }
      if (
        b.name === undefined &&
        b.description === undefined &&
        b.isArchived === undefined &&
        b.viewableRole === undefined
      ) {
        text(ctx.res, 400, "There is no data to update");
        return;
      }
      if (typeof b.name === "string" && b.name !== "") {
        if (b.name.length > NAME_MAX_LENGTH) {
          text(ctx.res, 400, "Channel name is too long");
          return;
        }
        channel.name = b.name;
      }
      if (typeof b.description === "string")
        channel.description = b.description;
      if (typeof b.isArchived === "boolean") channel.isArchived = b.isArchived;
      if (Array.isArray(b.viewableRole)) {
        const unique = [
          ...new Set(
            b.viewableRole.filter((r): r is string => typeof r === "string"),
          ),
        ];
        channel.ChannelViewableRole = unique.map((roleId) => ({ roleId }));
      }
      ctx.hub.broadcast("channel::UpdateChannel", channel);
      json(ctx.res, "Channel updated", channel);
    },
  },
  {
    method: "DELETE",
    pattern: /^\/api\/channel\/delete$/,
    roleTerm: "manageChannel",
    handler: (ctx) => {
      const channelId = String(obj(ctx.body).channelId ?? "");
      const index = ctx.store.channels.findIndex((c) => c.id === channelId);
      if (index === -1) {
        text(ctx.res, 404, "Channel not found");
        return;
      }
      const channel = ctx.store.channels[index];
      if (!canViewChannel(ctx.userId, channel)) {
        text(ctx.res, 404, "Channel not found");
        return;
      }
      ctx.hub.toChannel(channelId, "channel::Deleted", { channelId });
      ctx.store.channels.splice(index, 1);
      ctx.store.joins = ctx.store.joins.filter(
        (j) => j.channelId !== channelId,
      );
      ctx.store.readTimes = ctx.store.readTimes.filter(
        (r) => r.channelId !== channelId,
      );
      ctx.store.defaultJoinChannelIds = ctx.store.defaultJoinChannelIds.filter(
        (id) => id !== channelId,
      );
      const removed = ctx.store.messages.filter(
        (m) => m.channelId === channelId,
      );
      ctx.store.messages = ctx.store.messages.filter(
        (m) => m.channelId !== channelId,
      );
      ctx.store.reactions = ctx.store.reactions.filter(
        (r) => r.channelId !== channelId,
      );
      ctx.store.inbox = ctx.store.inbox.filter(
        (i) => i.Message.channelId !== channelId,
      );
      ctx.store.pins = ctx.store.pins.filter((p) => p.channelId !== channelId);
      for (const message of removed) {
        for (const file of message.MessageFileAttached) {
          delete ctx.store.files[file.id];
          ctx.store.attachedFileBlobs.delete(file.id);
        }
      }
      for (const [fid, f] of Object.entries(ctx.store.files)) {
        if (f.channelId === channelId) {
          delete ctx.store.files[fid];
          ctx.store.attachedFileBlobs.delete(fid);
        }
      }
      json(ctx.res, "Channel deleted");
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/channel\/invite$/,
    roleTerm: "manageChannel",
    handler: (ctx) => {
      const b = obj(ctx.body);
      const userId = String(b.userId ?? "");
      const channelId = String(b.channelId ?? "");
      if (!isJoined(ctx.userId, channelId)) {
        text(
          ctx.res,
          403,
          "You are not joined this channel or channel not found",
        );
        return;
      }
      if (userById(userId) === undefined) {
        text(ctx.res, 404, "User not found");
        return;
      }
      if (isJoined(userId, channelId)) {
        text(ctx.res, 400, "Already joined");
        return;
      }
      ctx.store.joins.push({ userId, channelId });
      sendSystemMessage(channelId, userId, "CHANNEL_INVITED");
      ctx.hub.toUser(userId, "channel::Join", { channelId });
      json(ctx.res, "User invited");
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/channel\/kick$/,
    roleTerm: "manageChannel",
    handler: (ctx) => {
      const b = obj(ctx.body);
      const userId = String(b.userId ?? "");
      const channelId = String(b.channelId ?? "");
      if (userId === ctx.userId) {
        text(ctx.res, 400, "You cannot kick yourself");
        return;
      }
      if (!isJoined(ctx.userId, channelId)) {
        text(ctx.res, 403, "You are not joined this channel");
        return;
      }
      ctx.store.readTimes = ctx.store.readTimes.filter(
        (r) => !(r.userId === userId && r.channelId === channelId),
      );
      ctx.store.joins = ctx.store.joins.filter(
        (j) => !(j.userId === userId && j.channelId === channelId),
      );
      sendSystemMessage(channelId, userId, "CHANNEL_KICKED");
      ctx.hub.toUser(userId, "channel::Left", { channelId });
      json(ctx.res, "User kicked");
    },
  },
];
