import { current, isDraft } from '@reduxjs/toolkit';
import { IEntityData } from '@uspacy/sdk/lib/models/crm-entities';

import { insertIntoStage, removeFromStage } from './stageHelpers';
import { EntityItems, IDeletedPlace } from './types';

type List = Parameters<typeof removeFromStage>[0];

const getList = (entity: EntityItems, { group, key }: Pick<IDeletedPlace, 'group' | 'key'>): List | undefined =>
	group === 'table' ? entity : entity[group]?.[key];

/** Takes the record out of every list, returns where it was, so a failed delete can put it back */
export const takeFromLists = (entity: EntityItems, id: number): IDeletedPlace[] => {
	const lists: Array<Pick<IDeletedPlace, 'group' | 'key'>> = [
		{ group: 'table', key: '' },
		...Object.keys(entity.stages ?? {}).map((key) => ({ group: 'stages' as const, key })),
		...Object.keys(entity.timePeriods ?? {}).map((key) => ({ group: 'timePeriods' as const, key })),
	];
	const places = lists.flatMap((place) => {
		const list = getList(entity, place);
		const index = Array.isArray(list?.data) ? list.data.findIndex((item) => item.id === id) : -1;
		if (index === -1) return [];
		const item: IEntityData = list.data[index];
		const deleted = { ...place, index, item: isDraft(item) ? current(item) : item };
		removeFromStage(list, index);
		return [deleted];
	});

	if (entity.pendingNewItems?.some((item) => item.id === id)) {
		entity.pendingNewItems = entity.pendingNewItems.filter((item) => item.id !== id);
		// the record is counted once, wherever it is
		const isCounted = places.some(({ group }) => group === 'table');
		if (entity.meta && !isCounted) entity.meta.total = Math.max((entity.meta.total || 1) - 1, 0);
	}
	return places;
};

export const returnToLists = (entity: EntityItems, places: IDeletedPlace[]) => {
	places.forEach(({ item, index, ...place }) => {
		const list = getList(entity, place);
		if (Array.isArray(list?.data)) insertIntoStage(list, item, index);
	});
};
