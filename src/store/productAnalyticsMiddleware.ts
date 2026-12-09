import type { AnyAction, Middleware } from '@reduxjs/toolkit';

import { ConfigurationType, getCrmSubsection, IProductEventProps, ProductEvent, trackProductEvent } from '../helpers/productAnalytics';

// Turns successful (`fulfilled`) record and settings thunks into product analytics events, so every microfrontend
// that saves through the store is covered in one place. Writes that bypass the store are tracked where they happen.

type Describe = (arg, payload, state) => { event: ProductEvent; props: IProductEventProps; id?: unknown } | null;

// One user action often dispatches several thunks for the same record (a kanban drop that saves fields, then moves;
// autosaves of a dashboard layout or an email template). Repeats within this window count as one event.
const REPEAT_WINDOW_MS = 30000;

const TASK_STATUS_EDITS = ['start', 'stop', 'ready', 'restart'];

const crm = (event: ProductEvent, arg): IProductEventProps & { event: ProductEvent } => ({
	event,
	section: 'crm',
	subsection: getCrmSubsection(arg?.entityCode),
});

const bulkCount = (ids: unknown[], exceptIds: unknown[], all: boolean, total: number) =>
	all ? (typeof total === 'number' ? Math.max(total - (exceptIds?.length || 0), 0) : undefined) : ids?.length;

const configuration = (configurationType: ConfigurationType, action: 'create' | 'update' | 'delete'): ReturnType<Describe> => ({
	event: 'configuration_changed',
	props: { section: 'settings', subsection: null, configuration_type: configurationType, action },
});

const record = (event: ProductEvent, props: IProductEventProps, id?: unknown): ReturnType<Describe> => ({ event, props, id });

const isTask = (arg) => !arg?.type || arg.type === 'task';

const handlers: Record<string, Describe> = {
	// CRM records: leads, deals, contacts, companies, activities, products, smart objects
	'crm/items/createEntityItem': (arg, payload) => {
		const { event, ...props } = crm('record_created', arg);
		return record(event, props, payload?.id);
	},
	'crm/items/updateEntityItem': (arg) => {
		const { event, ...props } = crm('record_updated', arg);
		return record(event, props, arg?.data?.id);
	},
	'crm/items/moveItemFromStageToStage': (arg) => {
		const { event, ...props } = crm('record_updated', arg);
		return record(event, props, arg?.entityId);
	},
	'crm/items/massItemsEditing': (arg, _payload, state) => {
		const { event, ...props } = crm('record_updated', arg);
		const total = state?.crm?.items?.[arg?.entityCode]?.meta?.total;
		return record(event, { ...props, is_bulk: true, records_count: bulkCount(arg?.entityIds, arg?.exceptIds, arg?.all, total) });
	},

	// Tasks (templates share these thunks and are not tracked)
	'tasks/createTask': (arg, payload) => (isTask(arg) ? record('record_created', { section: 'tasks', subsection: null }, payload?.id) : null),
	'tasks/replicateTask': (arg, payload) => record('record_created', { section: 'tasks', subsection: null }, payload?.id),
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
	'analytics/createReport': (_arg, payload) => record('record_created', { section: 'analytics', subsection: 'reports' }, payload?.id),
	'analytics/updateReport': (arg) => record('record_updated', { section: 'analytics', subsection: 'reports' }, arg?.id),
	'analytics/createGoal': (_arg, payload) => record('record_created', { section: 'analytics', subsection: 'goals' }, payload?.id),
	'analytics/updateGoal': (arg) => record('record_updated', { section: 'analytics', subsection: 'goals' }, arg?.id),
	'analytics/createDashboard': (_arg, payload) => record('record_created', { section: 'analytics', subsection: 'dashboards' }, payload?.id),
	'analytics/updateDashboard': (arg) => record('record_updated', { section: 'analytics', subsection: 'dashboards' }, arg?.id),

	// Marketing
	'marketing/templates/createEmailTemplate': (_arg, payload) =>
		record('record_created', { section: 'marketing', subsection: 'templates' }, payload?.id),
	'marketing/templates/updateEmailTemplate': (arg) => record('record_updated', { section: 'marketing', subsection: 'templates' }, arg?.id),
	'marketing/templates/massEditingEmailTemplates': (arg) =>
		record('record_updated', {
			section: 'marketing',
			subsection: 'templates',
			is_bulk: true,
			records_count: arg?.all ? undefined : arg?.id?.length,
		}),
	'marketing/newsletters/createEmailNewsletter': (_arg, payload) =>
		record('record_created', { section: 'marketing', subsection: 'campaigns' }, payload?.id),
	'marketing/newsletters/updateEmailNewsletter': (arg) => record('record_updated', { section: 'marketing', subsection: 'campaigns' }, arg?.id),

	// Groups and newsfeed
	'groups/createGroup': (_arg, payload) => record('record_created', { section: 'groups', subsection: null }, payload?.id),
	'groups/editGroup': (arg) => record('record_updated', { section: 'groups', subsection: null }, arg?.groupId),
	'postsReducer/createPost': (_arg, payload) => record('record_created', { section: 'newsfeed', subsection: null }, payload?.id),

	// Settings (note: CRM import also creates fields and stages through these thunks)
	'crm/funnels/createFunnel': () => configuration('pipeline', 'create'),
	'crm/funnels/replicateFunnel': () => configuration('pipeline', 'create'),
	'crm/funnels/updateFunnel': () => configuration('pipeline', 'update'),
	'crm/funnels/deleteFunnel': () => configuration('pipeline', 'delete'),
	'crm/funnels/createStage': () => configuration('stage', 'create'),
	'crm/funnels/updateStage': () => configuration('stage', 'update'),
	'crm/funnels/deleteStage': () => configuration('stage', 'delete'),
	'crm/fields/createField': () => configuration('custom_field', 'create'),
	'crm/fields/updateField': () => configuration('custom_field', 'update'),
	'crm/fields/updateListValues': () => configuration('custom_field', 'update'),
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
const lastSent = new Map<string, number>();

const isRepeat = (key: string) => {
	const now = Date.now();
	const last = lastSent.get(key);
	lastSent.set(key, now);
	if (lastSent.size > 500) lastSent.clear();
	return last !== undefined && now - last < REPEAT_WINDOW_MS;
};

export const productAnalyticsMiddleware: Middleware = (api) => (next) => (action: AnyAction) => {
	const result = next(action);
	try {
		if (typeof action?.type !== 'string' || !action.type.endsWith(FULFILLED)) return result;
		// A thunk that was aborted resolves with { aborted: true } instead of rejecting
		if (action.payload?.aborted) return result;
		const describe = handlers[action.type.slice(0, -FULFILLED.length)];
		if (!describe) return result;
		const described = describe(action.meta?.arg, action.payload, api.getState());
		if (!described) return result;
		const { event, props, id } = described;
		if (id !== undefined && id !== null && isRepeat(`${event}:${props.section}:${props.subsection}:${id}`)) return result;
		trackProductEvent(event, props);
	} catch (e) {
		// Analytics must never affect the product
	}
	return result;
};
