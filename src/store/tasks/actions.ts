/* eslint-disable camelcase */
import { createAsyncThunk } from '@reduxjs/toolkit';
import { uspacySdk } from '@uspacy/sdk';
import { IField } from '@uspacy/sdk/lib/models/field';
import { ITask, ITasksParams, taskType } from '@uspacy/sdk/lib/models/tasks';
import { updateTaskStatusActionType } from '@uspacy/sdk/lib/services/TasksService/dto/create-update-task.dto';
import { IMassActions } from '@uspacy/sdk/lib/services/TasksService/dto/mass-actions.dto';

import { getPageToLoad } from '../../helpers/listRequests';
import { transformKeysToCaseByType } from '../../helpers/objectsUtilities';
import { updateOnboardingTourTask } from '../onboardingTour';
import { emulateLoading, findMockTask, getOnboardingTourMocks, toMockResponse } from '../onboardingTour/helpers';
import { ICreateTaskPayload, IDeleteTaskPayload, IMoveCardsData, IState } from './types';

const MOCK_STATUS_BY_ACTION: Partial<Record<updateTaskStatusActionType, string>> = {
	start: 'inWork',
	stop: 'stopped',
	ready: 'ready',
	restart: 'scheduled',
};

const getMockTasksByStage = (tasks: ITask[], stageId?: number, stagesIds?: number[]) => {
	const hasKnownStage = tasks.some((task) => stagesIds?.some((id) => String(id) === String(task.kanbanStageId)));
	if (hasKnownStage) return tasks.filter((task) => String(task.kanbanStageId) === String(stageId));
	return String(stagesIds?.[0]) === String(stageId) ? tasks : [];
};

export const getTasks = createAsyncThunk(
	'tasks/getTasks',
	async ({ params, withoutResponsible, signal }: { params: ITasksParams; withoutResponsible?: boolean; signal?: AbortSignal }, thunkAPI) => {
		try {
			const mockTasks = (await getOnboardingTourMocks(thunkAPI.getState))?.tasks;
			if (mockTasks) return emulateLoading(toMockResponse(mockTasks, params?.page));

			const res = await uspacySdk.tasksService.getTasks(params, withoutResponsible, signal);
			return res.data;
		} catch (e) {
			if (signal?.aborted) {
				return {
					aborted: true,
				};
			} else {
				return thunkAPI.rejectWithValue(e);
			}
		}
	},
);

export const getRecurringTemplates = createAsyncThunk(
	'tasks/getRecurringTemplates',
	async ({ params, withoutResponsible, signal }: { params: ITasksParams; withoutResponsible?: boolean; signal?: AbortSignal }, thunkAPI) => {
		try {
			const res = await uspacySdk.tasksService.getRecurringTemplates(params, withoutResponsible, signal);
			return res.data;
		} catch (e) {
			if (signal?.aborted) {
				return {
					aborted: true,
				};
			} else {
				return thunkAPI.rejectWithValue(e);
			}
		}
	},
);

export const getOneTimeTemplates = createAsyncThunk(
	'tasks/getOneTimeTemplates',
	async ({ params, withoutResponsible, signal }: { params: ITasksParams; withoutResponsible?: boolean; signal?: AbortSignal }, thunkAPI) => {
		try {
			const res = await uspacySdk.tasksService.getOneTimeTemplates(params, withoutResponsible, signal);
			return res.data;
		} catch (e) {
			if (signal?.aborted) {
				return {
					aborted: true,
				};
			} else {
				return thunkAPI.rejectWithValue(e);
			}
		}
	},
);

/** `withTree` = the tree is kept in the store and gets live updates there */
export const getHierarchies = createAsyncThunk(
	'tasks/getHierarchies',
	async (
		{ params, withoutResponsible, signal }: { params: ITasksParams; withoutResponsible?: boolean; signal?: AbortSignal; withTree?: boolean },
		thunkAPI,
	) => {
		try {
			const mockTasks = (await getOnboardingTourMocks(thunkAPI.getState))?.tasks;
			if (mockTasks) return emulateLoading(toMockResponse(mockTasks, params?.page));

			const res = await uspacySdk.tasksService.getHierarchies(params, withoutResponsible, signal);
			return res.data;
		} catch (e) {
			if (signal?.aborted) {
				return {
					aborted: true,
				};
			} else {
				return thunkAPI.rejectWithValue(e);
			}
		}
	},
);

/** The next part of the tree: of its top or, with `parentId`, of the children of one task */
export const getHierarchyPage = createAsyncThunk(
	'tasks/getHierarchyPage',
	async ({ params, parentId }: { params: ITasksParams; parentId?: string }, { rejectWithValue }) => {
		try {
			const res = await uspacySdk.tasksService.getHierarchies({ ...params, ...(parentId && { parentId }) }, false, null);
			return res.data;
		} catch (e) {
			return rejectWithValue(e);
		}
	},
);

