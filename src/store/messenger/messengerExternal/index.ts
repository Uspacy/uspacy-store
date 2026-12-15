/* eslint-disable no-console */
import { createSlice, PayloadAction } from '@reduxjs/toolkit';
import { IEntityData } from '@uspacy/sdk/lib/models/crm-entities';
import { EActiveEntity, IChat, ICrmConnectEntity, IMessage } from '@uspacy/sdk/lib/models/messenger';
import { IMeta, ITask } from '@uspacy/sdk/lib/models/tasks';
import { IUser } from '@uspacy/sdk/lib/models/user';

import {
	checkExtChatStatus,
	getUniqueItems,
	IMessagesReader,
	onlyUnique,
	readLastMessageInChat,
	readLastMessagesInChat,
	removeChatFromOtherBuckets,
	separateExternalChats,
	sortChats,
	updateChatById,
	updateExternalChat,
	updateLastMessageInExternalChat,
	updateUnreadCountAndMentionedByChatId,
} from '../../../helpers/messenger';
import { finishOnboardingTour, pauseOnboardingTour, prepareOnboardingTour, resumeOnboardingTour, stopOnboardingTour } from '../../onboardingTour';
import { fetchAllExternalChats, fetchExternalChats, fetchExternalChatsPage } from './actions';
import { IExternalChatsPagination, IState } from './types';

const STATUS_TO_ENUM: Record<'active' | 'undistributed' | 'inactive', EActiveEntity> = {
	active: EActiveEntity.ACTIVE_EXTERNAL,
	undistributed: EActiveEntity.UNDISTRIBUTED_EXTERNAL,
	inactive: EActiveEntity.INACTIVE_EXTERNAL,
};

const initialPaginationBucket = { cursor: null, hasNext: false, loadingMore: false };

const initialPagination: IExternalChatsPagination = {
	active: { ...initialPaginationBucket },
	undistributed: { ...initialPaginationBucket },
	inactive: { ...initialPaginationBucket },
};

const initialConnectEntities = {
	leads: [],
	contacts: [],
	companies: [],
	deals: [],
};

const initialState: IState = {
	externalChats: {
		loading: true,
		items: {
			active: [],
			undistributed: [],
			inactive: [],
		},
		pagination: initialPagination,
		journalList: {
			data: [],
		},
		externalChatsLength: 0,
		crmConnectEntities: initialConnectEntities,
		connectedTasks: [],
		isLoadingConnectedTasks: false,
		connectedSmartObjects: {},
		isLoadingConnectedSmartObjects: false,
	},
};

const resetExternalChats = (state: IState) => {
	state.externalChats.items = initialState.externalChats.items;
	state.externalChats.pagination = initialPagination;
	state.externalChats.externalChatsLength = 0;
	state.externalChats.firstPagesPending = 0;
	state.externalChats.loading = true;
};

