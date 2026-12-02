import { createSlice, PayloadAction } from '@reduxjs/toolkit';
import { IErrorsAxiosResponse } from '@uspacy/sdk/lib/models/errors';
import { IFilterField, IFilterPreset } from '@uspacy/sdk/lib/models/filter-preset';
import { IResponseWithMeta } from '@uspacy/sdk/lib/models/response';
import { IPortalSettings } from '@uspacy/sdk/lib/models/settings';
import { IUser, IUserFilter, IUserOnlineStatuses, IUserStatus } from '@uspacy/sdk/lib/models/user';

import { clearUserStatus, setUserStatus } from '../profile/actions';
import { fetchSettings, updateSettings } from '../settings/actions';
import {
	activateUser,
	deactivateUser,
	deleteInvitation,
	fetchUsers,
	fetchUsersByFilters,
	getUsersOnlineStatuses,
	repeatInvitation,
	sendUserInvites,
	updateUser,
	updateUserPosition,
	updateUserRoles,
	uploadAvatar,
} from './actions';
import { IState } from './types';

export const sortPresets = (presets: IFilterPreset<IUserFilter>[]) => {
	return presets.sort((a, b) => {
		if (a.pinned) return -1;
		if (b.pinned) return 1;
		return 0;
	});
};

const initialState: IState = {
	data: [],
	withoutFiredUsers: [],
	hideFiredEmployees: false,
	usersFiltersData: {
		data: [],
		meta: null,
	},
	loading: true,
	loadingUsersByFilter: true,
	loadingUpdatingUser: false,
	loadingOnlineStatuses: false,
	errorLoadingUpdatingUser: null,
	errorLoadingOnlineStatuses: null,
	userFilter: null,
};

