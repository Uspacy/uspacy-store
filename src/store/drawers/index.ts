import { createSlice, PayloadAction } from '@reduxjs/toolkit';

import { getParentUrl } from '../../helpers/getParentUrl';
import { buildRubiconApprovalLink } from '../../helpers/rubiconApprovalPath';
import { buildRubiconPrroLink } from '../../helpers/rubiconPrroPath';
import { buildTasksCardLink, getTasksBasePath } from '../../helpers/tasksPath';
import { IDrawerNavItem, IState } from './types';

const initialState: IState = {
	open: false,
	drawers: [],
	activeId: null,
	initialLink: '',
};

export const multiDrawersSlice = createSlice({
	name: 'drawers',
	initialState,
	reducers: {
		addItem(state, action: PayloadAction<IDrawerNavItem>) {
			if (!state.open) {
				state.initialLink = window.location.href;
			}
			state.open = true;
			state.activeId = action?.payload.id;
			const commentLink = !!action?.payload?.initialValue?.commentId ? `?comment_id=${action?.payload?.initialValue?.commentId}` : '';

			switch (action?.payload?.service) {
				case 'crm': {
					const entityCodeCheckActivity = action.payload.entityCode === 'activities' ? 'tasks' : action.payload.entityCode;
					const cardLink = `/crm/${entityCodeCheckActivity}/${
						action?.payload?.mode === 'create' ? 'create' : action?.payload?.entityId
					}${commentLink}`;
					if (action.payload.entityCode === 'uspacy_transactions' && action?.payload?.mode === 'create') {
						break;
					}
					const url = new URL(cardLink, location.origin + location.pathname + '/');
					history.pushState(null, '', url);
					break;
				}

				case 'task': {
					const cardLink = `${buildTasksCardLink({
						basePath: getTasksBasePath(state.initialLink),
						entityCode: action?.payload?.entityCode,
						entityId: action?.payload?.entityId,
					})}${commentLink}`;
					const url = new URL(cardLink, location.origin + location.pathname + '/');
					history.pushState(null, '', url);
					break;
				}

				case 'messenger': {
					const findItem = state.drawers?.find(
						(it) => it.entityCode === action.payload.entityCode && it.entityId === action.payload.entityId,
					);
					if (!findItem?.id) {
						state.drawers = [action?.payload, ...state.drawers?.filter((it) => it?.id !== 'messenger')];
					}
					return;
				}

				case 'u-prro':
				case 'u-approval': {
					const { service, entityCode, entityId, mode } = action.payload;
					history.pushState(
						null,
						'',
						service === 'u-approval' ? buildRubiconApprovalLink(entityCode, entityId) : buildRubiconPrroLink(entityCode, entityId, mode),
					);
					const findItem = state.drawers?.find((it) => it.id === action.payload.id);
					state.drawers = findItem
						? state.drawers?.map((it) => (it.id === findItem.id ? { ...it, ...action.payload } : it))
						: [action.payload, ...(state.drawers || [])];
					return;
				}

				// The Disk's file picker. It is a tool over whatever is open rather than a card with an
				// address, so it leaves the url alone, and there is one of it at a time: opening it
				// again replaces the last one, with the new caller's `initialValue.onSelect`.
				case 'disk': {
					state.drawers = [action.payload, ...(state.drawers || []).filter((it) => it?.service !== 'disk')];
					return;
				}

				default:
					break;
			}

			// eslint-disable-next-line @typescript-eslint/no-unused-vars
			const { commentId, ...res } = action.payload?.initialValue ?? {};
			const findItem = state.drawers?.find(
				(it) =>
					it.service === action.payload.service && it.entityCode === action.payload.entityCode && it.entityId === action.payload.entityId,
			);
			if (findItem) {
				if (findItem?.mode !== action?.payload?.mode) {
					state.drawers = state?.drawers?.map((it) => (it?.id === findItem?.id ? { ...it, ...action.payload, initialValue: res } : it));
				}
			} else {
				state.drawers = [{ ...action.payload, initialValue: res }, ...(state?.drawers || [])];
			}
		},
		removeItem(state, action: PayloadAction<IDrawerNavItem>) {
			if (!state?.drawers?.length) return;
			// The picker never changed the url, so closing it has none to restore: the card it was
			// opened over, or the page underneath, is still what the address names.
			const isUrlUntouched = state.drawers?.find((it) => it.id === action?.payload?.id)?.service === 'disk';
			state.drawers = state.drawers?.filter((it) => it.id !== action?.payload?.id);
			state.activeId = !!state.drawers?.[0]?.entityCode ? state.drawers?.[0]?.id : null;
			if (!state?.drawers?.length) {
				state.open = false;
				if (!isUrlUntouched) {
					history.pushState(null, '', getParentUrl(state.initialLink));
				}
				state.initialLink = '';
			} else if (!isUrlUntouched) {
				if (state.drawers?.[0]?.service === 'crm') {
					const entityCodeCheckActivity = state.drawers?.[0]?.entityCode === 'activities' ? 'tasks' : state.drawers?.[0]?.entityCode;
					const cardLink = `/crm/${entityCodeCheckActivity}/${state.drawers?.[0]?.entityId}`;
					const url = new URL(cardLink, location.origin + location.pathname + '/');
					history.pushState(null, '', url);
				}
				if (state.drawers?.[0]?.service === 'task') {
					const cardLink = buildTasksCardLink({
						basePath: getTasksBasePath(state.initialLink),
						entityCode: state.drawers?.[0]?.entityCode,
						entityId: state.drawers?.[0]?.entityId,
					});
					const url = new URL(cardLink, location.origin + location.pathname + '/');
					history.pushState(null, '', url);
				}
				if (state.drawers?.[0]?.service === 'messenger' || state.drawers?.[0]?.service === 'disk') {
					history.pushState(null, '', getParentUrl(state.initialLink));
				}
				if (state.drawers?.[0]?.service === 'u-prro') {
					history.pushState(
						null,
						'',
						buildRubiconPrroLink(state.drawers?.[0]?.entityCode, state.drawers?.[0]?.entityId, state.drawers?.[0]?.mode),
					);
				}
				if (state.drawers?.[0]?.service === 'u-approval') {
					history.pushState(null, '', buildRubiconApprovalLink(state.drawers?.[0]?.entityCode, state.drawers?.[0]?.entityId));
				}
			}
		},
		updateItem(state, action: PayloadAction<IDrawerNavItem>) {
			state.drawers = state.drawers?.map((it) => (it.id === action?.payload?.id ? { ...it, ...action.payload } : it));
		},
		updateItemWhenCreate(state, action: PayloadAction<IDrawerNavItem>) {
			state.drawers = state.drawers?.map((it) =>
				it.mode === 'create' && action.payload.service === it.service && action.payload.entityCode === it.entityCode
					? { ...it, ...action.payload }
					: it,
			);
			if (action.payload.service === 'crm') {
				const entityCodeCheckActivity = action.payload.entityCode === 'activities' ? 'tasks' : action.payload.entityCode;
				const cardLink = `/crm/${entityCodeCheckActivity}/${action.payload.entityId}`;
				const url = new URL(cardLink, location.origin + location.pathname + '/');
				history.pushState(null, '', url);
			}
			if (action.payload.service === 'task') {
				const cardLink = buildTasksCardLink({
					basePath: getTasksBasePath(state.initialLink),
					entityCode: action.payload.entityCode,
					entityId: action.payload.entityId,
				});
				const url = new URL(cardLink, location.origin + location.pathname + '/');
				history.pushState(null, '', url);
			}
			if (!!action.payload.id) {
				state.activeId = action.payload.id;
			}
		},
		updateActiveId(state, action: PayloadAction<string | null>) {
			state.activeId = action.payload;
		},
		closeAll(state) {
			state.open = false;
			history.pushState(null, '', getParentUrl(state.initialLink));
			state.initialLink = '';
			state.drawers = initialState.drawers;
			state.activeId = initialState.activeId;
		},
	},
	extraReducers: {},
});

export const { addItem, removeItem, closeAll, updateItem, updateActiveId, updateItemWhenCreate } = multiDrawersSlice.actions;

export default multiDrawersSlice.reducer;
