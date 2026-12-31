/* eslint-disable @typescript-eslint/no-explicit-any */
import { createAsyncThunk } from '@reduxjs/toolkit';
import { uspacySdk } from '@uspacy/sdk';
import { IEntityData } from '@uspacy/sdk/lib/models/crm-entities';
import { ICallFilters, IEntityFilters, IFilter, IFilterCurrenciesAmount } from '@uspacy/sdk/lib/models/crm-filters';
import { IFunnel } from '@uspacy/sdk/lib/models/crm-funnel';
import { IMassActions } from '@uspacy/sdk/lib/models/crm-mass-actions';
import { IProduct } from '@uspacy/sdk/lib/models/crm-products';
import { IField } from '@uspacy/sdk/lib/models/field';

import { getActivitiesParams, getFilterParams } from '../../../helpers/filterFieldsArrs';
import { getPageToLoad } from '../../../helpers/listRequests';
import { normalizeCategories, normalizeProduct, normalizeProductForView } from '../../../helpers/normalizeProduct';
import { updateOnboardingTourEntity } from '../../onboardingTour';
import {
	emulateLoading,
	findMockEntity,
	getMockCurrencyAmount,
	getMockEntitiesByStage,
	getMockStageAmount,
	getOnboardingTourMocks,
	toMockResponse,
} from '../../onboardingTour/helpers';
import { IOnboardingTourMocks } from '../../onboardingTour/types';
import { IMoveCardsData, IState } from './types';

const placeMockItemsOnBoard = (
	{ getState, dispatch }: { getState: () => unknown; dispatch: (action: unknown) => unknown },
	entityCode: string,
	items: IEntityData[],
	stageIds: (string | number)[],
) => {
	const isOnBoard = items.some((item) => stageIds.some((stageId) => String(stageId) === String(item.kanban_stage_id)));
	if (isOnBoard || !stageIds.length) return items;

	const funnels = (getState() as { crm?: { funnels?: Record<string, { data?: IFunnel[] }> } }).crm?.funnels?.[entityCode]?.data || [];
	const getStageIndex = (stageId: number | string) =>
		[...(funnels.find((funnel) => funnel.stages?.some((stage) => String(stage.id) === String(stageId)))?.stages || [])]
			.sort((a, b) => a.sort - b.sort)
			.findIndex((stage) => String(stage.id) === String(stageId));
	const boardFunnelId = funnels.find((funnel) => funnel.stages?.some((stage) => String(stage.id) === String(stageIds[0])))?.id;

	return items.map((item) => {
		const targetStageId = stageIds[Math.max(getStageIndex(item.kanban_stage_id), 0)] ?? stageIds[0];
		const data = { ...item, kanban_stage_id: Number(targetStageId), ...(boardFunnelId && { funnel_id: boardFunnelId }) };
		dispatch(updateOnboardingTourEntity({ entityCode, data }));
		return data;
	});
};

const getMockItems = (mocks: IOnboardingTourMocks | null, entityCode: string) => {
	if (['tasks', 'activities'].includes(entityCode)) return mocks?.activities;
	return mocks?.entities[entityCode];
};

const getCallsParams = (params: { [key: string]: any }): ICallFilters => {
	const {
		responsible_id: responsibleId,
		duration_by: durationBy,
		duration_from: durationFrom,
		duration_to: durationTo,
		// eslint-disable-next-line @typescript-eslint/no-unused-vars
		boolean_operator: booleanOperator,
		...otherParams
	} = params;
	return {
		...otherParams,
		...(responsibleId && { owner: responsibleId }),
		...((!!durationFrom || !!durationTo) && { duration_by: durationBy, duration_to: durationTo, duration_from: durationFrom }),
	} as ICallFilters;
};

