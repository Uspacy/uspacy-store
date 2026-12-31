import { IMeta } from '@uspacy/sdk/lib/models/response';
import { ITask, taskType } from '@uspacy/sdk/lib/models/tasks';

import { IRequestedList, isInResponse } from '../../helpers/listRequests';
import { countInTree, IHierarchy, patchInTree, placeInTree, removeFromTree, ROOT, TASKS_LAG } from './hierarchy';
import { IState, ITaskStage } from './types';

/** What a live event changes in the lists of tasks. `at` = when the task was changed, by the clock of this computer */
export type ILiveTaskChange = { at?: number } & (
	| { type: 'patch'; id: string; data: Partial<ITask> }
	| { type: 'remove' | 'removeFromTable' | 'removeFromStage'; id: string }
	/** goes under the "new tasks" button of the table */
	| { type: 'pending'; taskType: taskType; item: ITask }
	| { type: 'tableTotal'; delta: number }
	| { type: 'insert'; stageId: string; item: ITask }
	/** `removeOnly` = the new column is not on this board */
	| { type: 'move'; id: string; stageId: string; removeOnly?: boolean; data: Partial<ITask> }
	| { type: 'stageTotal'; stageId: string; delta: number }
	/** the place in the tree: under a loaded parent, at the top or nowhere */
	| { type: 'place'; parentId: string | null; item: ITask }
	/** a task that is not loaded has come to a list of the tree or left it */
	| { type: 'treeTotal'; parentId: string; delta: number }
	/** `shownChildren` go to the top of the tree */
	| { type: 'removeFromTree'; id: string; shownChildren?: string[] | 'all' }
);

const ENTITY_CODE = 'tasks';

type Counted = { meta?: IMeta } & IRequestedList;

const setTotal = (state: IState, getTotal: (total: number) => number) => {
	if (state.meta) state.meta.total = Math.max(getTotal(state.meta.total ?? 0), 0);
	// the response of the table keeps its own copy, it is restored when the view is switched
	if (state.isTable && state.tasks?.meta) state.tasks.meta.total = Math.max(getTotal(state.tasks.meta.total ?? 0), 0);
};

/** Nothing is added when the total was asked for after the change: it already has it */
const countInTable = (state: IState, delta: number, at?: number) => {
	if (!isInResponse(at, state.listRequests?.countedAt, TASKS_LAG)) setTotal(state, (total) => total + delta);
};

const countInStage = (stage: Counted | undefined, delta: number, at?: number) => {
	if (!stage?.meta || isInResponse(at, stage.countedAt, TASKS_LAG)) return;
	stage.meta.total = Math.max((stage.meta.total ?? 0) + delta, 0);
	stage.changedAt = Date.now();
};

const isTask = (id: string) => (task?: ITask) => String(task?.id) === id;

const getStages = (state: IState): Record<string, ITaskStage> => state.kanban?.[ENTITY_CODE]?.stages ?? {};

const patchList = (list: ITask[] | undefined, id: string, data: Partial<ITask>) => {
	const index = Array.isArray(list) ? list.findIndex(isTask(id)) : -1;
	if (index !== -1) Object.assign(list[index], data);
	return index !== -1;
};

const patchEverywhere = (state: IState, id: string, data: Partial<ITask>) => {
	patchList(state.tasks?.data, id, data);
	Object.values(state.pendingNewItems ?? {}).forEach((items) => patchList(items, id, data));
	Object.values(getStages(state)).some((stage) => patchList(stage?.data, id, data));
	if (state.hierarchy) patchInTree(state.hierarchy, id, data);
};

/** A task that is counted once, wherever it is: in the rows or under the button */
export const removeFromTable = (state: IState, id: string): boolean => {
	const isListed = !!state.tasks?.data?.some(isTask(id));
	const type = Object.keys(state.pendingNewItems ?? {}).find((key) => state.pendingNewItems[key]?.some(isTask(id)));
	if (isListed) state.tasks.data = state.tasks.data.filter((task) => String(task?.id) !== id);
	if (type) state.pendingNewItems[type] = state.pendingNewItems[type].filter((task) => String(task?.id) !== id);
	if (state.hierarchy || (!isListed && type !== state.tasksServiceType)) return false;
	setTotal(state, (total) => total - 1);
	return true;
};

/** Takes the card out of its column and returns it */
export const removeFromStages = (state: IState, id: string): ITask | undefined => {
	const stage = Object.values(getStages(state)).find((it) => it?.data?.some(isTask(id)));
	if (!stage) return undefined;
	const index = stage.data.findIndex(isTask(id));
	const [card] = stage.data.splice(index, 1);
	countInStage(stage, -1);
	return card;
};

/** Puts new cards on top of the column, a known one is patched */
const insertIntoStage = (state: IState, stageId: string, card: ITask, at?: number) => {
	const stage = getStages(state)[stageId];
	if (!Array.isArray(stage?.data)) return;
	if (patchList(stage.data, String(card.id), card)) return;
	stage.data.unshift(card);
	countInStage(stage, 1, at);
};

const addPending = (state: IState, type: taskType, item: ITask, at?: number) => {
	const id = String(item.id);
	const items = (state.pendingNewItems[type] ??= []);
	if (patchList(items, id, item) || (type === state.tasksServiceType && patchList(state.tasks?.data, id, item))) return;
	items.unshift(item);
	if (type === state.tasksServiceType) countInTable(state, 1, at);
};

export const applyTreeChange = (tree: IHierarchy, change: ILiveTaskChange): void => {
	if (change.type === 'place') placeInTree(tree, change.item, change.parentId, change.at);
	if (change.type === 'removeFromTree') removeFromTree(tree, change.id, change.shownChildren);
	if (change.type === 'treeTotal') countInTree(tree, change.parentId, change.delta, change.at);
};

const applyChange = (state: IState, change: ILiveTaskChange): void => {
	switch (change.type) {
		case 'patch':
			patchEverywhere(state, change.id, change.data);
			break;
		case 'remove':
			removeFromTable(state, change.id);
			removeFromStages(state, change.id);
			break;
		case 'removeFromTable':
			removeFromTable(state, change.id);
			break;
		case 'removeFromStage':
			removeFromStages(state, change.id);
			break;
		case 'pending':
			addPending(state, change.taskType, change.item, change.at);
			break;
		case 'tableTotal':
			countInTable(state, change.delta, change.at);
			break;
		case 'insert':
			insertIntoStage(state, change.stageId, change.item, change.at);
			break;
		case 'move': {
			const card = removeFromStages(state, change.id);
			if (card && !change.removeOnly) insertIntoStage(state, change.stageId, { ...card, ...change.data }, change.at);
			break;
		}
		case 'stageTotal':
			countInStage(getStages(state)[change.stageId], change.delta, change.at);
			break;
		default:
			if (state.hierarchy) applyTreeChange(state.hierarchy, change);
			break;
	}
};

export const syncTreeTotal = (state: IState): void => {
	if (state.meta && state.hierarchy?.lists[ROOT]) state.meta.total = state.hierarchy.lists[ROOT].total;
};

/** All the changes of one batch of events in one dispatch */
export const applyTaskChanges = (state: IState, changes: ILiveTaskChange[]): void => {
	changes.forEach((change) => applyChange(state, change));
	syncTreeTotal(state);
};
