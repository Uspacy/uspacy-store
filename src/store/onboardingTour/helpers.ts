import { IEntityAmount, IEntityData } from '@uspacy/sdk/lib/models/crm-entities';
import { IFilterCurrenciesAmount } from '@uspacy/sdk/lib/models/crm-filters';
import { ITask as IActivity } from '@uspacy/sdk/lib/models/crm-tasks';
import { IResponseWithMeta } from '@uspacy/sdk/lib/models/response';
import { ITask } from '@uspacy/sdk/lib/models/tasks';

import { IOnboardingTourMocks, IState } from './types';

const LOADING_DELAY_MIN = 400;
const LOADING_DELAY_MAX = 900;
const PREPARING_POLL_INTERVAL = 50;
const PREPARING_TIMEOUT = 10000;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const getTour = (getState: () => unknown) => (getState() as { onboardingTour?: IState }).onboardingTour;

const waitForPreparedTour = (getState: () => unknown, deadline: number): Promise<IState | undefined> => {
	const tour = getTour(getState);
	if (tour?.status !== 'preparing' || Date.now() > deadline) return Promise.resolve(tour);
	return sleep(PREPARING_POLL_INTERVAL).then(() => waitForPreparedTour(getState, deadline));
};

export const getOnboardingTourMocks = async (getState: () => unknown): Promise<IOnboardingTourMocks | null> => {
	const tour = await waitForPreparedTour(getState, Date.now() + PREPARING_TIMEOUT);
	return tour?.status === 'active' ? tour.mocks : null;
};

export const emulateLoading = <T>(data: T): Promise<T> =>
	sleep(LOADING_DELAY_MIN + Math.round(Math.random() * (LOADING_DELAY_MAX - LOADING_DELAY_MIN))).then(() => data);

export const toMockResponse = <T>(items: T[], page?: number | string): IResponseWithMeta<T> => {
	const currentPage = Number(page) || 1;
	const perPage = Math.max(items.length, 20);

	return {
		data: currentPage > 1 ? [] : items,
		meta: {
			total: items.length,
			page: currentPage,
			list: perPage,
			currentPage,
			current_page: currentPage,
			perPage,
			per_page: perPage,
			lastPage: 1,
			last_page: 1,
		},
	};
};

export const findMockEntity = (mocks: IOnboardingTourMocks | null, entityCode: string, id: number | string): IEntityData | undefined =>
	mocks?.entities[entityCode]?.find((item) => String(item.id) === String(id));

export const findMockTask = (mocks: IOnboardingTourMocks | null, id: number | string): ITask | undefined =>
	mocks?.tasks?.find((task) => String(task.id) === String(id));

export const findMockActivity = (mocks: IOnboardingTourMocks | null, id: number | string): IActivity | undefined =>
	mocks?.activities?.find((activity) => String(activity.id) === String(id));

export const getMockEntitiesByStage = (items: IEntityData[], stageId: number | string) =>
	items.filter((item) => String(item.kanban_stage_id) === String(stageId));

export const getMockCurrencyAmount = (items: IEntityData[], { field, currency }: IFilterCurrenciesAmount): IEntityAmount =>
	items.reduce<IEntityAmount>(
		(total, item) => {
			const amount = item[field] as { value?: string | number; currency?: string } | undefined;
			if (!amount || amount.currency?.toLowerCase() !== currency?.toLowerCase()) return total;
			return { ...total, value: total.value + (Number(amount.value) || 0), count: total.count + 1 };
		},
		{ field, currency, value: 0, count: 0 },
	);

const MOCK_AMOUNT_FIELDS: Record<string, string> = { deals: 'amount_of_the_deal', payments: 'amount' };

export const getMockStageAmount = (items: IEntityData[], entityCode: string): IEntityAmount => {
	const field = MOCK_AMOUNT_FIELDS[entityCode] || 'object_amount';
	const currency = items.map((item) => (item[field] as { currency?: string } | undefined)?.currency).find(Boolean);
	return getMockCurrencyAmount(items, { field, currency });
};
