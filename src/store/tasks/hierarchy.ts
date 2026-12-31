import { ITask } from '@uspacy/sdk/lib/models/tasks';

import { IRequestedList, isInResponse, isTotalLive } from '../../helpers/listRequests';

/** Children of one task, or the top of the tree under ROOT */
export interface IHierarchyList extends IRequestedList {
	ids: string[];
	total: number;
	loading?: boolean;
	/** the last page has not come, it has to be asked for again */
	isPageFailed?: boolean;
}

/** Tasks are kept apart from their order, so a change of one task touches one row of the tree */
export interface IHierarchy {
	tasks: Record<string, ITask>;
	lists: Record<string, IHierarchyList>;
}

export const ROOT = 'root';
/** The lists of tasks get a change up to a second later */
export const TASKS_LAG = 1000;

type ChildTasks = { data?: ITask[]; total?: number } | null;

export const getParentKey = (parentId: unknown): string => (parentId && +parentId ? String(parentId) : ROOT);

const getList = (tree: IHierarchy, key: string): IHierarchyList => (tree.lists[key] ??= { ids: [], total: 0 });

/** Keeps a task of a response with everything loaded under it */
const saveTask = (tree: IHierarchy, { childTasks, ...task }: ITask & { childTasks?: ChildTasks }, countedAt?: number): string => {
	const id = String(task.id);
	tree.tasks[id] = { ...tree.tasks[id], ...task } as ITask;
	const children = childTasks?.data ?? [];
	// the children that have been loaded by pages stay
	if (childTasks && !(tree.lists[id]?.ids.length > children.length)) {
		const ids = children.map((child) => saveTask(tree, child, countedAt));
		tree.lists[id] = { ids, total: childTasks.total ?? children.length, countedAt };
	}
	return id;
};

/** `countedAt` = when the page was asked for */
export const setPage = (tree: IHierarchy, key: string, tasks: ITask[], total: number | undefined, countedAt?: number): void => {
	const list = getList(tree, key);
	const known = new Set(list.ids);
	const ids = tasks.map((task) => saveTask(tree, task, countedAt)).filter((id) => !known.has(id));
	list.ids.push(...ids);
	if (total !== undefined && !isTotalLive(list)) Object.assign(list, { total, countedAt });
	// nothing new means there is nothing more to load
	if (!ids.length) list.total = list.ids.length;
};

/** A copy for the count of a batch: every next event sees what the previous ones have changed, the state stays as it is */
export const copyTree = (tree: IHierarchy): IHierarchy => ({
	tasks: { ...tree.tasks },
	lists: Object.fromEntries(Object.entries(tree.lists).map(([key, list]) => [key, { ...list, ids: [...list.ids] }])),
});

const findKey = (tree: IHierarchy, id: string): string | undefined => Object.keys(tree.lists).find((key) => tree.lists[key].ids.includes(id));

const forget = (tree: IHierarchy, id: string): void => {
	tree.lists[id]?.ids.forEach((child) => forget(tree, child));
	delete tree.tasks[id];
	delete tree.lists[id];
};

/** The newest tasks are on top. A task that is older than the loaded ones comes with its page, only the total knows about it */
const addToList = (tree: IHierarchy, key: string, id: string, at?: number): void => {
	const list = getList(tree, key);
	if (list.ids.includes(id)) return;
	const isWhole = list.ids.length >= list.total;
	const index = list.ids.findIndex((other) => +other < +id);
	if (index !== -1) list.ids.splice(index, 0, id);
	else if (isWhole) list.ids.push(id);
	else forget(tree, id);
	if (isInResponse(at, list.countedAt, TASKS_LAG)) return;
	list.total++;
	list.changedAt = Date.now();
};

const takeFromList = (tree: IHierarchy, id: string): string | undefined => {
	const key = findKey(tree, id);
	if (!key) return undefined;
	const list = tree.lists[key];
	list.ids = list.ids.filter((other) => other !== id);
	list.total = Math.max(list.total - 1, 0);
	list.changedAt = Date.now();
	return key;
};

/** Whether a task that is not in the tree cannot be on a page that is not loaded: the lists go from the newest task to the oldest */
const isNotShown = (tree: IHierarchy, id: string): boolean =>
	Object.values(tree.lists).every(({ ids, total }) => ids.length >= total || +ids[ids.length - 1] < +id);

/** Where a task has to be shown. A child is at the top when its parent is hidden by the filter or by the rights. null = it is not known */
export const getTreeKey = (tree: IHierarchy, task: Pick<ITask, 'id' | 'parentId'>): string | null => {
	const key = getParentKey(task.parentId);
	if (key === ROOT || tree.tasks[key]) return key;
	const id = String(task.id);
	const isMoved = getParentKey(tree.tasks[id]?.parentId) !== key;
	if (!isMoved && tree.lists[ROOT]?.ids.includes(id)) return ROOT;
	return tree.lists[ROOT] && isNotShown(tree, key) ? ROOT : null;
};

export const patchInTree = (tree: IHierarchy, id: string, data: Partial<ITask>): void => {
	if (tree.tasks[id]) tree.tasks[id] = { ...tree.tasks[id], ...data };
};

/** Adds a task or moves it under another parent, null = it is not in the tree any more */
export const placeInTree = (tree: IHierarchy, task: ITask, key: string | null, at?: number): void => {
	const id = String(task.id);
	const isKnown = !!tree.tasks[id];
	if (isKnown) patchInTree(tree, id, task);
	else if (key) saveTask(tree, task);
	if (isKnown && findKey(tree, id) === key) return;
	takeFromList(tree, id);
	if (key) addToList(tree, key, id, at);
	if (isKnown || !tree.tasks[id]) return;
	// it was hidden by the filter or by the rights, its children were at the top without it
	const children = (tree.lists[ROOT]?.ids ?? []).filter((child) => child !== id && getParentKey(tree.tasks[child]?.parentId) === id);
	children.forEach((child) => {
		takeFromList(tree, child);
		addToList(tree, id, child);
	});
};

/** A task that is not loaded has come to a list or left it */
export const countInTree = (tree: IHierarchy, key: string, delta: number, at?: number): void => {
	const list = tree.lists[key];
	if (!list || isInResponse(at, list.countedAt, TASKS_LAG)) return;
	list.total = Math.max(list.total + delta, list.ids.length);
	list.changedAt = Date.now();
};

/** Children of a task that is not shown any more go to the top of the tree: the given ones or all of them, with the ones that are not loaded */
export const removeFromTree = (tree: IHierarchy, id: string, shownChildren: string[] | 'all' = []): void => {
	takeFromList(tree, id);
	const children = tree.lists[id];
	if (children) {
		const shown = shownChildren === 'all' ? children.ids : children.ids.filter((child) => shownChildren.includes(child));
		const root = getList(tree, ROOT);
		const total = root.total + (shownChildren === 'all' ? Math.max(children.total, shown.length) : shown.length);
		children.ids = children.ids.filter((child) => !shown.includes(child));
		// they keep the id of the parent: after a mass deletion the server goes on sending it
		shown.forEach((child) => addToList(tree, ROOT, child));
		if (shown.length) Object.assign(root, { total, changedAt: Date.now() });
	}
	forget(tree, id);
};
