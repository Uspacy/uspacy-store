import { createSlice, current, PayloadAction } from '@reduxjs/toolkit';
import { IErrorsAxiosResponse } from '@uspacy/sdk/lib/models/errors';
import { IPermissions, IPermissionsFunnelsResponse, IRole } from '@uspacy/sdk/lib/models/roles';

import { disabledPermissions } from '../../helpers/disabledPermissions';
import {
	createRole,
	deleteRole,
	fetchPermissions,
	fetchRole,
	fetchRoles,
	getPermissionsFunnels,
	updateRole,
	updateRolePermisionsFunnels,
} from './actions';
import { idsForDisableDeleting } from './disableDeleting.enum';
import { ACTION_HISTORY_PERMISSION, PermissionsControllerViewEnums } from './role.enums';
import { IState } from './types';

const MATRIX_PERMISSION_GROUPS = ['create', 'edit', 'view', 'delete'];

// groups the matrix does not render (export, etc.) must survive a role save
const getExtraPermissionGroups = (permissions: IPermissions) =>
	Object.fromEntries(
		Object.entries(permissions || {})
			.filter(([key, value]) => !MATRIX_PERMISSION_GROUPS.includes(key) && Array.isArray(value))
			.map(([key, value]) => [key, [...value]]),
	);

const initialState = {
	roles: [],
	loadingRoles: false,
	permissions: {
		create: [],
		edit: [],
		view: [],
		delete: [],
	},
	createPermissions: {
		create: [...disabledPermissions.create, 'hrm.department.create.allowed'],
		edit: [...disabledPermissions.edit, 'hrm.department.edit.allowed'],
		view: [...disabledPermissions.view, 'hrm.department.view.allowed'],
		delete: [...disabledPermissions.delete, 'hrm.department.delete.allowed'],
	},
	createPermissionsModal: {
		create: [],
		edit: [],
		view: [],
		delete: [],
	},
	modalActiveType: '',
	permissionsControllerView: PermissionsControllerViewEnums,
	filterCounter: 0,
	errorLoadingRoles: null,
	roleData: {},
	activeRole: null,
	permissionsFunnels: {},
} as IState;