export const fetchEntityItems = createAsyncThunk(
	'crm/items/fetchEntityItems',
	async (
		{
			fields,
			filters,
			entityCode,
			signal,
			parentEntityId,
			parentEntityCode,
		}: {
			filters: Omit<IEntityFilters, 'openDatePicker'>;
			entityCode: string;
			fields: IField[];
			signal?: AbortSignal;
			parentEntityId?: number;
			parentEntityCode?: string;
		},
		thunkAPI,
	) => {
		try {
			const mockItems = getMockItems(await getOnboardingTourMocks(thunkAPI.getState), entityCode);
			if (mockItems) return emulateLoading(toMockResponse(mockItems, filters.page));

			const params = getFilterParams(filters, fields || []) as { [key: string]: any };
			switch (entityCode) {
				case 'calls': {
					const res = await uspacySdk.crmCallsService.getCallsWithFilters({ ...getCallsParams(params), pagination_type: 'simple' });
					return res?.data;
				}
				case 'products': {
					const productCategoryIds = normalizeCategories(filters.select);
					const withoutCategories = productCategoryIds === null;
					const newParams = {
						...params,
						product_category_ids: withoutCategories ? ' ' : normalizeCategories(filters.select),
					};
					const res = await uspacySdk.crmProductsService.getProductsWithFilters(newParams as IFilter);
					return res?.data;
				}
				case 'tasks':
				case 'activities': {
					// eslint-disable-next-line @typescript-eslint/no-unused-vars, @typescript-eslint/no-explicit-any
					const { table_fields: tableFields, ...rest } = params as any;
					const res = await uspacySdk.crmTasksService.getTasksWithFilters(rest);
					return res?.data;
				}
				case 'leads':
				case 'deals': {
					const activitiesParams = getActivitiesParams(filters, params);

					const res = await uspacySdk.crmEntitiesService.getEntityItemsWithFilters(
						entityCode,
						activitiesParams,
						signal,
						String(parentEntityId),
						parentEntityCode,
					);
					return res?.data;
				}
				default: {
					const res = await uspacySdk.crmEntitiesService.getEntityItemsWithFilters(
						entityCode,
						params,
						signal,
						String(parentEntityId),
						parentEntityCode,
					);
					return res?.data;
				}
			}
		} catch (e) {
			return thunkAPI.rejectWithValue(e);
		}
	},
);

export const fetchCallsSummary = createAsyncThunk(
	'crm/items/fetchCallsSummary',
	async ({ fields, filters }: { filters: Omit<IEntityFilters, 'openDatePicker'>; fields: IField[] }, thunkAPI) => {
		try {
			// eslint-disable-next-line @typescript-eslint/no-unused-vars
			const { page, list, ...params } = getFilterParams(filters, fields || []) as { [key: string]: any };
			const res = await uspacySdk.crmCallsService.getCallsSummary(getCallsParams(params));
			return res?.data;
		} catch (e) {
			return thunkAPI.rejectWithValue(e);
		}
	},
);

export const moveItemFromStageToStage = createAsyncThunk(
	'crm/items/moveItemFromStageToStage',
	async ({ entityId, stageId, reason_id: reasonId, reason_comment: reasonComment, entityCode, fields }: IMoveCardsData, thunkAPI) => {
		try {
			const mockItem = findMockEntity(await getOnboardingTourMocks(thunkAPI.getState), entityCode, entityId);
			if (mockItem) {
				const data = { ...mockItem, ...(fields || {}), id: mockItem.id, kanban_stage_id: stageId, kanban_reason_id: reasonId ?? null };
				thunkAPI.dispatch(updateOnboardingTourEntity({ entityCode, data }));
				return emulateLoading(data);
			}

			// stage / reason are controlled only by the thunk args
			const rest = { ...(fields || {}) };
			['id', 'kanban_reason_id', 'kanban_reason_comment', 'kanban_stage_id'].forEach((key) => delete rest[key]);
			const comment = reasonComment?.trim();
			const res = await uspacySdk.crmEntitiesService.updateEntityItem(entityCode, entityId, {
				...rest,
				kanban_stage_id: stageId,
				...(!!reasonId && { kanban_reason_id: reasonId }),
				...(!!comment && { kanban_reason_comment: comment }),
			});
			return res?.data;
		} catch (e) {
			return thunkAPI.rejectWithValue(e);
		}
	},
);

