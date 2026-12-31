import { createSlice, PayloadAction } from '@reduxjs/toolkit';
import { IErrorsAxiosResponse } from '@uspacy/sdk/lib/models/errors';
import { IField } from '@uspacy/sdk/lib/models/field';
import { IMeta, IResponseWithMeta } from '@uspacy/sdk/lib/models/response';
import { ITask, ITasksParams, taskType } from '@uspacy/sdk/lib/models/tasks';
import { IMassActions } from '@uspacy/sdk/lib/services/TasksService/dto/mass-actions.dto';
import cloneDeep from 'lodash/cloneDeep';

import { finishRequest, getColumnMeta, hasRequests, isTotalLive, startRequest } from '../../helpers/listRequests';
import { fillTheString } from '../../helpers/stringsHelper';
import {
	createTask,
	createTasksField,
	delegationTask,
	deleteTask,
	deleteTasksField,
	deleteTasksListValues,
	getHierarchies,
	getHierarchyPage,
	getOneTimeTemplates,
	getRecurringTemplates,
	getTasks,
	getTasksFields,
	getTasksItemsByStage,
	massCompletion,
	massTasksDeletion,
	massTasksEditing,
	moveTaskFromStageToStage,
	replicateTask,
	updateTask,
	updateTasksField,
	updateTasksListValues,
	updateTaskStatus,
} from './actions';
import { getTreeKey, placeInTree, removeFromTree, ROOT, setPage } from './hierarchy';
import { applyTaskChanges, ILiveTaskChange, removeFromStages, removeFromTable, syncTreeTotal } from './liveChanges';
import { IDeleteTaskPayload, IMoveCardsData, IState } from './types';

const initialState = {
	tasks: {
		data: [],
		meta: {},
		aborted: false,
	},
	pendingNewItems: {} as Record<string, ITask[]>,
	listRequests: {},
	hierarchy: null,
	deletedHere: {},
	kanban: {},
	addedTask: {},
	addedToKanbanTask: {},
	changeTask: {},
	deleteTaskId: null,
	filters: {
		page: 0,
		list: 0,
		q: '',
		boolean_operator: 'XOR',
		openCalendar: false,
	},
	regularFilter: {
		page: 0,
		list: 0,
		q: '',
		boolean_operator: 'XOR',
		openCalendar: false,
	},
	fields: [],
	loadingTasks: true,
	loadingCreatingTask: false,
	loadingUpdatingTask: false,
	loadingDeletingTask: false,
	loadingStatusesTask: false,
	loadingMassActionsTasks: false,
	loadingTasksFields: false,
	loadingCreatingTasksField: false,
	loadingUpdatingTasksField: false,
	loadingDeletingTasksField: false,
	errorLoadingTasks: null,
	errorLoadingCreatingTask: null,
	errorLoadingUpdatingTask: null,
	errorLoadingDeletingTask: null,
	errorLoadingStatusesTask: null,
	errorLoadingMassActionsTasks: null,
	errorLoadingTasksFields: null,
	errorLoadingCreatingTasksField: null,
	errorLoadingUpdatingTasksField: null,
	errorLoadingDeletingTasksField: null,
	meta: {
		currentPage: 0,
		perPage: 20,
		total: 0,
	},
	isCopyingTask: false,
	isTaskFromTemplate: false,
	isKanban: false,
	isTable: false,
	isHierarchy: false,
	isEditMode: false,
	isRegularSection: false,
	tasksServiceType: 'task',
	aiTaskData: null,
} as IState;

// A list response without meta used to wipe state.meta, and every reducer writing meta.total
// threw from then on — task creation, deletion and the table counter included.
const ensureMeta = (state: IState): IMeta => {
	if (!state.meta) state.meta = { ...initialState.meta };
	return state.meta;
};

type RequestMeta = { requestId?: string };
type ListMeta = RequestMeta & { arg?: { params?: { page?: number } } };

const startList = (state: IState, action: { meta?: RequestMeta }) => {
	state.loadingTasks = true;
	state.errorLoadingTasks = null;
	state.listRequests ??= {};
	startRequest(state.listRequests, action.meta?.requestId);
};

/** false = the list has been asked for again, this response is not for it any more */
const finishList = (state: IState, action: { meta?: RequestMeta; payload?: { aborted?: boolean } }, isLoaded = true) =>
	finishRequest(state.listRequests, action.meta?.requestId, isLoaded && !action.payload?.aborted);

/** The server sends no meta with an empty page. An empty first page means that nothing is found */
const isNothingFound = (payload: IResponseWithMeta<ITask>, page?: number) => !payload.meta && payload.data?.length === 0 && !(page > 1);

const saveList = (state: IState, action: PayloadAction<IResponseWithMeta<ITask>, string, ListMeta>, type: taskType) => {
	const { payload } = action;
	if (payload.aborted) return;
	const meta = isNothingFound(payload, action.meta?.arg?.params?.page)
		? { ...ensureMeta(state), total: 0, currentPage: 1, lastPage: 1 }
		: payload.meta;
	state.tasks = { ...payload, meta };
	state.meta = meta ?? state.meta;
	state.pendingNewItems[type] = [];
};

const failList = (state: IState, action: { meta?: RequestMeta; payload?: IErrorsAxiosResponse }) => {
	if (!finishList(state, action as { meta?: RequestMeta }, false)) return;
	state.loadingTasks = false;
	state.errorLoadingTasks = action.payload;
};

/** Own change of a task: the answer has the whole task, so its place in the tree is known */
const saveInTree = (state: IState, task?: ITask) => {
	if (!state.hierarchy || !task?.id) return;
	placeInTree(state.hierarchy, task, getTreeKey(state.hierarchy, task));
	syncTreeTotal(state);
};

