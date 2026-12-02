import { IEntityCardResponse } from '@uspacy/sdk/lib/models/crm-card';
import { IEntityData } from '@uspacy/sdk/lib/models/crm-entities';
import { ITask as IActivity } from '@uspacy/sdk/lib/models/crm-tasks';
import { IFolders } from '@uspacy/sdk/lib/models/email';
import { IForm } from '@uspacy/sdk/lib/models/forms';
import { IChat, ICreateWidgetData, IExternalChatStatus, IMessage } from '@uspacy/sdk/lib/models/messenger';
import { ITask } from '@uspacy/sdk/lib/models/tasks';
import { IUser } from '@uspacy/sdk/lib/models/user';

export type TOnboardingTourScenario = 'salesAndClients' | 'communications' | 'teamWork';

export type TOnboardingTourStatus = 'idle' | 'preparing' | 'active';

export interface IOnboardingTourMocks {
	entities: Record<string, IEntityData[]>;
	timelines: Record<string, IEntityCardResponse['timeline']>;
	activities?: IActivity[];
	tasks?: ITask[];
	widgets?: ICreateWidgetData[];
	forms?: IForm[];
	chats?: IChat[];
	externalChats?: Record<IExternalChatStatus, IChat[]>;
	messages?: Record<string, IMessage[]>;
	emailFolders?: IFolders;
	users?: IUser[];
}

export interface IState {
	status: TOnboardingTourStatus;
	scenario: TOnboardingTourScenario | null;
	mocks: IOnboardingTourMocks;
}