export const createEntityItem = createAsyncThunk(
	'crm/items/createEntityItem',
	async ({ data, entityCode, stageId }: { data: Partial<IEntityData>; entityCode: string; stageId?: number }, thunkAPI) => {
		try {
			switch (entityCode) {
				case 'products': {
					// eslint-disable-next-line @typescript-eslint/no-unused-vars
					const { id, ...rest } = data as IProduct;
					const res = await uspacySdk?.crmProductsService?.createProduct(normalizeProduct(rest));
					const resData = res?.data;
					// eslint-disable-next-line @typescript-eslint/no-explicit-any
					return normalizeProductForView(resData as any);
				}
				case 'activities':
				case 'tasks': {
					// eslint-disable-next-line @typescript-eslint/no-unused-vars
					const { id, ...rest } = data;
					const res = await uspacySdk.crmTasksService.createTask(rest);
					return res?.data;
				}
				default: {
					const res = await uspacySdk.crmEntitiesService.createEntityItem(entityCode, {
						...data,
						kanban_stage_id: data.kanban_stage_id || stageId,
					});
					return res?.data;
				}
			}
		} catch (e) {
			return thunkAPI.rejectWithValue(e);
		}
	},
);

export const updateEntityItem = createAsyncThunk(
	'crm/items/updateEntityItem',
	async ({ data, entityCode }: { data: IEntityData; entityCode: string; stageId?: number }, thunkAPI) => {
		try {
			switch (entityCode) {
				case 'products': {
					const { id, ...rest } = data as IProduct;
					const res = await uspacySdk?.crmProductsService?.updateProduct(id, normalizeProduct(rest));
					const resData = res?.data;
					// eslint-disable-next-line @typescript-eslint/no-explicit-any
					return normalizeProductForView(resData as any);
				}
				case 'activities':
				case 'tasks': {
					const res = await uspacySdk.crmTasksService.updateTask(data.id, data);
					return res?.data;
				}
				default: {
					const mockItem = findMockEntity(await getOnboardingTourMocks(thunkAPI.getState), entityCode, data.id);
					if (mockItem) {
						const updated = { ...mockItem, ...data };
						thunkAPI.dispatch(updateOnboardingTourEntity({ entityCode, data: updated }));
						return emulateLoading(updated);
					}

					const { id, ...rest } = data;
					const res = await uspacySdk.crmEntitiesService.updateEntityItem(entityCode, id, rest);
					return res?.data;
				}
			}
		} catch (e) {
			return thunkAPI.rejectWithValue(e);
		}
	},
);

export const deleteEntityItem = createAsyncThunk(
	'crm/items/deleteEntityItem',
	async ({ id, entityCode }: { id: number; entityCode: string; stageId?: number }, thunkAPI) => {
		try {
			switch (entityCode) {
				case 'products': {
					return await uspacySdk?.crmProductsService?.deleteProduct(id);
				}
				case 'activities':
				case 'tasks': {
					return await uspacySdk.crmTasksService.deleteTask(id);
				}
				default: {
					return await uspacySdk.crmEntitiesService.deleteEntityItem(entityCode, id);
				}
			}
		} catch (e) {
			return thunkAPI.rejectWithValue(e);
		}
	},
);

export const massItemsEditing = createAsyncThunk(
	'crm/items/massItemsEditing',
	async (
		{ entityIds, exceptIds, all, params, payload, settings, entityCode }: IMassActions & { entityCode: string; stageId?: number },
		{ rejectWithValue },
	) => {
		try {
			switch (entityCode) {
				case 'activities':
				case 'tasks': {
					if (payload?.status === 'planned') {
						return await uspacySdk.crmTasksService.massTasksReopen({
							all,
							entityIds,
							exceptIds,
							params: all && params?.length ? params : undefined,
						});
					}
					return await uspacySdk.crmTasksService.massTasksEditing({
						all,
						entityIds,
						exceptIds,
						params: all && params?.length ? params : undefined,
						payload,
						settings,
					});
				}
				default: {
					return await uspacySdk.crmEntitiesService.massEntityItemsEditing(entityCode, {
						all,
						entityIds,
						exceptIds,
						params: all && params?.length ? params : undefined,
						payload,
						settings,
					});
				}
			}
		} catch (e) {
			return rejectWithValue(e);
		}
	},
);

