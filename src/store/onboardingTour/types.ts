import { IComment } from '@uspacy/sdk/lib/models/comment';
import { IEntityCardResponse } from '@uspacy/sdk/lib/models/crm-card';
import { IEntityData } from '@uspacy/sdk/lib/models/crm-entities';
import { ITask as IActivity } from '@uspacy/sdk/lib/models/crm-tasks';
import { IFolders } from '@uspacy/sdk/lib/models/email';
import { IForm } from '@uspacy/sdk/lib/models/forms';
import { IChat, ICreateWidgetData, IExternalChatStatus, IMessage } from '@uspacy/sdk/lib/models/messenger';
import { ITask } from '@uspacy/sdk/lib/models/tasks';
import { IUser } from '@uspacy/sdk/lib/models/user';

import { IDrawerNavItem } from '../drawers/types';

export type TOnboardingTourScenario = 'salesAndClients' | 'communications' | 'teamWork';

export type TOnboardingTourStatus = 'idle' | 'preparing' | 'active' | 'paused';

export type TOnboardingTourStepView = 'modal' | 'anchored' | 'corner';

export type TOnboardingTourStepAlign = 'center' | 'start';

export interface IOnboardingTourStep {
	id: string;
	view: TOnboardingTourStepView;
	align?: TOnboardingTourStepAlign;
	path?: string;
	card?: IDrawerNavItem;
	targets?: string[];
}

export interface IOnboardingTourMocks {
	entities: Record<string, IEntityData[]>;
	timelines: Record<string, IEntityCardResponse['timeline']>;
	activities?: IActivity[];
	tasks?: ITask[];
	comments?: Record<string, IComment[]>;
	widgets?: ICreateWidgetData[];
	forms?: IForm[];
	chats?: IChat[];
	externalChats?: Record<IExternalChatStatus, IChat[]>;
	messages?: Record<string, IMessage[]>;
	emailFolders?: IFolders;
	users?: IUser[];
}

export type TOnboardingGuideView = 'checklist' | 'done' | 'picker';

export interface IOnboardingProgress {
	checklistScenario: TOnboardingTourScenario | null;
	doneItems: Partial<Record<TOnboardingTourScenario, string[]>>;
	passedScenarios: TOnboardingTourScenario[];
	tourSteps: Partial<Record<TOnboardingTourScenario, string>>;
	isChecklistHidden: boolean;
	language: string | null;
}

export interface IState {
	status: TOnboardingTourStatus;
	scenario: TOnboardingTourScenario | null;
	stepId: string | null;
	mocks: IOnboardingTourMocks;
	progress: IOnboardingProgress;
	view: TOnboardingGuideView | null;
}
