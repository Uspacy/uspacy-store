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

export interface ITrackOptions {
	/** The record the event is about: the host sends repeats of the event for it within a few seconds once */
	id?: unknown;
}

declare global {
	interface Window {
		uspacyAnalytics?: { track(event: string, props?: Record<string, unknown>, options?: { id?: unknown }): void };
	}
}

// Every app bundles its own copy of this helper, so repeats are filtered by the host, which is one per page
export const trackProductEvent = (event: ProductEvent, props: IProductEventProps = {}, options?: ITrackOptions) => {
	try {
		window.uspacyAnalytics?.track(event, props, options);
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
