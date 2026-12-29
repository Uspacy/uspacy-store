import { createSlice, current, PayloadAction } from '@reduxjs/toolkit';
import {
	EMessengerType,
	FetchMessagesRequest,
	GoToMessageRequest,
	IChat,
	IChatNote,
	IMessage,
	IQuickAnswer,
	IUserSettings,
} from '@uspacy/sdk/lib/models/messenger';
import { IMeta } from '@uspacy/sdk/lib/models/tasks';
import { IUser } from '@uspacy/sdk/lib/models/user';
import differenceInMinutes from 'date-fns/differenceInMinutes';

import { unreadMessagesValue } from '../../../const';
import {
	getUniqueItems,
	IMessagesReader,
	onlyUnique,
	readLastMessageInChat,
	readLastMessagesInChat,
	sortChats,
	updateUnreadCountAndMentionedByChatId,
} from '../../../helpers/messenger';
import { finishOnboardingTour, pauseOnboardingTour, prepareOnboardingTour, resumeOnboardingTour, stopOnboardingTour } from '../../onboardingTour';
import {
	createChatNote,
	createQuickAnswer,
	deleteChatNote,
	deleteQuickAnswer,
	fetchChats,
	fetchMessages,
	fetchPinedMessages,
	getChatNotes,
	getQuickAnswers,
	getUserSettings,
	goToMessage,
	updateChatNote,
	updateQuickAnswer,
	updateUserSettings,
} from './actions';
import { IState } from './types';

const resetChats = (state: IState) => {
	state.chats.items = [];
	state.chats.loading = true;
};

const initialState: IState = {
	chats: {
		loading: true,
		items: [],
	},
	messages: [],
	activeMessengerType: EMessengerType.INTERNAL_CHAT,
	forwardMessage: null,
	selectedMessages: [],
	selectNotMyMessageCount: 0,
	pinedMessages: [],
	AISummaryData: {
		messages: [],
		text: '',
		loading: false,
	},
	quickAnswers: {
		data: [],
		meta: {
			currentPage: 1,
			from: 0,
			lastPage: 1,
			perPage: 0,
			to: 0,
			total: 0,
			totalActive: 0,
		},
		loading: false,
	},
	userSettings: {
		isInternalMsgSoundEnabled: true,
		isExternalMsgSoundEnabled: true,
	},
	usersTypingStatus: {},
	chatsNotes: {},
	chatsNotesLoading: {
		getting: false,
		creating: false,
		updating: false,
		deleting: false,
	},
};

interface IPreparedMessage extends IMessage {
	readByTemp?: number[];
}

const prepareMessages = (items: IPreparedMessage[], profile: IUser) => {
	let comparedMessage: IPreparedMessage | undefined;

	const lastFirstUnreadIndex = items.reduce((lastIndex, message, index) => {
		const nextMessage = items[index + 1];
		const isExternalMessage = !!message?.externalLine;
		const isNotSender = isExternalMessage ? !!message?.externalAuthorId : message.authorId !== profile.authUserId;
		const nextIsSender = isExternalMessage ? !nextMessage?.externalAuthorId : nextMessage?.authorId === profile.authUserId;

		const isFirstUnread =
			Array.isArray(message.readBy) &&
			isNotSender &&
			!message.readBy.includes(profile.authUserId) &&
			(nextMessage?.readBy?.includes(profile.authUserId) || nextIsSender || !nextMessage);

		return isFirstUnread ? index : lastIndex;
	}, -1);

	return items.flatMap((message, index, origin) => {
		if (
			!comparedMessage ||
			differenceInMinutes(comparedMessage.timestamp, message.timestamp) > 1 ||
			comparedMessage.authorId !== message.authorId
		) {
			comparedMessage = message;
		}

		const showTime = comparedMessage.id === message.id || differenceInMinutes(comparedMessage.timestamp, message.timestamp) > 1;

		// an already prepared message is kept as is: a new object for every message on every update (e.g. opening a chat)
		// re-rendered all messages of the chat
		const preparedMessage = message.showTime === showTime && 'showTime' in message ? message : { ...message, showTime };

		if (index === lastFirstUnreadIndex && !origin.find((it) => it.isFirstUnread)) {
			return [
				preparedMessage,
				{
					...preparedMessage,
					id: `${message.id}-unreadMessage`,
					message: unreadMessagesValue,
					isFirstUnread: true,
				},
			];
		}

		return preparedMessage;
	});
};

