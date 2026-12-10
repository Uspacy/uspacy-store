import type { AnyAction, Middleware } from '@reduxjs/toolkit';

import {
	ConfigurationType,
	getCrmSubsection,
	IProductEventProps,
	isOnboardingTourActive,
	ProductEvent,
	trackProductEvent,
} from '../helpers/productAnalytics';

// Turns successful (`fulfilled`) record and settings thunks into product analytics events, so every microfrontend
// that saves through the store is covered in one place. Writes that bypass the store are tracked where they happen.

type Describe = (arg, payload, state) => { event: ProductEvent; props: IProductEventProps; id?: unknown } | null;

const TASK_STATUS_EDITS = ['start', 'stop', 'ready', 'restart'];

const bulkCount = (ids: unknown[], exceptIds: unknown[], all: boolean, total: number) =>
	all ? (typeof total === 'number' ? Math.max(total - (exceptIds?.length || 0), 0) : undefined) : ids?.length;

const configuration = (configurationType: ConfigurationType, action: 'create' | 'update' | 'delete'): ReturnType<Describe> => ({
	event: 'configuration_changed',
	props: { section: 'settings', subsection: null, configuration_type: configurationType, action },
});

const record = (event: ProductEvent, props: IProductEventProps, id?: unknown): ReturnType<Describe> => ({ event, props, id });

// Payments are not records of the spec. Smart objects share one subsection, so the id carries the entity code
const crmRecord = (event: ProductEvent, entityCode: string, id?: unknown, extraProps?: IProductEventProps): ReturnType<Describe> => {
	if (entityCode === 'payments') return null;
	const recordId = id === undefined ? undefined : `${entityCode}:${id}`;
	return record(event, { section: 'crm', subsection: getCrmSubsection(entityCode), ...extraProps }, recordId);
};

const isTask = (arg) => !arg?.type || arg.type === 'task';

// The email editor saves the body and styles on its own (on load, on every change, on autosave): not a user edit
const EDITOR_SYNC_FIELDS = ['body', 'style'];
const isEditorSync = (data) => !!data && Object.keys(data).every((key) => EDITOR_SYNC_FIELDS.includes(key));

