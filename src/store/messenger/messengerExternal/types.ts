import { IEntityData } from '@uspacy/sdk/lib/models/crm-entities';
import { IChat, ICrmConnectEntity, IExternalChatsItems, IExternalChatStatus } from '@uspacy/sdk/lib/models/messenger';
import { IMeta, ITask } from '@uspacy/sdk/lib/models/tasks';

export interface IExternalPaginationBucket {
	cursor: string | null;
	hasNext: boolean;
	loadingMore: boolean;
}

export type IExternalChatsPagination = Record<IExternalChatStatus, IExternalPaginationBucket>;

/**
 * The Pinned folder: the external chats the user pinned, of every status. The chats themselves live in their status
 * buckets (`items`), like the pinned block of a first page, so every chat event updates them there.
 */
export interface IExternalPinnedFolder {
	// latest pin first; read them with getExternalPinnedFolderIds, which drops the chats that are in no bucket
	ids: IChat['id'][];
	loading: boolean;
	// fetched since the last reset; false again when a chat that isn't loaded gets pinned, so the folder is fetched anew
	loaded: boolean;
}

export interface IState {
	externalChats: {
		items: IExternalChatsItems;
		pagination: IExternalChatsPagination;
		journalList: { data: IChat[]; meta?: IMeta };
		pinnedFolder: IExternalPinnedFolder;
		externalChatsLength: number;
		loading: boolean;
		// number of first-page requests still in flight; `loading` stays true until all of them settle
		firstPagesPending?: number;
		currentChatId?: string;
		crmConnectEntities: {
			leads: ICrmConnectEntity[];
			contacts: ICrmConnectEntity[];
			companies: ICrmConnectEntity[];
			deals: ICrmConnectEntity[];
		};
		connectedTasks: ITask[];
		isLoadingConnectedTasks: boolean;
		// items of smart objects (universal crm entities) linked to the current chat, by entity code (table_name)
		connectedSmartObjects: Record<string, IEntityData[]>;
		isLoadingConnectedSmartObjects: boolean;
	};
}
