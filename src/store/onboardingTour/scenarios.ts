import { IDrawerNavItem } from '../drawers/types';
import { ONBOARDING_TOUR_DEMO_IDS } from './const';
import { IOnboardingProgress, IOnboardingTourStep, TOnboardingTourScenario } from './types';

const DEMO_DEAL_CARD: IDrawerNavItem = {
	id: `deals-${ONBOARDING_TOUR_DEMO_IDS.deal}`,
	service: 'crm',
	entityCode: 'deals',
	entityId: ONBOARDING_TOUR_DEMO_IDS.deal,
	mode: 'view',
};

const DEMO_TASK_CARD: IDrawerNavItem = {
	id: `task-${ONBOARDING_TOUR_DEMO_IDS.task}`,
	service: 'task',
	entityCode: 'task',
	entityId: ONBOARDING_TOUR_DEMO_IDS.task,
	mode: 'view',
};

export const ONBOARDING_TOUR_STEPS: Record<TOnboardingTourScenario, IOnboardingTourStep[]> = {
	salesAndClients: [
		{ id: 'intro', view: 'modal' },
		{ id: 'crmMenu', view: 'anchored', targets: ['[data-nav-item-code="crmAndSales"]'] },
		{ id: 'leads', view: 'anchored', align: 'start', path: '/crm/leads', targets: ['[data-onboarding="crm-item"]'] },
		{ id: 'dealsKanban', view: 'anchored', path: '/crm/deals?toggleDealsView=kanban', targets: ['[data-onboarding="crm-view-toggles"]'] },
		{ id: 'deal', view: 'corner', path: '/crm/deals?toggleDealsView=kanban', card: DEMO_DEAL_CARD },
		{
			id: 'dealActivity',
			view: 'anchored',
			path: '/crm/deals?toggleDealsView=kanban',
			card: DEMO_DEAL_CARD,
			targets: ['[data-onboarding="timeline-item"]'],
		},
		{ id: 'calendar', view: 'corner', path: '/crm/tasks?toggleTasksView=calendar', targets: ['[data-onboarding="activities-calendar"]'] },
		{ id: 'communications', view: 'anchored', path: '/chat/?tab=externalLines', targets: ['[data-onboarding="chat-list"]'] },
		{ id: 'finish', view: 'modal', path: '/' },
	],
	teamWork: [
		{ id: 'intro', view: 'modal' },
		{
			id: 'tasksList',
			view: 'anchored',
			path: '/tasks/?tasksView=list',
			targets: ['[data-onboarding="task-item"]', '[data-onboarding="tasks-create-button"]'],
		},
		{ id: 'tasksKanban', view: 'anchored', path: '/tasks/?tasksView=kanban', targets: ['[data-onboarding="tasks-view-toggles"]'] },
		{ id: 'task', view: 'corner', path: '/tasks/?tasksView=kanban', card: DEMO_TASK_CARD },
		{ id: 'inviteColleagues', view: 'anchored', path: '/company/employees/', targets: ['[data-onboarding="employees-invite-button"]'] },
		{ id: 'teamChat', view: 'anchored', path: '/chat/?tab=internalChat', targets: ['[data-onboarding="chat-list"]'] },
		{ id: 'finish', view: 'modal', path: '/' },
	],
	communications: [
		{ id: 'intro', view: 'modal' },
		{ id: 'externalChats', view: 'anchored', path: '/chat/?tab=externalLines', targets: ['[data-onboarding="chat-list"]'] },
		{
			id: 'siteChat',
			view: 'anchored',
			path: '/chat/widgets/',
			targets: ['[data-onboarding="widget-item"]', '[data-onboarding="widgets-create-button"]'],
		},
		{
			id: 'forms',
			view: 'anchored',
			path: '/chat/forms/',
			targets: ['[data-onboarding="form-item"]', '[data-onboarding="forms-create-button"]'],
		},
		{ id: 'mail', view: 'anchored', path: '/chat/?tab=mail&connectMailbox=true', targets: ['[data-onboarding="email-section"]'] },
		{ id: 'telephony', view: 'anchored', path: '/marketplace/?category=telephony', targets: ['[data-onboarding="marketplace-category"]'] },
		{ id: 'finish', view: 'modal', path: '/' },
	],
};

export const ONBOARDING_CHECKLIST_ITEMS: Record<TOnboardingTourScenario, string[]> = {
	salesAndClients: ['addClients', 'setupStages', 'createDeal', 'planActivity', 'connectChannels', 'inviteColleagues', 'demoMode'],
	teamWork: ['addTasks', 'inviteColleagues', 'setupBoard', 'startChat', 'writePost', 'demoMode'],
	communications: ['connectChannel', 'addWidget', 'createForm', 'connectMail', 'connectTelephony', 'inviteColleagues', 'demoMode'],
};

export const ONBOARDING_SHARED_CHECKLIST_ITEMS = ['inviteColleagues', 'demoMode'];

export const getOnboardingChecklistDoneItems = ({ doneItems }: Pick<IOnboardingProgress, 'doneItems'>, scenario: TOnboardingTourScenario) => {
	const sharedDoneItems = ONBOARDING_SHARED_CHECKLIST_ITEMS.filter((itemId) => Object.values(doneItems).some((items) => items?.includes(itemId)));
	return ONBOARDING_CHECKLIST_ITEMS[scenario].filter((itemId) => doneItems[scenario]?.includes(itemId) || sharedDoneItems.includes(itemId));
};

export const findOnboardingTourStep = (scenario: TOnboardingTourScenario | null, stepId: string | null) =>
	scenario ? ONBOARDING_TOUR_STEPS[scenario].find(({ id }) => id === stepId) : undefined;

export const getAdjacentOnboardingTourStep = (scenario: TOnboardingTourScenario | null, stepId: string | null, offset: 1 | -1) => {
	const steps = scenario ? ONBOARDING_TOUR_STEPS[scenario] : [];
	const index = steps.findIndex(({ id }) => id === stepId);
	return index === -1 ? undefined : steps[index + offset];
};
