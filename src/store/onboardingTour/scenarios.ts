import { IOnboardingTourStep, TOnboardingTourScenario } from './types';

export const ONBOARDING_TOUR_STEPS: Record<TOnboardingTourScenario, IOnboardingTourStep[]> = {
	salesAndClients: [
		{ id: 'intro', view: 'modal' },
		{ id: 'crmMenu', view: 'anchored', targets: ['[data-nav-item-code="crmAndSales"]'] },
		{ id: 'leads', view: 'anchored', path: '/crm/leads', targets: ['a[href="/crm/leads/990000001"]'] },
		{
			id: 'dealsKanban',
			view: 'anchored',
			path: '/crm/deals?toggleDealsView=kanban',
			reload: true,
			targets: ['[data-onboarding="crm-view-toggles"]'],
		},
		{ id: 'deal', view: 'corner', path: '/crm/deals/990000002', reload: true },
		{ id: 'dealActivity', view: 'anchored', path: '/crm/deals/990000002', reload: true, targets: ['[data-timeline-item-id="990000005"]'] },
		{ id: 'calendar', view: 'corner', path: '/crm/tasks?toggleTasksView=calendar', targets: ['[data-onboarding="activities-calendar"]'] },
		{ id: 'communications', view: 'corner', path: '/chat/?tab=externalLines' },
		{ id: 'finish', view: 'modal', path: '/' },
	],
	teamWork: [
		{ id: 'intro', view: 'modal' },
		{
			id: 'tasksList',
			view: 'anchored',
			path: '/tasks/?tasksView=list',
			reload: true,
			targets: ['a[href^="/tasks/990000007"]', '[data-onboarding="tasks-create-button"]'],
		},
		{ id: 'tasksKanban', view: 'anchored', path: '/tasks/?tasksView=kanban', reload: true, targets: ['[data-onboarding="tasks-view-toggles"]'] },
		{ id: 'task', view: 'corner', path: '/tasks/990000007', reload: true },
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
			targets: ['[data-id="990000009"] [data-field="nameCanal"]', '[data-onboarding="widgets-create-button"]'],
		},
		{
			id: 'forms',
			view: 'anchored',
			path: '/chat/forms/',
			targets: ['a[href="/chat/forms/990000010"]', '[data-onboarding="forms-create-button"]'],
		},
		{ id: 'mail', view: 'anchored', path: '/chat/?tab=mail&connectMailbox=true', targets: ['[data-onboarding="email-section"]'] },
		{ id: 'telephony', view: 'anchored', path: '/marketplace/?category=telephony', targets: ['.MuiSelect-select'] },
		{ id: 'finish', view: 'modal', path: '/' },
	],
};

export const ONBOARDING_CHECKLIST_ITEMS: Record<TOnboardingTourScenario, string[]> = {
	salesAndClients: ['addClients', 'setupStages', 'createDeal', 'planActivity', 'connectChannels', 'inviteColleagues', 'demoMode'],
	teamWork: ['addTasks', 'inviteColleagues', 'setupBoard', 'startChat', 'writePost', 'demoMode'],
	communications: ['connectChannel', 'addWidget', 'createForm', 'connectMail', 'connectTelephony', 'inviteColleagues', 'demoMode'],
};

export const findOnboardingTourStep = (scenario: TOnboardingTourScenario | null, stepId: string | null) =>
	scenario ? ONBOARDING_TOUR_STEPS[scenario].find(({ id }) => id === stepId) : undefined;

export const getAdjacentOnboardingTourStep = (scenario: TOnboardingTourScenario | null, stepId: string | null, offset: 1 | -1) => {
	const steps = scenario ? ONBOARDING_TOUR_STEPS[scenario] : [];
	const index = steps.findIndex(({ id }) => id === stepId);
	return index === -1 ? undefined : steps[index + offset];
};