export const getTasksItemsByStage = createAsyncThunk(
	'tasks/getTasksItemsByStage',
	async (
		{
			filters,
			entityCode,
			signal,
			stageId,
			stagesIds,
		}: {
			filters: Omit<ITasksParams, 'openDatePicker'>;
			entityCode?: string;
			stageId?: number;
			signal?: AbortSignal;
			stagesIds?: number[];
		},
		{ rejectWithValue, getState },
	) => {
		try {
			const mockTasks = (await getOnboardingTourMocks(getState))?.tasks;
			if (mockTasks) return emulateLoading(toMockResponse(getMockTasksByStage(mockTasks, stageId, stagesIds), filters?.page));

			const { tasks } = getState() as { tasks?: IState };
			const loaded = tasks?.kanban?.[entityCode]?.stages?.[stageId]?.data?.length;
			const res = await uspacySdk.tasksService.getTasks(getPageToLoad(filters, loaded));
			return res.data;
		} catch (e) {
			if (signal?.aborted) {
				return {
					aborted: true,
				};
			} else {
				return rejectWithValue(e);
			}
		}
	},
);

export const fetchTask = createAsyncThunk('tasks/fetchTask', async (id: string, { rejectWithValue, getState }) => {
	try {
		const mockTask = findMockTask(await getOnboardingTourMocks(getState), id);
		if (mockTask) return emulateLoading(mockTask);

		const res = await uspacySdk.tasksService.getTask(id);
		return res?.data;
	} catch (e) {
		return rejectWithValue(e);
	}
});

export const createTask = createAsyncThunk(
	'tasks/createTask',
	async ({ data, abilityToAddTask, entityCode, stageId, type }: ICreateTaskPayload, { rejectWithValue }) => {
		try {
			const res = await uspacySdk.tasksService.createTask(data, type);
			return { task: res.data, abilityToAddTask, entityCode, stageId };
		} catch (e) {
			return rejectWithValue(e);
		}
	},
);

export const replicateTask = createAsyncThunk(
	'tasks/replicateTask',
	async ({ data, abilityToAddTask, id, entityCode, stageId }: ICreateTaskPayload, { rejectWithValue }) => {
		try {
			const res = await uspacySdk.tasksService.replicateTask(data, id);
			return { task: res.data, abilityToAddTask, entityCode, stageId };
		} catch (e) {
			return rejectWithValue(e);
		}
	},
);

export const updateTask = createAsyncThunk(
	'tasks/updateTask',
	async (
		{ type, id, data }: { type: taskType; id: string; data: Partial<ITask>; entityCode?: string; stageId?: number },
		{ rejectWithValue, getState, dispatch },
	) => {
		try {
			const mockTask = findMockTask(await getOnboardingTourMocks(getState), id);
			if (mockTask) {
				const updated = { ...mockTask, ...data, id: mockTask.id };
				dispatch(updateOnboardingTourTask(updated));
				return emulateLoading(updated);
			}

			const res = await uspacySdk.tasksService.updateTask(id, data, type);
			return res.data;
		} catch (e) {
			return rejectWithValue(e);
		}
	},
);

export const updateTaskStatus = createAsyncThunk(
	'tasks/updateTaskStatus',
	async (
		{ id, action }: { id: string; action: updateTaskStatusActionType; entityCode?: string; stageId?: number },
		{ rejectWithValue, getState, dispatch },
	) => {
		try {
			const mockTask = findMockTask(await getOnboardingTourMocks(getState), id);
			if (mockTask) {
				const updated = { ...mockTask, status: MOCK_STATUS_BY_ACTION[action] || mockTask.status };
				dispatch(updateOnboardingTourTask(updated));
				return emulateLoading(updated);
			}

			const res = await uspacySdk.tasksService.updateTaskStatus(id, action);
			return res.data;
		} catch (e) {
			return rejectWithValue(e);
		}
	},
);

export const delegationTask = createAsyncThunk(
	'tasks/delegationTask',
	async ({ id, user_id }: { id: string; user_id: number; entityCode?: string; stageId?: number }, { rejectWithValue }) => {
		try {
			const res = await uspacySdk.tasksService.delegationTask(id, user_id);
			return res.data;
		} catch (e) {
			return rejectWithValue(e);
		}
	},
);

export const massTasksEditing = createAsyncThunk(
	'tasks/massTasksEditing',
	async ({ taskIds, exceptIds, all, params, withoutResponsible, payload, settings, profile, admin }: IMassActions, { rejectWithValue }) => {
		try {
			await uspacySdk.tasksService.massEditingTasks(taskIds, exceptIds, all, params, withoutResponsible, payload, settings);

			return { taskIds, exceptIds, all, payload, settings, profile, admin };
		} catch (e) {
			return rejectWithValue(e);
		}
	},
);

