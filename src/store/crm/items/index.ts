import { createSlice, PayloadAction } from '@reduxjs/toolkit';
import { ICallsSummary } from '@uspacy/sdk/lib/models/crm-calls';
import { IEntityAmount, IEntityData } from '@uspacy/sdk/lib/models/crm-entities';
import { IErrors } from '@uspacy/sdk/lib/models/crm-errors';
import { IEntityFilters } from '@uspacy/sdk/lib/models/crm-filters';
import { IKanbanBoardResponse } from '@uspacy/sdk/lib/models/crm-kanban';
import { IMassActions } from '@uspacy/sdk/lib/models/crm-mass-actions';
import { IProduct } from '@uspacy/sdk/lib/models/crm-products';
import { IResponseWithMeta } from '@uspacy/sdk/lib/models/response';

import { normalizeProducts } from '../../../helpers/normalizeProduct';
import {
	createEntityItem,
	deleteEntityItem,
	fetchCallsSummary,
	fetchEntityItems,
	fetchEntityItemsByStage,
	fetchEntityItemsByTimePeriod,
	fetchKanbanBoard,
	getEntitiesCurrenciesAmount,
	massItemsDeletion,
	massItemsEditing,
	moveItemFromStageToStage,
	updateEntityItem,
	uploadEntityItemAvatar,
} from './actions';
import { EntityItems, IMoveCardsData, IState } from './types';

const CALLS_CODE = 'calls';

const initialState: IState = {};

const initialData = {
	loading: true,
	data: [],
	errorMessage: null,
	meta: undefined,
};