const handlers: Record<string, Describe> = {
	// CRM records: leads, deals, contacts, companies, activities, products, smart objects
	'crm/items/createEntityItem': (arg) => crmRecord('record_created', arg?.entityCode),
	'crm/items/updateEntityItem': (arg) => crmRecord('record_updated', arg?.entityCode, arg?.data?.id),
	'crm/items/moveItemFromStageToStage': (arg) => crmRecord('record_updated', arg?.entityCode, arg?.entityId),
	'crm/items/massItemsEditing': (arg, _payload, state) =>
		crmRecord('record_updated', arg?.entityCode, undefined, {
			is_bulk: true,
			records_count: bulkCount(arg?.entityIds, arg?.exceptIds, arg?.all, state?.crm?.items?.[arg?.entityCode]?.meta?.total),
		}),
	'crmTasks/edit': (arg) => crmRecord('record_updated', 'activities', arg?.id),

	// Tasks (templates share these thunks and are not tracked)
	'tasks/createTask': (arg) => (isTask(arg) ? record('record_created', { section: 'tasks', subsection: null }) : null),
	'tasks/replicateTask': () => record('record_created', { section: 'tasks', subsection: null }),
	'tasks/updateTask': (arg) => (isTask(arg) ? record('record_updated', { section: 'tasks', subsection: null }, arg?.id) : null),
	'tasks/updateTaskStatus': (arg) =>
		TASK_STATUS_EDITS.includes(arg?.action) ? record('record_updated', { section: 'tasks', subsection: null }, arg?.id) : null,
	'tasks/delegationTask': (arg) => record('record_updated', { section: 'tasks', subsection: null }, arg?.id),
	'tasks/massTasksEditing': (arg, _payload, state) =>
		record('record_updated', {
			section: 'tasks',
			subsection: null,
			is_bulk: true,
			records_count: bulkCount(arg?.taskIds, arg?.exceptIds, arg?.all, state?.tasks?.meta?.total),
		}),
	'tasks/massCompletion': (arg, _payload, state) =>
		record('record_updated', {
			section: 'tasks',
			subsection: null,
			is_bulk: true,
			records_count: bulkCount(arg?.taskIds, arg?.exceptIds, arg?.all, state?.tasks?.meta?.total),
		}),

	// Analytics
	'analytics/createReport': () => record('record_created', { section: 'analytics', subsection: 'reports' }),
	'analytics/updateReport': (arg) => record('record_updated', { section: 'analytics', subsection: 'reports' }, arg?.id),
	'analytics/createGoal': () => record('record_created', { section: 'analytics', subsection: 'goals' }),
	'analytics/updateGoal': (arg) => record('record_updated', { section: 'analytics', subsection: 'goals' }, arg?.id),
	'analytics/createDashboard': () => record('record_created', { section: 'analytics', subsection: 'dashboards' }),
	'analytics/updateDashboard': (arg) => record('record_updated', { section: 'analytics', subsection: 'dashboards' }, arg?.id),

	// Marketing
	'marketing/templates/createEmailTemplate': () => record('record_created', { section: 'marketing', subsection: 'templates' }),
	'marketing/templates/updateEmailTemplate': (arg) =>
		isEditorSync(arg?.data) ? null : record('record_updated', { section: 'marketing', subsection: 'templates' }, arg?.id),
	'marketing/templates/massEditingEmailTemplates': (arg) =>
		record('record_updated', {
			section: 'marketing',
			subsection: 'templates',
			is_bulk: true,
			records_count: arg?.all ? undefined : arg?.id?.length,
		}),
	'marketing/newsletters/createEmailNewsletter': () => record('record_created', { section: 'marketing', subsection: 'campaigns' }),
	'marketing/newsletters/updateEmailNewsletter': (arg) => record('record_updated', { section: 'marketing', subsection: 'campaigns' }, arg?.id),

	// Groups and newsfeed
	'groups/createGroup': () => record('record_created', { section: 'groups', subsection: null }),
	'groups/editGroup': (arg) => record('record_updated', { section: 'groups', subsection: null }, arg?.groupId),
	'postsReducer/createPost': () => record('record_created', { section: 'newsfeed', subsection: null }),

	// Settings: also when the user creates a field or a pipeline from the CRM import
	'crm/funnels/createFunnel': () => configuration('pipeline', 'create'),
	'crm/funnels/replicateFunnel': () => configuration('pipeline', 'create'),
	'crm/funnels/updateFunnel': () => configuration('pipeline', 'update'),
	'crm/funnels/deleteFunnel': () => configuration('pipeline', 'delete'),
	'crm/funnels/createStage': () => configuration('stage', 'create'),
	'crm/funnels/updateStage': () => configuration('stage', 'update'),
	'crm/funnels/deleteStage': () => configuration('stage', 'delete'),
	'crm/fields/createField': () => configuration('custom_field', 'create'),
	'crm/fields/updateField': () => configuration('custom_field', 'update'),
	'crm/fields/deleteField': () => configuration('custom_field', 'delete'),
	'tasks/createTasksField': () => configuration('custom_field', 'create'),
	'tasks/updateTasksField': () => configuration('custom_field', 'update'),
	'tasks/deleteTasksField': () => configuration('custom_field', 'delete'),
	'crm/entities/createEntity': () => configuration('smart_object', 'create'),
	'crm/entities/updateEntity': () => configuration('smart_object', 'update'),
	'crm/entities/deleteEntity': () => configuration('smart_object', 'delete'),

	// Billing
	'auth/activatingDemo': () => ({ event: 'demo_activated', props: { section: 'billing', subsection: null } }),
};

const FULFILLED = '/fulfilled';

export const productAnalyticsMiddleware: Middleware = (api) => (next) => (action: AnyAction) => {
	const result = next(action);
	try {
		if (typeof action?.type !== 'string' || !action.type.endsWith(FULFILLED)) return result;
		// A thunk that was aborted resolves with { aborted: true } instead of rejecting
		if (action.payload?.aborted) return result;
		const type = action.type.slice(0, -FULFILLED.length);
		const describe = handlers[type];
		if (!describe) return result;
		const state = api.getState();
		if (type.startsWith('tasks/') && isOnboardingTourActive(state)) return result;
		const described = describe(action.meta?.arg, action.payload, state);
		if (!described) return result;
		trackProductEvent(described.event, described.props, { id: described.id });
	} catch (e) {
		// Analytics must never affect the product
	}
	return result;
};
