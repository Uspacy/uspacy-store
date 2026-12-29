import { ChatType, EActiveEntity, IChat, IExternalChatsItems, IMessage } from '@uspacy/sdk/lib/models/messenger';
import { IUser } from '@uspacy/sdk/lib/models/user';

// owner of a direct chat may be missing in `members` (legacy chats or chats broken by member changes),
// so participants are members + ownerId
export const getChatParticipants = (chat: IChat): number[] =>
	[...(chat?.members || []), chat?.ownerId].filter((id, index, array) => Boolean(id) && array.indexOf(id) === index);

// the other participant of a direct chat; returns own id for the chat with self
export const getDirectCompanionId = (chat: IChat, myAuthUserId: number): number | undefined => {
	const participants = getChatParticipants(chat);
	return participants.find((id) => id !== myAuthUserId) ?? (participants.includes(myAuthUserId) ? myAuthUserId : undefined);
};

export const getChatName = (chat: IChat, users: IUser[], profile: IUser, formattedUserName: (u: IUser) => string) => {
	if (!chat) return '';

	switch (chat?.type) {
		case ChatType.DIRECT: {
			const userId = getDirectCompanionId(chat, profile.authUserId);
			if (userId === profile.authUserId) return formattedUserName(profile);
			const user = users.find(({ authUserId }) => authUserId === userId);
			if (!user) return undefined;
			return formattedUserName(user);
		}
		default:
			return chat.name;
	}
};

export const getChatPictureUrl = (chat: IChat, users: IUser[], profile: IUser) => {
	if (!chat) return '';

	switch (chat.type) {
		case ChatType.DIRECT: {
			const userId = getDirectCompanionId(chat, profile.authUserId);
			if (userId === profile.authUserId) return profile.avatar;
			const user = users.find(({ authUserId }) => authUserId === userId);
			return user?.avatar;
		}
		default:
			return chat.pictureUrl;
	}
};

export const formatChat = (chat: IChat, users: IUser[], profile: IUser, formattedUserName: (u: IUser) => string) => ({
	...chat,
	name: getChatName(chat, users, profile, formattedUserName),
	pictureUrl: getChatPictureUrl(chat, users, profile),
	originalTimestamp: chat.timestamp,
});

