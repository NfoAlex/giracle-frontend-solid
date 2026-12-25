import type { IChannel } from "../../src/types/Channel.ts";
import type {
  ICustomEmoji,
  IInbox,
  IMessage,
  IMessageFileAttached,
  IReaciton,
} from "../../src/types/Message.ts";
import type { IRole } from "../../src/types/Role.ts";
import type { IServer } from "../../src/types/Server.ts";
import type { IUser } from "../../src/types/User.ts";
import { createSeed } from "./data.ts";
import type { MockRoleTerm } from "./http.ts";

export const SYSTEM_USER_ID = "SYSTEM";

export type TSystemMessageTerm =
  | "WELCOME"
  | "CHANNEL_JOIN"
  | "CHANNEL_LEFT"
  | "CHANNEL_INVITED"
  | "CHANNEL_KICKED";

export interface IMockUser extends IUser {
  isDeleted: boolean;
  createdAt: string;
}

export interface IMockSession {
  token: string;
  id: number;
  name: string;
  userId: string;
  createdAt: string;
  expiresAt: string;
}

export interface IMockReaction extends IReaciton {
  reactedAt: string;
}

export interface IMockServerConfig extends Omit<IServer, "defaultJoinChannel"> {
  isFirstUser: boolean;
}

export interface IMockPin {
  id: number;
  messageId: string;
  channelId: string;
  pinnedBy: string;
  createdAt: string;
}

export interface IMockBot {
  id: string;
  remoteUserId: string;
  createdBy: string;
  tokenCode: string;
  isApproved: boolean;
  createdAt: string;
}

export interface IMockInvite {
  id: number;
  inviteCode: string;
  isActive: boolean;
  createdUserId: string;
  usedCount: number;
  maxUsage: number;
  createdAt: string;
}

export interface IMockRequestLog {
  id: string;
  userId: string | null;
  method: string;
  path: string;
  status: number;
  createdAt: string;
}

export interface IMockNotificationDevice {
  id: number;
  userId: string;
  token: string;
  platform: "web" | "android" | "ios";
  keys?: { p256dh: string; auth: string };
  deviceName?: string;
  createdAt: string;
}

export interface IMockMedia {
  buffer: Buffer;
  contentType: string;
}

/** data.ts が生成するシード部分 */
export interface IMockSeed {
  users: IMockUser[];
  passwords: Record<string, string>;
  roles: IRole[];
  channels: IChannel[];
  messages: IMessage[];
  reactions: IMockReaction[];
  joins: { userId: string; channelId: string }[];
  readTimes: { userId: string; channelId: string; readTime: string }[];
  inbox: IInbox[];
  customEmojis: ICustomEmoji[];
  files: Record<string, IMessageFileAttached>;
  pins: IMockPin[];
  bots: IMockBot[];
  invites: IMockInvite[];
  requestLogs: IMockRequestLog[];
  defaultJoinChannelIds: string[];
  userBanners: Map<string, IMockMedia>;
  attachedFileBlobs: Map<string, IMockMedia>;
  config: IMockServerConfig;
}

export interface IMockStore extends IMockSeed {
  sessions: IMockSession[];
  online: Set<string>;
  nextSessionId: number;
  nextPinId: number;
  nextInviteId: number;
  nextRequestLogSeq: number;
  nextDeviceId: number;
  muted: { userId: string; channelId: string; mutedAt: string }[];
  notificationDevices: IMockNotificationDevice[];
  notifications: Record<
    string,
    { userId: string; enabled: boolean; mode: "off" | "mention" | "all" }
  >;
  userIcons: Map<string, IMockMedia>;
  serverBanner: IMockMedia | null;
  customEmojiFiles: Map<string, IMockMedia>;
}

/** WS 送信用。ws.ts が実体を差し込む */
export interface MockHub {
  broadcast(signal: string, data: unknown): void;
  toUser(userId: string, signal: string, data: unknown): void;
  toChannel(channelId: string, signal: string, data: unknown): void;
  disconnectUser(userId: string): void;
}

export const hub: MockHub = {
  broadcast() {},
  toUser() {},
  toChannel() {},
  disconnectUser() {},
};

const seed = createSeed();

export const store: IMockStore = {
  ...seed,
  sessions: [],
  online: new Set<string>(),
  nextSessionId: 1,
  nextPinId: seed.pins.length + 1,
  nextInviteId: seed.invites.length + 1,
  nextRequestLogSeq: seed.requestLogs.length + 1,
  nextDeviceId: 1,
  muted: [],
  notificationDevices: [],
  notifications: {},
  userIcons: new Map<string, IMockMedia>(),
  serverBanner: null,
  customEmojiFiles: new Map<string, IMockMedia>(),
};

export const uuid = () => crypto.randomUUID();

export const userById = (userId: string) =>
  store.users.find((u) => u.id === userId);

export const roleById = (roleId: string) =>
  store.roles.find((r) => r.id === roleId);

export const isJoined = (userId: string, channelId: string) =>
  store.joins.some((j) => j.userId === userId && j.channelId === channelId);

/** ロールのレベルを計算する（backend Utils/CalculateRoleLevel.ts 準拠） */
export const calculateRoleLevel = (role: Partial<IRole>): number => {
  if (role.manageServer) return 5;
  if (role.manageRole) return 4;
  if (role.manageUser) return 3;
  if (role.manageChannel) return 2;
  if (role.manageEmoji) return 1;
  return 0;
};