export const massItemsStageEditing = createAsyncThunk(
	'crm/items/massItemsStageEditing',
	async (
		{ entityIds, exceptIds, all, params, payload, settings, entityCode }: IMassActions & { entityCode: string; stageId?: number },
		{ rejectWithValue },
	) => {
		try {
			return await uspacySdk.crmEntitiesService.massEntityItemsStageEditing(entityCode, {
				all,
				entityIds,
				exceptIds,
				params: all && params?.length ? params : undefined,
				payload,
				settings,
			});
		} catch (e) {
			return rejectWithValue(e);
		}
	},
);

export const massItemsDeletion = createAsyncThunk(
	'crm/items/massItemsDeletion',
	async ({ entityCode, entityIds, exceptIds, all, params }: IMassActions & { entityCode: string; stageId?: number }, { rejectWithValue }) => {
		try {
			switch (entityCode) {
				case 'activities':
				case 'tasks': {
					return await uspacySdk.crmTasksService.massTasksDeletion({
						all,
						entityIds,
						exceptIds,
						params: all && params?.length ? params : undefined,
					});
				}
				case 'products': {
					return await uspacySdk.crmProductsService.massProductsDeletion({
						all,
						entityIds,
						exceptIds,
						params: all && params?.length ? params : undefined,
					});
				}
				default: {
					return await uspacySdk.crmEntitiesService.massEntityItemsDeletion(entityCode, {
						all,
						entityIds,
						exceptIds,
						params: all && params?.length ? params : undefined,
					});
				}
			}
		} catch (e) {
			return rejectWithValue(e);
		}
	},
);

export const fetchEntityItemsByStage = createAsyncThunk(
	'crm/items/fetchEntityItemsByStage',
	async (
		{
			fields,
			filters: askedFilters,
			entityCode,
			stageId,
		}: {
			filters: Omit<IEntityFilters, 'openDatePicker'>;
			entityCode: string;
			fields: IField[];
			stageId: string;
		},
		thunkAPI,
	) => {
		try {
			const mockItems = (await getOnboardingTourMocks(thunkAPI.getState))?.entities[entityCode];
			if (mockItems) return emulateLoading(toMockResponse(getMockEntitiesByStage(mockItems, stageId), askedFilters.page));

			const { crm } = thunkAPI.getState() as { crm?: { items?: IState } };
			const filters = getPageToLoad(askedFilters, crm?.items?.[entityCode]?.stages?.[stageId]?.data?.length);

			// eslint-disable-next-line @typescript-eslint/no-unused-vars, @typescript-eslint/no-explicit-any, camelcase
			const { table_fields, ...filtersParams } = filters as any;
			const params = getFilterParams(filtersParams as IEntityFilters, fields || []);
			switch (entityCode) {
				case 'activities':
				case 'tasks': {
					const res = await uspacySdk.crmTasksService.getTasksWithFilters(params);
					return res?.data;
				}
				case 'leads':
				case 'deals': {
					const activitiesParams = getActivitiesParams(filters, getFilterParams(filters, fields || []));

					const res = await uspacySdk.crmEntitiesService.getEntityItemsByStage(entityCode, activitiesParams, stageId);
					return res?.data;
				}
				default: {
					const res = await uspacySdk.crmEntitiesService.getEntityItemsByStage(entityCode, getFilterParams(filters, fields || []), stageId);
					return res?.data;
				}
			}
		} catch (e) {
			return thunkAPI.rejectWithValue(e);
		}
	},
);