const rolesReducer = createSlice({
	name: 'rolesReducer',
	initialState,
	reducers: {
		getNextVal(state, action) {
			const { tabName, categoryName, colName, targetVal, storeKey, currPickPermission, funnelKey } = action.payload;

			const FUNNEL_ROLES = ['setter', 'responsible', 'accomplice', 'auditor'];
			const filteredCurrColName = colName === 'view' ? 'edit' : 'delete';
			const currStoreData = current(state[storeKey][filteredCurrColName]);
			const prefix = `${tabName}.${categoryName}.${filteredCurrColName}`;

			if (!['view', 'edit'].includes(colName)) return;

			const validNextVal = {
				mine: ['allowed', 'department'],
				disabled: ['allowed', 'mine', 'department'],
				department: ['allowed'],
			};

			const groups = new Map<string, string>();
			currStoreData.forEach((item) => {
				if (item.split('.').splice(0, 3).join('.') !== prefix) return;
				if (item.includes('disabled-any')) return;

				const parts = item.split('.');
				const last = parts[parts.length - 1];
				const roleKey = tabName === 'tasks' && FUNNEL_ROLES.includes(last) ? last : 'plain';

				if (funnelKey && roleKey !== funnelKey) return;

				groups.set(roleKey, item);
			});

			let result = [...currStoreData];
			groups.forEach((item, roleKey) => {
				const currVal = item.split('.')[3];
				if (validNextVal[targetVal]?.includes(currVal)) {
					const newItem = roleKey === 'plain' ? `${prefix}.${targetVal}` : `${prefix}.${targetVal}.${roleKey}`;
					result = result.filter((it) => it !== item);
					result.push(newItem);
				}
			});

			if (colName === 'view' && currPickPermission) result.push(currPickPermission);

			state[storeKey][filteredCurrColName] = result;
		},
		selectedRole(state, action) {
			state.roleData = action.payload;
			if (state.activeRole === '') {
				state.roleData.name = '';
				state.roleData.userList = [];
			}
		},
		addUserFromTable(state, action) {
			state.roles = state.roles.filter((role) => {
				if (role.title === action.payload.roleName && role.userList.map((user) => user.id) != action.payload.user.id) {
					return role.userList.push(action.payload.user);
				} else {
					return role;
				}
			});
		},
		resetCounter(state) {
			state.filterCounter = 0;
			state.activeRole = '';
		},
		resetTable(state, action) {
			state[action.payload.permissionsType] = {
				create: [],
				edit: [],
				view: [],
				delete: [],
			};
		},
		setActiveRole(state, action) {
			if (state.activeRole === action.payload) {
				state.activeRole = '';
				state.filterCounter = 0;
			} else {
				state.activeRole = action.payload;
				state.filterCounter = 1;
			}
		},
		updatePermission(state, action) {
			const currPoint = state[action.payload.permissionsType][action.payload.key];
			const newValue = action.payload.value;

			const getValueType = (item: string) => {
				const p = item.split('.');
				return p.length === 5 ? p[3] : p[p.length - 1];
			};
			const getDedupeKey = (item: string) => {
				const p = item.split('.');
				return p.length === 5 ? [p[0], p[1], p[2], p[4]].join('.') : p.slice(0, -1).join('.');
			};

			const newKey = getDedupeKey(newValue);
			const newValueType = getValueType(newValue);

			const filterArr = currPoint.filter((item) => getDedupeKey(item) !== newKey);

			state[action.payload.permissionsType][action.payload.key] = [...filterArr, newValueType === 'disabled' ? '' : newValue].filter(
				(item) => item !== '',
			);
		},
		setActiveModalType(state, action) {
			state.modalActiveType = action.payload;
		},
		allowAllPermissions(state, action: PayloadAction<{ currPermission; type }>) {
			const permissionsType = action.payload.type;
			const permissions = {
				...getExtraPermissionGroups(state.permissions),
				create: [],
				edit: [],
				view: [],
				delete: [],
			};
			MATRIX_PERMISSION_GROUPS.forEach((key) => {
				permissions[key] = [...permissions[key], (state.permissions[key] || []).filter((value) => value.split('.').pop() === 'disabled-any')];
			});
			permissions.create = [...permissions.create, action.payload.currPermission.create].flat();
			permissions.view = [...permissions.view, action.payload.currPermission.view].flat();
			permissions.edit = [...permissions.edit, action.payload.currPermission.edit].flat();
			permissions.delete = [...permissions.delete, action.payload.currPermission.delete].flat();
			if (permissionsType === 'create') {
				state.createPermissions = permissions;
			} else {
				state.permissions = permissions;
			}
		},
		addPermissionsForColAction(state, action) {
			const { categoryName: goalForClean, permissionsType, permissionKey, isFunnel, actionType } = action.payload;
			const permissionState = permissionsType === 'create' ? state.createPermissions : state.permissions;

			const newPermissions = {
				...getExtraPermissionGroups(permissionState),
				create: [...permissionState.create],
				edit: [...permissionState.edit],
				view: [...permissionState.view],
				delete: [...permissionState.delete],
			};

			const updatePermissions = (permissionList: string[], goal: string, ...newPerms: string[]) =>
				permissionList.filter((item) => !item.includes(goal)).concat(newPerms);

			if (isFunnel) {
				// Update only the specified permissionsType for goalForClean
				newPermissions[actionType] = updatePermissions(
					newPermissions[actionType],
					goalForClean,
					`${goalForClean}.${actionType}.${permissionKey}`,
				);
				if (actionType === 'create') {
					newPermissions.create = updatePermissions(
						newPermissions.create,
						goalForClean,
						`${goalForClean}.create.mine.disabled-any`,
						`${goalForClean}.create.${permissionKey}`,
					);
				}
				if (actionType === 'view') {
					if (permissionKey === 'allowed') {
						newPermissions.view = updatePermissions(newPermissions.view, goalForClean, `${goalForClean}.view.${permissionKey}`);
					}
					if (permissionKey === 'disabled') {
						newPermissions.edit = updatePermissions(newPermissions.edit, goalForClean, `${goalForClean}.edit.disabled-any`);
						newPermissions.delete = updatePermissions(newPermissions.delete, goalForClean, `${goalForClean}.delete.disabled-any`);
					}
					if (permissionKey === 'mine') {
						newPermissions.edit = updatePermissions(newPermissions.edit, goalForClean, `${goalForClean}.${actionType}.${permissionKey}`);
						newPermissions.delete = updatePermissions(
							newPermissions.delete,
							goalForClean,
							`${goalForClean}.${actionType}.${permissionKey}`,
						);
					}
					if (permissionKey === 'department') {
						newPermissions.edit = updatePermissions(newPermissions.edit, goalForClean, `${goalForClean}.${actionType}.${permissionKey}`);
						newPermissions.delete = updatePermissions(
							newPermissions.delete,
							goalForClean,
							`${goalForClean}.${actionType}.${permissionKey}`,
						);
					}
				}
				if (actionType === 'edit') {
					if (permissionKey === 'disabled') {
						newPermissions.delete = newPermissions.delete
							.filter((item) => !item.includes(goalForClean))
							.concat(`${goalForClean}.delete.disabled-any`);
					} else {
						newPermissions.delete = newPermissions.delete
							.filter((item) => !item.includes(goalForClean))
							.concat(`${goalForClean}.${actionType}.${permissionKey}`);
					}
				}
			} else {
				// Update all permissions related to goalForClean

				// the general action history has only the view permission
				if (goalForClean === ACTION_HISTORY_PERMISSION) {
					newPermissions.view = [
						...permissionState.view.filter((item) => !item.includes(goalForClean)),
						...(permissionKey === 'disabled' ? [] : [`${goalForClean}.view.${permissionKey}`]),
					];
					state[permissionsType === 'create' ? 'createPermissions' : 'permissions'] = newPermissions;
					return;
				}

				if (goalForClean !== 'crm.uspacy_calls' && goalForClean !== 'hub.uspacy_journal') {
					newPermissions.create = [
						...permissionState.create.filter((item) => !item.includes(goalForClean)),
						`${goalForClean}.create.mine.disabled-any`,
						`${goalForClean}.create.department.disabled-any`,
						`${goalForClean}.create.${permissionKey}`,
					].filter((item) => ![`${goalForClean}.create.mine`, `${goalForClean}.create.department`].includes(item));

					newPermissions.delete = [
						...permissionState.delete.filter((item) => !item.includes(goalForClean)),
						`${goalForClean}.delete.${permissionKey}`,
					];
				}

				newPermissions.create = [
					...permissionState.create.filter((item) => !item.includes(goalForClean)),
					`${goalForClean}.create.mine.disabled-any`,
					`${goalForClean}.create.department.disabled-any`,
					`${goalForClean}.create.${permissionKey}`,
				].filter((item) => ![`${goalForClean}.create.mine`, `${goalForClean}.create.department`].includes(item));

				newPermissions.edit = [
					...permissionState.edit.filter((item) => !item.includes(goalForClean)),
					`${goalForClean}.edit.${permissionKey}`,
				];

				newPermissions.view = [
					...permissionState.view.filter((item) => !item.includes(goalForClean)),
					`${goalForClean}.view.${permissionKey}`,
				];
			}

			if (permissionsType === 'create') {
				state.createPermissions = newPermissions;
			} else {
				state.permissions = newPermissions;
			}
		},
		mergeCreatePermissions(state, action) {
			const merged = {
				...getExtraPermissionGroups(state[action.payload.key]),
				create: [...state[action.payload.key].create, ...action.payload.universal.create],
				edit: [...state[action.payload.key].edit, ...action.payload.universal.edit],
				view: [...state[action.payload.key].view, ...action.payload.universal.view],
				delete: [...state[action.payload.key].delete, ...action.payload.universal.delete],
			};
			state[action.payload.key] = merged;
		},
		resetTasksPermissionsToDefault(state, action: PayloadAction<{ permissionsType: 'permissions' | 'createPermissions'; roleCode: string }>) {
			const { permissionsType, roleCode } = action.payload;
			const isHeadRole = roleCode === 'Head';
			const isHeadOfTheSalesDepartment = roleCode === 'Head of the sales department';

			const TASKS_PREFIX = 'tasks.task.';

			const view = (() => {
				if (isHeadRole) return ['tasks.task.view.allowed'];
				if (isHeadOfTheSalesDepartment) return ['tasks.task.view.department'];
				return ['tasks.task.view.mine'];
			})();

			const defaultTasksPermissions: Record<'create' | 'view' | 'edit' | 'delete', string[]> = {
				create: ['tasks.task.create.allowed'],
				view,
				edit: ['tasks.task.edit.mine', 'tasks.task.edit.mine.setter'],
				delete: ['tasks.task.delete.mine', 'tasks.task.delete.mine.setter'],
			};

			(Object.keys(defaultTasksPermissions || {}) as Array<keyof typeof defaultTasksPermissions>).forEach((key) => {
				const currentList = state[permissionsType][key] || [];

				const withoutTasksOnly = currentList.filter((item: string) => !item.startsWith(TASKS_PREFIX));

				state[permissionsType][key] = [...withoutTasksOnly, ...defaultTasksPermissions[key]];
			});
		},
		clearPermissionsFunnels(state) {
			state.permissionsFunnels = initialState.permissionsFunnels;
		},
		clearCreatePermission(state) {
			state.createPermissions = initialState.createPermissions;
		},
	},
	extraReducers: {
		[fetchPermissions.fulfilled.type]: (state, action: PayloadAction<IPermissions>) => {
			state.permissions = action.payload;
		},
		[fetchPermissions.pending.type]: (state) => {
			state.loadingRoles = true;
			state.errorLoadingRoles = null;
		},
		[fetchPermissions.rejected.type]: (state, action: PayloadAction<IErrorsAxiosResponse>) => {
			state.loadingRoles = false;
			state.errorLoadingRoles = action.payload;
		},
		[fetchRoles.fulfilled.type]: (state, action: PayloadAction<IRole[]>) => {
			state.loadingRoles = false;
			state.errorLoadingRoles = null;
			const sortedRoles = action.payload;
			const headRoleIndex = sortedRoles.findIndex((item) => item.code === 'Head');
			if (headRoleIndex !== -1) {
				const headRole = sortedRoles.splice(headRoleIndex, 1)[0];
				sortedRoles.splice(1, 0, headRole);
			}
			state.roles = sortedRoles.filter((role) => role.code !== idsForDisableDeleting.noAccessRole);

			state.permissions = {
				create: [],
				edit: [],
				view: [],
				delete: [],
			};
		},
		[fetchRoles.pending.type]: (state) => {
			state.loadingRoles = true;
			state.errorLoadingRoles = null;
		},
		[fetchRoles.rejected.type]: (state, action: PayloadAction<IErrorsAxiosResponse>) => {
			state.loadingRoles = false;
			state.errorLoadingRoles = action.payload;
		},
		[createRole.fulfilled.type]: (state, action: PayloadAction<IRole>) => {
			state.loadingRoles = false;
			state.errorLoadingRoles = null;
			state.roles = [...state.roles, action.payload];
		},
		[createRole.pending.type]: (state) => {
			state.loadingRoles = true;
			state.errorLoadingRoles = null;
		},
		[createRole.rejected.type]: (state, action: PayloadAction<IErrorsAxiosResponse>) => {
			state.loadingRoles = false;
			state.errorLoadingRoles = action.payload;
		},
		[updateRole.fulfilled.type]: (state, action: PayloadAction<IRole>) => {
			state.loadingRoles = false;
			state.errorLoadingRoles = null;
			state.roles = state.roles.map((role) => {
				if (role.id === action.payload.id) {
					return action.payload;
				}
				return role;
			});
		},
		[updateRole.pending.type]: (state) => {
			state.loadingRoles = true;
			state.errorLoadingRoles = null;
		},
		[updateRole.rejected.type]: (state, action: PayloadAction<IErrorsAxiosResponse>) => {
			state.loadingRoles = false;
			state.errorLoadingRoles = action.payload;
		},
		[deleteRole.fulfilled.type]: (state, action: PayloadAction<string>) => {
			state.loadingRoles = false;
			state.errorLoadingRoles = null;
			state.roles = state.roles.filter((role) => role.id !== action.payload);
			// TODO
		},
		[deleteRole.pending.type]: (state) => {
			state.loadingRoles = true;
			state.errorLoadingRoles = null;
		},
		[deleteRole.rejected.type]: (state, action: PayloadAction<IErrorsAxiosResponse>) => {
			state.loadingRoles = false;
			state.errorLoadingRoles = action.payload;
		},
		[fetchRole.fulfilled.type]: (state, action: PayloadAction<IRole>) => {
			// FIX Backend
			const permCheck = (key) => {
				if (key) {
					return key;
				} else {
					return [];
				}
			};
			state.loadingRoles = false;
			state.permissions = {
				...getExtraPermissionGroups(action.payload.permissions),
				create: [...disabledPermissions.create, ...permCheck(action.payload.permissions.create)],
				edit: [...disabledPermissions.edit, ...permCheck(action.payload.permissions.edit)],
				view: [...disabledPermissions.view, ...permCheck(action.payload.permissions.view)],
				delete: [...disabledPermissions.delete, ...permCheck(action.payload.permissions.delete)],
			};
		},
		[fetchRole.pending.type]: (state) => {
			state.loadingRoles = true;
			state.errorLoadingRoles = null;
		},
		[fetchRole.rejected.type]: (state, action: PayloadAction<IErrorsAxiosResponse>) => {
			state.loadingRoles = false;
			state.errorLoadingRoles = action.payload;
		},
		[getPermissionsFunnels.fulfilled.type]: (state, action: PayloadAction<IPermissionsFunnelsResponse>) => {
			state.loadingRoles = false;
			state.errorLoadingRoles = null;
			state.permissionsFunnels = action.payload;
		},
		[getPermissionsFunnels.pending.type]: (state) => {
			state.loadingRoles = true;
			state.errorLoadingRoles = null;
		},
		[getPermissionsFunnels.rejected.type]: (state, action: PayloadAction<IErrorsAxiosResponse>) => {
			state.loadingRoles = false;
			state.errorLoadingRoles = action.payload;
		},
		[updateRolePermisionsFunnels.fulfilled.type]: (state, action) => {
			state.permissionsFunnels = action.payload;
			state.loadingRoles = false;
			state.errorLoadingRoles = null;
		},
		[updateRolePermisionsFunnels.pending.type]: (state) => {
			state.loadingRoles = true;
			state.errorLoadingRoles = null;
		},
		[updateRolePermisionsFunnels.rejected.type]: (state, action: PayloadAction<IErrorsAxiosResponse>) => {
			state.loadingRoles = false;
			state.errorLoadingRoles = action.payload;
		},
	},
});

export const {
	getNextVal,
	selectedRole,
	addUserFromTable,
	resetCounter,
	resetTable,
	setActiveRole,
	updatePermission,
	setActiveModalType,
	allowAllPermissions,
	addPermissionsForColAction,
	mergeCreatePermissions,
	resetTasksPermissionsToDefault,
	clearPermissionsFunnels,
	clearCreatePermission,
} = rolesReducer.actions;

export default rolesReducer.reducer;
