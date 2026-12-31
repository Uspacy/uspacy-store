import { IEntityData } from '@uspacy/sdk/lib/models/crm-entities';

import { isInResponse } from '../../../helpers/listRequests';
import { findItemInStages } from './stageHelpers';
import { EntityItems, IState } from './types';

type StageState = NonNullable<EntityItems['stages']>[string];

export interface IUnloadedCard {
	delta: number;
	/** the amounts of the card, undefined = it was not in the column or has left it */
	before?: Partial<IEntityData>;
	after?: Partial<IEntityData>;
}

/** 4 digits: sums of fractions must not end with ...0000001 */
const addAmount = (value: unknown, delta: number): number => Number((Number(value) + delta).toFixed(4));

/** undefined = the amount is not loaded or is in another currency, only the server knows the rate */
const getAmount = (item: Partial<IEntityData>, field: string, currency: string): number | undefined => {
	if (!(field in item)) return undefined;
	const amount = Number(item[field]?.value) || 0;
	return !amount || String(item[field].currency).toLowerCase() === currency ? amount : undefined;
};

export const changeUnloadedCard = (stage: StageState | undefined, { delta, before, after }: IUnloadedCard): void => {
	if (!stage?.meta) return;
	const counted = stage.amountTotal ?? stage.meta.total;
	stage.meta.total = Math.max((stage.meta.total || 0) + delta, 0);

	const { currencyAmount } = stage;
	if (!currencyAmount) return;
	const get = (item?: Partial<IEntityData>) =>
		item ? getAmount(item, currencyAmount.field, String(currencyAmount.currency).toLowerCase()) ?? NaN : 0;
	// a card has left or come, but its amounts are not known
	const amount = (delta < 0 && !before) || (delta > 0 && !after) ? NaN : get(after) - get(before);
	stage.amountTotal = counted + delta;
	// the sum on its way may be counted without this change
	if (isNaN(amount) || stage.loadingCurrencyAmount) stage.amountOutdated = (stage.amountOutdated ?? 0) + 1;
	if (!isNaN(amount)) currencyAmount.value = addAmount(currencyAmount.value, amount);
};

export interface ILiveChangeTime {
	/** when the change was made, by the clock of this computer, undefined = not known */
	at?: number;
	/** the same for the first of the changes that were merged into this one */
	since?: number;
}

const getRowAmount = ({ data, currencyAmount }: StageState, id: number | undefined): number | undefined => {
	const row = data?.find((item) => item.id === id);
	return row && currencyAmount ? getAmount(row, currencyAmount.field, String(currencyAmount.currency).toLowerCase()) : 0;
};

const getStages = (entity: EntityItems) => Object.values(entity.stages ?? {});

/** The event is late: a list or a sum that has been loaded since then already has the change */
export const isAlreadyCounted = (entity: EntityItems, { at, since = at }: ILiveChangeTime): boolean =>
	isInResponse(at, entity.countedAt) ||
	getStages(entity).some((stage) => isInResponse(at, stage.countedAt) || isInResponse(since, stage.amountCountedAt));

/** Runs the change, but the totals and the sums that already have it stay the same */
export const keepCounted = (
	entity: EntityItems,
	{ at, since = at, id, stageId }: ILiveChangeTime & { id?: number; stageId?: number },
	run: () => void,
): void => {
	const tableTotal = entity.meta?.total;
	// a card is in one column only, so nothing changes in the others
	const keys = new Set([id && findItemInStages(entity, id)?.key, stageId && String(stageId)]);
	const stages = [...keys]
		.map((key) => entity.stages?.[key])
		.filter(Boolean)
		.map((stage) => ({
			stage,
			total: stage.meta?.total,
			row: getRowAmount(stage, id),
			sum: stage.currencyAmount?.value,
			outdated: stage.amountOutdated,
		}));
	run();

	if (entity.meta && isInResponse(at, entity.countedAt)) entity.meta.total = tableTotal;
	stages.forEach(({ stage, total, row, sum, outdated }) => {
		if (stage.meta && isInResponse(at, stage.countedAt)) {
			stage.amountTotal = (stage.amountTotal ?? total ?? 0) - ((stage.meta.total ?? 0) - (total ?? 0));
			stage.meta.total = total;
		}
		if (!stage.currencyAmount || !isInResponse(since, stage.amountCountedAt)) return;
		const change = (getRowAmount(stage, id) ?? NaN) - (row ?? NaN);
		if (!isInResponse(at, stage.amountCountedAt)) {
			// the sum was counted between the merged changes, so it has only some of them
			if (change || stage.currencyAmount.value !== sum) stage.amountOutdated = (stage.amountOutdated ?? 0) + 1;
			return;
		}
		// a loaded card is added to the sum later, by the difference of the column before and after
		stage.currencyAmount.value = change ? addAmount(sum, -change) : sum;
		stage.amountOutdated = outdated;
	});
};