export const deleteTask = createAsyncThunk('tasks/deleteTask', async ({ id }: IDeleteTaskPayload, { rejectWithValue }) => {
	try {
		return await uspacySdk.tasksService.deleteTask(id);
	} catch (e) {
		return rejectWithValue(e);
	}
});

export const massTasksDeletion = createAsyncThunk(
	'tasks/massTasksDeletion',
	async ({ taskIds, exceptIds, all, params, withoutResponsible, profile, admin }: IMassActions, { rejectWithValue }) => {
		try {
			await uspacySdk.tasksService.massDeletionTasks(taskIds, exceptIds, all, params, withoutResponsible);

			return { taskIds, exceptIds, all, profile, admin };
		} catch (e) {
			return rejectWithValue(e);
		}
	},
);

export const massCompletion = createAsyncThunk(
	'tasks/massCompletion',
	async ({ taskIds, exceptIds, all, params, withoutResponsible, profile }: IMassActions, { rejectWithValue }) => {
		try {
			await uspacySdk.tasksService.massCompletionTasks(taskIds, exceptIds, all, params, withoutResponsible);

			return { taskIds, exceptIds, all, profile };
		} catch (e) {
			return rejectWithValue(e);
		}
	},
);

export const getTasksFields = createAsyncThunk('tasks/getTasksFields', async (_, { rejectWithValue }) => {
	try {
		const res = await uspacySdk.tasksService.getTasksFields();
		const preparedFields = res.data.data.map((field) => transformKeysToCaseByType(field, 'snake')) as IField[];

		return preparedFields;
	} catch (e) {
		return rejectWithValue(e);
	}
});

export const updateTasksField = createAsyncThunk('tasks/updateTasksField', async (data: IField, { rejectWithValue }) => {
	try {
		const fieldsToCamelCase = transformKeysToCaseByType(data, 'camel') as IField;
		const res = await uspacySdk.tasksService.updateTasksField(data.code, fieldsToCamelCase);

		const fieldsToSnakeCase = transformKeysToCaseByType(res.data, 'snake') as IField;
		return fieldsToSnakeCase;
	} catch (e) {
		return rejectWithValue(e);
	}
});

export const updateTasksListValues = createAsyncThunk('tasks/updateTasksListValues', async (data: IField, { rejectWithValue }) => {
	try {
		const fieldsToCamelCase = transformKeysToCaseByType(data, 'camel') as IField;
		const res = await uspacySdk.tasksService.updateTasksListValues(fieldsToCamelCase);

		const fieldsToSnakeCase = transformKeysToCaseByType(res.data, 'snake') as IField;
		return fieldsToSnakeCase;
	} catch (e) {
		return rejectWithValue(e);
	}
});

export const createTasksField = createAsyncThunk('tasks/createTasksField', async (data: IField, { rejectWithValue }) => {
	try {
		const fieldsToCamelCase = transformKeysToCaseByType(data, 'camel') as IField;
		const res = await uspacySdk.tasksService.createTasksField(fieldsToCamelCase);

		const fieldsToSnakeCase = transformKeysToCaseByType(res.data, 'snake') as IField;
		return fieldsToSnakeCase;
	} catch (e) {
		return rejectWithValue(e);
	}
});

export const deleteTasksListValues = createAsyncThunk(
	'tasks/deleteTasksListValues',
	async ({ fieldCode, value }: { fieldCode: string; value: string }, thunkAPI) => {
		try {
			await uspacySdk.tasksService.deleteTasksListValues(fieldCode, value);
			return { value, fieldCode };
		} catch (e) {
			return thunkAPI.rejectWithValue(e);
		}
	},
);

export const deleteTasksField = createAsyncThunk('tasks/deleteTasksField', async (fieldCode: string, { rejectWithValue }) => {
	try {
		const res = await uspacySdk.tasksService.deleteTasksField(fieldCode);
		return res.data;
	} catch (e) {
		return rejectWithValue(e);
	}
});

export const moveTaskFromStageToStage = createAsyncThunk(
	'tasks/moveTaskFromStageToStage',
	async ({ taskId, prevTaskId, stageId }: IMoveCardsData, { rejectWithValue, getState, dispatch }) => {
		try {
			const mockTask = findMockTask(await getOnboardingTourMocks(getState), taskId);
			if (mockTask) {
				dispatch(updateOnboardingTourTask({ id: mockTask.id, kanbanStageId: String(stageId) }));
				return emulateLoading({ data: { ...mockTask, kanbanStageId: String(stageId) } });
			}

			return await uspacySdk.tasksStagesService.moveTaskFromStageToStage(taskId, prevTaskId, stageId);
		} catch (e) {
			return rejectWithValue(e);
		}
	},
);