/** ユーザーの最大ロールレベルを返す（backend Utils/getUsersRoleLevel.ts 準拠） */
export const getUserRoleLevel = (userId: string): number => {
  const user = userById(userId);
  if (user === undefined) return 0;
  let max = 0;
  for (const link of user.RoleLink) {
    if (link.roleId === "HOST") return 5;
    const role = roleById(link.roleId);
    if (role !== undefined) {
      const level = calculateRoleLevel(role);
      if (level > max) max = level;
    }
  }
  return max;
};

/** 権限チェック（manageServer または対象権限を保有していれば true） */
export const hasRoleTerm = (userId: string, term: MockRoleTerm): boolean => {
  const user = userById(userId);
  if (user === undefined) return false;
  return user.RoleLink.some((link) => {
    if (link.roleId === "HOST") return true;
    const role = roleById(link.roleId);
    if (role === undefined) return false;
    return role.manageServer === true || role[term] === true;
  });
};

/** ロールに対する操作可否（backend Utils/CompareRoleLevelToRole.ts 準拠） */
export const compareRoleLevelToRole = (
  userId: string,
  roleId: string,
): boolean => {
  if (roleId === "HOST") return false;
  const targetRole = roleById(roleId);
  if (targetRole === undefined) return false;
  return getUserRoleLevel(userId) >= calculateRoleLevel(targetRole);
};

/** 閲覧可能チャンネルか（backend Utils/CheckChannelVisibility.ts 準拠） */
export const canViewChannel = (userId: string, channel: IChannel): boolean => {
  if (channel.ChannelViewableRole.length === 0) return true;
  if (channel.createdUserId === userId) return true;
  if (isJoined(userId, channel.id)) return true;
  if (hasRoleTerm(userId, "manageServer")) return true;
  const user = userById(userId);
  if (user === undefined) return false;
  return user.RoleLink.some((link) =>
    channel.ChannelViewableRole.some((v) => v.roleId === link.roleId),
  );
};

/** 参加情報を合成したユーザー（API 応答用） */
export const publicUser = (user: IMockUser, viewerId?: string): IUser => {
  const joins = store.joins
    .filter((j) => {
      if (j.userId !== user.id) return false;
      if (viewerId === undefined) return true;
      const channel = store.channels.find((c) => c.id === j.channelId);
      return channel !== undefined && canViewChannel(viewerId, channel);
    })
    .map((j) => ({ channelId: j.channelId }));

  return {
    id: user.id,
    name: user.name,
    isBanned: user.isBanned,
    isBot: user.isBot,
    selfIntroduction: user.selfIntroduction,
    ChannelJoin: joins,
    RoleLink: user.RoleLink.map((l) => ({ roleId: l.roleId })),
  };
};

/** チャンネルのメッセージ（新しい順） */
export const channelMessages = (channelId: string) =>
  store.messages
    .filter((m) => m.channelId === channelId)
    .sort(
      (a, b) =>
        new Date(b.createdAt).valueOf() - new Date(a.createdAt).valueOf(),
    );

/** リアクションサマリを合成したメッセージ（API/WS 応答用） */
export const serializeMessage = (
  message: IMessage,
  viewerId: string,
): IMessage => {
  const summary = new Map<
    string,
    { emojiCode: string; count: number; includingYou: boolean }
  >();
  for (const reaction of store.reactions) {
    if (reaction.messageId !== message.id) continue;
    const entry = summary.get(reaction.emojiCode);
    if (entry === undefined) {
      summary.set(reaction.emojiCode, {
        emojiCode: reaction.emojiCode,
        count: 1,
        includingYou: reaction.userId === viewerId,
      });
    } else {
      entry.count++;
      entry.includingYou = entry.includingYou || reaction.userId === viewerId;
    }
  }
  return {
    ...message,
    // 実 backend は履歴・検索・単体取得でもピン留め状態を返す
    isPinned: store.pins.some((pin) => pin.messageId === message.id),
    reactionSummary: [...summary.values()],
    MessageFileAttached: message.MessageFileAttached.map(
      (file) => store.files[file.id] ?? file,
    ),
  };
};

/** システムメッセージを作成してチャンネル参加者へ配信（backend Utils/SendSystemMessage.ts 準拠） */
export const sendSystemMessage = (
  channelId: string,
  targetUserId: string,
  messageTerm: TSystemMessageTerm,
) => {
  const msg = {
    id: uuid(),
    channelId,
    content: JSON.stringify({ targetUserId, messageTerm }),
    userId: SYSTEM_USER_ID,
    createdAt: new Date().toISOString(),
    isEdited: false,
    isPinned: false,
    isSystemMessage: true,
    replyingMessageId: null,
    MessageUrlPreview: [],
    MessageFileAttached: [],
    reactionSummary: [],
  } as unknown as IMessage;

  store.messages.push(msg);
  hub.toChannel(channelId, "message::SendMessage", serializeMessage(msg, ""));
  return msg;
};

/** サーバー設定DTO（フロント型互換のため defaultJoinChannel を含む） */
export const buildServerConfig = () => {
  const nonSystemUsers = store.users.filter((u) => u.id !== SYSTEM_USER_ID);
  const defaultJoinChannel = store.defaultJoinChannelIds
    .map((id) => store.channels.find((c) => c.id === id))
    .filter((c): c is IChannel => c !== undefined);

  return {
    ...store.config,
    isFirstUser: nonSystemUsers.length === 0,
    defaultJoinChannel,
    id: undefined,
  };
};

/** リクエストログを記録（backend Middlewares.RequestLogger 準拠） */
export const recordRequestLog = (entry: Omit<IMockRequestLog, "id">) => {
  const id = `log-${String(store.nextRequestLogSeq++).padStart(6, "0")}`;
  store.requestLogs.push({ id, ...entry });
};
