export interface IMessage {
  channelId: string;
  content: string;
  isEdited: boolean;
  isPinned: boolean;
  createdAt: string;
  id: string;
  isSystemMessage: false;
  userId: string;
  replyingMessageId: string | null;
  MessageUrlPreview: IMessageUrlPreview[];
  MessageFileAttached: IMessageFileAttached[];
  reactionSummary: {
    emojiCode: string;
    count: number;
    includingYou: boolean;
  }[];
}

export interface IPin {
  channelId: string;
  createdAt: string;
  id: number;
  messageId: string;
  pinnedBy: string;
}

export interface IMessageWithPinInfo extends IMessage {
  pinnedBy: string;
  pinnedAt: string;
}

export interface ICustomEmoji {
  id: string;
  code: string;
  uploadedUserId: string;
}

export interface IReaciton {
  id: string;
  userId: string;
  channelId: string;
  messageId: string;
  emojiCode: string;
}

export interface IInbox {
  type: "event" | "mention" | "reply";
  userId: string;
  messageId: string;
  Message: IMessage;
  happendAt: string;
}

export interface IMessageUrlPreview {
  description: string;
  faviconLink: string;
  id: number;
  imageLink: string | null;
  videoLink: string | null;
  title: string;
  type: "article" | "video.other" | "UNKNOWN";
  url: string;
}

export interface IMessageFileAttached {
  id: string;
  userId: string;
  channelId: string;
  messageId: string | null;
  actualFileName: string;
  savedFileName: string;
  size: number;
  type: File["type"];
}

export interface ISystemMessage {
  targetUserId: string;
  messageTerm:
    | "WELCOME"
    | "CHANNEL_JOIN"
    | "CHANNEL_LEFT"
    | "CHANNEL_INVITED"
    | "CHANNEL_KICKED";
}