export const chatSlice = createSlice({
	name: 'messenger',
	initialState,
	reducers: {
		appendChats(state, action: PayloadAction<{ items: IChat[] }>) {
			const items = getUniqueItems([...action.payload.items, ...state.chats.items]).sort(sortChats);
			state.chats.items = items;
		},
		setCurrentChat(state, action: PayloadAction<{ id: string; profile: IUser }>) {
			state.chats.currentChatId = action.payload.id;
			const groupIndex = state.messages.findIndex((group) => group.chatId === action.payload.id);
			if (groupIndex === -1) return;
			const group = state.messages[groupIndex];
			// plain objects instead of immer drafts: drafting every message of a long chat is slow
			const currentItems = current(group).items;
			const items = prepareMessages(
				currentItems.filter((message) => !message.isFirstUnread),
				action.payload.profile,
			);
			// nothing changed (same messages, same divider): the group is kept, so the opened chat isn't re-rendered
			if (items.length === currentItems.length && items.every((message, index) => message === currentItems[index])) return;
			state.messages[groupIndex] = { ...current(group), items };
		},
		filterMessagesWithoutFirstUnread(state, action: PayloadAction<string>) {
			state.messages = state.messages.map((group) => {
				if (group.chatId === action.payload) {
					return {
						...group,
						items: group.items.filter((message) => !message.isFirstUnread),
					};
				}
				return group;
			});
		},
		unsetCurrentChat(state) {
			state.messages = state.messages.map((group) => {
				if (group.chatId === state.chats.currentChatId) {
					return {
						...group,
						items: group.items.filter((message) => !message.isFirstUnread),
					};
				}
				return group;
			});
			state.chats.currentChatId = undefined;
		},
		removeChat(state, action: PayloadAction<string>) {
			if (state.chats.currentChatId === action.payload) {
				state.chats.currentChatId = undefined;
			}
			state.chats.items = state.chats.items.filter(({ id }) => id !== action.payload);
			state.messages = state.messages.filter(({ chatId }) => chatId !== action.payload);
		},
		unshiftMessage(state, action: PayloadAction<{ chatId: string; item: IMessage; profile: IUser }>) {
			const { chatId, item, profile } = action.payload;
			const lastMessageId = state.chats.items.find((chat) => chat.id === chatId)?.lastMessage?.id;
			state.messages = state.messages.map((group) => {
				if (group.chatId === chatId) {
					// the group holds an older slice of the history (e.g. after going to a message), so the new message
					// is not glued to it: it is loaded in the right order by the next page or by refetching the latest messages
					const hasLatestMessages = !lastMessageId || !group.items.length || group.items.some((message) => message.id === lastMessageId);
					if (!hasLatestMessages) return group;
					const items = prepareMessages([item, ...group.items], profile);
					return {
						...group,
						items,
					};
				}
				return group;
			});

			const items = [...state.chats.items].map((chat) => {
				if (chat.id === chatId) {
					return {
						...chat,
						lastMessage: item,
						timestamp: item.timestamp,
						originalTimestamp: item.timestamp,
						unreadCount: item.authorId !== profile.authUserId || item.externalAuthorId ? chat.unreadCount + 1 : chat.unreadCount,
						// update unreadMentions when we get messages
						...(item.mentioned?.includes(profile.authUserId) && { unreadMentions: [item.id, ...(chat.unreadMentions || [])] }),
					};
				}

				return chat;
			});
			state.chats.items = items.sort(sortChats);
		},
		updateChat(state, action: PayloadAction<IChat>) {
			state.chats.items = state.chats.items.map((chat) => {
				if (chat.id === action.payload.id) {
					return {
						...chat,
						...action.payload,
					};
				}
				return chat;
			});
		},
		leaveChat(state, action: PayloadAction<{ id: string; member: number }>) {
			state.chats.items = state.chats.items.map((chat) => {
				if (chat.id === action.payload.id) {
					return {
						...chat,
						members: chat.members.filter((member) => member !== action.payload.member),
					};
				}
				return chat;
			});
		},
		addMembers(state, action: PayloadAction<{ id: string; members: number[] }>) {
			state.chats.items = state.chats.items.map((chat) => {
				if (chat.id === action.payload.id) {
					return {
						...chat,
						members: [...chat.members, ...action.payload.members].filter(onlyUnique),
					};
				}
				return chat;
			});
		},
		deleteMembers(state, action: PayloadAction<{ id: string; members: number[]; isOnHandle: boolean }>) {
			state.chats.items = state.chats.items.map((chat) => {
				if (chat.id === action.payload.id) {
					return {
						...chat,
						members: chat.members.filter((m) => action.payload.members.includes(m) === action.payload.isOnHandle),
					};
				}
				return chat;
			});
		},
		removeMessage(
			state,
			action: PayloadAction<{ removedMessageId: string; profileId: IUser['authUserId']; forceRemovedMessage?: IMessage; previewText?: string }>,
		) {
			const { removedMessageId, profileId, forceRemovedMessage, previewText = '' } = action.payload;
			// eslint-disable-next-line @typescript-eslint/no-explicit-any
			let removedMessageBody: any = {};

			state.messages = state.messages.map((group) => {
				if (group.items.find(({ id }) => id === removedMessageId)) {
					const items = group.items.reduce((acc, message) => {
						if (message.id !== removedMessageId) {
							acc.push(message);
						} else {
							removedMessageBody = message;
						}
						return acc;
					}, []);
					return {
						...group,
						items,
					};
				}
				return group;
			});

			const removedMessage = forceRemovedMessage || removedMessageBody;
			state.chats.items = state.chats.items.map((chat) => {
				if (chat.id === removedMessage.chatId) {
					const messages = state.messages.find(({ chatId }) => chatId === chat.id);
					const unreadMentions = (chat.unreadMentions || []).filter((it) => it !== removedMessage.id);
					// if we have not yet opened the chat from which the message is being deleted
					if (!messages) {
						return {
							...chat,
							unreadMentions,
							lastMessage: {
								...chat.lastMessage,
								message: previewText,
							},
							// my own message was never counted as unread for me; without readBy it's unknown whether I read it
							...(removedMessage.authorId !== profileId &&
								Array.isArray(removedMessage.readBy) &&
								!removedMessage.readBy.includes(profileId) && { unreadCount: Math.max(chat.unreadCount - 1, 0) }),
						};
					}

					const [lastMessage, messageBeforeAfter] = messages.items;
					// last message is not my and i dont was read his
					const LMinMaIdrH =
						removedMessage.authorId !== profileId && Array.isArray(removedMessage.readBy) && !removedMessage.readBy.includes(profileId);
					return {
						...chat,
						unreadMentions,
						lastMessage: lastMessage?.message !== unreadMessagesValue ? lastMessage : messageBeforeAfter,
						...(LMinMaIdrH && { unreadCount: Math.max(chat.unreadCount - 1, 0) }),
					};
				}
				return chat;
			});
		},
		setEditableMessageId(state, action: PayloadAction<{ value: string | undefined; currentExternalChatId?: string }>) {
			const { value, currentExternalChatId } = action.payload;
			const currentChatId = !!currentExternalChatId ? currentExternalChatId : state.chats.currentChatId;

			state.messages = state.messages.map((group) => {
				if (group.chatId === currentChatId) {
					return {
						...group,
						editableMessageId: value,
					};
				}
				return group;
			});
		},
		setParentMessageId(state, action: PayloadAction<{ messageId: string | undefined; externalChatId?: string }>) {
			const { messageId, externalChatId } = action.payload;
			const selectedChatId = !!externalChatId ? externalChatId : state.chats.currentChatId;

			state.messages = state.messages.map((group) => {
				if (group.chatId === selectedChatId) {
					return {
						...group,
						parentMessageId: messageId,
					};
				}
				return group;
			});
		},
		updateMessage(state, action: PayloadAction<IMessage>) {
			state.messages = state.messages.map((group) => {
				if (group.chatId === action.payload.chatId) {
					const items = group.items.map((message) => {
						if (message.id === action.payload.id) return action.payload;
						return message;
					});
					return {
						...group,
						items,
					};
				}
				return group;
			});
			// the chats are changed only when it's the last message of a chat: a new chats array re-rendered the chats list
			const chatIndex = state.chats.items.findIndex((chat) => chat.id === action.payload.chatId && chat.lastMessage?.id === action.payload.id);
			if (chatIndex !== -1) {
				state.chats.items[chatIndex] = {
					...state.chats.items[chatIndex],
					lastMessage: action.payload,
				};
			}
		},
		readMessage(state, action: PayloadAction<{ message: IMessage; userId: number }>) {
			const { message: messageAction, userId } = action.payload;
			// only the read message is changed: messages are read one by one, and copying the whole group for each of them
			// re-rendered all messages of the chat
			const group = state.messages.find((it) => it.chatId === messageAction.chatId);
			const messageIndex = group ? group.items.findIndex((message) => message.id === messageAction.id) : -1;
			if (messageIndex !== -1) {
				const message = group.items[messageIndex];
				group.items[messageIndex] = {
					...message,
					readBy: [...(message.readBy || []), userId],
				};
			}

			state.chats.items = updateUnreadCountAndMentionedByChatId(
				readLastMessageInChat(state.chats.items, messageAction, userId),
				messageAction.chatId,
				userId,
				messageAction,
			);
		},
		readMessages(state, action: PayloadAction<{ items: { id: string; readBy: number[] }[]; chatId: string; profile: IUser } & IMessagesReader>) {
			const { items: itemsAction, chatId, profile, userId, unreadCount, unreadMentions } = action.payload;
			state.messages = state.messages.map((group) => {
				if (group.chatId === chatId) {
					const items = group.items.map((message) => {
						const info = itemsAction.find(({ id }) => id === message.id);
						if (info)
							return {
								...message,
								readBy: info.readBy,
							};
						return message;
					});
					return {
						...group,
						items,
					};
				}
				return group;
			});
			state.chats.items = readLastMessagesInChat(state.chats.items, itemsAction, chatId, profile, { userId, unreadCount, unreadMentions });
		},
		setActiveMessengerType(state, action: PayloadAction<EMessengerType>) {
			state.activeMessengerType = action.payload;
		},
		setForwardMessage(state, action: PayloadAction<{ chatForForwardId: IChat['id']; message: IMessage } | null>) {
			state.forwardMessage = action.payload;
		},
		pinChat(state, action: PayloadAction<string>) {
			state.chats.items = state.chats.items
				.map((chat) => {
					if (chat.id === action.payload) {
						return {
							...chat,
							pinned: true,
							pinnedTimestamp: Date.now(),
						};
					}
					return chat;
				})
				.sort(sortChats);
		},
		unpinChat(state, action: PayloadAction<string>) {
			state.chats.items = state.chats.items
				.map((chat) => {
					if (chat.id === action.payload) {
						return {
							...chat,
							pinned: false,
							pinnedTimestamp: undefined,
						};
					}
					return chat;
				})
				.sort(sortChats);
		},
		saveScrollPosition(state, action: PayloadAction<{ chatId: string; scrollPosition: number }>) {
			state.messages = state.messages.map((group) => {
				if (group.chatId === action.payload.chatId) {
					return {
						...group,
						scrollPosition: action.payload.scrollPosition,
					};
				}
				return group;
			});
		},
		setMessage(state, action: PayloadAction<{ chatId: string; message: string }>) {
			state.messages = state.messages.map((group) => {
				if (group.chatId === action.payload.chatId) {
					return {
						...group,
						message: action.payload.message,
					};
				}
				return group;
			});
		},
		selectMessage(state, action: PayloadAction<IMessage['id']>) {
			state.selectedMessages = [action.payload, ...state.selectedMessages];
		},
		unselectMessage(state, action: PayloadAction<IMessage['id']>) {
			state.selectedMessages = state.selectedMessages.filter((it) => it !== action.payload);
		},
		clearSelected(state) {
			state.selectedMessages = [];
			state.selectNotMyMessageCount = 0;
		},
		incSelectNotMyMessageCount(state) {
			state.selectNotMyMessageCount++;
		},
		decSelectNotMyMessageCount(state) {
			state.selectNotMyMessageCount--;
		},
		addMessageInToPined(state, action: PayloadAction<IMessage>) {
			state.pinedMessages = state.pinedMessages.map((pinedMessage) => {
				if (action.payload.chatId === pinedMessage.chatId) {
					return {
						...pinedMessage,
						items: [action.payload, ...pinedMessage.items],
					};
				}
				return pinedMessage;
			});
		},
		removeMessageFromPined(state, action: PayloadAction<IMessage['id']>) {
			state.pinedMessages = state.pinedMessages.map((pinedMessage) => ({
				...pinedMessage,
				items: pinedMessage.items.filter((it) => it.id !== action.payload),
			}));
		},
		updatePinedMessagesByChatId(state, action: PayloadAction<{ messages: IMessage[]; chatId: IChat['id'] }>) {
			state.pinedMessages = state.pinedMessages.map((it) => {
				if (it.chatId === action.payload.chatId)
					return {
						...it,
						items: action.payload.messages,
					};
				return it;
			});
		},
		updateMuteTimestampInChat(state, action: PayloadAction<{ chatId: IChat['id']; muteUntil?: number }>) {
			state.chats.items = state.chats.items.map((chat) => {
				if (chat.id === action.payload.chatId) {
					return {
						...chat,
						settings: {
							...chat.settings,
							muteUntil: action.payload.muteUntil || undefined,
						},
					};
				}
				return chat;
			});
		},
		// eslint-disable-next-line @typescript-eslint/no-unused-vars
		updateLastUnreadMessage(state, action: PayloadAction<IChat['id']>) {
			// the group used to be copied without changes (items: setFirstUnreadMessage(it.items) is disabled),
			// which only re-rendered the chat on every chat switch, so the state is kept as is
		},
		readAllMessages(state, action: PayloadAction<{ chatId: IChat['id']; profile: IUser; userId: IUser['authUserId']; isExternal?: boolean }>) {
			const { chatId, profile, userId, isExternal } = action.payload;

			state.messages = state.messages.map((group) => {
				if (group.chatId === chatId) {
					return {
						...group,
						items: group.items
							.filter((it) => !it.isFirstUnread)
							.map((it) => ({
								...it,
								readBy: it.authorId !== userId && !it.readBy.includes(userId) ? [...it.readBy, userId] : it.readBy,
							})),
					};
				}
				return group;
			});

			if (!isExternal) {
				if (profile.authUserId === userId) {
					state.chats.items = state.chats.items.map((it) => {
						if (it.id === chatId && it.unreadCount) {
							return {
								...it,
								unreadCount: 0,
								unreadMentions: [],
							};
						}
						return it;
					});
				} else {
					state.chats.items = state.chats.items.map((chat) => {
						if (chat.id === chatId && chat.lastMessage?.authorId !== userId) {
							const { lastMessage } = chat;
							return {
								...chat,
								lastMessage: {
									...lastMessage,
									readBy: !lastMessage.readBy.includes(userId) ? [...lastMessage.readBy, userId] : lastMessage.readBy,
								},
							};
						}
						return chat;
					});
				}
			}
		},
		resetMessages(state) {
			state.messages = [];
		},
		saveDraftMessage(state, action: PayloadAction<{ chatId: IChat['id']; message: string }>) {
			state.messages = state.messages.map((group) => {
				if (group.chatId === action.payload.chatId) {
					return {
						...group,
						draftMessage: action.payload.message,
					};
				}

				return group;
			});
		},
		setTimestamp(state, action: PayloadAction<{ chatId: IChat['id']; divider: 'now' | 'original' }>) {
			state.chats.items = state.chats.items
				.map((it) => {
					if (it.id === action.payload.chatId) {
						return {
							...it,
							timestamp: action.payload.divider === 'now' ? Date.now() : it.originalTimestamp,
						};
					}
					return it;
				})
				.sort(sortChats);
		},
		setAISummaryData(state, action: PayloadAction<{ key: keyof IState['AISummaryData']; value: never }>) {
			const { key, value } = action.payload;
			state.AISummaryData[key] = value;
		},
		setUserTypingStatus(state, action: PayloadAction<{ chatId: IChat['id']; userId: IUserSettings['authUserId']; isTyping: boolean }>) {
			const { chatId, userId, isTyping } = action.payload;
			const isUserTyping = !!state.usersTypingStatus[chatId]?.typingUsersIds.includes(userId);
			// a repeated event changes nothing: the state is kept, so the chats aren't re-rendered
			if (isUserTyping === isTyping && state.usersTypingStatus[chatId]) return;
			if (!state.usersTypingStatus[chatId]) {
				state.usersTypingStatus[chatId] = { typingUsersIds: [] };
			}
			const typingUsersIds = state.usersTypingStatus[chatId].typingUsersIds;
			if (isTyping) {
				if (!typingUsersIds.includes(userId)) {
					typingUsersIds.push(userId);
				}
			} else {
				const index = typingUsersIds.indexOf(userId);
				if (index !== -1) {
					typingUsersIds.splice(index, 1);
				}
			}
			state.usersTypingStatus[chatId] = { typingUsersIds };
		},
		updateQuickAnswersTotalActive(state, action: PayloadAction<'increment' | 'decrement'>) {
			if (action.payload === 'increment') {
				state.quickAnswers.meta.totalActive += 1;
			} else if (action.payload === 'decrement') {
				state.quickAnswers.meta.totalActive -= 1;
			}
		},
	},
	extraReducers: {
		[prepareOnboardingTour.type]: resetChats,
		[stopOnboardingTour.type]: resetChats,
		[finishOnboardingTour.type]: resetChats,
		[pauseOnboardingTour.type]: resetChats,
		[resumeOnboardingTour.type]: resetChats,
		[fetchChats.fulfilled.type]: (state, action: PayloadAction<IChat[]>) => {
			state.chats.loading = false;
			state.chats.items = action.payload;
			if (state.chats.currentChatId && !action.payload.find(({ id }) => id === state.chats.currentChatId)) {
				state.messages = state.messages.filter(({ chatId }) => chatId !== state.chats.currentChatId);
				state.chats.currentChatId = undefined;
			}
		},
		[fetchChats.pending.type]: (state) => {
			state.chats.loading = true;
		},
		[fetchChats.rejected.type]: (state) => {
			state.chats.loading = false;
		},
		[fetchMessages.fulfilled.type]: (
			state,
			action: PayloadAction<{ items: IMessage[]; profile: IUser }, string, { arg: FetchMessagesRequest }>,
		) => {
			state.messages = state.messages.map((group) => {
				if (group.chatId === action.meta.arg.chatId) {
					const { dir } = action.meta.arg;
					const lastTimestamp =
						dir === 'prev' || !dir ? action.payload.items[action.payload.items.length - 1]?.timestamp : group.lastTimestamp;
					const firstTimestamp = dir === 'next' || !dir ? action.payload.items[0]?.timestamp : group.firstTimestamp;
					const items =
						dir === 'prev'
							? [...group.items, ...action.payload.items]
							: dir === 'next'
							? [...action.payload.items, ...group.items]
							: action.payload.items;
					return {
						...group,
						items: prepareMessages(getUniqueItems(items), action.payload.profile),
						loading: false,
						lastTimestamp,
						firstTimestamp,
					};
				}
				return group;
			});
		},
		[fetchMessages.pending.type]: (state, action: PayloadAction<unknown, string, { arg: FetchMessagesRequest }>) => {
			if (action.meta.arg.push) return;
			if (action.meta.arg.reconnect) {
				state.messages = state.messages.filter(({ chatId }) => chatId === action.meta.arg.chatId);
			}
			if (!state.messages.find((group) => group.chatId === action.meta.arg.chatId)) {
				state.messages.push({
					chatId: action.meta.arg.chatId,
					items: [],
					loading: true,
					draftMessage: '',
				});
			} else {
				state.messages = state.messages.map((group) => {
					if (group.chatId === action.meta.arg.chatId) {
						return {
							...group,
							loading: true,
						};
					}
					return group;
				});
			}
		},
		[fetchMessages.rejected.type]: (state, action: PayloadAction<unknown, string, { arg: FetchMessagesRequest }>) => {
			state.messages = state.messages.map((group) => {
				if (group.chatId === action.meta.arg.chatId) {
					return {
						...group,
						loading: false,
					};
				}
				return group;
			});
		},
		[goToMessage.fulfilled.type]: (state, action: PayloadAction<{ items: IMessage[]; profile: IUser }, string, { arg: GoToMessageRequest }>) => {
			const isFirstOpenedChat = !state.messages.find((it) => it.chatId === action.payload.items[0]?.chatId);
			const lastTimestamp = action.payload.items[action.payload.items.length - 1]?.timestamp;
			const firstTimestamp = action.payload.items[0]?.timestamp;
			// fix when we go to message in first opened chat
			if (isFirstOpenedChat) {
				state.messages.push({
					draftMessage: '',
					chatId: action.payload.items[0]?.chatId,
					items: prepareMessages(action.payload.items, action.payload.profile),
					loading: false,
					lastTimestamp,
					firstTimestamp,
				});

				return;
			}
			state.messages = state.messages.map((group) => {
				if (group.chatId === action.meta.arg.chatId) {
					return {
						...group,
						items: prepareMessages(action.payload.items, action.payload.profile),
						loading: false,
						lastTimestamp,
						firstTimestamp,
					};
				}
				return group;
			});
		},
		[goToMessage.pending.type]: (state, action: PayloadAction<unknown, string, { arg: GoToMessageRequest }>) => {
			state.messages = state.messages.map((group) => {
				if (group.chatId === action.meta.arg.chatId) {
					return {
						...group,
						loading: true,
					};
				}
				return group;
			});
		},
		[goToMessage.rejected.type]: (state, action: PayloadAction<unknown, string, { arg: GoToMessageRequest }>) => {
			state.messages = state.messages.map((group) => {
				if (group.chatId === action.meta.arg.chatId) {
					return {
						...group,
						loading: false,
					};
				}
				return group;
			});
		},

		[fetchPinedMessages.fulfilled.type]: (state, action: PayloadAction<{ chatId: IChat['id']; items: IMessage[] }>) => {
			// a refetched chat replaces its pinned messages: a second group of the chat was never read (find returns the first one)
			const groupIndex = state.pinedMessages.findIndex((group) => group.chatId === action.payload.chatId);
			if (groupIndex === -1) state.pinedMessages.push(action.payload);
			else state.pinedMessages[groupIndex] = action.payload;
		},
		[getQuickAnswers.pending.type]: (state) => {
			state.quickAnswers.loading = true;
		},
		[getQuickAnswers.rejected.type]: (state) => {
			state.quickAnswers.loading = false;
		},
		[getQuickAnswers.fulfilled.type]: (state, action: PayloadAction<{ data: IQuickAnswer[]; meta: IMeta & { totalActive: number } }>) => {
			const { data, meta } = action.payload;
			state.quickAnswers.data = data;
			state.quickAnswers.meta = meta;
			state.quickAnswers.loading = false;
		},
		[createQuickAnswer.fulfilled.type]: (state, action: PayloadAction<IQuickAnswer>) => {
			state.quickAnswers.data = [action.payload, ...state.quickAnswers.data];
			state.quickAnswers.meta.total += 1;
		},
		[createQuickAnswer.rejected.type]: () => {
			throw new Error('Failed to create quick answer');
		},
		[updateQuickAnswer.fulfilled.type]: (state, action: PayloadAction<IQuickAnswer>) => {
			state.quickAnswers.data = state.quickAnswers.data.map((it) => {
				if (it.id === action.payload.id) return action.payload;
				return it;
			});
		},
		[updateQuickAnswer.rejected.type]: () => {
			throw new Error('Failed to update quick answer');
		},
		[deleteQuickAnswer.fulfilled.type]: (state, action: PayloadAction<IQuickAnswer['id']>) => {
			state.quickAnswers.data = state.quickAnswers.data.filter((it) => it.id !== action.payload);
			state.quickAnswers.meta.total -= 1;
		},
		[getUserSettings.fulfilled.type]: (state, action: PayloadAction<IUserSettings[]>) => {
			if (!action.payload.length) return;
			// eslint-disable-next-line @typescript-eslint/no-unused-vars
			const { id, authUserId, ...restSettings } = action.payload[0];
			state.userSettings = restSettings;
		},
		[updateUserSettings.fulfilled.type]: (state, action: PayloadAction<IUserSettings>) => {
			// eslint-disable-next-line @typescript-eslint/no-unused-vars
			const { id, authUserId, ...restSettings } = action.payload;
			state.userSettings = restSettings;
		},
		[getChatNotes.fulfilled.type]: (state, action: PayloadAction<{ chatId: IChatNote['chatId']; notes: IChatNote[] }>) => {
			state.chatsNotes[action.payload.chatId] = action.payload.notes;
			state.chatsNotesLoading.getting = false;
		},
		[createChatNote.fulfilled.type]: (state, action: PayloadAction<IChatNote>) => {
			if (!state.chatsNotes[action.payload.chatId]) {
				state.chatsNotes[action.payload.chatId] = [];
			}
			state.chatsNotes[action.payload.chatId]?.unshift(action.payload);
			state.chatsNotesLoading.creating = false;
		},
		[deleteChatNote.fulfilled.type]: (state, action: PayloadAction<IChatNote>) => {
			if (!state.chatsNotes[action.payload.chatId]) return;
			state.chatsNotes[action.payload.chatId] = state.chatsNotes[action.payload.chatId].filter((note) => note.id !== action.payload.id);
			state.chatsNotesLoading.deleting = false;
		},
		[updateChatNote.fulfilled.type]: (state, action: PayloadAction<IChatNote>) => {
			if (!state.chatsNotes[action.payload.chatId]) return;
			state.chatsNotes[action.payload.chatId] = state.chatsNotes[action.payload.chatId].map((note) =>
				note.id === action.payload.id ? action.payload : note,
			);
			state.chatsNotesLoading.updating = false;
		},
		[getChatNotes.pending.type]: (state) => {
			state.chatsNotesLoading.getting = true;
		},
		[getChatNotes.rejected.type]: (state) => {
			state.chatsNotesLoading.getting = false;
		},
		[createChatNote.pending.type]: (state) => {
			state.chatsNotesLoading.creating = true;
		},
		[createChatNote.rejected.type]: (state) => {
			state.chatsNotesLoading.creating = false;
		},
		[updateChatNote.pending.type]: (state) => {
			state.chatsNotesLoading.updating = true;
		},
		[updateChatNote.rejected.type]: (state) => {
			state.chatsNotesLoading.updating = false;
		},
		[deleteChatNote.pending.type]: (state) => {
			state.chatsNotesLoading.deleting = true;
		},
		[deleteChatNote.rejected.type]: (state) => {
			state.chatsNotesLoading.deleting = false;
		},
	},
});

export const {
	appendChats,
	setCurrentChat,
	unsetCurrentChat,
	removeChat,
	leaveChat,
	addMembers,
	deleteMembers,
	unshiftMessage,
	updateChat,
	removeMessage,
	updateMessage,
	setEditableMessageId,
	setParentMessageId,
	readMessage,
	readMessages,
	setActiveMessengerType,
	setForwardMessage,
	pinChat,
	unpinChat,
	saveScrollPosition,
	setMessage,
	selectMessage,
	unselectMessage,
	clearSelected,
	incSelectNotMyMessageCount,
	decSelectNotMyMessageCount,
	addMessageInToPined,
	removeMessageFromPined,
	updatePinedMessagesByChatId,
	updateMuteTimestampInChat,
	updateLastUnreadMessage,
	readAllMessages,
	resetMessages,
	saveDraftMessage,
	setTimestamp,
	setAISummaryData,
	setUserTypingStatus,
	filterMessagesWithoutFirstUnread,
	updateQuickAnswersTotalActive,
} = chatSlice.actions;

export default chatSlice.reducer;
