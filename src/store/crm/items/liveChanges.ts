import { IEntityData } from '@uspacy/sdk/lib/models/crm-entities';

import { changeUnloadedCard, ILiveChangeTime, isAlreadyCounted, IUnloadedCard, keepCounted } from './stageAmounts';
import { findItemInStages, moveCardBetweenStages, patchItemInList, removeFromStage } from './stageHelpers';
import { EntityItems } from './types';

/** What a live event changes in the lists of one entity */
export type ILiveChange = ILiveChangeTime &
	(
		| { type: 'patch'; id: number; data: Partial<IEntityData> }
		| { type: 'pending'; item: IEntityData }
		| { type: 'remove' | 'removeFromTable' | 'removeFromStage'; id: number }
		| { type: 'tableTotal'; delta: number }
		| { type: 'insert'; stageId: number; item: IEntityData }
		| { type: 'move'; id: number; stageId: number; removeOnly?: boolean; data: Partial<IEntityData> }
		/** a card that is not loaded into the column has come, left or got another amount */
		| ({ type: 'stageTotal'; stageId: number } & IUnloadedCard)
		/** a record that is shown as a link of others, null = it is deleted */
		| { type: 'link'; id: number; field: string; linkedId: number; data: object | null }
	);

const addTotal = (meta: { total?: number } | undefined, delta: number) => {
	if (meta) meta.total = Math.max((meta.total || 0) + delta, 0);
};

const removeFromTable = (entity: EntityItems, id: number) => {
	const isListed = (list?: IEntityData[]) => !!list?.some((item) => item.id === id);
	const inRows = isListed(entity.data);
	const inPending = isListed(entity.pendingNewItems);
	if (inRows) entity.data = entity.data.filter((item) => item.id !== id);
	if (inPending) entity.pendingNewItems = entity.pendingNewItems.filter((item) => item.id !== id);
	// the record is counted once, wherever it is
	if (inRows || inPending) addTotal(entity.meta, -1);
};

const removeFromStages = (entity: EntityItems, id: number) => {
	const location = findItemInStages(entity, id);
	if (location) removeFromStage(entity.stages[location.key], location.index);
};

const patchEverywhere = (entity: EntityItems, data: Partial<IEntityData> & { id: number }) => {
	patchItemInList(entity.data, data);
	patchItemInList(entity.pendingNewItems, data);
	const location = findItemInStages(entity, data.id, data.kanban_stage_id);
	if (location) patchItemInList(entity.stages[location.key].data, data);
};

type LinkChange = Extract<ILiveChange, { type: 'link' }>;

const patchLink = (entity: EntityItems, { id, field, linkedId, data }: LinkChange) => {
	const location = findItemInStages(entity, id);
	const lists = [entity.data, entity.pendingNewItems, location && entity.stages[location.key].data];
	const isLink = (link?: IEntityData) => Number(link?.id) === linkedId;
	const update = (link: IEntityData) => (data && 'noAccess' in data ? { id: link.id, ...data } : { ...link, ...data });

	lists.forEach((list) => {
		const item = list?.find((it) => it.id === id);
		const value = item?.[field];
		if (Array.isArray(value)) {
			if (!value.some(isLink)) return;
			const links = data ? value.map((link) => (isLink(link) ? update(link) : link)) : value.filter((link) => !isLink(link));
			item[field] = links.length ? links : '';
		} else if (isLink(value)) item[field] = data ? update(value) : '';
	});
};

/** Puts new items on top in one go, a known item is patched */
const prepend = (entity: EntityItems, lists: IEntityData[][], items: IEntityData[], add: (added: IEntityData[]) => void) => {
	const known = new Set(lists.flatMap((list) => (list ?? []).map((item) => item.id)));
	const added = items.filter((item) => {
		if (!known.has(item.id)) return known.add(item.id);
		patchEverywhere(entity, item);
		return false;
	});
	if (added.length) add(added.reverse());
};

const applyChange = (entity: EntityItems, change: ILiveChange) => {
	switch (change.type) {
		case 'patch':
			patchEverywhere(entity, { ...change.data, id: change.id });
			break;
		case 'remove':
			removeFromTable(entity, change.id);
			removeFromStages(entity, change.id);
			break;
		case 'removeFromTable':
			removeFromTable(entity, change.id);
			break;
		case 'removeFromStage':
			removeFromStages(entity, change.id);
			break;
		case 'tableTotal':
			addTotal(entity.meta, change.delta);
			break;
		case 'move':
			moveCardBetweenStages(entity, { id: change.id, targetStageId: change.stageId, data: change.data, removeOnly: change.removeOnly });
			break;
		case 'link':
			patchLink(entity, change);
			break;
		case 'stageTotal':
			changeUnloadedCard(entity.stages?.[change.stageId], change);
			break;
	}
};

export const applyChanges = (entity: EntityItems, changes: ILiveChange[]): void => {
	const pending: IEntityData[] = [];
	const inserted = new Map<number, IEntityData[]>();

	changes.forEach((change) => {
		if (isAlreadyCounted(entity, change)) {
			const id = 'item' in change ? change.item.id : 'id' in change ? change.id : undefined;
			const stageId = 'stageId' in change ? change.stageId : undefined;
			keepCounted(entity, { at: change.at, since: change.since, id, stageId }, () =>
				applyChanges(entity, [{ ...change, at: undefined, since: undefined }]),
			);
		} else if (change.type === 'pending') pending.push(change.item);
		else if (change.type === 'insert') inserted.set(change.stageId, (inserted.get(change.stageId) ?? []).concat(change.item));
		else applyChange(entity, change);
	});

	if (pending.length) {
		prepend(entity, [entity.data, entity.pendingNewItems], pending, (added) => {
			entity.pendingNewItems = [...added, ...(entity.pendingNewItems ?? [])];
			addTotal(entity.meta, added.length);
		});
	}
	inserted.forEach((items, stageId) => {
		const stage = entity.stages?.[stageId];
		if (!Array.isArray(stage?.data)) return;
		prepend(entity, [stage.data], items, (added) => {
			stage.data = [...added, ...stage.data];
			addTotal(stage.meta, added.length);
		});
	});
};