const itemsReducer = createSlice({
	name: 'crm/items',
	initialState,
	reducers: {
		changeReason: (state: IState, action: PayloadAction<{ id: number; reasonId: number | string; entityCode: string }>) => {
			state[action.payload.entityCode].data = state[action.payload.entityCode].data.map((item) => {
				if (item.id === action.payload.id) {
					return {
						...item,
						kanban_reason_id: action.payload.reasonId || '',
					};
				}
				return item;
			});
		},
		clearItems: (state: IState, action: PayloadAction<{ entityCode: string; stageId?: number; timePeriod?: string }>) => {
			const { entityCode, stageId, timePeriod } = action.payload;
			if (state[entityCode]) {
				state[entityCode].data = [];
				state[entityCode].loading = true;
				state[entityCode].errorMessage = null;
				state[entityCode].meta = undefined;
				state[entityCode].links = undefined;
				state[entityCode].summary = undefined;
				state[entityCode].pendingNewItems = [];
			}

			if (Array.isArray(state[entityCode]?.stages?.[stageId]?.data)) {
				state[entityCode].stages[stageId] = {
					data: [],
					loading: true,
					errorMessage: null,
					meta: undefined,
				};
			}

			if (Array.isArray(state[entityCode]?.timePeriods?.[timePeriod]?.data)) {
				state[entityCode].timePeriods[timePeriod] = {
					data: [],
					loading: true,
					errorMessage: null,
					meta: undefined,
				};
			}
		},
		setViewModalOpen: (state: IState, action: PayloadAction<{ entityCode: string; value: boolean }>) => {
			const { entityCode, value } = action.payload;
			state[entityCode].viewModalOpen = value;
		},
		setCreateModalOpen: (state: IState, action: PayloadAction<{ entityCode: string; value: boolean }>) => {
			const { entityCode, value } = action.payload;
			state[entityCode].createModalOpen = value;
		},
		setCompleteModalOpen: (state: IState, action: PayloadAction<{ entityCode: string; value: boolean }>) => {
			const { entityCode, value } = action.payload;
			state[entityCode].completeModalOpen = value;
		},
		updateEntityItemLocal: (state, action: PayloadAction<{ data: IEntityData; entityCode: string; stageId?: number }>) => {
			const { entityCode } = action.payload;
			const stageId = action.payload?.stageId;
			const payloadData = action.payload.data;
			if (Array.isArray(state[entityCode]?.data)) {
				state[entityCode].errorMessage = null;
				state[entityCode].data = state[entityCode].data.map((item) => {
					if (item.id === payloadData.id) {
						if (payloadData?.updated_at && item?.updated_at && payloadData?.updated_at < item?.updated_at) return item;
						return {
							...item,
							...payloadData,
						};
					}
					return item;
				});
			}
			if (Array.isArray(state[entityCode]?.stages?.[stageId]?.data)) {
				state[entityCode].stages[stageId].loading = false;
				state[entityCode].stages[stageId].errorMessage = null;
				state[entityCode].stages[stageId].data = state[entityCode].stages[stageId].data.map((item) => {
					if (item.id === payloadData.id) {
						if (payloadData?.updated_at && item?.updated_at && payloadData?.updated_at < item?.updated_at) return item;
						return {
							...item,
							...payloadData,
						};
					}
					return item;
				});
			}
			if (state[entityCode]?.pendingNewItems?.length) {
				state[entityCode].pendingNewItems = state[entityCode].pendingNewItems.map((item) => {
					if (item.id !== payloadData.id) return item;
					if (payloadData?.updated_at && item?.updated_at && payloadData?.updated_at < item?.updated_at) return item;
					return { ...item, ...payloadData };
				});
			}
		},
		moveItemFromStageToStageLocal: (state, action: PayloadAction<IMoveCardsData>) => {
			const { entityCode, entityId, stageId, reason_id: reasonId, funnelHasChanged, sourceStageId, item: payloadItem } = action.payload;

			if (!state[entityCode]) return;

			if (Array.isArray(state[entityCode]?.data)) {
				state[entityCode].data = state[entityCode].data.map((item) => {
					if (item.id === entityId) {
						if (payloadItem?.updated_at && item.updated_at && payloadItem.updated_at < item.updated_at) return item;
						return {
							...item,
							kanban_stage_id: stageId,
							updated_at: payloadItem?.updated_at || Math.floor(new Date().valueOf() / 1000),
							kanban_reason_id: reasonId ?? null,
							changed_by: payloadItem?.changed_by || item?.changed_by,
						};
					}
					return item;
				});
			}

			if (!state[entityCode]?.stages) return;

			let foundEntityItem: IEntityData | undefined;
			let foundInStageKey: string | undefined;
			for (const [key, stage] of Object.entries(state[entityCode].stages)) {
				foundEntityItem = stage.data?.find((item) => item.id === entityId);
				if (foundEntityItem) {
					foundInStageKey = key;
					break;
				}
			}

			if (!foundEntityItem) {
				foundEntityItem = state[entityCode].data.find((item) => item.id === entityId) ?? payloadItem;
			}

			if (payloadItem?.updated_at && foundEntityItem?.updated_at && payloadItem?.updated_at < foundEntityItem?.updated_at) return;

			if (funnelHasChanged) {
				if (foundInStageKey !== undefined) {
					const stage = state[entityCode].stages[foundInStageKey];
					state[entityCode].stages[foundInStageKey] = {
						...stage,
						data: stage.data.filter((item) => item.id !== entityId),
						meta: { ...stage.meta, total: Math.max((stage.meta?.total || 1) - 1, 0) },
					};
				} else if (sourceStageId && state[entityCode].stages[sourceStageId]) {
					const stage = state[entityCode].stages[sourceStageId];
					state[entityCode].stages[sourceStageId] = {
						...stage,
						meta: { ...stage.meta, total: Math.max((stage.meta?.total || 1) - 1, 0) },
					};
				}
				return;
			}

			state[entityCode].stages = Object.fromEntries(
				Object.entries(state[entityCode].stages).map(([key, value]) => {
					if (+key === stageId) {
						const alreadyInStage = value.data.some((item) => item.id === entityId);
						if (!alreadyInStage && foundEntityItem) {
							const data = [
								{
									...foundEntityItem,
									kanban_stage_id: stageId,
									kanban_reason_id: reasonId ?? null,
									updated_at: payloadItem?.updated_at || foundEntityItem?.updated_at,
									changed_by: payloadItem?.changed_by || foundEntityItem?.changed_by,
								},
								...value.data,
							];
							return [key, { ...value, data, meta: { ...value.meta, total: (value?.meta?.total || 0) + 1 } }];
						}
						return [key, value];
					}
					const filteredData = value.data.filter((item) => item.id !== entityId);
					if (filteredData.length === value.data.length) {
						if (sourceStageId && +key === sourceStageId) {
							return [key, { ...value, meta: { ...value.meta, total: Math.max((value.meta?.total || 1) - 1, 0) } }];
						}
						return [key, value];
					}
					return [key, { ...value, data: filteredData, meta: { ...value.meta, total: (value.meta?.total || 1) - 1 } }];
				}),
			);
		},
		deleteEntityItemLocal: (state, action: PayloadAction<{ id: number; entityCode: string; stageId?: number }>) => {
			const { entityCode, stageId, id } = action.payload;
			if (Array.isArray(state[entityCode]?.data)) {
				state[entityCode].data = state[entityCode].data.filter((item) => item.id !== id);
				if (state[entityCode].meta) state[entityCode].meta.total--;
			}
			if (Array.isArray(state[entityCode]?.stages?.[stageId]?.data)) {
				state[entityCode].stages[stageId].data = state[entityCode].stages[stageId].data.filter((item) => item.id !== id);
				if (state[entityCode].stages[stageId].meta) state[entityCode].stages[stageId].meta.total--;
			}
			if (state[entityCode]?.pendingNewItems?.length) {
				const wasOnlyInPending = !state[entityCode].data.some((item) => item.id === id);
				state[entityCode].pendingNewItems = state[entityCode].pendingNewItems.filter((item) => item.id !== id);
				if (wasOnlyInPending && state[entityCode].meta) {
					state[entityCode].meta.total = Math.max((state[entityCode].meta.total || 1) - 1, 0);
				}
			}
		},
		addEntityItemToStageLocal: (state, action: PayloadAction<{ item: IEntityData; entityCode: string; stageId: number }>) => {
			const { entityCode, stageId, item } = action.payload;
			if (!state[entityCode]?.stages?.[stageId]) return;
			if (!Array.isArray(state[entityCode].stages[stageId].data)) return;
			const alreadyInStage = state[entityCode].stages[stageId].data.some((i) => i.id === item.id);
			if (!alreadyInStage) {
				state[entityCode].stages[stageId].data = [item, ...state[entityCode].stages[stageId].data];
				if (state[entityCode].stages[stageId].meta) {
					state[entityCode].stages[stageId].meta.total++;
				}
			}
		},
		addPendingNewItem: (state, action: PayloadAction<{ entityCode: string; item: IEntityData }>) => {
			const { entityCode, item } = action.payload;
			if (!state[entityCode]) return;
			const alreadyPending = state[entityCode].pendingNewItems?.some((i) => i.id === item.id);
			if (alreadyPending) return;
			state[entityCode].pendingNewItems = [item, ...(state[entityCode].pendingNewItems ?? [])];
			if (state[entityCode].meta) {
				state[entityCode].meta.total++;
			}
		},
		removePendingItem: (state, action: PayloadAction<{ entityCode: string; id: number }>) => {
			const { entityCode, id } = action.payload;
			if (!state[entityCode]?.pendingNewItems?.length) return;
			const wasInPending = state[entityCode].pendingNewItems.some((item) => item.id === id);
			if (!wasInPending) return;
			state[entityCode].pendingNewItems = state[entityCode].pendingNewItems.filter((item) => item.id !== id);
			if (state[entityCode].meta) {
				state[entityCode].meta.total = Math.max((state[entityCode].meta.total || 1) - 1, 0);
			}
		},
		flushPendingNewItems: (state, action: PayloadAction<{ entityCode: string }>) => {
			const { entityCode } = action.payload;
			if (!state[entityCode]) return;
			const pending = state[entityCode].pendingNewItems ?? [];
			if (!pending.length) return;
			const existingIds = new Set(state[entityCode].data.map((i) => i.id));
			const toAdd = pending.filter((i) => !existingIds.has(i.id));
			state[entityCode].data = [...toAdd, ...state[entityCode].data];
			state[entityCode].pendingNewItems = [];
		},
	},
	extraReducers: {
		[fetchEntityItems.fulfilled.type]: (
			state,
			action: PayloadAction<IResponseWithMeta<IEntityData>, string, { arg: { entityCode: string } }>,
		) => {
			const { entityCode } = action.meta.arg;
			state[entityCode].loading = false;
			state[entityCode].errorMessage = null;
			if (entityCode === 'products') {
				state[entityCode].data = normalizeProducts(action.payload.data as unknown as IProduct[]);
			} else {
				state[entityCode].data = action.payload.data;
			}
			state[entityCode].meta = action.payload.meta;
			state[entityCode].links = action.payload.links;
			state[entityCode].pendingNewItems = [];
		},
		[fetchEntityItems.pending.type]: (state, action: PayloadAction<unknown, string, { arg: { entityCode: string } }>) => {
			const { entityCode } = action.meta.arg;
			if (!state[entityCode]) {
				state[entityCode] = {
					...initialData,
					stages: {},
					timePeriods: {},
				};
			}
			state[entityCode].loading = true;
			state[entityCode].errorMessage = null;
		},
		[fetchEntityItems.rejected.type]: (state, action: PayloadAction<IErrors, string, { arg: { entityCode: string } }>) => {
			const { entityCode } = action.meta.arg;
			state[entityCode].loading = false;
			state[entityCode].errorMessage = action.payload;
			state[entityCode].meta = { total: 0, page: 1, list: 20 };
			state[entityCode].links = undefined;
		},
		[fetchCallsSummary.pending.type]: (state, action: PayloadAction<unknown, string, { requestId: string }>) => {
			if (!state[CALLS_CODE]) {
				state[CALLS_CODE] = {
					...initialData,
					stages: {},
					timePeriods: {},
				};
			}
			state[CALLS_CODE].summary = {
				...state[CALLS_CODE].summary,
				loading: true,
				errorMessage: null,
				requestId: action.meta.requestId,
			};
		},
		[fetchCallsSummary.fulfilled.type]: (state, action: PayloadAction<ICallsSummary, string, { requestId: string }>) => {
			if (state[CALLS_CODE]?.summary?.requestId !== action.meta.requestId) return;
			state[CALLS_CODE].summary = { data: action.payload, loading: false, errorMessage: null };
		},
		[fetchCallsSummary.rejected.type]: (state, action: PayloadAction<IErrors, string, { requestId: string; aborted: boolean }>) => {
			if (state[CALLS_CODE]?.summary?.requestId !== action.meta.requestId) return;
			state[CALLS_CODE].summary = { data: undefined, loading: false, errorMessage: action.payload };
		},

		[fetchEntityItemsByStage.fulfilled.type]: (
			state,
			action: PayloadAction<IResponseWithMeta<IEntityData>, string, { arg: { entityCode: string; stageId: number } }>,
		) => {
			const { entityCode, stageId } = action.meta.arg;
			state[entityCode].stages[stageId].data = [...state[entityCode].stages[stageId].data, ...action.payload.data];
			state[entityCode].stages[stageId].loading = false;
			state[entityCode].stages[stageId].meta = action.payload.meta;
		},
		[fetchEntityItemsByStage.pending.type]: (
			state,
			action: PayloadAction<
				unknown,
				string,
				{ arg: { entityCode: string; stageId?: number; filters: Omit<IEntityFilters, 'openDatePicker'> } }
			>,
		) => {
			const { entityCode, stageId, filters } = action.meta.arg;
			if (!state[entityCode]) {
				state[entityCode] = {
					...initialData,
					stages: {},
				};
			}
			state[entityCode].stages[stageId] = {
				...initialData,
				...state[entityCode].stages[stageId],
				// page 1 means that we are fetching data for the first time and we need to clear the data
				...(filters.page === 1 && {
					data: [],
					meta: undefined,
				}),
				loading: true,
				errorMessage: null,
			};
		},
		[fetchEntityItemsByStage.rejected.type]: (
			state,
			action: PayloadAction<IErrors, string, { arg: { entityCode: string; stageId: number } }>,
		) => {
			const { entityCode, stageId } = action.meta.arg;
			if (state?.[entityCode]?.stages?.[stageId]) {
				state[entityCode].stages[stageId].loading = false;
			}
		},

		[fetchKanbanBoard.fulfilled.type]: (
			state,
			action: PayloadAction<IKanbanBoardResponse, string, { arg: { entityCode: string; stageIds: (string | number)[] } }>,
		) => {
			const { entityCode } = action.meta.arg;
			if (!state[entityCode]) {
				state[entityCode] = { ...initialData, stages: {} };
			}
			Object.entries(action.payload?.stages || {}).forEach(([stageId, stage]) => {
				state[entityCode].stages[stageId] = {
					...initialData,
					...(state[entityCode].stages[stageId] || {}),
					data: stage.data,
					meta: stage.meta,
					currencyAmount: stage.amount ?? undefined,
					loading: false,
					loadingCurrencyAmount: false,
					errorMessage: null,
				};
			});
		},
		[fetchKanbanBoard.pending.type]: (
			state,
			action: PayloadAction<unknown, string, { arg: { entityCode: string; stageIds: (string | number)[] } }>,
		) => {
			const { entityCode, stageIds } = action.meta.arg;
			if (!state[entityCode]) {
				state[entityCode] = { ...initialData, stages: {} };
			}
			(stageIds || []).forEach((stageId) => {
				state[entityCode].stages[stageId] = {
					...initialData,
					...state[entityCode].stages[stageId],
					// batch replaces the first page — clear stale data so infinite scroll restarts from page 1
					data: [],
					meta: undefined,
					loading: true,
					loadingCurrencyAmount: true,
					errorMessage: null,
				};
			});
		},
		[fetchKanbanBoard.rejected.type]: (
			state,
			action: PayloadAction<IErrors, string, { arg: { entityCode: string; stageIds: (string | number)[] } }>,
		) => {
			const { entityCode, stageIds } = action.meta.arg;
			(stageIds || []).forEach((stageId) => {
				if (state?.[entityCode]?.stages?.[stageId]) {
					state[entityCode].stages[stageId].loading = false;
					state[entityCode].stages[stageId].loadingCurrencyAmount = false;
				}
			});
		},
		[updateEntityItem.fulfilled.type]: (
			state,
			action: PayloadAction<IEntityData, string, { arg: { data: IEntityData; entityCode: string; stageId?: number; timePeriod?: string } }>,
		) => {
			const { entityCode, timePeriod } = action.meta.arg;
			const stageId = action.meta.arg.stageId || String(action.meta.arg.data.kanban_stage_id);
			if (Array.isArray(state[entityCode]?.data)) {
				state[entityCode].errorMessage = null;
				state[entityCode].data = state[entityCode].data.map((item) => {
					if (item.id === action.payload.id) {
						return {
							...item,
							...action.payload,
						};
					}
					return item;
				});
			}

			if (Array.isArray(state[entityCode]?.stages?.[stageId]?.data)) {
				state[entityCode].stages[stageId].loading = false;
				state[entityCode].stages[stageId].errorMessage = null;
				state[entityCode].stages[stageId].data = state[entityCode].stages[stageId].data.map((item) => {
					if (item.id === action.payload.id) {
						return {
							...item,
							...action.payload,
						};
					}
					return item;
				});
			}

			if (Array.isArray(state[entityCode]?.timePeriods?.[timePeriod]?.data)) {
				state[entityCode].timePeriods[timePeriod].loading = false;
				state[entityCode].timePeriods[timePeriod].errorMessage = null;
				state[entityCode].timePeriods[timePeriod].data = state[entityCode].timePeriods[timePeriod].data.map((item) => {
					if (item.id === action.payload.id) {
						return {
							...item,
							...action.payload,
						};
					}
					return item;
				});
			}
		},
		[updateEntityItem.pending.type]: (
			state,
			action: PayloadAction<IEntityData, string, { arg: { entityCode: string; data: IEntityData; stageId?: number; timePeriod?: string } }>,
		) => {
			const { entityCode, timePeriod } = action.meta.arg;
			const stageId = action.meta.arg.stageId || String(action.meta.arg.data.kanban_stage_id);
			if (Array.isArray(state[entityCode]?.data)) {
				state[entityCode].errorMessage = null;
			}
			if (Array.isArray(state[entityCode]?.stages?.[stageId]?.data)) {
				state[entityCode].stages[stageId].loading = true;
				state[entityCode].stages[stageId].errorMessage = null;
			}

			if (Array.isArray(state[entityCode]?.timePeriods?.[timePeriod]?.data)) {
				state[entityCode].timePeriods[timePeriod].loading = true;
				state[entityCode].timePeriods[timePeriod].errorMessage = null;
			}
		},
		[updateEntityItem.rejected.type]: (
			state,
			action: PayloadAction<IErrors, string, { arg: { entityCode: string; data: IEntityData; stageId?: number; timePeriod?: string } }>,
		) => {
			const { entityCode, timePeriod } = action.meta.arg;
			const stageId = action.meta.arg.stageId || String(action.meta.arg.data.kanban_stage_id);
			if (Array.isArray(state[entityCode]?.data)) {
				state[entityCode].errorMessage = action.payload;
			}
			if (Array.isArray(state[entityCode]?.stages?.[stageId]?.data)) {
				state[entityCode].stages[stageId].loading = false;
				state[entityCode].stages[stageId].errorMessage = action.payload;
			}
			if (Array.isArray(state[entityCode]?.timePeriods?.[timePeriod]?.data)) {
				state[entityCode].timePeriods[timePeriod].loading = false;
				state[entityCode].timePeriods[timePeriod].errorMessage = action.payload;
			}
		},

		[createEntityItem.fulfilled.type]: (
			state,
			action: PayloadAction<IEntityData, string, { arg: { entityCode: string; data: IEntityData; stageId?: number; timePeriod?: string } }>,
		) => {
			const { entityCode } = action.meta.arg;
			const stageId = action.meta.arg.stageId || action.meta.arg.data.kanban_stage_id;
			if (Array.isArray(state[entityCode]?.data)) {
				state[entityCode].loading = false;
				state[entityCode].errorMessage = null;
				state[entityCode].data = [action.payload, ...state[entityCode].data];
				if (state[entityCode].meta) state[entityCode].meta.total++;
			}
			if (Array.isArray(state[entityCode]?.stages?.[stageId]?.data)) {
				state[entityCode].stages[stageId].data = [action.payload, ...state[entityCode].stages[stageId].data];
				if (state[entityCode].stages[stageId].meta) state[entityCode].stages[stageId].meta.total++;
				state[entityCode].stages[stageId].loading = false;
				state[entityCode].stages[stageId].errorMessage = null;
			}
		},
		[createEntityItem.pending.type]: (
			state,
			action: PayloadAction<unknown, string, { arg: { entityCode: string; data: IEntityData; stageId?: number; timePeriod?: string } }>,
		) => {
			const { entityCode, timePeriod } = action.meta.arg;
			const stageId = action.meta.arg.stageId || action.meta.arg.data.kanban_stage_id;
			if (Array.isArray(state[entityCode]?.data)) {
				state[entityCode].loading = true;
				state[entityCode].errorMessage = null;
			}
			if (Array.isArray(state[entityCode]?.stages?.[stageId]?.data)) {
				state[entityCode].stages[stageId].loading = true;
				state[entityCode].stages[stageId].errorMessage = null;
			}
			if (Array.isArray(state[entityCode]?.timePeriods?.[timePeriod]?.data)) {
				state[entityCode].timePeriods[timePeriod].loading = true;
				state[entityCode].timePeriods[timePeriod].errorMessage = null;
			}
		},
		[createEntityItem.rejected.type]: (
			state,
			action: PayloadAction<IErrors, string, { arg: { entityCode: string; data: IEntityData; stageId?: number; timePeriod?: string } }>,
		) => {
			const { entityCode, timePeriod } = action.meta.arg;
			const stageId = action.meta.arg.stageId || action.meta.arg.data.kanban_stage_id;
			state[entityCode].loading = false;
			state[entityCode].errorMessage = action.payload;
			if (Array.isArray(state[entityCode]?.stages?.[stageId]?.data)) {
				state[entityCode].stages[stageId].loading = false;
				state[entityCode].stages[stageId].errorMessage = action.payload;
			}
			if (Array.isArray(state[entityCode]?.timePeriods?.[timePeriod]?.data)) {
				state[entityCode].timePeriods[timePeriod].loading = false;
				state[entityCode].timePeriods[timePeriod].errorMessage = action.payload;
			}
		},

		[deleteEntityItem.pending.type]: (
			state,
			action: PayloadAction<unknown, string, { arg: { id: Number; entityCode: string; stageId?: number; timePeriod?: string } }>,
		) => {
			const { entityCode, stageId, id, timePeriod } = action.meta.arg;
			if (Array.isArray(state[entityCode]?.data)) {
				state[entityCode].data = state[entityCode].data.filter((item) => item.id !== id);
				if (state[entityCode].meta) state[entityCode].meta.total--;
			}
			if (Array.isArray(state[entityCode]?.stages?.[stageId]?.data)) {
				state[entityCode].stages[stageId].data = state[entityCode].stages[stageId].data.filter((item) => item.id !== id);
				if (state[entityCode].stages[stageId].meta) state[entityCode].stages[stageId].meta.total--;
			}
			if (Array.isArray(state[entityCode]?.timePeriods?.[timePeriod]?.data)) {
				state[entityCode].timePeriods[timePeriod].data = state[entityCode].timePeriods[timePeriod].data.filter((item) => item.id !== id);
				state[entityCode].timePeriods[timePeriod].meta.total--;
			}
		},

		[moveItemFromStageToStage.fulfilled.type]: (state, action: PayloadAction<unknown, string, { arg: IMoveCardsData }>) => {
			const { entityCode } = action.meta.arg;
			state[entityCode].movingCard = false;
			state[entityCode].errorMessage = null;
		},
		[moveItemFromStageToStage.pending.type]: (state, action: PayloadAction<unknown, string, { arg: IMoveCardsData }>) => {
			const { entityCode, stageId, destinationIndex, entityId } = action.meta.arg;
			if (!state[entityCode]) {
				state[entityCode] = { loading: true } as EntityItems;
			}
			state[entityCode].movingCard = true;
			state[entityCode].errorMessage = null;
			if (state[entityCode]?.stages) {
				// TODO move to fulfilled after backend optimization
				state[entityCode].data = state[entityCode].data.map((item) => {
					if (item.id === action.meta.arg.entityId) {
						return {
							...item,
							kanban_stage_id: stageId,
							updated_at: Math.floor(new Date().valueOf() / 1000),
							kanban_reason_id: action.meta.arg.reason_id,
							changed_by: action.meta.arg.profileId,
							...(action.meta.arg.isFinishedStage && {
								first_closed_at: item?.first_closed_at || Math.floor(new Date().valueOf() / 1000),
								closed_at: Math.floor(new Date().valueOf() / 1000),
								first_closed_by: item?.first_closed_by || action.meta.arg.profileId,
								closed_by: action.meta.arg.profileId,
							}),
						};
					}
					return item;
				});
				let foundEntityItem;
				for (const stage of Object.values(state[entityCode].stages)) {
					foundEntityItem = stage.data.find((item) => item.id === action.meta.arg.entityId);
					if (foundEntityItem) {
						break;
					}
				}
				if (!foundEntityItem) {
					return;
				}
				state[entityCode].stages = Object.fromEntries(
					Object.entries(state[entityCode].stages).map(([key, value]) => {
						if (+key === stageId) {
							const data = value.data;
							data.splice(destinationIndex || 0, 0, {
								...foundEntityItem,
								...(action.meta.arg.isFinishedStage && {
									first_closed_at: foundEntityItem?.first_closed_at || Math.floor(new Date().valueOf() / 1000),
									closed_at: Math.floor(new Date().valueOf() / 1000),
									first_closed_by: foundEntityItem?.first_closed_by || action.meta.arg.profileId,
									closed_by: action.meta.arg.profileId,
								}),
							});
							return [
								key,
								{
									...value,
									data,
									meta: { ...value.meta, total: (value?.meta?.total || 0) + 1 },
								},
							];
						}
						const filteredData = value.data.filter((item) => item.id !== entityId);
						const total = filteredData.length === value.data.length ? value.meta?.total : value.meta?.total - 1;
						return [key, { ...value, data: filteredData, meta: { ...value.meta, total: total || 0 } }];
					}),
				);
			}
		},
		[moveItemFromStageToStage.rejected.type]: (state, action: PayloadAction<IErrors, string, { arg: IMoveCardsData }>) => {
			const { entityCode } = action.meta.arg;
			if (!state[entityCode]) {
				state[entityCode] = { loading: true } as EntityItems;
			}
			state[entityCode].movingCard = false;
			state[entityCode].errorMessage = action.payload;
		},

		[massItemsEditing.fulfilled.type]: (state, action: PayloadAction<unknown, string, { arg: IMassActions & { entityCode: string } }>) => {
			const { entityCode } = action.meta.arg;
			if (!state?.[entityCode]) return;
			state[entityCode].loading = false;
			state[entityCode].errorMessage = null;
		},
		[massItemsEditing.pending.type]: (state, action: PayloadAction<unknown, string, { arg: IMassActions & { entityCode: string } }>) => {
			const { entityCode } = action.meta.arg;
			if (!state?.[entityCode]) return;
			state[entityCode].loading = true;
			state[entityCode].errorMessage = null;
		},
		[massItemsEditing.rejected.type]: (state, action: PayloadAction<IErrors, string, { arg: IMassActions & { entityCode: string } }>) => {
			const { entityCode } = action.meta.arg;
			if (!state?.[entityCode]) return;
			state[entityCode].loading = false;
			state[entityCode].errorMessage = action.payload;
		},

		[massItemsDeletion.fulfilled.type]: (state, action: PayloadAction<unknown, string, { arg: IMassActions & { entityCode: string } }>) => {
			const { entityCode } = action.meta.arg;
			if (!state?.[entityCode]) return;
			const hasKandban = Array.isArray(Object.keys(state[entityCode]?.stages || {}));
			state[entityCode].loading = false;
			state[entityCode].errorMessage = null;
			state[entityCode].data = state[entityCode].data.filter((item) => !(action.meta.arg.entityIds || []).map(Number).includes(item.id));

			if (hasKandban) {
				Object.keys(state[entityCode].stages).forEach((stageId) => {
					state[entityCode].stages[stageId].data = state[entityCode].stages[stageId].data.filter(
						(item) => !action.meta.arg.exceptIds.map(Number).includes(item.id),
					);
				});
			}
			if (action.meta.arg.all) {
				if (hasKandban) {
					Object.keys(state[entityCode].stages).forEach((stageId) => {
						state[entityCode].stages[stageId].meta.total = 0;
					});
				}
				state[entityCode].meta.total = 0;
			} else if (action.meta.arg.all && action.meta.arg.exceptIds.length) {
				state[entityCode].meta.total = action.meta.arg.exceptIds.length;
				if (hasKandban) {
					Object.keys(state[entityCode].stages).forEach((stageId) => {
						state[entityCode].stages[stageId].meta.total = action.meta.arg.exceptIds.length;
					});
				}
			} else {
				state[entityCode].meta.total -= action.meta.arg.entityIds?.length || 0;
				if (hasKandban) {
					Object.keys(state[entityCode].stages).forEach((stageId) => {
						state[entityCode].stages[stageId].meta.total -= action.meta.arg.exceptIds.length;
					});
				}
			}
		},
		[massItemsDeletion.pending.type]: (state, action: PayloadAction<unknown, string, { arg: IMassActions & { entityCode: string } }>) => {
			const { entityCode } = action.meta.arg;
			if (!state?.[entityCode]) return;
			state[entityCode].loading = true;
			state[entityCode].errorMessage = null;
		},
		[massItemsDeletion.rejected.type]: (state, action: PayloadAction<IErrors, string, { arg: IMassActions & { entityCode: string } }>) => {
			const { entityCode } = action.meta.arg;
			if (!state?.[entityCode]) return;
			state[entityCode].loading = false;
			state[entityCode].errorMessage = action.payload;
		},
		[getEntitiesCurrenciesAmount.fulfilled.type]: (
			state,
			action: PayloadAction<IEntityAmount, string, { arg: { entityCode: string; stageId: number } }>,
		) => {
			const { entityCode, stageId } = action.meta.arg;

			state[entityCode].stages[stageId].currencyAmount = action.payload;
			state[entityCode].stages[stageId].loadingCurrencyAmount = false;
			state[entityCode].stages[stageId].errorCurrencyAmount = null;
		},
		[getEntitiesCurrenciesAmount.pending.type]: (
			state,
			action: PayloadAction<
				unknown,
				string,
				{ arg: { entityCode: string; stageId?: number; filters: Omit<IEntityFilters, 'openDatePicker'> } }
			>,
		) => {
			const { entityCode, stageId } = action.meta.arg;
			if (!state[entityCode]) {
				state[entityCode] = {
					...initialData,
					stages: {},
				};
			}
			state[entityCode].stages[stageId] = {
				...state[entityCode].stages[stageId],
				loadingCurrencyAmount: true,
				errorCurrencyAmount: null,
			};
		},
		[getEntitiesCurrenciesAmount.rejected.type]: (
			state,
			action: PayloadAction<IErrors, string, { arg: { entityCode: string; stageId: number } }>,
		) => {
			const { entityCode, stageId } = action.meta.arg;
			if (!state[entityCode]?.stages?.[stageId]) return;
			state[entityCode].stages[stageId].loadingCurrencyAmount = false;
		},
		[fetchEntityItemsByTimePeriod.fulfilled.type]: (
			state,
			action: PayloadAction<IResponseWithMeta<IEntityData>, string, { arg: { entityCode: string; timePeriod: string } }>,
		) => {
			const { entityCode, timePeriod } = action.meta.arg;

			state[entityCode].timePeriods[timePeriod].data = [...state[entityCode].timePeriods[timePeriod].data, ...action.payload.data];
			state[entityCode].timePeriods[timePeriod].loading = false;
			state[entityCode].timePeriods[timePeriod].meta = action.payload.meta;
		},
		[fetchEntityItemsByTimePeriod.pending.type]: (
			state,
			action: PayloadAction<
				unknown,
				string,
				{ arg: { entityCode: string; timePeriod: string; filters: Omit<IEntityFilters, 'openDatePicker'> } }
			>,
		) => {
			const { entityCode, timePeriod, filters } = action.meta.arg;
			if (!state[entityCode]) {
				state[entityCode] = {
					...initialData,
					timePeriods: {},
				};
			}
			state[entityCode].timePeriods[timePeriod] = {
				...initialData,
				...state[entityCode].timePeriods[timePeriod],
				// page 1 means that we are fetching data for the first time and we need to clear the data
				...(filters.page === 1 && {
					data: [],
					meta: undefined,
				}),
				loading: true,
				errorMessage: null,
			};
		},
		[fetchEntityItemsByTimePeriod.rejected.type]: (
			state,
			action: PayloadAction<IErrors, string, { arg: { entityCode: string; timePeriod: string } }>,
		) => {
			const { entityCode, timePeriod } = action.meta.arg;

			state[entityCode].timePeriods[timePeriod].loading = false;
		},
		[uploadEntityItemAvatar.fulfilled.type]: (
			state,
			action: PayloadAction<IEntityData, string, { arg: { data: IEntityData; entityCode: string } }>,
		) => {
			const { entityCode } = action.meta.arg;
			if (Array.isArray(state[entityCode]?.data)) {
				state[entityCode].errorMessage = null;
				state[entityCode].data = state[entityCode].data.map((item) => {
					if (item.id === action.payload.id) {
						return {
							...item,
							crm_avatar: action.payload?.crm_avatar,
						};
					}
					return item;
				});
			}
		},
		[uploadEntityItemAvatar.pending.type]: (
			state,
			action: PayloadAction<IEntityData, string, { arg: { entityCode: string; data: IEntityData } }>,
		) => {
			const { entityCode } = action.meta.arg;
			if (Array.isArray(state[entityCode]?.data)) {
				state[entityCode].errorMessage = null;
			}
		},
		[uploadEntityItemAvatar.rejected.type]: (
			state,
			action: PayloadAction<IErrors, string, { arg: { entityCode: string; data: IEntityData } }>,
		) => {
			const { entityCode } = action.meta.arg;
			if (Array.isArray(state[entityCode]?.data)) {
				state[entityCode].errorMessage = action.payload;
			}
		},
	},
});
export const {
	changeReason,
	clearItems,
	setViewModalOpen,
	setCreateModalOpen,
	setCompleteModalOpen,
	updateEntityItemLocal,
	moveItemFromStageToStageLocal,
	deleteEntityItemLocal,
	addEntityItemToStageLocal,
	addPendingNewItem,
	removePendingItem,
	flushPendingNewItems,
} = itemsReducer.actions;
export default itemsReducer.reducer;