export const usersSlice = createSlice({
	name: 'users',
	initialState,
	reducers: {
		setUsers: (state, action: PayloadAction<IUser[]>) => {
			state.data = action.payload;
		},
		updateUserPresence: (state, action: PayloadAction<{ userId: number; lastSeen?: number }>) => {
			const { userId, lastSeen } = action.payload;
			const isOnline = !lastSeen;
			const lastSeenAt = lastSeen ? Math.floor(lastSeen / 1000) : null;
			// only a user whose presence really changed is replaced: a new users list on every presence event
			// re-rendered every component that shows users
			state.data.forEach((user, index) => {
				if (user?.authUserId === userId && (user.isOnline !== isOnline || user.lastSeenAt !== lastSeenAt)) {
					state.data[index] = { ...user, isOnline, lastSeenAt };
				}
			});
		},
		updateUserStatus: (state, action: PayloadAction<{ userId: number; status: IUserStatus | null }>) => {
			const { userId, status } = action.payload;
			state.data = state.data?.map((user) => (Number(user?.id) === Number(userId) ? { ...user, status } : user));
		},
		addUserRoleFromTable(state, action) {
			state.data = state.data.filter((item) => {
				if (item.id === action.payload.id) {
					return item.roles.push(action.payload.role);
				} else {
					return item;
				}
			});
			state.usersFiltersData.data = state.usersFiltersData.data.filter((item) => {
				if (item.id === action.payload.id) {
					return item.roles.push(action.payload.role);
				} else {
					return item;
				}
			});
			// UsersCache.setData(state.data);
		},
		deleteUserRoleFromTable(state, action) {
			state.data = state.data.filter((item) => {
				if (item.id === action.payload.id) {
					const filterData = item.roles.filter((role) => role !== action.payload.role);
					item.roles = filterData;
					return item;
				} else {
					return item;
				}
			});
			state.usersFiltersData.data = state.usersFiltersData.data.filter((item) => {
				if (item.id === action.payload.id) {
					const filterData = item.roles.filter((role) => role !== action.payload.role);
					item.roles = filterData;
					return item;
				} else {
					return item;
				}
			});
			// UsersCache.setData(state.data);
		},
		addDepartmentToUsers(state, action: PayloadAction<{ data: number[]; departmentId: string }>) {
			state.data = state.data.map((it) =>
				action.payload.data.includes(it.id) ? { ...it, departmentsIds: [...(it?.departmentsIds || []), action.payload.departmentId] } : it,
			);
			state.usersFiltersData.data = state.usersFiltersData.data.map((it) =>
				action.payload.data.includes(it.id) ? { ...it, departmentsIds: [...(it?.departmentsIds || []), action.payload.departmentId] } : it,
			);
		},
		removeDepartmentFromUsers(state, action: PayloadAction<{ data: number[]; departmentId: string }>) {
			state.data = state.data.map((it) =>
				action.payload.data.includes(it.id)
					? { ...it, departmentsIds: it.departmentsIds.filter((departmentId) => departmentId !== action.payload.departmentId) }
					: it,
			);
			state.usersFiltersData.data = state.usersFiltersData.data.map((it) =>
				action.payload.data.includes(it.id)
					? { ...it, departmentsIds: it.departmentsIds.filter((departmentId) => departmentId !== action.payload.departmentId) }
					: it,
			);
		},
		setFilterPresets: (
			state,
			action: PayloadAction<{
				data: IFilterPreset<IUserFilter>[];
				filters: Partial<IUserFilter>;
				filterFields: Partial<IFilterField[]>;
			}>,
		) => {
			if (!state.userFilter) state.userFilter = { presets: [] };
			const presets = sortPresets(action.payload.data);
			const currentPreset = presets.find((item) => item.current);
			state.userFilter = {
				presets,
				filters: {
					...currentPreset?.filters,
					...action.payload.filters,
				},
				filterFields: action.payload.filterFields,
			};
		},
		createFilterPreset: (state, action: PayloadAction<{ data: IFilterPreset<IUserFilter> }>) => {
			const presets = sortPresets([
				...state.userFilter.presets.map((it) => ({
					...it,
					current: false,
					pinned: false,
				})),
				action.payload.data,
			]);
			const currentPreset = presets.find((item) => item.current);
			state.userFilter = {
				presets,
				filters: currentPreset?.filters,
				filterFields: currentPreset?.filterFields,
			};
		},
		deleteFilterPreset: (state, action: PayloadAction<{ presetId: IFilterPreset<IUserFilter>['id'] }>) => {
			let newItems = state.userFilter?.presets.filter((item) => item.id !== action.payload.presetId || item.default);
			let needChangeFilter = false;
			const pinnedItem = newItems?.find((item) => item.pinned);
			if (!pinnedItem) {
				newItems = newItems.map((item) => {
					if (item.default) {
						needChangeFilter = true;
						return {
							...item,
							pinned: true,
							current: true,
						};
					}
					return item;
				});
			}
			state.userFilter.presets = newItems;
			if (needChangeFilter) {
				const currentPreset = newItems.find((item) => item.current);
				state.userFilter.filters = currentPreset?.filters;
			}
		},
		updateFilterPreset: (state, action: PayloadAction<{ data: Partial<IFilterPreset<IUserFilter>> }>) => {
			state.userFilter.presets = state.userFilter.presets?.map((item) => {
				if (item.id === action.payload.data.id)
					return {
						...item,
						...action.payload.data,
					};
				return item;
			});
		},
		pinFilterPreset: (state, action: PayloadAction<{ presetId: IFilterPreset<IUserFilter>['id'] }>) => {
			let needChangeFilter = false;
			const newItems = state.userFilter.presets?.map((item) => {
				if (item.id === action.payload.presetId && !item.pinned) {
					needChangeFilter = true;
					return {
						...item,
						pinned: true,
						current: true,
					};
				}
				return {
					...item,
					pinned: false,
				};
			});
			state.userFilter.presets = sortPresets(newItems);
			if (needChangeFilter) {
				const currentPreset = newItems.find((item) => item.current);
				state.userFilter.filters = currentPreset?.filters;
			}
		},
		unpinFilterPreset: (state, action: PayloadAction<{ presetId: IFilterPreset<IUserFilter>['id'] }>) => {
			const newItems = state.userFilter.presets?.map((item) => {
				if (item.id === action.payload.presetId && item.pinned)
					return {
						...item,
						pinned: false,
					};
				if (item.default && !item.pinned) {
					return {
						...item,
						pinned: true,
						current: true,
					};
				}
				return item;
			});
			state.userFilter.presets = sortPresets(newItems);
			const currentPreset = newItems.find((item) => item.current);
			state.userFilter.filters = currentPreset?.filters;
		},
		setCurrentFilterPreset: (state, action: PayloadAction<{ presetId: IFilterPreset<IUserFilter>['id'] }>) => {
			let needChangeFilter = false;
			const newItems = state.userFilter.presets?.map((item) => {
				if (item.id === action.payload.presetId) {
					needChangeFilter = true;
					return {
						...item,
						current: true,
					};
				}
				return {
					...item,
					current: false,
				};
			});
			state.userFilter.presets = newItems;
			if (needChangeFilter) {
				const currentPreset = newItems.find((item) => item.current);
				state.userFilter.filters = currentPreset?.filters;
			}
		},
		updateCurrentPresetFilters: (state, action: PayloadAction<{ filters: Partial<IUserFilter> }>) => {
			state.userFilter.presets = state.userFilter.presets?.map((item) => {
				if (item.current) {
					const it = { ...item, filters: { ...item.filters, ...action.payload.filters } };
					return it;
				}
				return item;
			});
			state.userFilter.filters = { ...state.userFilter?.filters, ...action.payload.filters };
		},
		updateCurrentFilters: (state, action: PayloadAction<{ filters: Partial<IUserFilter> }>) => {
			state.userFilter.filters = { ...state.userFilter?.filters, ...action.payload.filters };
		},
		updateCurrentFilterFields: (state, action: PayloadAction<{ filterFields: Partial<IFilterField[]> }>) => {
			state.userFilter.filterFields = action.payload.filterFields;
		},
		clearItems: (state: IState) => {
			state.usersFiltersData = initialState.usersFiltersData;
		},
	},
	extraReducers: {
		[fetchSettings.fulfilled.type]: (state, action: PayloadAction<IPortalSettings>) => {
			state.hideFiredEmployees = action?.payload?.hideFiredEmployees || false;

			if (action?.payload?.hideFiredEmployees) {
				state.withoutFiredUsers = state.withoutFiredUsers.filter((user) => {
					if (!user.authUserId) return false;
					if (!user?.active && user?.registered) return false;
					return true;
				});
			} else {
				state.withoutFiredUsers = state.data.filter((user) => !!user.authUserId);
			}
		},
		[updateSettings.fulfilled.type]: (state, action: PayloadAction<IPortalSettings>) => {
			if (action?.payload?.hideFiredEmployees) {
				state.withoutFiredUsers = state.withoutFiredUsers.filter((user) => {
					if (!user.authUserId) return false;
					if (!user?.active && user?.registered) return false;
					return true;
				});
			} else {
				state.withoutFiredUsers = state.data.filter((user) => !!user.authUserId);
			}
		},
		[fetchUsersByFilters.fulfilled.type]: (state, action: PayloadAction<IResponseWithMeta<IUser>>) => {
			state.loadingUsersByFilter = false;
			state.usersFiltersData = !!action.payload.aborted ? state.usersFiltersData : action.payload;
		},
		[fetchUsersByFilters.pending.type]: (state) => {
			state.loadingUsersByFilter = true;
			state.errorLoading = '';
		},
		[fetchUsersByFilters.rejected.type]: (state, action: PayloadAction<string>) => {
			state.loadingUsersByFilter = false;
			state.errorLoading = action.payload;
		},
		[fetchUsers.fulfilled.type]: (state, action: PayloadAction<IUser[], string, { arg: boolean }>) => {
			state.loading = false;
			state.data = action.payload.filter((user) => !!user.authUserId);
			if (state.hideFiredEmployees) {
				state.withoutFiredUsers = action.payload.filter((user) => {
					if (!user.authUserId) return false;
					if (!user?.active && user?.registered) return false;
					return true;
				});
			} else {
				state.withoutFiredUsers = action.payload.filter((user) => !!user.authUserId);
			}
		},
		[fetchUsers.pending.type]: (state) => {
			state.loading = true;
			state.errorLoading = '';
		},
		[fetchUsers.rejected.type]: (state, action: PayloadAction<string>) => {
			state.loading = false;
			state.errorLoading = action.payload;
		},
		[updateUser.fulfilled.type]: (state, action: PayloadAction<IUser>) => {
			state.loadingUpdatingUser = false;
			state.errorLoadingUpdatingUser = null;
			state.data = state.data.map((user) => (user.id === action.payload.id ? action.payload : user));
			state.usersFiltersData.data = state.usersFiltersData.data.map((user) => (user.id === action.payload.id ? action.payload : user));
			// UsersCache.setData(state.data);
		},
		[setUserStatus.fulfilled.type]: (state, action: PayloadAction<{ userId: number; status: IUserStatus | null }>) => {
			const { userId, status } = action.payload;
			state.data = state.data?.map((user) => (Number(user?.id) === Number(userId) ? { ...user, status } : user));
		},
		[clearUserStatus.fulfilled.type]: (state, action: PayloadAction<{ userId: number; status: IUserStatus | null }>) => {
			const { userId } = action.payload;
			state.data = state.data?.map((user) => (Number(user?.id) === Number(userId) ? { ...user, status: null } : user));
		},
		[updateUser.pending.type]: (state) => {
			state.loadingUpdatingUser = true;
			state.errorLoadingUpdatingUser = null;
		},
		[updateUser.rejected.type]: (state, action: PayloadAction<IErrorsAxiosResponse>) => {
			state.loadingUpdatingUser = false;
			state.errorLoadingUpdatingUser = action.payload;
		},
		[updateUserPosition.fulfilled.type]: (state, action: PayloadAction<IUser>) => {
			state.loadingUpdatingUser = false;
			state.errorLoadingUpdatingUser = null;
			state.data = state.data.map((user) => (user.id === action.payload.id ? action.payload : user));
			state.usersFiltersData.data = state.usersFiltersData.data.map((user) => (user.id === action.payload.id ? action.payload : user));
			// UsersCache.setData(state.data);
		},
		[updateUserPosition.pending.type]: (state) => {
			state.loadingUpdatingUser = true;
			state.errorLoadingUpdatingUser = null;
		},
		[updateUserPosition.rejected.type]: (state, action: PayloadAction<IErrorsAxiosResponse>) => {
			state.loadingUpdatingUser = false;
			state.errorLoadingUpdatingUser = action.payload;
		},
		[updateUserRoles.fulfilled.type]: (state, action: PayloadAction<IUser>) => {
			state.loadingUpdatingUser = false;
			state.errorLoadingUpdatingUser = null;
			state.data = state.data.map((user) => (user.id === action.payload.id ? action.payload : user));
			state.usersFiltersData.data = state.usersFiltersData.data.map((user) => (user.id === action.payload.id ? action.payload : user));
			// UsersCache.setData(state.data);
		},
		[updateUserRoles.pending.type]: (state) => {
			state.loadingUpdatingUser = true;
			state.errorLoadingUpdatingUser = null;
		},
		[updateUserRoles.rejected.type]: (state, action: PayloadAction<IErrorsAxiosResponse>) => {
			state.loadingUpdatingUser = false;
			state.errorLoadingUpdatingUser = action.payload;
		},
		[deactivateUser.fulfilled.type]: (state, action: PayloadAction<IUser>) => {
			state.loadingUpdatingUser = false;
			state.errorLoadingUpdatingUser = null;
			state.data = state.data.map((user) => (user.id === action.payload.id ? action.payload : user));
			state.usersFiltersData.data = state.usersFiltersData.data.map((user) => (user.id === action.payload.id ? action.payload : user));
			// UsersCache.setData(state.data);
		},
		[deactivateUser.pending.type]: (state) => {
			state.loadingUpdatingUser = true;
			state.errorLoadingUpdatingUser = null;
		},
		[deactivateUser.rejected.type]: (state, action: PayloadAction<IErrorsAxiosResponse>) => {
			state.loadingUpdatingUser = false;
			state.errorLoadingUpdatingUser = action.payload;
		},
		[activateUser.fulfilled.type]: (state, action: PayloadAction<IUser>) => {
			state.loadingUpdatingUser = false;
			state.errorLoadingUpdatingUser = null;
			state.data = state.data.map((user) => (user.id === action.payload.id ? action.payload : user));
			state.usersFiltersData.data = state.usersFiltersData.data.map((user) => (user.id === action.payload.id ? action.payload : user));
			// UsersCache.setData(state.data);
		},
		[activateUser.pending.type]: (state) => {
			state.loadingUpdatingUser = true;
			state.errorLoadingUpdatingUser = null;
		},
		[activateUser.rejected.type]: (state, action: PayloadAction<IErrorsAxiosResponse>) => {
			state.loadingUpdatingUser = false;
			state.errorLoadingUpdatingUser = action.payload;
		},
		[sendUserInvites.fulfilled.type]: (state) => {
			state.loadingUpdatingUser = false;
			state.errorLoadingUpdatingUser = null;
		},
		[sendUserInvites.pending.type]: (state) => {
			state.loadingUpdatingUser = true;
			state.errorLoadingUpdatingUser = null;
		},
		[sendUserInvites.rejected.type]: (state, action: PayloadAction<IErrorsAxiosResponse>) => {
			state.loadingUpdatingUser = false;
			state.errorLoadingUpdatingUser = action.payload;
		},
		[repeatInvitation.fulfilled.type]: (state, action: PayloadAction<string>) => {
			state.loadingUpdatingUser = false;
			state.errorLoadingUpdatingUser = null;
			state.data = state.data.map((user) =>
				user.id.toString() === action.payload.toString() ? { ...user, dateOfInvitation: new Date().getTime() / 1000 } : user,
			);
			state.usersFiltersData.data = state.usersFiltersData.data.map((user) =>
				user.id.toString() === action.payload.toString() ? { ...user, dateOfInvitation: new Date().getTime() / 1000 } : user,
			);

			// UsersCache.setData(state.data);
		},
		[repeatInvitation.pending.type]: (state) => {
			state.loadingUpdatingUser = true;
			state.errorLoadingUpdatingUser = null;
		},
		[repeatInvitation.rejected.type]: (state, action: PayloadAction<IErrorsAxiosResponse>) => {
			state.loadingUpdatingUser = false;
			state.errorLoadingUpdatingUser = action.payload;
		},
		[deleteInvitation.fulfilled.type]: (state, action: PayloadAction<string>) => {
			state.loadingUpdatingUser = false;
			state.errorLoadingUpdatingUser = null;
			state.data = state.data.filter((user) => user.id.toString() !== action.payload.toString());
			state.usersFiltersData.data = state.usersFiltersData.data.filter((user) => user.id.toString() !== action.payload.toString());
			// UsersCache.setData(state.data);
		},
		[deleteInvitation.pending.type]: (state) => {
			state.loadingUpdatingUser = true;
			state.errorLoadingUpdatingUser = null;
		},
		[deleteInvitation.rejected.type]: (state, action: PayloadAction<IErrorsAxiosResponse>) => {
			state.loadingUpdatingUser = false;
			state.errorLoadingUpdatingUser = action.payload;
		},
		[uploadAvatar.fulfilled.type]: (state, action: PayloadAction<IUser>) => {
			state.loadingUpdatingUser = false;
			state.errorLoadingUpdatingUser = null;
			state.data = state.data.map((user) => (user.id === action.payload.id ? action.payload : user));
			state.usersFiltersData.data = state.usersFiltersData.data.map((user) => (user.id === action.payload.id ? action.payload : user));
			// UsersCache.setData(state.data);
		},
		[uploadAvatar.pending.type]: (state) => {
			state.loadingUpdatingUser = true;
			state.errorLoadingUpdatingUser = null;
		},
		[uploadAvatar.rejected.type]: (state, action: PayloadAction<IErrorsAxiosResponse>) => {
			state.loadingUpdatingUser = false;
			state.errorLoadingUpdatingUser = action.payload;
		},
		[getUsersOnlineStatuses.fulfilled.type]: (state, action: PayloadAction<IUserOnlineStatuses>) => {
			state.loadingOnlineStatuses = false;
			state.errorLoadingOnlineStatuses = null;
			state.data.forEach((user, index) => {
				const isOnline = action?.payload?.[user?.id]?.isOnline || false;
				const lastSeenAt = action?.payload?.[user?.id]?.lastSeenAt || null;
				// unchanged users are kept: the statuses are refetched on every return to the tab
				if (user && user.isOnline === isOnline && user.lastSeenAt === lastSeenAt) return;
				state.data[index] = { ...user, isOnline, lastSeenAt };
			});
		},
		[getUsersOnlineStatuses.pending.type]: (state) => {
			state.loadingOnlineStatuses = true;
			state.errorLoadingOnlineStatuses = null;
		},
		[getUsersOnlineStatuses.rejected.type]: (state, action: PayloadAction<IErrorsAxiosResponse>) => {
			state.loadingOnlineStatuses = false;
			state.errorLoadingOnlineStatuses = action.payload;
		},
	},
});

export const {
	setUsers,
	updateUserPresence,
	updateUserStatus,
	addUserRoleFromTable,
	addDepartmentToUsers,
	removeDepartmentFromUsers,
	deleteUserRoleFromTable,
	setFilterPresets,
	createFilterPreset,
	deleteFilterPreset,
	updateFilterPreset,
	updateCurrentPresetFilters,
	updateCurrentFilters,
	pinFilterPreset,
	unpinFilterPreset,
	setCurrentFilterPreset,
	updateCurrentFilterFields,
} = usersSlice.actions;

export default usersSlice.reducer;