/** The difference between the sums of two states of a column, undefined = cannot be told without the server */
const getAmountDelta = (before: StageState, after: StageState, field: string, currency: string): number | undefined => {
	const addedCount = after.data.length - before.data.length;
	// cards that are not loaded into the column are counted by changeUnloadedCard
	const unloadedCount = (after.amountTotal ?? 0) - (before.amountTotal ?? before.meta?.total ?? 0);
	if ((after.meta?.total ?? 0) - (before.meta?.total ?? 0) !== addedCount + (after.amountTotal === undefined ? 0 : unloadedCount)) return undefined;

	const left = new Map(before.data.map((item) => [item.id, item]));
	let delta = 0;
	const add = (item: IEntityData, sign: number) => {
		delta += sign * (getAmount(item, field, currency) ?? NaN);
	};
	after.data.forEach((item) => {
		const previous = left.get(item.id);
		left.delete(item.id);
		if (previous && previous[field] === item[field]) return;
		add(item, 1);
		if (previous) add(previous, -1);
	});
	left.forEach((item) => add(item, -1));
	return isNaN(delta) ? undefined : delta;
};

const updateStageAmount = (before: StageState | undefined, after: StageState): StageState => {
	const { currencyAmount } = after;
	const isSame = !before || !currencyAmount || (before.data === after.data && before.meta?.total === after.meta?.total);
	if (isSame || !Array.isArray(before.data) || !Array.isArray(after.data)) return after;

	const delta = getAmountDelta(before, after, currencyAmount.field, String(currencyAmount.currency).toLowerCase());
	const amountTotal = after.meta?.total;
	if (delta === 0 && amountTotal === before.meta?.total && after.amountTotal === before.amountTotal) return after;
	const isOutdated = delta === undefined || after.loadingCurrencyAmount;
	return {
		...after,
		amountTotal,
		...(isOutdated && { amountOutdated: (after.amountOutdated ?? 0) + 1 }),
		...(delta && { currencyAmount: { ...currencyAmount, value: addAmount(currencyAmount.value, delta) } }),
	};
};

/** Another number of cards has come than the sum was counted for (`count` of the sum is only the cards that have an amount) */
export const checkAmountTotal = (stage: StageState): void => {
	const total = stage.meta?.total;
	// the sum on its way is counted for the new cards already
	if (!stage.currencyAmount || stage.loadingCurrencyAmount || total === undefined) return;
	if (stage.amountTotal !== undefined && stage.amountTotal !== total) stage.amountOutdated = (stage.amountOutdated ?? 0) + 1;
	stage.amountTotal = total;
};

/** Keeps the sums of kanban columns right after their cards have changed, so the board does not ask for them again */
export const updateStageAmounts = (before: IState, after: IState): IState => {
	if (before === after) return after;
	let result = after;
	Object.keys(after).forEach((entityCode) => {
		const [previous, entity] = [before[entityCode], after[entityCode]];
		if (previous === entity || !entity?.stages || !previous?.stages || previous.stages === entity.stages) return;

		let { stages } = entity;
		Object.keys(entity.stages).forEach((key) => {
			const stage = entity.stages[key];
			if (previous.stages[key] === stage) return;
			const updated = updateStageAmount(previous.stages[key], stage);
			if (updated !== stage) stages = { ...stages, [key]: updated };
		});
		if (stages !== entity.stages) result = { ...result, [entityCode]: { ...entity, stages } };
	});
	return result;
};
