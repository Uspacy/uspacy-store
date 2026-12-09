import { combineReducers, configureStore } from '@reduxjs/toolkit';

import analytics from './analytics';
import announcers from './announcers';
import apps from './apps';
import auth from './auth';
import automations from './automations';
import bookings from './bookings';
import crm from './crm';
import crmCalls from './crmCalls';
import crmCompanies from './crmCompanies';
import crmContacts from './crmContacts';
import crmDeals from './crmDeals';
import dealsFunnel from './crmDealsFunnel';
import dealsStages from './crmDealsStages';
import crmDocumentTemplates from './crmDocumentTemplates';
import crmEntities from './crmEntities';
import crmLeads from './crmLeads';
import leadsFunnel from './crmLeadsFunnel';
import leadsStages from './crmLeadsStages';
import crmProducts from './crmProducts';
import crmProductsCategory from './crmProductsCategory';
import crmProductsTaxes from './crmProductsTaxes';
import crmProductsUnit from './crmProductsUnit';
import crmRequisite from './crmRequisite';
import crmTasks from './crmTasks';
import departments from './departments';
import drawers from './drawers';
import drawersManagement from './drawersManagement';
import email from './email';
import eventBuffer from './eventBuffer';
import files from './files';
import forms from './forms';
import groups from './groups';
import history from './history';
import marketing from './marketing';
import mentions from './mentions';
import messengerReducer from './messenger';
import migrationsReducer from './migrations';
import newsfeed from './newsfeed';
import notifications from './notifications';
import oauthClients from './oauthClients';
import onboardingTour from './onboardingTour';
import pageTitle from './pageTitle';
import { productAnalyticsMiddleware } from './productAnalyticsMiddleware';
import profile from './profile';
import reindex from './reindex';
import roles from './roles';
import settings from './settings';
import { startupCacheMiddleware } from './startupCacheMiddleware';
import tasks from './tasks';
import tasksStages from './tasksStages';
import tasksTimer from './tasksTimer';
import transferOfCases from './transferOfCases';
import trash from './trash';
import users from './users';
import webhooks from './webhooks';
import widgets from './widgets';
import workflows from './workflows';

const rootReducer = combineReducers({
	apps,
	auth,
	dealsFunnel,
	leadsFunnel,
	dealsStages,
	leadsStages,
	departments,
	email,
	files,
	groups,
	notifications,
	profile,
	roles,
	tasks,
	tasksStages,
	tasksTimer,
	users,
	webhooks,
	oauthClients,
	newsfeed,
	migrationsReducer,
	messengerReducer,
	automations,
	drawersManagement,
	crmEntities,
	crmCalls,
	crmCompanies,
	crmContacts,
	crmDeals,
	crmLeads,
	crmTasks,
	crmProducts,
	crmProductsCategory,
	crmProductsTaxes,
	crmProductsUnit,
	crmDocumentTemplates,
	crmRequisite,
	history,
	settings,
	crm,
	announcers,
	analytics,
	forms,
	bookings,
	transferOfCases,
	marketing,
	trash,
	workflows,
	drawers,
	eventBuffer,
	widgets,
	pageTitle,
	reindex,
	mentions,
	onboardingTour,
});

export const setupStore = () => {
	return configureStore({
		reducer: rootReducer,
		middleware: (getDefaultMiddleware) =>
			getDefaultMiddleware({
				serializableCheck: false,
			}).concat(startupCacheMiddleware, productAnalyticsMiddleware),
	});
};

export type RootState = ReturnType<typeof rootReducer>;
export type AppStore = ReturnType<typeof setupStore>;
export type AppDispatch = AppStore['dispatch'];
