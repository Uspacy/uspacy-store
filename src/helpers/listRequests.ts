import { IMeta } from '@uspacy/sdk/lib/models/response';

export interface IRequestedList {
	/** requests of the shown list that are not finished yet and when they were sent, undefined = not known */
	requests?: Record<string, number>;
	/** when the shown total was asked for */
	countedAt?: number;
	/** when an event last changed the shown total */
	changedAt?: number;
}

/** The events of a mass action come during this time after it */
const EVENTS_LAG = 60 * 1000;

/**
 * While events keep the total, the next page must not replace it: its answer may already have changes
 * whose events are on the way, or may be older than the events that have come.
 */
export const isTotalLive = (list: IRequestedList): boolean => !!list.changedAt && Date.now() - list.changedAt < EVENTS_LAG;

/** The first page starts the list again: responses of the earlier requests are not for it any more */
export const startRequest = (list: IRequestedList, requestId: string, isFirstPage = true): void => {
	list.requests = { ...(isFirstPage ? {} : list.requests), [requestId]: Date.now() };
	if (isFirstPage) delete list.changedAt;
};

/** false = the list was asked again after this request, its response has to be thrown away */
export const finishRequest = (list: IRequestedList | undefined, requestId: string, isLoaded = true): boolean => {
	if (!list) return false;
	if (!list.requests) return true;
	const sentAt = list.requests[requestId];
	if (!sentAt) return false;
	delete list.requests[requestId];
	if (isLoaded) list.countedAt = sentAt;
	return true;
};

/** Several pages may be on their way at once */
export const hasRequests = (list: IRequestedList): boolean => Object.keys(list.requests ?? {}).length > 0;

/** The time of a change has whole seconds only, so on average it was made half a second later. The lists of the server get it at once */
const HALF_SECOND = 500;

/** The event has come after a response that already knows about the change, so its totals must not count it again */
export const isInResponse = (changedAt: number | undefined, askedAt: number | undefined, serverLag = 0): boolean =>
	!!changedAt && !!askedAt && changedAt + HALF_SECOND + serverLag <= askedAt;

interface IRequestedAmount {
	amountRequestId?: string;
	amountRequestedAt?: number;
	/** when the shown sum was asked for */
	amountCountedAt?: number;
}

export const startAmountRequest = (requestId: string): IRequestedAmount => ({ amountRequestId: requestId, amountRequestedAt: Date.now() });

/** The sum of a column is asked for apart from its cards, the last request wins here too */
export const isLastAmountRequest = (stage: IRequestedAmount | undefined, requestId: string): boolean =>
	!stage?.amountRequestId || stage.amountRequestId === requestId;

/** Cards that have left the column shift the pages of the server, so the page is counted by the cards that are still loaded */
export const getPageToLoad = <F extends { page?: number; list?: number }>(filters: F, loaded: number | undefined): F => {
	const { page, list } = filters ?? ({} as F);
	if (!(page > 1) || !list || loaded === undefined) return filters;
	return { ...filters, page: Math.min(page, Math.floor(loaded / list) + 1) };
};

/** The last page by the number of cards that are not loaded yet, the one of the server does not know about the shift */
export const getColumnMeta = (meta: IMeta | undefined, filters: { page?: number; list?: number } | undefined, loaded: number): IMeta | undefined => {
	const { page, list } = filters ?? {};
	if (!meta || !(page > 1) || !list) return meta;
	const lastPage = page + Math.ceil(Math.max((meta.total ?? 0) - loaded, 0) / list);
	return { ...meta, ...('last_page' in meta ? { last_page: lastPage } : { lastPage }) };
};