export const formatChats = (chats: IChat[], users: IUser[], profile: IUser, formattedUserName: (u: IUser) => string) => {
	return chats.map((chat) => formatChat(chat, users, profile, formattedUserName)).filter(({ name }) => Boolean(name));
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const getUniqueItems = (items: any[]) => {
	// the first item with an id is kept; a set instead of searching the result for every item (quadratic on long chats)
	const ids = new Set();
	return items.filter((it) => {
		if (ids.has(it.id)) return false;
		ids.add(it.id);
		return true;
	});
};

export const onlyUnique = (value, index, array) => {
	return array.indexOf(value) === index;
};

export const readLastMessageInChat = (chats: IChat[], message: IMessage, userId: number) =>
	chats.map((chat) => {
		if (chat.id === message.chatId && chat.lastMessage?.id === message.id) {
			return {
				...chat,
				// update unreadMentions when we read messages
				...(message.mentioned?.includes(userId) && { unreadMentions: (chat.unreadMentions || []).filter((it) => it !== message.id) }),
				lastMessage: {
					...chat.lastMessage,
					readBy: [...(chat.lastMessage.readBy || []), userId],
				},
			};
		}
		return chat;
	});

/** Who read the messages of a READ_MESSAGES event, and the reader's counters recomputed by the server after the read. */
export interface IMessagesReader {
	userId?: number;
	unreadCount?: number;
	unreadMentions?: string[];
}

export const readLastMessagesInChat = (
	chats: IChat[],
	items: { id: string; readBy: number[] }[],
	chatId: string,
	profile: IUser,
	reader: IMessagesReader = {},
) =>
	chats.map((chat) => {
		if (chat.id === chatId) {
			const info = items.find(({ id }) => id === chat.lastMessage?.id);
			const isReadByOther = reader.userId !== undefined && reader.userId !== profile.authUserId;
			// the event goes to every member of the chat, and readBy lists everyone who read a message: someone else's read
			// of messages I had read earlier lowered my counter, so only the read marks are updated
			if (isReadByOther) {
				return info ? { ...chat, lastMessage: { ...chat.lastMessage, readBy: info.readBy } } : chat;
			}
			// my read in another tab or app: the server's counters are taken as is instead of subtracting the read messages,
			// some of which could have been read before
			if (reader.userId !== undefined && reader.unreadCount !== undefined) {
				return {
					...chat,
					unreadCount: reader.unreadCount,
					unreadMentions: reader.unreadMentions ?? chat.unreadMentions,
					...(info && { lastMessage: { ...chat.lastMessage, readBy: info.readBy } }),
				};
			}
			// an old backend doesn't name the reader
			if (info) {
				return {
					...chat,
					...(info.readBy.includes(profile.authUserId) && {
						// update unreadMentions when we read messages
						...(chat.lastMessage.mentioned?.includes(profile.authUserId) && {
							unreadMentions: (chat.unreadMentions || []).filter((it) => it !== chat.lastMessage.id),
						}),
						unreadCount: Math.max(chat.unreadCount - items.length, 0),
					}),
					lastMessage: {
						...chat.lastMessage,
						readBy: info.readBy,
					},
				};
			}

			const readedMessageCount = items.filter((it) => it.readBy.includes(profile.authUserId)).length;
			return {
				...chat,
				unreadCount: Math.max(chat.unreadCount - readedMessageCount, 0),
			};
		}
		return chat;
	});

export const sortChats = (a: IChat, b: IChat) => {
	if (b.pinned && !a.pinned) return 1;
	if (!b.pinned && a.pinned) return -1;
	if (b.pinned && a.pinned) return b.pinnedTimestamp - a.pinnedTimestamp;
	return b.timestamp - a.timestamp;
};

// TODO: implement real check of external chat status [isActive, isInactive, isUndistributed]
export const checkExtChatStatus = (chat: IChat) => [chat.active && chat.assigned, !chat.assigned, !chat.active];

export const separateExternalChats = (items: IChat[]) =>
	items.reduce(
		(acc, item) => {
			// internal chats must never get into external lines buckets
			if (item.type !== ChatType.EXTERNAL) return acc;
			const [isActive, isUndistributed, isInactive] = checkExtChatStatus(item);

			switch (true) {
				case isActive: {
					acc.active.push({ ...item, externalChatStatus: EActiveEntity.ACTIVE_EXTERNAL });
					break;
				}
				case isInactive: {
					acc.inactive.push({ ...item, externalChatStatus: EActiveEntity.INACTIVE_EXTERNAL });
					break;
				}
				case isUndistributed: {
					acc.undistributed.push({ ...item, externalChatStatus: EActiveEntity.UNDISTRIBUTED_EXTERNAL });
					break;
				}
			}

			return acc;
		},
		{
			active: [],
			undistributed: [],
			inactive: [],
		},
	);

export const updateChatById = (chats: IChat[], newChat: Partial<IChat>) =>
	chats.map((chat) => {
		if (chat.id === newChat.id) {
			return {
				...chat,
				...newChat,
			};
		}
		return chat;
	});

export const removeChatFromOtherBuckets = (
	chats: IExternalChatsItems,
	chatId: IChat['id'],
	bucket: keyof IExternalChatsItems,
): IExternalChatsItems => ({
	active: bucket === 'active' ? chats.active : chats.active.filter((chat) => chat.id !== chatId),
	undistributed: bucket === 'undistributed' ? chats.undistributed : chats.undistributed.filter((chat) => chat.id !== chatId),
	inactive: bucket === 'inactive' ? chats.inactive : chats.inactive.filter((chat) => chat.id !== chatId),
});

/** Broadcasts about a chat come without the personal counters: they are taken from its copy in the lists, a new chat starts with zero. */
export const withUnreadCounters = (chats: IExternalChatsItems, chat: IChat): IChat => {
	const known = [...chats.active, ...chats.undistributed, ...chats.inactive].find(({ id }) => id === chat.id);
	return {
		...chat,
		unreadCount: chat.unreadCount ?? known?.unreadCount ?? 0,
		unreadMentions: chat.unreadMentions ?? known?.unreadMentions ?? [],
	};
};

export const updateExternalChat = (chats: IExternalChatsItems, chat: IChat) => ({
	active: chat.externalChatStatus === EActiveEntity.ACTIVE_EXTERNAL ? updateChatById(chats.active, chat) : chats.active,
	undistributed: chat.externalChatStatus === EActiveEntity.UNDISTRIBUTED_EXTERNAL ? updateChatById(chats.undistributed, chat) : chats.undistributed,
	inactive: chat.externalChatStatus === EActiveEntity.INACTIVE_EXTERNAL ? updateChatById(chats.inactive, chat) : chats.inactive,
});

const EXTERNAL_STATUS_TO_BUCKET: Record<IChat['externalChatStatus'], keyof IExternalChatsItems> = {
	[EActiveEntity.ACTIVE_EXTERNAL]: 'active',
	[EActiveEntity.UNDISTRIBUTED_EXTERNAL]: 'undistributed',
	[EActiveEntity.INACTIVE_EXTERNAL]: 'inactive',
};

/** The external chat with this id, in whichever status bucket it is. */
export const findExternalChat = (chats: IExternalChatsItems, chatId: IChat['id']): IChat | undefined => {
	const isChat = (chat: IChat) => chat.id === chatId;
	return chats.active.find(isChat) || chats.undistributed.find(isChat) || chats.inactive.find(isChat);
};

/**
 * The pin is per user, and the shared chat payloads of socket events (CHAT_UPSERTED, UPDATE_CHAT, SET_ACTIVE_CHAT_VALUE)
 * leave it out: a chat taken from such a payload keeps the pin of its loaded copy.
 */
export const keepPinState = (chat: IChat, prev?: IChat): IChat =>
	chat.pinned === undefined && prev ? { ...chat, pinned: prev.pinned, pinnedTimestamp: prev.pinnedTimestamp } : chat;

/**
 * Puts a chat on top of a bucket, but below the pinned chats; a pinned chat goes among them by its pin time.
 * The bucket keeps the pinned chats first (see sortChats).
 */
export const insertExternalChat = (chats: IChat[], chat: IChat): IChat[] => {
	const rest = chats.filter((it) => it.id !== chat.id);
	const firstUnpinned = rest.findIndex((it) => !it.pinned);
	const pinnedCount = firstUnpinned === -1 ? rest.length : firstUnpinned;
	const pinnedAfter = chat.pinned ? rest.slice(0, pinnedCount).findIndex((it) => sortChats(chat, it) < 0) : -1;
	const index = pinnedAfter === -1 ? pinnedCount : pinnedAfter;
	return [...rest.slice(0, index), chat, ...rest.slice(index)];
};

/** Pins (a timestamp) or unpins (null) a chat for the user in whichever bucket it is, keeping the pinned chats first. */
export const setExternalChatPin = (chats: IExternalChatsItems, chatId: IChat['id'], pinnedTimestamp: number | null): IExternalChatsItems => {
	const pin = { pinned: pinnedTimestamp !== null, pinnedTimestamp: pinnedTimestamp ?? undefined };
	const update = (list: IChat[]) =>
		list.some((chat) => chat.id === chatId) ? list.map((chat) => (chat.id === chatId ? { ...chat, ...pin } : chat)).sort(sortChats) : list;
	return { active: update(chats.active), undistributed: update(chats.undistributed), inactive: update(chats.inactive) };
};

/**
 * Puts a fetched external chat into the bucket of its status, in place of its copy in any bucket
 * (local fields of the copy, such as isInviteChat, are kept).
 */
export const upsertExternalChat = (chats: IExternalChatsItems, chat: IChat): IExternalChatsItems => {
	const separated = separateExternalChats([chat]);
	const tagged = separated.active[0] || separated.inactive[0] || separated.undistributed[0];
	if (!tagged) return chats;
	const bucket = EXTERNAL_STATUS_TO_BUCKET[tagged.externalChatStatus];
	const prev = findExternalChat(chats, chat.id);
	const next = removeChatFromOtherBuckets(chats, chat.id, bucket);
	return { ...next, [bucket]: insertExternalChat(next[bucket], { ...prev, ...tagged }) };
};

/**
 * Ids of the chats to show in the Pinned folder: the folder's ids (latest pin first) of the chats that are loaded in a
 * status bucket — the chats themselves live there, so a chat that left every bucket (e.g. taken by another operator)
 * leaves the folder too — and were not unpinned since.
 */
export const getExternalPinnedFolderIds = (chats: IExternalChatsItems, folderIds: IChat['id'][]): IChat['id'][] =>
	folderIds.filter((id) => {
		const chat = findExternalChat(chats, id);
		return !!chat && chat.pinned !== false;
	});

const changeLastMessageByChatId = (chat, chatId, message, isNotMy) => {
	if (chat.id === chatId) {
		return {
			...chat,
			lastMessage: message,
			timestamp: message.timestamp,
			unreadCount: isNotMy ? chat.unreadCount + 1 : chat.unreadCount,
		};
	}
	return chat;
};

export const updateLastMessageInExternalChat = (
	chats: IExternalChatsItems,
	chatId: string,
	message: IMessage,
	profile?: IUser,
): IExternalChatsItems => {
	const isNotMy = message.authorId !== profile?.authUserId || message.externalAuthorId;
	// pinned chats stay on top, the rest by the last message
	return {
		active: chats.active.map((chat) => changeLastMessageByChatId(chat, chatId, message, isNotMy)).sort(sortChats),
		undistributed: chats.undistributed.map((chat) => changeLastMessageByChatId(chat, chatId, message, isNotMy)).sort(sortChats),
		inactive: chats.inactive.map((chat) => changeLastMessageByChatId(chat, chatId, message, isNotMy)).sort(sortChats),
	};
};

export const updateUnreadCountAndMentionedByChatId = (chats: IChat[], chatId: IChat['id'], userId: number, messageAction: IMessage) =>
	chats.map((chat) => {
		if (chat.id === chatId && chat.unreadCount > 0) {
			return {
				...chat,
				unreadCount: chat.unreadCount - 1,
				// update unreadMentions when we read messages
				...(messageAction.mentioned?.includes(userId) && {
					unreadMentions: (chat.unreadMentions || []).filter((it) => it !== messageAction.id),
				}),
			};
		}

		return chat;
	});
