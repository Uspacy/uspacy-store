// Product analytics (PostHog) events shared by every microfrontend.
// The host (container-frontend) owns the PostHog SDK and exposes `window.uspacyAnalytics`; this file only
// names the events and forwards them, so a missing host or a failing SDK never breaks the product.

export type ProductEvent =
	| 'section_viewed'
	| 'record_viewed'
	| 'record_created'
	| 'record_updated'
	| 'comment_created'
	| 'chat_viewed'
	| 'user_invited'
	| 'configuration_changed'
	| 'data_imported'
	| 'data_exported'
	| 'paywall_viewed'
	| 'paywall_cta_clicked'
	| 'checkout_started'
	| 'demo_activated'
	| 'invoice_created';

export type ProductSection =
	| 'crm'
	| 'tasks'
	| 'communication_center'
	| 'analytics'
	| 'automation'
	| 'marketing'
	| 'employees'
	| 'groups'
	| 'newsfeed'
	| 'settings'
	| 'billing';

export type ProductSubsection =
	| 'leads'
	| 'deals'
	| 'contacts'
	| 'companies'
	| 'activities'
	| 'products'
	| 'smart_objects'
	| 'internal_chats'
	| 'external_channels'
	| 'email'
	| 'dashboards'
	| 'reports'
	| 'goals'
	| 'workflows'
	| 'processes'
	| 'templates'
	| 'campaigns'
	| 'forms'
	| 'plan'
	| 'checkout';

export type ConfigurationType = 'pipeline' | 'stage' | 'custom_field' | 'smart_object' | 'permissions';

export interface IProductEventProps {
	section?: ProductSection;
	subsection?: ProductSubsection | null;
	is_bulk?: boolean;
	records_count?: number;
	configuration_type?: ConfigurationType;
	action?: 'create' | 'update' | 'delete';
	[key: string]: unknown;
}

declare global {
	interface Window {
		uspacyAnalytics?: { track(event: string, props?: Record<string, unknown>): void };
	}
}

// One user action can reach analytics twice (a kanban drop saves the fields, then moves the stage; a save right
// after an autosave): the same event for the same record within this window is sent once.
const REPEAT_WINDOW_MS = 5000;
const sentAt = new Map<string, number>();

const isRepeat = (key: string, now: number) => {
	sentAt.forEach((time, sentKey) => {
		if (now - time >= REPEAT_WINDOW_MS) sentAt.delete(sentKey);
	});
	if (sentAt.has(key)) return true;
	sentAt.set(key, now);
	return false;
};

export interface ITrackOptions {
	/** The record the event is about: repeats of the event for it within a few seconds are sent once */
	id?: unknown;
}

export const trackProductEvent = (event: ProductEvent, props: IProductEventProps = {}, { id }: ITrackOptions = {}) => {
	try {
		if (id !== undefined && id !== null && isRepeat(`${event}:${props.section}:${props.subsection}:${id}`, Date.now())) return;
		window.uspacyAnalytics?.track(event, props);
	} catch (e) {
		// Analytics must never affect the product
	}
};

// While the onboarding tour runs, the tasks shown are mocks, not real records
export const isOnboardingTourActive = (state: { onboardingTour?: { status?: string } }) => state?.onboardingTour?.status === 'active';

const CRM_SUBSECTIONS: Record<string, ProductSubsection> = {
	leads: 'leads',
	deals: 'deals',
	contacts: 'contacts',
	companies: 'companies',
	products: 'products',
	// CRM activities are stored as crm tasks
	activities: 'activities',
	tasks: 'activities',
};

// Every custom entity code is a smart object: the spec aggregates them into one subsection
export const getCrmSubsection = (entityCode: string): ProductSubsection => CRM_SUBSECTIONS[entityCode] || 'smart_objects';