const tasksReducer = createSlice({
	name: 'tasksReducer',
	initialState,
	reducers: {
		/** Everything that one batch of socket events changes on the screen */
		applyLiveTaskChanges: (state, action: PayloadAction<ILiveTaskChange[]>) => {
			applyTaskChanges(state, action.payload);
		},
		/** The view of nested tasks is closed */
		clearHierarchy: (state) => {
			state.hierarchy = null;
		},
		setTasks: (state, action: PayloadAction<IResponseWithMeta<ITask>>) => {
			state.tasks = action.payload;
		},
		deleteTaskReducer: (state, action: PayloadAction<string | number>) => {
			state.tasks.data = state.tasks.data.filter((task) => task?.id !== String(action?.payload));
		},
		changeFilter: (state, action: PayloadAction<{ key: string; value }>) => {
			state.filters[action.payload.key] = action.payload.value;
		},
		changeRegularFilter: (state, action: PayloadAction<{ key: string; value }>) => {
			state.regularFilter[action.payload.key] = action.payload.value;
		},
		changeItemsFilterTasks: (state, action: PayloadAction<ITasksParams>) => {
			state.filters = action.payload;
		},
		changeItemsFilterRegularTasks: (state, action: PayloadAction<ITasksParams>) => {
			state.regularFilter = action.payload;
		},
		clearAddedTaskReducer: (state) => {
			state.addedTask = initialState.addedTask;
		},
		clearAddedToKanbanTaskReducer: (state) => {
			state.addedToKanbanTask = initialState.addedToKanbanTask;
		},
		clearChangeTask: (state) => {
			state.changeTask = initialState.changeTask;
		},
		clearDeleteTaskId: (state) => {
			state.deleteTaskId = null;
		},
		clearFilter: (state) => {
			const { list } = state.filters;
			state.filters = { ...initialState.filters };
			state.filters.page = 1;
			state.filters.list = list || 20;
		},
		clearRegularFilter: (state) => {
			const { list } = state.regularFilter;
			state.regularFilter = { ...initialState.regularFilter };
			state.regularFilter.page = 1;
			state.regularFilter.list = list || 20;
		},
		addTaskToEndTable: (state, action: PayloadAction<ITask>) => {
			state.tasks.data.push(action.payload);
		},
		addTasksToEndTable: (state, action: PayloadAction<IResponseWithMeta<ITask>>) => {
			state.tasks.data = state.tasks.data.concat(action.payload.data);
		},
		removeTaskFromEndTable: (state) => {
			if (state.isTable && state.meta) {
				if (state.meta.total >= state.meta.perPage || state.meta.currentPage !== state.meta.lastPage) {
					state.tasks.data.splice(-1);
				}
			}
		},
		removeTaskFromNPositionTable: (state, action: PayloadAction<string>) => {
			if (state.isTable) {
				state.tasks.data = state.tasks.data.filter((task) => task?.id !== String(action?.payload));
				const meta = ensureMeta(state);
				meta.total = (meta.total ?? 0) - 1;
			}
		},
		clearTasks: (state) => {
			state.tasks.data = [];
			state.loadingTasks = true;
		},
		setIsCopyingTask: (state, action: PayloadAction<boolean>) => {
			state.isCopyingTask = action.payload;
		},
		setIsTaskFromTemplate: (state, action: PayloadAction<boolean>) => {
			state.isTaskFromTemplate = action.payload;
		},
		setIsKanban: (state, action: PayloadAction<boolean>) => {
			state.isKanban = action.payload;
		},
		setIsTable: (state, action: PayloadAction<boolean>) => {
			state.isTable = action.payload;
		},
		setIsHierarchy: (state, action: PayloadAction<boolean>) => {
			state.isHierarchy = action.payload;
		},
		setIsRegularSection: (state, action: PayloadAction<boolean>) => {
			state.isRegularSection = action.payload;
		},
		setTotalTasks: (state, action: PayloadAction<number>) => {
			ensureMeta(state).total = action.payload;
		},
		setAnEditMode: (state, action: PayloadAction<boolean>) => {
			state.isEditMode = action.payload;
		},
		setTasksServiceType: (state, action: PayloadAction<taskType>) => {
			state.tasksServiceType = action.payload;
		},
		setAiTaskData: (state, action: PayloadAction<Partial<ITask>>) => {
			state.aiTaskData = action.payload;
		},
		updateItemLocal: (state, action: PayloadAction<ITask>) => {
			if (state.isTable) {
				state.tasks.data = state.tasks.data.map((task) => (task?.id === action?.payload?.id ? action.payload : task));
			}
		},
		addPendingTaskItem: (state, action: PayloadAction<{ item: ITask; type: string }>) => {
			const { item, type } = action.payload;
			const bucket = state.pendingNewItems[type] ?? [];
			if (bucket.some((pendingTask) => pendingTask.id === item.id)) return;
			state.pendingNewItems[type] = [item, ...bucket];
			if (type === state.tasksServiceType && state.meta?.total != null) state.meta.total++;
		},
		removePendingTaskItem: (state, action: PayloadAction<{ id: string; type: string }>) => {
			const { id, type } = action.payload;
			const bucket = state.pendingNewItems[type];
			if (!bucket?.some((pendingTask) => pendingTask.id === id)) return;
			state.pendingNewItems[type] = bucket.filter((pendingTask) => pendingTask.id !== id);
			if (type === state.tasksServiceType && state.meta?.total != null) state.meta.total = Math.max(0, state.meta.total - 1);
		},
		flushPendingTaskItems: (state, action: PayloadAction<{ type: string }>) => {
			const { type } = action.payload;
			const bucket = state.pendingNewItems[type];
			if (!bucket?.length) return;
			const existingIds = new Set(state.tasks.data.map((task) => task.id));
			const toAdd = bucket.filter((pendingTask) => !existingIds.has(pendingTask.id));
			state.tasks.data = [...toAdd, ...state.tasks.data];
			state.pendingNewItems[type] = [];
		},
		deleteItemLocal: (state, action: PayloadAction<IDeleteTaskPayload>) => {
			if (state.isHierarchy) {
				state.deleteTaskId = +action?.payload?.id;
			}
			if (state.isTable && state.tasksServiceType === action.payload.type) {
				const before = state.tasks.data.length;
				state.tasks.data = state.tasks.data.filter((task) => task?.id !== String(action?.payload?.id));
				if (state.tasks.data.length < before) {
					const meta = ensureMeta(state);
					meta.total = Math.max(0, (meta.total ?? 0) - 1);
					if (state.tasks?.meta?.total != null) {
						state.tasks.meta.total = Math.max(0, state.tasks.meta.total - 1);
					}
				}
			}
		},
		removeKanbanItemLocal: (state, action: PayloadAction<{ taskId: string | number; entityCode: string }>) => {
			const { taskId, entityCode } = action.payload;
			const stages = state?.kanban?.[entityCode]?.stages;
			if (!stages) return;
			Object.values(stages).forEach((stage) => {
				if (!Array.isArray(stage.data)) return;
				const before = stage.data.length;
				stage.data = stage.data.filter((item) => String(item?.id) !== String(taskId));
				if (before > stage.data.length && stage.meta?.total != null) {
					stage.meta.total = Math.max(0, stage.meta.total - 1);
				}
			});
		},
		addKanbanItemLocal: (state, action: PayloadAction<{ task: ITask; entityCode: string; stageId: string | number }>) => {
			const { task, entityCode, stageId } = action.payload;
			const stage = state?.kanban?.[entityCode]?.stages?.[stageId];
			if (!stage || !Array.isArray(stage.data)) return;
			if (stage.data.some((item) => String(item?.id) === String(task.id))) return;
			stage.data = [task, ...stage.data];
			if (stage.meta?.total != null) stage.meta.total++;
		},
		updateKanbanItemLocal: (state, action: PayloadAction<{ task: ITask; entityCode: string }>) => {
			const { task, entityCode } = action.payload;
			const stages = state?.kanban?.[entityCode]?.stages;
			if (!stages) return;
			Object.values(stages).forEach((stage) => {
				if (!Array.isArray(stage.data)) return;
				stage.data = stage.data.map((item) => (String(item?.id) === String(task.id) ? task : item));
			});
		},
		updateTaskItemLocal: (state, action: PayloadAction<{ task: ITask; entityCode: string }>) => {
			const { task, entityCode } = action.payload;
			const apply = (item: ITask): ITask => {
				if (String(item?.id) !== String(task.id)) return item;
				if (task?.updatedAt && item?.updatedAt && task.updatedAt < item.updatedAt) return item;
				return { ...item, ...task };
			};

			if (Array.isArray(state.tasks?.data)) state.tasks.data = state.tasks.data.map(apply);

			const stages = state?.kanban?.[entityCode]?.stages;
			if (stages) {
				Object.values(stages).forEach((stage) => {
					if (Array.isArray(stage.data)) stage.data = stage.data.map(apply);
				});
			}

			Object.keys(state.pendingNewItems).forEach((bucketType) => {
				if (Array.isArray(state.pendingNewItems[bucketType]))
					state.pendingNewItems[bucketType] = state.pendingNewItems[bucketType].map(apply);
			});
		},
		moveTaskFromStageToStageLocal: (state, action: PayloadAction<IMoveCardsData>) => {
			const { taskId, prevTaskId, stageId, entityCode } = action.payload;

			const stages = state?.kanban?.[entityCode]?.stages;
			const destinationStage = stages?.[stageId];

			if (!stages) return;
			if (!destinationStage) return;

			let movedItem = null;
			let sourceStage = null;

			Object.values(stages || {}).forEach((stage) => {
				const found = stage?.data?.find((item) => String(item?.id) === String(taskId));
				if (found) {
					movedItem = found;
					sourceStage = stage;
				}
				stage.data = stage?.data?.filter((item) => String(item?.id) !== String(taskId));
			});

			if (!movedItem) return;

			movedItem = { ...movedItem, kanbanStageId: String(stageId) };

			if (!Array.isArray(destinationStage.data)) destinationStage.data = [];

			const overIndex = destinationStage.data.findIndex((item) => +item?.id === +prevTaskId);

			if (overIndex >= 0) destinationStage.data.splice(overIndex + 1, 0, movedItem);
			else destinationStage.data.unshift(movedItem);

			if (sourceStage && sourceStage !== destinationStage) {
				// A stage still loading its first page has no meta yet, so its counter is left alone
				if (sourceStage.meta) sourceStage.meta.total = Math.max(0, (sourceStage.meta.total ?? 0) - 1);
				if (destinationStage.meta) destinationStage.meta.total = (destinationStage.meta.total ?? 0) + 1;
			}
		},
	},
	extraReducers: {
		[getTasks.fulfilled.type]: (state, action: PayloadAction<IResponseWithMeta<ITask>, string, ListMeta>) => {
			if (!finishList(state, action)) return;
			state.loadingTasks = action.payload.aborted;
			state.errorLoadingTasks = null;
			if (state.isTable) saveList(state, action, 'task');
		},
		[getTasks.pending.type]: startList,
		[getTasks.rejected.type]: failList,
		[getRecurringTemplates.fulfilled.type]: (state, action: PayloadAction<IResponseWithMeta<ITask>, string, ListMeta>) => {
			if (!finishList(state, action)) return;
			state.loadingTasks = action.payload.aborted;
			state.errorLoadingTasks = null;
			saveList(state, action, 'recurring');
		},
		[getRecurringTemplates.pending.type]: startList,
		[getRecurringTemplates.rejected.type]: failList,
		[getOneTimeTemplates.fulfilled.type]: (state, action: PayloadAction<IResponseWithMeta<ITask>, string, ListMeta>) => {
			if (!finishList(state, action)) return;
			state.loadingTasks = action.payload.aborted;
			state.errorLoadingTasks = null;
			saveList(state, action, 'one_time');
		},
		[getOneTimeTemplates.pending.type]: startList,
		[getOneTimeTemplates.rejected.type]: failList,
		[getHierarchies.fulfilled.type]: (state, action: PayloadAction<IResponseWithMeta<ITask>, string, RequestMeta>) => {
			if (!finishList(state, action)) return;
			state.loadingTasks = action.payload.aborted;
			state.errorLoadingTasks = null;
			if (!state.isHierarchy || action.payload.aborted) return;
			state.tasks = action.payload;
			state.meta = action.payload.meta ?? state.meta;
			if (state.hierarchy) setPage(state.hierarchy, ROOT, action.payload.data ?? [], state.meta?.total ?? 0, state.listRequests.countedAt);
			syncTreeTotal(state);
		},
		[getHierarchies.pending.type]: (state, action: PayloadAction<unknown, string, RequestMeta & { arg: { withTree?: boolean } }>) => {
			startList(state, action);
			state.hierarchy = action.meta.arg.withTree ? { tasks: {}, lists: {} } : null;
		},
		[getHierarchies.rejected.type]: failList,
		[getHierarchyPage.fulfilled.type]: (
			state,
			action: PayloadAction<IResponseWithMeta<ITask>, string, RequestMeta & { arg: { parentId?: string } }>,
		) => {
			const key = action.meta.arg.parentId ?? ROOT;
			const list = state.hierarchy?.lists[key];
			const sentAt = list?.requests?.[action.meta.requestId];
			// the total of children comes only with their parent, a page does not count them again
			if (!finishRequest(list, action.meta.requestId, false)) return;
			list.loading = false;
			list.isPageFailed = !action.payload?.data;
			if (list.isPageFailed) return;
			setPage(state.hierarchy, key, action.payload.data, key === ROOT ? action.payload.meta?.total : undefined, sentAt);
			syncTreeTotal(state);
		},
		[getHierarchyPage.pending.type]: (state, action: PayloadAction<unknown, string, RequestMeta & { arg: { parentId?: string } }>) => {
			const list = state.hierarchy?.lists[action.meta.arg.parentId ?? ROOT];
			if (!list) return;
			list.loading = true;
			list.isPageFailed = false;
			startRequest(list, action.meta.requestId, false);
		},
		[getHierarchyPage.rejected.type]: (state, action: PayloadAction<unknown, string, RequestMeta & { arg: { parentId?: string } }>) => {
			const list = state.hierarchy?.lists[action.meta.arg.parentId ?? ROOT];
			if (!finishRequest(list, action.meta.requestId, false)) return;
			list.loading = false;
			list.isPageFailed = true;
		},
		[getTasksItemsByStage.fulfilled.type]: (
			state,
			action: PayloadAction<
				IResponseWithMeta<ITask>,
				string,
				RequestMeta & { arg: { entityCode: string; stageId: number; filters?: ITasksParams } }
			>,
		) => {
			const { entityCode, stageId, filters } = action.meta.arg;
			const stage = state.kanban?.[entityCode]?.stages?.[stageId];
			const isLive = !!stage?.meta && isTotalLive(stage);
			// another board is opened or the list of the column is requested anew
			if (!finishRequest(stage, action.meta.requestId, !isLive)) return;
			stage.loading = hasRequests(stage);

			// cards that came by events while the page was loading are in the answer too
			const loaded = filters?.page === 1 ? [] : stage.data ?? [];
			const known = new Set(loaded.map((task) => String(task?.id)));
			stage.data = [...loaded, ...(action.payload.data ?? []).filter((task) => !known.has(String(task?.id)))];
			const isEmptyPage = !action.payload.meta && action.payload.data?.length === 0;
			const answer = isEmptyPage ? { ...initialState.meta, ...stage.meta, total: stage.data.length } : action.payload.meta;
			const meta = isLive && !isEmptyPage ? { ...answer, total: stage.meta.total } : answer;
			stage.meta = getColumnMeta(meta, filters, stage.data.length);
		},
		[getTasksItemsByStage.pending.type]: (
			state,
			action: PayloadAction<
				unknown,
				string,
				RequestMeta & { arg: { entityCode: string; stageId?: number; stagesIds?: number[]; filters: Omit<ITasksParams, 'openDatePicker'> } }
			>,
		) => {
			const { entityCode, stageId, stagesIds, filters } = action.meta.arg;
			if (!state.kanban[entityCode]) state.kanban[entityCode] = { stages: {} };
			const { stages } = state.kanban[entityCode];

			if (stagesIds) {
				// all boards share one key: the columns of the previous board are removed here, its late answers must not touch the new one
				Object.keys(stages).forEach((key) => {
					if (!stagesIds.includes(Number(key))) delete stages[key];
				});
				// a delayed request of a column that is no longer on the board
				if (!stagesIds.includes(stageId)) return;
			}

			const isFirstPage = filters.page === 1;
			const stage = {
				data: [],
				...stages[stageId],
				// page 1 means that we are fetching data for the first time and we need to clear the data
				...(isFirstPage && { data: [], meta: undefined }),
				loading: true,
				errorMessage: null,
			};
			startRequest(stage, action.meta.requestId, isFirstPage);
			stages[stageId] = stage;
		},
		[getTasksItemsByStage.rejected.type]: (
			state,
			action: PayloadAction<IErrorsAxiosResponse, string, RequestMeta & { arg: { entityCode: string; stageId: number } }>,
		) => {
			const { entityCode, stageId } = action.meta.arg;
			const stage = state?.kanban?.[entityCode]?.stages?.[stageId];
			if (!finishRequest(stage, action.meta.requestId, false)) return;
			stage.loading = hasRequests(stage);
			stage.errorMessage = action.payload;
		},
		[createTask.fulfilled.type]: (
			state,
			action: PayloadAction<{ task: ITask; abilityToAddTask: boolean; entityCode?: string; stageId?: number }>,
		) => {
			state.loadingCreatingTask = false;
			state.errorLoadingCreatingTask = null;
			if (action.payload.abilityToAddTask) {
				if (state.isTable) {
					const meta = ensureMeta(state);
					meta.total = (meta.total ?? 0) + 1;
				}
				if (state.isTable && !state.isHierarchy) {
					state.tasks.data.unshift(action.payload.task);
				}
				if (state.isKanban) {
					state.addedToKanbanTask = action.payload.task;
				}
			}
			state.addedTask = action.payload.task;
			saveInTree(state, action.payload.task);
			if (Array.isArray(state.kanban[action.payload.entityCode]?.stages?.[action.payload.stageId]?.data)) {
				state.kanban[action.payload.entityCode].stages[action.payload.stageId].data = [
					action.payload.task,
					...state.kanban[action.payload.entityCode].stages[action.payload.stageId].data,
				];
				if (state.kanban[action.payload.entityCode].stages[action.payload.stageId].meta) {
					state.kanban[action.payload.entityCode].stages[action.payload.stageId].meta.total++;
				}
				state.kanban[action.payload.entityCode].stages[action.payload.stageId].loading = false;
				state.kanban[action.payload.entityCode].stages[action.payload.stageId].errorMessage = null;
			}
		},
		[createTask.pending.type]: (state, action: PayloadAction<unknown, string, { arg: { entityCode?: string; stageId?: number } }>) => {
			const { entityCode, stageId } = action.meta.arg;
			state.loadingCreatingTask = true;
			state.errorLoadingCreatingTask = null;

			if (Array.isArray(state?.kanban?.[entityCode]?.stages?.[stageId]?.data)) {
				state.kanban[entityCode].stages[stageId].loading = true;
				state.kanban[entityCode].stages[stageId].errorMessage = null;
			}
		},
		[createTask.rejected.type]: (
			state,
			action: PayloadAction<IErrorsAxiosResponse, string, { arg: { entityCode?: string; stageId?: number } }>,
		) => {
			const { entityCode, stageId } = action.meta.arg;
			state.loadingCreatingTask = false;
			state.errorLoadingCreatingTask = action.payload;

			if (Array.isArray(state?.kanban?.[entityCode]?.stages?.[stageId]?.data)) {
				state.kanban[entityCode].stages[stageId].loading = false;
				state.kanban[entityCode].stages[stageId].errorMessage = action.payload;
			}
		},
		[replicateTask.fulfilled.type]: (
			state,
			action: PayloadAction<{ task: ITask; abilityToAddTask: boolean; entityCode?: string; stageId?: number }>,
		) => {
			state.loadingCreatingTask = false;
			state.errorLoadingCreatingTask = null;
			if (action.payload.abilityToAddTask) {
				if (state.isTable) {
					const meta = ensureMeta(state);
					meta.total = (meta.total ?? 0) + 1;
				}
				if (state.isTable) {
					state.tasks.data.unshift(action.payload.task);
				}

				if (state.isKanban) {
					state.addedToKanbanTask = action.payload.task;
				}
			}
			state.addedTask = action.payload.task;
			saveInTree(state, action.payload.task);
			if (Array.isArray(state.kanban[action.payload.entityCode]?.stages?.[action.payload.stageId]?.data)) {
				state.kanban[action.payload.entityCode].stages[action.payload.stageId].data = [
					action.payload.task,
					...state.kanban[action.payload.entityCode].stages[action.payload.stageId].data,
				];
				if (state.kanban[action.payload.entityCode].stages[action.payload.stageId].meta) {
					state.kanban[action.payload.entityCode].stages[action.payload.stageId].meta.total++;
				}
				state.kanban[action.payload.entityCode].stages[action.payload.stageId].loading = false;
				state.kanban[action.payload.entityCode].stages[action.payload.stageId].errorMessage = null;
			}
		},
		[replicateTask.pending.type]: (state, action: PayloadAction<unknown, string, { arg: { entityCode?: string; stageId?: number } }>) => {
			const { entityCode, stageId } = action.meta.arg;
			state.loadingCreatingTask = true;
			state.errorLoadingCreatingTask = null;

			if (Array.isArray(state?.kanban?.[entityCode]?.stages?.[stageId]?.data)) {
				state.kanban[entityCode].stages[stageId].loading = true;
				state.kanban[entityCode].stages[stageId].errorMessage = null;
			}
		},
		[replicateTask.rejected.type]: (
			state,
			action: PayloadAction<IErrorsAxiosResponse, string, { arg: { entityCode?: string; stageId?: number } }>,
		) => {
			const { entityCode, stageId } = action.meta.arg;
			state.loadingCreatingTask = false;
			state.errorLoadingCreatingTask = action.payload;
			if (Array.isArray(state?.kanban?.[entityCode]?.stages?.[stageId]?.data)) {
				state.kanban[entityCode].stages[stageId].loading = false;
				state.kanban[entityCode].stages[stageId].errorMessage = action.payload;
			}
		},
		[updateTask.fulfilled.type]: (state, action: PayloadAction<ITask, string, { arg: { entityCode?: string; stageId?: number } }>) => {
			const { entityCode, stageId } = action.meta.arg;

			state.loadingUpdatingTask = false;
			state.errorLoadingUpdatingTask = null;
			if (state.isTable) {
				state.tasks.data = state.tasks.data.map((task) => (task?.id === action?.payload?.id ? action.payload : task));
			}
			if (state.isKanban || state.isHierarchy) {
				state.changeTask = action?.payload;
			}
			saveInTree(state, action.payload);

			if (Array.isArray(state?.kanban?.[entityCode]?.stages?.[stageId]?.data)) {
				state.kanban[entityCode].stages[stageId].loading = false;
				state.kanban[entityCode].stages[stageId].errorMessage = null;
				state.kanban[entityCode].stages[stageId].data = state.kanban[entityCode].stages[stageId].data.map((item) => {
					if (item?.id === action?.payload?.id) return { ...item, ...action.payload };
					return item;
				});
			}
		},
		[updateTask.pending.type]: (state) => {
			state.loadingUpdatingTask = true;
			state.errorLoadingUpdatingTask = null;
		},
		[updateTask.rejected.type]: (
			state,
			action: PayloadAction<IErrorsAxiosResponse, string, { arg: { entityCode?: string; stageId?: number } }>,
		) => {
			const { entityCode, stageId } = action.meta.arg;
			state.loadingUpdatingTask = false;
			state.errorLoadingUpdatingTask = action.payload;

			if (Array.isArray(state?.kanban?.[entityCode]?.stages?.[stageId]?.data)) {
				state.kanban[entityCode].stages[stageId].loading = false;
				state.kanban[entityCode].stages[stageId].errorMessage = action.payload;
			}
		},
		[delegationTask.fulfilled.type]: (state, action: PayloadAction<ITask, string, { arg: { entityCode?: string; stageId?: number } }>) => {
			const { entityCode, stageId } = action.meta.arg;
			state.loadingUpdatingTask = false;
			state.errorLoadingUpdatingTask = null;
			if (state.isTable) {
				state.tasks.data = state.tasks.data.map((task) => (task?.id === action?.payload?.id ? action.payload : task));
			}
			if (state.isKanban) {
				state.changeTask = action?.payload;
			}
			saveInTree(state, action.payload);

			if (Array.isArray(state?.kanban?.[entityCode]?.stages?.[stageId]?.data)) {
				state.kanban[entityCode].stages[stageId].loading = false;
				state.kanban[entityCode].stages[stageId].errorMessage = null;
				state.kanban[entityCode].stages[stageId].data = state.kanban[entityCode].stages[stageId].data.map((item) => {
					if (item?.id === action?.payload?.id) return { ...item, ...action.payload };
					return item;
				});
			}
		},
		[delegationTask.pending.type]: (state) => {
			state.loadingUpdatingTask = true;
			state.errorLoadingUpdatingTask = null;
		},
		[delegationTask.rejected.type]: (
			state,
			action: PayloadAction<IErrorsAxiosResponse, string, { arg: { entityCode?: string; stageId?: number } }>,
		) => {
			const { entityCode, stageId } = action.meta.arg;
			state.loadingUpdatingTask = false;
			state.errorLoadingUpdatingTask = action.payload;

			if (Array.isArray(state?.kanban?.[entityCode]?.stages?.[stageId]?.data)) {
				state.kanban[entityCode].stages[stageId].loading = false;
				state.kanban[entityCode].stages[stageId].errorMessage = action.payload;
			}
		},
		[massTasksEditing.fulfilled.type]: (state, action: PayloadAction<IMassActions>) => {
			state.loadingMassActionsTasks = false;
			state.errorLoadingMassActionsTasks = null;

			const admin = action.payload.admin;

			state.tasks.data = state.tasks.data.map((task) => {
				const setterTaskUser = task?.setterId === String(action.payload.profile.id);

				const checkPermissionsForEdit = admin || setterTaskUser;

				if (action.payload.taskIds.includes(task?.id) && checkPermissionsForEdit) {
					const copiedTask = { ...task };

					for (const key in action.payload.payload) {
						if (action.payload.payload.hasOwnProperty(key) && action.payload.settings[key]) {
							if (Array.isArray(action.payload.payload[key])) {
								copiedTask[key] = Array.from(new Set([...copiedTask[key], ...action.payload.payload[key]]));
							} else {
								copiedTask[key] = fillTheString(copiedTask[key], action.payload.payload[key], action.payload.settings[key].position);
							}
						} else {
							if (key === 'deadline' && copiedTask['status'] === 'scheduled' && !action.payload.payload[key]) {
								copiedTask['status'] = 'notScheduled';
								copiedTask[key] = action.payload.payload[key];
							} else if (key === 'deadline' && copiedTask['status'] === 'notScheduled' && action.payload.payload[key] > 0) {
								copiedTask['status'] = 'scheduled';
								copiedTask[key] = action.payload.payload[key];
							} else {
								copiedTask[key] = action.payload.payload[key];
							}
						}
					}

					return copiedTask;
				}

				return task;
			});
		},
		[massTasksEditing.pending.type]: (state) => {
			state.loadingMassActionsTasks = true;
			state.errorLoadingMassActionsTasks = null;
		},
		[massTasksEditing.rejected.type]: (state, action: PayloadAction<IErrorsAxiosResponse>) => {
			state.loadingMassActionsTasks = false;
			state.errorLoadingMassActionsTasks = action.payload;
		},
		[deleteTask.fulfilled.type]: (state, action: PayloadAction<IDeleteTaskPayload, string, { arg: IDeleteTaskPayload }>) => {
			const id = String(action.payload?.id ?? action.meta.arg.id);
			state.loadingMassActionsTasks = false;
			state.loadingDeletingTask = false;
			state.errorLoadingMassActionsTasks = null;
			if (state.isKanban || state.isHierarchy) {
				state.deleteTaskId = +id;
			}
			const isInTable = removeFromTable(state, id);
			const isOnBoard = !!removeFromStages(state, id);
			const isInTree = !!state.hierarchy?.tasks[id];
			// a task that is not on the screen is counted by its event
			if (isInTable || isOnBoard || isInTree) state.deletedHere[id] = true;
			if (state.hierarchy) {
				removeFromTree(state.hierarchy, id, 'all');
				syncTreeTotal(state);
			}
		},
		[deleteTask.pending.type]: (state) => {
			state.loadingDeletingTask = true;
			state.errorLoadingDeletingTask = null;
		},
		[deleteTask.rejected.type]: (state, action: PayloadAction<IErrorsAxiosResponse>) => {
			state.loadingDeletingTask = false;
			state.errorLoadingDeletingTask = action.payload;
		},
		[massTasksDeletion.fulfilled.type]: (state, action: PayloadAction<IMassActions>) => {
			state.loadingDeletingTask = false;
			state.errorLoadingDeletingTask = null;

			const { admin, all, taskIds, profile } = action.payload;
			const exceptIds = action.payload.exceptIds ?? [];
			if (!state.isTable) return;

			const isDeleted = (task: ITask) => {
				if (!admin && task?.setterId !== String(profile?.id)) return false;
				return all ? !exceptIds.some((id) => String(id) === task?.id) : taskIds.includes(task?.id);
			};
			const loaded = new Set(state.tasks.data.map((task) => task?.id));
			const deleted = state.tasks.data.filter(isDeleted).map((task) => task.id);
			// the ones selected on other pages: whether this person may delete them is known only to the server
			const others = all ? [] : taskIds.filter((id) => !loaded.has(id));
			state.tasks.data = state.tasks.data.filter((task) => !deleted.includes(task?.id));
			[...deleted, ...others].forEach((id) => {
				state.deletedHere[id] = true;
			});
			const meta = ensureMeta(state);
			if (all && admin) meta.total = exceptIds.length;
			else meta.total = Math.max(0, (meta.total ?? 0) - deleted.length - others.length);
		},
		[massTasksDeletion.pending.type]: (state) => {
			state.loadingDeletingTask = true;
			state.errorLoadingDeletingTask = null;
		},
		[massTasksDeletion.rejected.type]: (state, action: PayloadAction<IErrorsAxiosResponse>) => {
			state.loadingDeletingTask = false;
			state.errorLoadingDeletingTask = action.payload;
		},
		[updateTaskStatus.fulfilled.type]: (state, action: PayloadAction<ITask, string, { arg: { entityCode: string; stageId: string } }>) => {
			const { entityCode, stageId } = action.meta.arg;

			state.loadingStatusesTask = false;
			state.errorLoadingStatusesTask = null;
			if (state.isTable) {
				state.tasks.data = state.tasks.data.map((task) => {
					if (task.id === action.payload.id) {
						task.status = action.payload.status;
						return task;
					}

					return task;
				});
			}
			if (state.isKanban || state.isHierarchy) {
				state.changeTask = action?.payload;
			}
			saveInTree(state, action.payload);
			if (Array.isArray(state?.kanban?.[entityCode]?.stages?.[stageId]?.data)) {
				state.kanban[entityCode].stages[stageId].loading = false;
				state.kanban[entityCode].stages[stageId].errorMessage = null;
				state.kanban[entityCode].stages[stageId].data = state.kanban[entityCode].stages[stageId].data.map((item) => {
					if (item?.id === action?.payload?.id) return { ...item, ...action.payload };
					return item;
				});
			}
		},
		[updateTaskStatus.pending.type]: (state, action: PayloadAction<unknown, string, { arg: { entityCode: string; stageId: number } }>) => {
			const { entityCode, stageId } = action.meta.arg;
			state.loadingStatusesTask = true;
			state.errorLoadingStatusesTask = null;
			if (Array.isArray(state?.kanban?.[entityCode]?.stages?.[stageId]?.data)) {
				state.kanban[entityCode].stages[stageId].errorMessage = null;
			}
		},
		[updateTaskStatus.rejected.type]: (
			state,
			action: PayloadAction<IErrorsAxiosResponse, string, { arg: { entityCode: string; stageId: number } }>,
		) => {
			const { entityCode, stageId } = action.meta.arg;
			state.loadingStatusesTask = false;
			state.errorLoadingStatusesTask = action.payload;

			if (Array.isArray(state?.kanban?.[entityCode]?.stages?.[stageId]?.data)) {
				state.kanban[entityCode].stages[stageId].loading = false;
				state.kanban[entityCode].stages[stageId].errorMessage = action.payload;
			}
		},
		[massCompletion.fulfilled.type]: (state, action: PayloadAction<IMassActions>) => {
			state.loadingMassActionsTasks = false;
			state.errorLoadingMassActionsTasks = null;
			state.tasks.data = state.tasks.data.map((task) => {
				const responsibleUser = task?.responsibleId === String(action.payload.profile?.id);
				const setterTaskUser = task?.setterId === String(action.payload.profile.id);
				const accompliceUser = task?.accomplicesIds?.includes(String(action.payload.profile?.id));

				const checkPermissionsForFinishTask = responsibleUser || setterTaskUser || accompliceUser;

				if (action.payload.taskIds.includes(task?.id) && checkPermissionsForFinishTask) {
					task.status = task?.acceptResult && !setterTaskUser ? 'inControl' : 'ready';

					return task;
				}

				return task;
			});
		},
		[massCompletion.pending.type]: (state) => {
			state.loadingMassActionsTasks = true;
			state.errorLoadingMassActionsTasks = null;
		},
		[massCompletion.rejected.type]: (state, action: PayloadAction<IErrorsAxiosResponse>) => {
			state.loadingMassActionsTasks = false;
			state.errorLoadingMassActionsTasks = action.payload;
		},
		[getTasksFields.fulfilled.type]: (state, action: PayloadAction<IField[]>) => {
			state.loadingTasksFields = false;
			state.errorLoadingTasksFields = null;
			state.fields = cloneDeep(action?.payload || []).map((field) => {
				return {
					...field,
					values: Array.isArray(field.values) ? field.values?.sort((a, b) => a.sort - b.sort) : field.values,
				};
			});
		},
		[getTasksFields.pending.type]: (state) => {
			state.loadingTasksFields = true;
			state.errorLoadingTasksFields = null;
		},
		[getTasksFields.rejected.type]: (state, action: PayloadAction<IErrorsAxiosResponse>) => {
			state.loadingTasksFields = false;
			state.errorLoadingTasksFields = action.payload;
		},
		[createTasksField.fulfilled.type]: (state, action: PayloadAction<IField, string, { arg: IField }>) => {
			state.loadingCreatingTasksField = false;
			state.errorLoadingCreatingTasksField = null;

			const newField = action.meta.arg;
			state.fields.push(newField);
		},
		[createTasksField.pending.type]: (state) => {
			state.loadingCreatingTasksField = true;
			state.errorLoadingCreatingTasksField = null;
		},
		[createTasksField.rejected.type]: (state, action: PayloadAction<IErrorsAxiosResponse>) => {
			state.loadingCreatingTasksField = false;
			state.errorLoadingCreatingTasksField = action.payload;
		},
		[updateTasksField.fulfilled.type]: (state, action: PayloadAction<IField, string, { arg: IField }>) => {
			state.loadingUpdatingTasksField = false;
			state.errorLoadingUpdatingTasksField = null;

			const updateField = action.meta.arg;
			state.fields = state.fields.map((field) => {
				if (field.code === updateField.code) {
					return { ...updateField, values: updateField?.values || field?.values };
				}
				return field;
			});
		},
		[updateTasksField.pending.type]: (state) => {
			state.loadingUpdatingTasksField = true;
			state.errorLoadingUpdatingTasksField = null;
		},
		[updateTasksField.rejected.type]: (state, action: PayloadAction<IErrorsAxiosResponse>) => {
			state.loadingUpdatingTasksField = false;
			state.errorLoadingUpdatingTasksField = action.payload;
		},
		[updateTasksListValues.fulfilled.type]: (state, action: PayloadAction<IField, string, { arg: IField }>) => {
			state.loadingUpdatingTasksField = false;
			state.errorLoadingUpdatingTasksField = null;

			const updateField = action.meta.arg;
			state.fields = state.fields.map((field) => {
				if (field.code === updateField.code) {
					return { ...field, values: updateField?.values || field?.values };
				}
				return field;
			});
		},
		[updateTasksListValues.pending.type]: (state) => {
			state.loadingUpdatingTasksField = true;
			state.errorLoadingUpdatingTasksField = null;
		},
		[updateTasksListValues.rejected.type]: (state, action: PayloadAction<IErrorsAxiosResponse>) => {
			state.loadingUpdatingTasksField = false;
			state.errorLoadingUpdatingTasksField = action.payload;
		},
		[deleteTasksListValues.fulfilled.type]: (state, action: PayloadAction<string, string, { arg: { fieldCode: string; value: string } }>) => {
			state.loadingDeletingTasksField = false;
			state.errorLoadingDeletingTasksField = null;

			state.fields = state.fields.map((field) => {
				if (field.code === action.meta.arg.fieldCode) {
					field.values = field.values.filter((value) => value.value !== action.meta.arg.value);
				}
				return field;
			});
		},
		[deleteTasksListValues.pending.type]: (state) => {
			state.loadingDeletingTasksField = true;
			state.errorLoadingDeletingTasksField = null;
		},
		[deleteTasksListValues.rejected.type]: (state, action: PayloadAction<IErrorsAxiosResponse>) => {
			state.loadingDeletingTasksField = false;
			state.errorLoadingDeletingTasksField = action.payload;
		},
		[deleteTasksField.fulfilled.type]: (state, action: PayloadAction<string, string, { arg: string }>) => {
			state.loadingDeletingTasksField = false;
			state.errorLoadingDeletingTasksField = null;

			state.fields = state.fields.filter((field) => field.code !== action.meta.arg);
		},
		[deleteTasksField.pending.type]: (state) => {
			state.loadingDeletingTasksField = true;
			state.errorLoadingDeletingTasksField = null;
		},
		[deleteTasksField.rejected.type]: (state, action: PayloadAction<IErrorsAxiosResponse>) => {
			state.loadingDeletingTasksField = false;
			state.errorLoadingDeletingTasksField = action.payload;
		},
		[moveTaskFromStageToStage.pending.type]: (state, action: PayloadAction<unknown, string, { arg: IMoveCardsData }>) => {
			const { taskId, prevTaskId, stageId, entityCode } = action.meta.arg;

			const stages = state?.kanban?.[entityCode]?.stages;
			const destinationStage = stages?.[stageId];

			if (!stages) return;
			if (!destinationStage) return;

			let movedItem = null;
			let sourceStage = null;

			Object.values(stages || {}).forEach((stage) => {
				const found = stage?.data?.find((item) => String(item?.id) === String(taskId));
				if (found) {
					movedItem = found;
					sourceStage = stage;
				}
				stage.data = stage?.data?.filter((item) => String(item?.id) !== String(taskId));
			});

			if (!movedItem) return;

			movedItem = { ...movedItem, kanbanStageId: String(stageId) };

			const overIndex = destinationStage?.data?.findIndex((item) => +item?.id === +prevTaskId);

			if (overIndex >= 0) destinationStage.data.splice(overIndex + 1, 0, movedItem);
			else destinationStage?.data?.unshift(movedItem);

			if (sourceStage && sourceStage !== destinationStage) {
				if (sourceStage.meta) sourceStage.meta.total = Math.max(0, (sourceStage.meta.total ?? 0) - 1);
				if (destinationStage.meta) destinationStage.meta.total = (destinationStage.meta.total ?? 0) + 1;
			}
		},
	},
});

export const {
	applyLiveTaskChanges,
	clearHierarchy,
	setTasks,
	clearAddedTaskReducer,
	clearAddedToKanbanTaskReducer,
	clearChangeTask,
	clearDeleteTaskId,
	deleteTaskReducer,
	changeFilter,
	changeRegularFilter,
	clearFilter,
	clearRegularFilter,
	changeItemsFilterTasks,
	changeItemsFilterRegularTasks,
	addTaskToEndTable,
	addTasksToEndTable,
	removeTaskFromEndTable,
	clearTasks,
	setIsCopyingTask,
	setIsTaskFromTemplate,
	removeTaskFromNPositionTable,
	setIsKanban,
	setIsTable,
	setIsHierarchy,
	setIsRegularSection,
	setTotalTasks,
	setAnEditMode,
	setTasksServiceType,
	setAiTaskData,
	updateItemLocal,
	addPendingTaskItem,
	removePendingTaskItem,
	flushPendingTaskItems,
	deleteItemLocal,
	moveTaskFromStageToStageLocal,
	removeKanbanItemLocal,
	updateKanbanItemLocal,
	updateTaskItemLocal,
	addKanbanItemLocal,
} = tasksReducer.actions;
export default tasksReducer.reducer;
