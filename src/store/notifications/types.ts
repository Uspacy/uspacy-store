/* eslint-disable @typescript-eslint/no-explicit-any */
import { IUser } from '@uspacy/sdk/lib/models/user';

export interface INotification {
	id: string;
	title: string;
	titleParams?: Record<string, string>;
	subTitle: string;
	subTitleParams?: Record<string, string>;
	date: number;
	link?: string;
	read?: boolean;
	author?: IUser;
	mentioned?: boolean;
	createdAt: number;
	commentEntityTitle?: string;
	drawerInfo: {
		entityCode: string;
		service: string;
		entityId: number;
		commentId: number | null;
	};
	metadata?: any[];
}

export interface IState {
	notifications: INotification[];
	loading: boolean;
	/** the last load was refused, so the list can be asked for again */
	loadFailed?: boolean;
}

export interface ILinkData {
	entity_type?: string;
	type?: string;
	service: string;
	table_name: string;
}
