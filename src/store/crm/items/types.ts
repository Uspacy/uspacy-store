import { ICallsSummary } from '@uspacy/sdk/lib/models/crm-calls';
import { IEntityAmount, IEntityData } from '@uspacy/sdk/lib/models/crm-entities';
import { IErrors } from '@uspacy/sdk/lib/models/crm-errors';
import { IResponseWithMeta } from '@uspacy/sdk/lib/models/response';

import { IRequestedList } from '../../../helpers/listRequests';

export interface EntityItemsSummary {
	data?: ICallsSummary;
	loading: boolean;
	errorMessage?: IErrors;
	requestId?: string;
}

export interface IDeletedPlace {
	group: 'table' | 'stages' | 'timePeriods';
	key: string;
	index: number;
	item: IEntityData;
}

export interface EntityItems extends IResponseWithMeta<IEntityData>, IRequestedList {
	loading: boolean;
	errorMessage?: IErrors;
	movingCard?: boolean;
	viewModalOpen?: boolean;
	createModalOpen?: boolean;
	completeModalOpen?: boolean;
	pendingNewItems?: IEntityData[];
	/** snapshots of optimistic stage moves, keyed by thunk requestId, used to roll back on reject */
	moveRollbacks?: Record<string, IMoveRollback>;
	/** records deleted in this window and where they were: a failed delete puts them back, their live event is not counted again */
	deletedHere?: Record<number, IDeletedPlace[]>;
	/** everything but these records was deleted in this window: the events of the rest are already counted, until the list is loaded again */
	deletedAllExcept?: number[];
	summary?: EntityItemsSummary;
	stages?: {
		[key: string]: {
			loading: boolean;
			errorMessage?: IErrors;
			currencyAmount?: IEntityAmount;
			/** grows when the sum cannot be told without the server: a card in another currency or not loaded has changed */
			amountOutdated?: number;
			/** the number of cards in the column the sum was counted for */
			amountTotal?: number;
			/** the last request of the sum: a board brings it even when the cards of the column were asked for again */
			amountRequestId?: string;
			amountRequestedAt?: number;
			/** when the shown sum was asked for */
			amountCountedAt?: number;
			loadingCurrencyAmount?: boolean;
			errorCurrencyAmount?: IErrors;
		} & IResponseWithMeta<IEntityData> &
			IRequestedList;
	};
	timePeriods?: {
		[key: string]: {
			loading: boolean;
			errorMessage?: IErrors;
		} & IResponseWithMeta<IEntityData> &
			IRequestedList;
	};
}

export interface IState {
	[key: string]: EntityItems;
}

export interface IMoveCardsData {
	entityId: number;
	stageId: number;
	reason_id: number | null;
	funnelHasChanged?: boolean;
	entityCode: string;
	profileId: number;
	isFinishedStage?: boolean;
	sourceStageId?: number;
	destinationIndex?: number;
	item?: IEntityData;
	/** other fields sent in the same PATCH as the stage change (e.g. required fields of the stage) */
	fields?: Partial<IEntityData>;
	reason_comment?: string;
	/** item holds only kanban fields (live event without fetched entity): update/move existing cards, never insert it */
	partial?: boolean;
}

export interface IMoveRollback {
	entityId: number;
	targetStageKey: string;
	/** stage where the card was before the optimistic move (undefined if it was not loaded on the board) */
	sourceStageKey?: string;
	sourceIndex?: number;
	/** item as it was in the kanban column */
	stageItem?: IEntityData;
	/** item as it was in the list (table) data */
	listItem?: IEntityData;
	insertedIntoTarget: boolean;
}
