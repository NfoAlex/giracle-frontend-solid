import {
  binary,
  clearTokenCookie,
  json,
  jsonError,
  type MockRoute,
  makeSvg,
  NAME_MAX_LENGTH,
  obj,
  parseMultipart,
  setTokenCookie,
  text,
} from "../http.ts";
import {
  canViewChannel,
  getUserRoleLevel,
  type IMockSession,
  type IMockUser,
  isJoined,
  publicUser,
  SYSTEM_USER_ID,
  sendSystemMessage,
  userById,
  uuid,
} from "../store.ts";

const ALLOWED_IMAGE_TYPES = new Set(["image/png", "image/gif", "image/jpeg"]);
const MAX_MEDIA_SIZE = 10 * 1024 * 1024;
const SESSION_TTL_MS = 15 * 24 * 60 * 60 * 1000;

const holdsHostRole = (userId: string) =>
  userById(userId)?.RoleLink.some((l) => l.roleId === "HOST") ?? false;

const createSession = (userId: string): IMockSession => {
  const now = Date.now();
  return {
    token: uuid().replace(/-/g, "") + uuid().replace(/-/g, ""),
    id: 0,
    name: "web",
    userId,
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + SESSION_TTL_MS).toISOString(),
  };
};

export const routes: MockRoute[] = [
  {
    method: "POST",
    pattern: /^\/api\/user\/sign-in$/,
    public: true,
    handler: (ctx) => {
      const b = obj(ctx.body);
      const username = typeof b.username === "string" ? b.username : "";
      const password = typeof b.password === "string" ? b.password : "";
      if (username.length < 1 || password.length < 4) {
        jsonError(ctx.res, 400, "Auth info is incorrect");
        return;
      }
      const user = ctx.store.users.find((u) => u.name === username);
      if (user === undefined) {
        jsonError(ctx.res, 400, "Auth info is incorrect");
        return;
      }
      if (user.isDeleted) {
        jsonError(ctx.res, 401, "User is deleted");
        return;
      }
      if (user.isBanned) {
        jsonError(ctx.res, 401, "User is banned");
        return;
      }
      if (user.isBot) {
        jsonError(ctx.res, 401, "You cannot login as bot user");
        return;
      }
      if (ctx.store.passwords[user.id] !== password) {
        jsonError(ctx.res, 400, "Auth info is incorrect");
        return;
      }
      const session = createSession(user.id);
      session.id = ctx.store.nextSessionId++;
      ctx.store.sessions.push(session);
      setTokenCookie(ctx.res, session.token);
      json(ctx.res, `Signed in as ${user.name}`, { userId: user.id });
    },
  },
  {
    method: "PUT",
    pattern: /^\/api\/user\/sign-up$/,
    public: true,
    handler: (ctx) => {
      const b = obj(ctx.body);
      const name = typeof b.username === "string" ? b.username : "";
      const password = typeof b.password === "string" ? b.password : "";
      const inviteCode =
        typeof b.inviteCode === "string" && b.inviteCode !== ""
          ? b.inviteCode
          : undefined;

      if (name.length < 1 || name.length > NAME_MAX_LENGTH) {
        jsonError(ctx.res, 400, "Invalid username");
        return;
      }
      if (password.length < 4) {
        jsonError(ctx.res, 400, "Password must be at least 4 characters");
        return;
      }

      const isFirstUser =
        ctx.store.users.filter((u) => u.id !== SYSTEM_USER_ID).length === 0;
      const needsInvite = !isFirstUser && ctx.store.config.RegisterInviteOnly;

      if (!ctx.store.config.RegisterAvailable && !isFirstUser) {
        jsonError(ctx.res, 400, "User registration is disabled");
        return;
      }

      const invite = needsInvite
        ? ctx.store.invites.find((inv) => inv.inviteCode === inviteCode)
        : undefined;
      if (needsInvite) {
        if (inviteCode === undefined || invite === undefined) {
          jsonError(ctx.res, 400, "Invite code is invalid");
          return;
        }
      }

      if (ctx.store.users.some((u) => u.name === name)) {
        jsonError(ctx.res, 400, "User already exists");
        return;
      }

      if (invite !== undefined) {
        if (invite.maxUsage !== -1 && invite.usedCount >= invite.maxUsage) {
          jsonError(ctx.res, 400, "Invite code reached maximum limit");
          return;
        }
        invite.usedCount++;
      }

      const user: IMockUser = {
        id: uuid(),
        name,
        isBanned: false,
        isBot: false,
        isDeleted: false,
        createdAt: new Date().toISOString(),
        selfIntroduction: `こんにちは、${name}です。`,
        ChannelJoin: [],
        RoleLink: [{ roleId: isFirstUser ? "HOST" : "MEMBER" }],
      };
      ctx.store.users.push(user);
      ctx.store.passwords[user.id] = password;

      for (const channelId of ctx.store.defaultJoinChannelIds) {
        if (ctx.store.channels.some((c) => c.id === channelId)) {
          ctx.store.joins.push({ userId: user.id, channelId });
        }
      }

      const announceChannelId = ctx.store.config.RegisterAnnounceChannelId;
      const targetChannelId =
        announceChannelId !== "" &&
        ctx.store.channels.some((c) => c.id === announceChannelId)
          ? announceChannelId
          : ctx.store.channels[0]?.id;
      if (targetChannelId !== undefined) {
        sendSystemMessage(targetChannelId, user.id, "WELCOME");
      }

      json(ctx.res, "User created");
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/user\/sign-out$/,
    handler: (ctx) => {
      if (ctx.token === "") {
        text(ctx.res, 400, "No token provided");
        return;
      }
      ctx.store.sessions = ctx.store.sessions.filter(
        (s) => s.token !== ctx.token,
      );
      clearTokenCookie(ctx.res);
      json(ctx.res, "Signed out");
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/user\/verify-token$/,
    handler: (ctx) => {
      json(ctx.res, "Token is valid", { userId: ctx.userId });
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/user\/get-online$/,
    handler: (ctx) => {
      json(ctx.res, "Fetched online user list", [...ctx.store.online]);
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/user\/list$/,
    handler: (ctx) => {
      const q = ctx.url.searchParams;
      const rawLength = Number(q.get("length") ?? 30);
      const length =
        Number.isFinite(rawLength) && rawLength >= 1
          ? Math.min(50, Math.floor(rawLength))
          : 30;
      const username = q.get("username");
      const joinedChannel = q.get("joinedChannel");
      const cursorUserId = q.get("cursorUserId");

      if (joinedChannel !== null && joinedChannel !== "") {
        const channel = ctx.store.channels.find((c) => c.id === joinedChannel);
        if (channel === undefined || !canViewChannel(ctx.userId, channel)) {
          text(
            ctx.res,
            403,
            "You can't search this channel due to visibility restrictions",
          );
          return;
        }
      }

      if (cursorUserId === SYSTEM_USER_ID) {
        text(ctx.res, 404, "Cursor user not found");
        return;
      }

      let users = ctx.store.users.filter(
        (u) => u.id !== SYSTEM_USER_ID && !u.isDeleted,
      );

      if (cursorUserId !== null && cursorUserId !== "") {
        const cursorIdx = users.findIndex((u) => u.id === cursorUserId);
        if (cursorIdx === -1) {
          text(ctx.res, 404, "Cursor user not found");
          return;
        }
        users = users.slice(cursorIdx + 1);
      }

      if (username !== null && username !== "") {
        const prefix = username.toLowerCase();
        users = users.filter((u) => u.name.toLowerCase().startsWith(prefix));
      }
      if (joinedChannel !== null && joinedChannel !== "") {
        users = users.filter((u) => isJoined(u.id, joinedChannel));
      }

      json(
        ctx.res,
        "User list",
        users.slice(0, length).map((u) => publicUser(u, ctx.userId)),
      );
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/user\/info\/([^/]+)$/,
    handler: (ctx) => {
      const user = userById(ctx.params[0]);
      if (user === undefined) {
        text(ctx.res, 404, "User not found");
        return;
      }
      json(ctx.res, "User info", publicUser(user, ctx.userId));
    },
  },
  {
    method: "GET",
    // ログイン直後は id が空のままアイコンを要求されるため空 id も受ける
    pattern: /^\/api\/user\/icon\/([^/]*)$/,
    handler: (ctx) => {
      const targetId = ctx.params[0];
      const stored = ctx.store.userIcons.get(targetId);
      if (stored !== undefined) {
        binary(ctx.res, 200, stored.buffer, stored.contentType, {
          "Cache-Control": "public, max-age=86400, immutable",
        });
        return;
      }
      const initial = userById(targetId)?.name.slice(0, 1) ?? "?";
      binary(ctx.res, 200, makeSvg(128, 128, initial), "image/svg+xml");
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/user\/banner\/([^/]*)$/,
    handler: (ctx) => {
      const targetId = ctx.params[0];
      const stored = ctx.store.userBanners.get(targetId);
      if (stored === undefined) {
        text(ctx.res, 404, "User banner not found");
        return;
      }
      binary(ctx.res, 200, stored.buffer, stored.contentType, {
        "Cache-Control": "public, max-age=86400, immutable",
      });
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/user\/change-icon$/,
    handler: (ctx) => {
      const part = parseMultipart(ctx.rawBody).find((p) => p.name === "icon");
      if (part === undefined) {
        text(ctx.res, 400, "File type is invalid");
        return;
      }
      if (part.data.length > MAX_MEDIA_SIZE) {
        text(ctx.res, 400, "File size is too large");
        return;
      }
      if (!ALLOWED_IMAGE_TYPES.has(part.contentType)) {
        text(ctx.res, 400, "File type is invalid");
        return;
      }
      ctx.store.userIcons.set(ctx.userId, {
        buffer: part.data,
        contentType: part.contentType,
      });
      json(ctx.res, "Icon changed");
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/user\/change-banner$/,
    handler: (ctx) => {
      const part = parseMultipart(ctx.rawBody).find((p) => p.name === "banner");
      if (part === undefined) {
        text(ctx.res, 400, "File type is invalid");
        return;
      }
      if (part.data.length > MAX_MEDIA_SIZE) {
        text(ctx.res, 400, "File size is too large");
        return;
      }
      if (!ALLOWED_IMAGE_TYPES.has(part.contentType)) {
        text(ctx.res, 400, "File type is invalid");
        return;
      }
      ctx.store.userBanners.set(ctx.userId, {
        buffer: part.data,
        contentType: part.contentType,
      });
      json(ctx.res, "Banner changed");
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/user\/change-password$/,
    handler: (ctx) => {
      const b = obj(ctx.body);
      const currentPassword =
        typeof b.currentPassword === "string" ? b.currentPassword : "";
      const newPassword =
        typeof b.newPassword === "string" ? b.newPassword : "";
      if (currentPassword.length < 4 || newPassword.length < 4) {
        text(ctx.res, 400, "Password must be at least 4 characters");
        return;
      }
      if (ctx.store.passwords[ctx.userId] !== currentPassword) {
        jsonError(ctx.res, 401, "Current password is incorrect");
        return;
      }
      ctx.store.passwords[ctx.userId] = newPassword;
      ctx.store.sessions = ctx.store.sessions.filter(
        (s) => s.userId !== ctx.userId || s.token === ctx.token,
      );
      json(ctx.res, "Password changed");
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/user\/profile-update$/,
    handler: (ctx) => {
      const user = userById(ctx.userId);
      if (user === undefined) {
        text(ctx.res, 404, "User not found");
        return;
      }
      const b = obj(ctx.body);
      if (typeof b.name === "string") {
        if (b.name.length < 1 || b.name.length > NAME_MAX_LENGTH) {
          text(ctx.res, 400, "Invalid name");
          return;
        }
        const dup = ctx.store.users.find(
          (u) => u.name === b.name && u.id !== user.id,
        );
        if (dup !== undefined) {
          text(ctx.res, 400, "User already exists");
          return;
        }
        user.name = b.name;
      }
      if (typeof b.selfIntroduction === "string") {
        if (b.selfIntroduction.length > 128) {
          text(ctx.res, 400, "Self introduction is too long");
          return;
        }
        user.selfIntroduction = b.selfIntroduction;
      }
      const updated = {
        id: user.id,
        name: user.name,
        selfIntroduction: user.selfIntroduction,
        isBanned: user.isBanned,
        isBot: user.isBot,
        ChannelJoin: publicUser(user, ctx.userId).ChannelJoin,
        RoleLink: user.RoleLink,
      };
      ctx.hub.broadcast("user::ProfileUpdate", updated);
      json(ctx.res, "Profile updated", updated);
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/user\/session$/,
    handler: (ctx) => {
      const rawCursor = Number(ctx.url.searchParams.get("cursor") ?? 1);
      const cursor =
        Number.isInteger(rawCursor) && rawCursor >= 1 ? rawCursor : 1;
      const offset = (cursor - 1) * 30;
      const sessions = ctx.store.sessions
        .filter((s) => s.userId === ctx.userId)
        .slice(offset, offset + 30)
        .map((s) => ({
          id: s.id,
          name: s.name,
          userId: s.userId,
          thisIsYou: s.token === ctx.token,
          createdAt: s.createdAt,
          expiresAt: s.expiresAt,
        }));
      json(ctx.res, "Fetched your sessions", sessions);
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/user\/change-session-name$/,
    handler: (ctx) => {
      const b = obj(ctx.body);
      const name = typeof b.name === "string" ? b.name : "";
      if (name.length < 1 || name.length > NAME_MAX_LENGTH) {
        text(ctx.res, 400, "Invalid session name");
        return;
      }
      const session = ctx.store.sessions.find(
        (s) => s.id === Number(b.sessionId) && s.userId === ctx.userId,
      );
      if (session === undefined) {
        text(ctx.res, 404, "Session not found");
        return;
      }
      session.name = name;
      json(ctx.res, "Session name updated", {
        id: session.id,
        name: session.name,
        userId: session.userId,
        thisIsYou: session.token === ctx.token,
        createdAt: session.createdAt,
        expiresAt: session.expiresAt,
      });
    },
  },
  {
    method: "DELETE",
    pattern: /^\/api\/user\/session$/,
    handler: (ctx) => {
      const sessionId = Number(obj(ctx.body).sessionId);
      const target = ctx.store.sessions.find(
        (s) => s.id === sessionId && s.userId === ctx.userId,
      );
      if (target === undefined) {
        text(ctx.res, 404, "Session not found");
        return;
      }
      if (target.token === ctx.token) {
        text(ctx.res, 400, "You cannot delete your active session");
        return;
      }
      ctx.store.sessions = ctx.store.sessions.filter((s) => s !== target);
      json(ctx.res, "Session removed", { sessionId });
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/user\/ban$/,
    roleTerm: "manageUser",
    handler: (ctx) => {
      const userId = String(obj(ctx.body).userId ?? "");
      if (holdsHostRole(userId)) {
        text(ctx.res, 400, "You can't ban HOST");
        return;
      }
      if (userId === ctx.userId) {
        text(ctx.res, 400, "You can't ban yourself");
        return;
      }
      const user = userById(userId);
      if (user === undefined) {
        text(ctx.res, 404, "User not found");
        return;
      }
      if (getUserRoleLevel(ctx.userId) <= getUserRoleLevel(userId)) {
        text(ctx.res, 400, "You can't ban higher role level user");
        return;
      }
      user.isBanned = true;
      ctx.store.sessions = ctx.store.sessions.filter(
        (s) => s.userId !== userId,
      );
      ctx.hub.disconnectUser(userId);
      for (const bot of ctx.store.bots.filter((b) => b.createdBy === userId)) {
        ctx.hub.disconnectUser(bot.remoteUserId);
      }
      ctx.hub.broadcast("user::ProfileUpdate", publicUser(user, ctx.userId));
      json(ctx.res, "User banned", userId);
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/user\/unban$/,
    roleTerm: "manageUser",
    handler: (ctx) => {
      const userId = String(obj(ctx.body).userId ?? "");
      if (userId === ctx.userId) {
        text(ctx.res, 400, "You can't unban yourself");
        return;
      }
      const user = userById(userId);
      if (user === undefined) {
        text(ctx.res, 404, "User not found");
        return;
      }
      if (getUserRoleLevel(ctx.userId) < getUserRoleLevel(userId)) {
        text(ctx.res, 400, "You can't unban higher role level user");
        return;
      }
      user.isBanned = false;
      ctx.hub.broadcast("user::ProfileUpdate", publicUser(user, ctx.userId));
      json(ctx.res, "User unbanned", userId);
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/user\/reset-password$/,
    roleTerm: "manageServer",
    handler: (ctx) => {
      const targetUserId = String(obj(ctx.body).targetUserId ?? "");
      if (holdsHostRole(targetUserId)) {
        text(ctx.res, 400, "You can't reset HOST password");
        return;
      }
      const targetUser = userById(targetUserId);
      if (targetUser === undefined) {
        text(ctx.res, 404, "User not found");
        return;
      }
      if (getUserRoleLevel(ctx.userId) <= getUserRoleLevel(targetUserId)) {
        text(ctx.res, 400, "You can't reset higher role level user");
        return;
      }
      const newPassword = uuid().replace(/-/g, "");
      ctx.store.passwords[targetUserId] = newPassword;
      ctx.store.sessions = ctx.store.sessions.filter(
        (s) => s.userId !== targetUserId,
      );
      json(ctx.res, "Password resetted", { newPassword });
    },
  },
  {
    method: "DELETE",
    pattern: /^\/api\/user$/,
    roleTerm: "manageUser",
    handler: (ctx) => {
      const userId = String(obj(ctx.body).userId ?? "");
      if (userId === SYSTEM_USER_ID || holdsHostRole(userId)) {
        text(ctx.res, 400, "You can't delete SYSTEM or HOST");
        return;
      }
      if (userId === ctx.userId) {
        text(ctx.res, 400, "You can't delete yourself");
        return;
      }
      const targetUser = userById(userId);
      if (targetUser === undefined) {
        text(ctx.res, 404, "User not found");
        return;
      }
      if (targetUser.isDeleted) {
        text(ctx.res, 400, "User already deleted");
        return;
      }
      if (getUserRoleLevel(ctx.userId) <= getUserRoleLevel(userId)) {
        text(ctx.res, 400, "You can't delete higher role level user");
        return;
      }

      targetUser.isDeleted = true;
      ctx.store.sessions = ctx.store.sessions.filter(
        (s) => s.userId !== userId,
      );
      ctx.store.inbox = ctx.store.inbox.filter((i) => i.userId !== userId);
      ctx.store.notificationDevices = ctx.store.notificationDevices.filter(
        (d) => d.userId !== userId,
      );
      ctx.store.bots = ctx.store.bots.filter((b) => b.remoteUserId !== userId);

      const ownedBots = ctx.store.bots.filter((b) => b.createdBy === userId);
      ctx.store.bots = ctx.store.bots.filter((b) => b.createdBy !== userId);
      for (const bot of ownedBots) {
        const botUser = userById(bot.remoteUserId);
        if (botUser?.isBot) {
          botUser.RoleLink = botUser.RoleLink.filter((l) => l.roleId !== "BOT");
          botUser.isDeleted = true;
        }
        ctx.hub.disconnectUser(bot.remoteUserId);
        ctx.store.userIcons.delete(bot.remoteUserId);
        ctx.store.userBanners.delete(bot.remoteUserId);
      }

      ctx.hub.disconnectUser(userId);
      ctx.store.userIcons.delete(userId);
      ctx.store.userBanners.delete(userId);
      ctx.hub.broadcast("user::Deleted", { userId });
      json(ctx.res, "User deleted", userId);
    },
  },
];