export const externalChatSlice = createSlice({
	name: 'messengerExternal',
	initialState,
	reducers: {
		setCurrentChat(state, action: PayloadAction<string>) {
			state.externalChats.currentChatId = action.payload;
		},
		unsetCurrentChat(state) {
			state.externalChats.currentChatId = undefined;
		},
		updateChat(state, action: PayloadAction<IChat>) {
			state.externalChats.items = updateExternalChat(state.externalChats.items, action.payload);
			state.externalChats.journalList.data = updateChatById(state.externalChats.journalList.data, action.payload);
		},
		addChatToActive(state, action: PayloadAction<IChat>) {
			// a chat lives in one status bucket only, otherwise lists combining them show it several times
			state.externalChats.items = removeChatFromOtherBuckets(state.externalChats.items, action.payload.id, 'active');
			if (state.externalChats.items.active.findIndex((chat) => chat.id === action.payload.id) !== -1) {
				return;
			}
			state.externalChats.items.active = [action.payload, ...state.externalChats.items.active];
			state.externalChats.journalList.data = updateChatById(state.externalChats.journalList.data, action.payload);
		},
		addChatToActiveIfDontExists(state, action: PayloadAction<IChat>) {
			if (state.externalChats.items.active.findIndex((chat) => chat.id === action.payload.id) !== -1) {
				return;
			}
			state.externalChats.items.active = [action.payload, ...state.externalChats.items.active];
			state.externalChats.items.undistributed = state.externalChats.items.undistributed.filter((chat) => chat.id !== action.payload.id);
			state.externalChats.items.inactive = state.externalChats.items.inactive.filter((chat) => chat.id !== action.payload.id);
		},
		addChatToInactive(state, action: PayloadAction<IChat>) {
			state.externalChats.items = removeChatFromOtherBuckets(state.externalChats.items, action.payload.id, 'inactive');
			if (state.externalChats.items.inactive.findIndex((chat) => chat.id === action.payload.id) !== -1) {
				return;
			}
			state.externalChats.items.inactive = [action.payload, ...state.externalChats.items.inactive];
			state.externalChats.journalList.data = updateChatById(state.externalChats.journalList.data, action.payload);
		},
		addChatToUndistributed(state, action: PayloadAction<IChat>) {
			state.externalChats.items = removeChatFromOtherBuckets(state.externalChats.items, action.payload.id, 'undistributed');
			if (state.externalChats.items.undistributed.findIndex((chat) => chat.id === action.payload.id) !== -1) {
				return;
			}
			state.externalChats.items.undistributed = [action.payload, ...state.externalChats.items.undistributed];
			state.externalChats.journalList.data = updateChatById(state.externalChats.journalList.data, action.payload);
		},
		removeChatFromUndistributed(state, action: PayloadAction<IChat['id']>) {
			state.externalChats.items.undistributed = state.externalChats.items.undistributed.filter((chat) => chat.id !== action.payload);
		},
		removeChatFromInactive(state, action: PayloadAction<IChat['id']>) {
			state.externalChats.items.inactive = state.externalChats.items.inactive.filter((chat) => chat.id !== action.payload);
		},
		removeChatFromActive(state, action: PayloadAction<IChat['id']>) {
			if (state.externalChats.currentChatId === action.payload) {
				state.externalChats.currentChatId = undefined;
			}
			state.externalChats.items.active = state.externalChats.items.active.filter((chat) => chat.id !== action.payload);
		},
		unshiftLastMessage(state, action: PayloadAction<{ chatId: string; item: IMessage; profile: IUser }>) {
			const { chatId, item, profile } = action.payload;
			state.externalChats.items = updateLastMessageInExternalChat(state.externalChats.items, chatId, item, profile);
		},
		addExternalMembersAction(state, action: PayloadAction<{ id: string; members: number[] }>) {
			// Add members to active chat
			state.externalChats.items = {
				...state.externalChats.items,
				active: state.externalChats.items.active.map((chat) => {
					if (chat.id === action.payload.id) {
						return {
							...chat,
							members: [...chat.members, ...action.payload.members].filter(onlyUnique),
						};
					}
					return chat;
				}),
			};

			// Add members to journal list
			const currentMembers = state.externalChats.journalList.data.find((chat) => chat.id === action.payload.id)?.members || [];
			state.externalChats.journalList.data = updateChatById(state.externalChats.journalList.data, {
				id: action.payload.id,
				members: [...currentMembers, ...action.payload.members].filter(onlyUnique),
			});
		},
		deleteExternalMembersAction(state, action: PayloadAction<{ id: string; members: number[] }>) {
			// Remove members from active chat
			state.externalChats.items = {
				...state.externalChats.items,
				active: state.externalChats.items.active.map((chat) => {
					if (chat.id === action.payload.id) {
						return {
							...chat,
							members: chat.members.filter((m) => !action.payload.members.includes(m)),
						};
					}
					return chat;
				}),
			};

			// Remove members from journal list
			const currentMembers = state.externalChats.journalList.data.find((chat) => chat.id === action.payload.id)?.members || [];
			state.externalChats.journalList.data = updateChatById(state.externalChats.journalList.data, {
				id: action.payload.id,
				members: currentMembers.filter((m) => !action.payload.members.includes(m)),
			});
		},
		readLastMessageInExternalChat(state, action: PayloadAction<{ message: IMessage; userId: number }>) {
			const { message, userId } = action.payload;
			state.externalChats.items.active = updateUnreadCountAndMentionedByChatId(
				readLastMessageInChat(state.externalChats.items.active, message, userId),
				message.chatId,
				userId,
				message,
			);
		},
		readExtMessagesAction(
			state,
			action: PayloadAction<{ items: { id: string; readBy: number[] }[]; chatId: string; profile: IUser } & IMessagesReader>,
		) {
			const { items, chatId, profile, userId, unreadCount, unreadMentions } = action.payload;
			state.externalChats.items.active = readLastMessagesInChat(state.externalChats.items.active, items, chatId, profile, {
				userId,
				unreadCount,
				unreadMentions,
			});
		},
		setTimestamp(state, action: PayloadAction<{ chatId: IChat['id']; divider: 'now' | 'original' }>) {
			state.externalChats.items.active = state.externalChats.items.active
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
		setInviteStatus(state, action: PayloadAction<{ chatId: IChat['id']; value: boolean }>) {
			state.externalChats.items.active = state.externalChats.items.active.map((it) => {
				if (it.id === action.payload.chatId)
					return {
						...it,
						isInviteChat: action.payload.value,
					};
				return it;
			});
		},
		setConnectedCrmEntities(state, action: PayloadAction<IState['externalChats']['crmConnectEntities']>) {
			state.externalChats.crmConnectEntities = action.payload;
		},
		updateConnectedCrmEntitiesByKey(
			state,
			action: PayloadAction<{ type: keyof IState['externalChats']['crmConnectEntities']; items: ICrmConnectEntity[] }>,
		) {
			const { type, items } = action.payload;
			state.externalChats.crmConnectEntities[type] = items;
		},
		addConnectedCrmEntities(
			state,
			action: PayloadAction<{ type: keyof IState['externalChats']['crmConnectEntities']; item: ICrmConnectEntity }>,
		) {
			state.externalChats.crmConnectEntities[action.payload.type].push(action.payload.item);
		},
		readExtChat(state, action: PayloadAction<{ chatId: IChat['id']; profile: IUser; userId: IUser['authUserId'] }>) {
			const { chatId, profile, userId } = action.payload;

			if (profile.authUserId === userId) {
				state.externalChats.items.active = state.externalChats.items.active.map((it) => {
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
				state.externalChats.items.active = state.externalChats.items.active.map((chat) => {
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
		},
		setConnectedTasks(state, action: PayloadAction<ITask[]>) {
			state.externalChats.connectedTasks = action.payload;
		},
		addConnectedTask(state, action: PayloadAction<ITask>) {
			if (!state.externalChats.connectedTasks.find((task) => task.id === action.payload.id)) {
				state.externalChats.connectedTasks.push(action.payload);
			}
		},
		removeConnectedTask(state, action: PayloadAction<ITask['id']>) {
			state.externalChats.connectedTasks = state.externalChats.connectedTasks.filter((task) => task.id !== action.payload);
		},
		setIsLoadingConnectedTasks(state, action: PayloadAction<boolean>) {
			state.externalChats.isLoadingConnectedTasks = action.payload;
		},
		setConnectedSmartObjects(state, action: PayloadAction<Record<string, IEntityData[]>>) {
			state.externalChats.connectedSmartObjects = action.payload;
		},
		addConnectedSmartObject(state, action: PayloadAction<{ code: string; item: IEntityData }>) {
			const { code, item } = action.payload;
			const items = state.externalChats.connectedSmartObjects[code] || [];
			if (items.some((it) => String(it.id) === String(item.id))) return;
			state.externalChats.connectedSmartObjects[code] = [...items, item];
		},
		updateConnectedSmartObject(state, action: PayloadAction<{ code: string; item: Partial<IEntityData> & Pick<IEntityData, 'id'> }>) {
			const { code, item } = action.payload;
			const items = state.externalChats.connectedSmartObjects[code];
			if (!items) return;
			state.externalChats.connectedSmartObjects[code] = items.map((it) => (String(it.id) === String(item.id) ? { ...it, ...item } : it));
		},
		removeConnectedSmartObject(state, action: PayloadAction<{ code: string; id: IEntityData['id'] | string }>) {
			const { code, id } = action.payload;
			const items = (state.externalChats.connectedSmartObjects[code] || []).filter((it) => String(it.id) !== String(id));
			if (items.length) {
				state.externalChats.connectedSmartObjects[code] = items;
			} else {
				delete state.externalChats.connectedSmartObjects[code];
			}
		},
		setIsLoadingConnectedSmartObjects(state, action: PayloadAction<boolean>) {
			state.externalChats.isLoadingConnectedSmartObjects = action.payload;
		},
	},
	extraReducers: {
		[prepareOnboardingTour.type]: resetExternalChats,
		[stopOnboardingTour.type]: resetExternalChats,
		[finishOnboardingTour.type]: resetExternalChats,
		[pauseOnboardingTour.type]: resetExternalChats,
		[resumeOnboardingTour.type]: resetExternalChats,
		[fetchExternalChatsPage.pending.type]: (
			state,
			action: PayloadAction<unknown, string, { arg: { status: keyof typeof STATUS_TO_ENUM; cursor?: string } }>,
		) => {
			const { status, cursor } = action.meta.arg;
			// pagination can be missing when state is hydrated from an older persisted shape
			if (!state.externalChats.pagination) {
				state.externalChats.pagination = { ...initialPagination };
			}
			if (cursor) {
				state.externalChats.pagination[status].loadingMore = true;
			} else {
				state.externalChats.firstPagesPending = (state.externalChats.firstPagesPending || 0) + 1;
				state.externalChats.loading = true;
			}
		},
		[fetchExternalChatsPage.fulfilled.type]: (
			state,
			action: PayloadAction<{
				status: keyof typeof STATUS_TO_ENUM;
				isFirstPage: boolean;
				pinned: IChat[];
				data: IChat[];
				nextCursor: string | null;
				hasNext: boolean;
			}>,
		) => {
			const { status, isFirstPage, pinned, data, nextCursor, hasNext } = action.payload;
			const enumStatus = STATUS_TO_ENUM[status];
			const tagged = [...(isFirstPage ? pinned : []), ...data].map((chat) => ({ ...chat, externalChatStatus: enumStatus }));
			const prevItems = state.externalChats.items[status] || [];
			// The first page replaces the bucket, but keep the opened chat if it was added on demand
			// (deep link, search) before this page arrived — otherwise it vanishes from the screen.
			const { currentChatId } = state.externalChats;
			const currentChat = isFirstPage && currentChatId ? prevItems.find((chat) => chat.id === currentChatId) : undefined;
			const items = isFirstPage ? [...tagged, ...(currentChat ? [currentChat] : [])] : [...prevItems, ...tagged];
			state.externalChats.items[status] = getUniqueItems(items).sort(sortChats);
			if (!state.externalChats.pagination) {
				state.externalChats.pagination = { ...initialPagination };
			}
			state.externalChats.pagination[status] = { cursor: nextCursor, hasNext, loadingMore: false };
			if (isFirstPage) {
				state.externalChats.firstPagesPending = Math.max((state.externalChats.firstPagesPending || 0) - 1, 0);
			}
			state.externalChats.loading = !!state.externalChats.firstPagesPending;
			state.externalChats.externalChatsLength =
				(state.externalChats.items.active?.length || 0) +
				(state.externalChats.items.undistributed?.length || 0) +
				(state.externalChats.items.inactive?.length || 0);
		},
		[fetchExternalChatsPage.rejected.type]: (
			state,
			action: PayloadAction<unknown, string, { arg: { status: keyof typeof STATUS_TO_ENUM; cursor?: string } }>,
		) => {
			const status = action.meta?.arg?.status;
			if (status && state.externalChats.pagination?.[status]) {
				state.externalChats.pagination[status].loadingMore = false;
			}
			if (action.meta?.arg && !action.meta.arg.cursor) {
				state.externalChats.firstPagesPending = Math.max((state.externalChats.firstPagesPending || 0) - 1, 0);
			}
			state.externalChats.loading = !!state.externalChats.firstPagesPending;
		},
		[fetchExternalChats.fulfilled.type]: (state, action: PayloadAction<IChat[]>) => {
			state.externalChats.loading = false;
			state.externalChats.externalChatsLength = action.payload.length;
			state.externalChats.items = separateExternalChats(action.payload);
		},
		[fetchExternalChats.pending.type]: (state) => {
			state.externalChats.loading = true;
		},
		[fetchExternalChats.rejected.type]: (state) => {
			state.externalChats.loading = false;
		},
		[fetchAllExternalChats.fulfilled.type]: (state, action: PayloadAction<{ data: IChat[]; meta: IMeta }>) => {
			const preparedChats: IChat[] = action.payload.data.map((chat) => {
				// eslint-disable-next-line @typescript-eslint/no-unused-vars
				const [isActive, isUndistributed, isInactive] = checkExtChatStatus(chat);
				return {
					...chat,
					externalChatStatus: isActive
						? EActiveEntity.ACTIVE_EXTERNAL
						: isInactive
						? EActiveEntity.INACTIVE_EXTERNAL
						: EActiveEntity.UNDISTRIBUTED_EXTERNAL,
				};
			});
			state.externalChats.journalList = {
				data: preparedChats,
				meta: action.payload.meta,
			};
		},
	},
});

export const {
	setCurrentChat,
	unsetCurrentChat,
	addChatToActive,
	addChatToActiveIfDontExists,
	addChatToInactive,
	removeChatFromUndistributed,
	removeChatFromActive,
	unshiftLastMessage,
	removeChatFromInactive,
	updateChat,
	addChatToUndistributed,
	addExternalMembersAction,
	deleteExternalMembersAction,
	readLastMessageInExternalChat,
	readExtMessagesAction,
	setTimestamp,
	setInviteStatus,
	setConnectedCrmEntities,
	addConnectedCrmEntities,
	updateConnectedCrmEntitiesByKey,
	readExtChat,
	setConnectedTasks,
	addConnectedTask,
	removeConnectedTask,
	setIsLoadingConnectedTasks,
	setConnectedSmartObjects,
	addConnectedSmartObject,
	updateConnectedSmartObject,
	removeConnectedSmartObject,
	setIsLoadingConnectedSmartObjects,
} = externalChatSlice.actions;

export default externalChatSlice.reducer;