export const fetchKanbanBoard = createAsyncThunk(
	'crm/items/fetchKanbanBoard',
	async (
		{
			fields,
			filters,
			entityCode,
			stageIds,
		}: {
			filters: Omit<IEntityFilters, 'openDatePicker'>;
			entityCode: string;
			fields: IField[];
			stageIds: (string | number)[];
		},
		thunkAPI,
	) => {
		try {
			const mocks = (await getOnboardingTourMocks(thunkAPI.getState))?.entities[entityCode];
			if (mocks) {
				const mockItems = placeMockItemsOnBoard(thunkAPI, entityCode, mocks, stageIds);
				return emulateLoading({
					stages: stageIds.reduce((acc, stageId) => {
						const stageItems = getMockEntitiesByStage(mockItems, stageId);
						const { data, meta } = toMockResponse(stageItems);
						return { ...acc, [stageId]: { data, meta, amount: getMockStageAmount(stageItems, entityCode) } };
					}, {}),
				});
			}

			const params = getFilterParams(filters as IEntityFilters, fields || []);
			const finalParams = entityCode === 'deals' ? getActivitiesParams(filters, params) : params;

			const res = await uspacySdk.crmEntitiesService.getKanbanBoard(entityCode, { ...finalParams, stage_ids: stageIds });
			return res?.data;
		} catch (e) {
			return thunkAPI.rejectWithValue(e);
		}
	},
);

export const getEntitiesCurrenciesAmount = createAsyncThunk(
	'deals/getEntitiesCurrenciesAmount',
	async (
		{
			filters,
			currenciesParams,
			fields,
			entityCode,
			stageId,
		}: {
			filters: Omit<IEntityFilters, 'openDatePicker'>;
			currenciesParams: IFilterCurrenciesAmount;
			fields: IField[];
			entityCode: string;
			stageId: number;
		},
		thunkAPI,
	) => {
		try {
			const mockItems = (await getOnboardingTourMocks(thunkAPI.getState))?.entities[entityCode];
			if (mockItems) return emulateLoading(getMockCurrencyAmount(getMockEntitiesByStage(mockItems, stageId), currenciesParams));

			// eslint-disable-next-line @typescript-eslint/no-unused-vars, camelcase
			const { table_fields, ...filtersParams } = filters;
			const params = getFilterParams(filtersParams as IEntityFilters, fields || []) as IFilterCurrenciesAmount;

			const getParams = () => {
				if (['deals', 'leads'].includes(entityCode)) return getActivitiesParams(filters, params) as IFilterCurrenciesAmount;
				return params;
			};

			const res = await uspacySdk.crmEntitiesService.getEntitiesCurrenciesAmount(
				{ filters: { ...getParams() }, ...currenciesParams },
				entityCode,
				stageId,
			);
			return res.data;
		} catch (e) {
			return thunkAPI.rejectWithValue(e);
		}
	},
);

export const fetchEntityItemsByTimePeriod = createAsyncThunk(
	'crm/items/fetchEntityItemsByTimePeriod',
	async (
		{
			fields,
			filters,
			entityCode,
		}: {
			filters: Omit<IEntityFilters, 'openDatePicker'>;
			entityCode: string;
			fields: IField[];
			timePeriod?: string;
		},
		thunkAPI,
	) => {
		try {
			const res = await uspacySdk.crmEntitiesService.getEntityItemsWithFilters(
				entityCode,
				getFilterParams(filters as IEntityFilters & { activities: number[][] }, fields || []),
				null,
				null,
				null,
				true,
			);
			return res?.data;
		} catch (e) {
			return thunkAPI.rejectWithValue(e);
		}
	},
);

export const fetchEntityCard = createAsyncThunk(
	'crm/items/fetchEntityCard',
	async ({ entityCode, id, signal }: { entityCode: string; id: number | string; signal?: AbortSignal }, thunkAPI) => {
		try {
			const mocks = await getOnboardingTourMocks(thunkAPI.getState);
			const mockItem = findMockEntity(mocks, entityCode, id);
			if (mockItem) return emulateLoading({ entity: mockItem, timeline: mocks.timelines[mockItem.id] || {} });

			const res = await uspacySdk.crmEntitiesService.getEntityCard(entityCode, id, signal);
			return res?.data;
		} catch (e) {
			return thunkAPI.rejectWithValue(e);
		}
	},
);

export const uploadEntityItemAvatar = createAsyncThunk(
	'crm/items/uploadEntityItemAvatar',
	async ({ file, entityCode, id }: { file: File | null; entityCode: string; id: number }, thunkAPI) => {
		try {
			const res = await uspacySdk.crmEntitiesService.uploadAvatar({ file, code: entityCode, id });
			return res?.data;
		} catch (e) {
			return thunkAPI.rejectWithValue(e);
		}
	},
);
