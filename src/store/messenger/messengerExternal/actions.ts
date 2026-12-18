import { createAsyncThunk } from '@reduxjs/toolkit';
import { uspacySdk } from '@uspacy/sdk';
import { IChat, IExternalChatStatus, IFetchChatsParams } from '@uspacy/sdk/lib/models/messenger';
import { IUser } from '@uspacy/sdk/lib/models/user';

import { formatChats } from '../../../helpers/messenger';
import { emulateLoading, getOnboardingTourMocks } from '../../onboardingTour/helpers';

const DEFAULT_EXTERNAL_PAGE_SIZE = 30;
// the Pinned folder is a single page
const PINNED_FOLDER_LIMIT = 100;

export type IExternalChatsFilters = Omit<IFetchChatsParams, 'type' | 'externalStatuses' | 'cursor' | 'limit'>;

/**
 * Cursor (keyset) paginated fetch of ONE external status bucket.
 * Omit `cursor` for the first page (which also returns the `pinned` block).
 */
export const fetchExternalChatsPage = createAsyncThunk(
	'messenger/fetchExternalChatsPage',
	async (
		{
			status,
			cursor,
			limit = DEFAULT_EXTERNAL_PAGE_SIZE,
			getFormattedUserName,
		}: { status: IExternalChatStatus; cursor?: string; limit?: number; getFormattedUserName: (u: Partial<IUser>) => string },
		{ rejectWithValue, getState },
	) => {
		try {
			// eslint-disable-next-line @typescript-eslint/no-explicit-any
			const state: any = getState();
			const mockChats = (await getOnboardingTourMocks(getState))?.externalChats;
			if (mockChats) {
				return emulateLoading({
					status,
					isFirstPage: !cursor,
					pinned: [],
					data: cursor ? [] : mockChats[status] || [],
					nextCursor: null,
					hasNext: false,
				});
			}

			const users = (state.users?.data || []).filter((u) => u.authUserId);
			const profile = state.profile?.data || {};
			const { data } = await uspacySdk.messengerService.getExternalChatsPage({ externalStatuses: status, cursor, limit });
			return {
				status,
				isFirstPage: !cursor,
				pinned: data.pinned ? formatChats(data.pinned, users, profile, getFormattedUserName) : [],
				data: formatChats(data.data || [], users, profile, getFormattedUserName),
				nextCursor: data.nextCursor,
				hasNext: data.hasNext,
			};
		} catch (e) {
			return rejectWithValue(e);
		}
	},
);

/**
 * The Pinned folder: the external chats the user pinned, of every status, latest pin first (one page).
 * The fulfilled reducer puts them into their status buckets and keeps their ids in `pinnedFolder`.
 */
export const fetchExternalPinnedChats = createAsyncThunk(
	'messenger/fetchExternalPinnedChats',
	async (
		{
			filters,
			limit = PINNED_FOLDER_LIMIT,
			getFormattedUserName,
		}: { filters?: IExternalChatsFilters; limit?: number; getFormattedUserName: (u: Partial<IUser>) => string },
		{ rejectWithValue, getState },
	) => {
		try {
			// eslint-disable-next-line @typescript-eslint/no-explicit-any
			const state: any = getState();
			// the onboarding tour shows mock chats, none of them pinned
			if (await getOnboardingTourMocks(getState)) {
				return emulateLoading([] as IChat[]);
			}

			const users = (state.users?.data || []).filter((u) => u.authUserId);
			const profile = state.profile?.data || {};
			const { data } = await uspacySdk.messengerService.getExternalChatsPage({ ...filters, externalStatuses: 'pinned', limit });
			return formatChats(data.data || [], users, profile, getFormattedUserName);
		} catch (e) {
			return rejectWithValue(e);
		}
	},
);

export const fetchExternalChats = createAsyncThunk(
	'messenger/fetchExternalChats',
	async ({ getFormattedUserName }: { getFormattedUserName: (u: Partial<IUser>) => string }, { rejectWithValue, getState }) => {
		try {
			// eslint-disable-next-line @typescript-eslint/no-explicit-any
			const state: any = getState();
			const users = state.users.data.filter((u) => u.authUserId);
			const profile = state.profile.data;
			const { data: items } = await uspacySdk.messengerService.getChats({ type: 'EXTERNAL' });
			return formatChats(items, users, profile, getFormattedUserName);
		} catch (e) {
			return rejectWithValue(e);
		}
	},
);

export const fetchAllExternalChats = createAsyncThunk(
	'messenger/fetchAllExternalChats',
	async ({ rowsPerPage, page }: { rowsPerPage?: number; page?: number }, { rejectWithValue }) => {
		try {
			const payload = await uspacySdk.messengerService.getChats({
				type: 'EXTERNAL',
				all: true,
				include: 'customer_contacts',
				page,
				list: rowsPerPage,
			});
			const { data } = payload as unknown as { data: { data: IChat[]; meta: unknown } };
			return { data: data.data, meta: data.meta };
		} catch (e) {
			return rejectWithValue(e);
		}
	},
);
