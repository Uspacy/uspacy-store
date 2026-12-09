import { createSlice, PayloadAction } from '@reduxjs/toolkit';
import { IEntityData } from '@uspacy/sdk/lib/models/crm-entities';
import { ITask } from '@uspacy/sdk/lib/models/tasks';

import { findOnboardingTourStep, getAdjacentOnboardingTourStep, ONBOARDING_TOUR_STEPS } from './scenarios';
import { IOnboardingTourMocks, IState, TOnboardingTourScenario, TSavedOnboardingChecklist } from './types';

const initialState: IState = {
	status: 'idle',
	scenario: null,
	stepId: null,
	mocks: {
		entities: {},
		timelines: {},
	},
	checklist: {
		scenario: null,
		done: [],
		hidden: false,
		isOpen: false,
	},
};

const onboardingTourReducer = createSlice({
	name: 'onboardingTour',
	initialState,
	reducers: {
		prepareOnboardingTour: (state, action: PayloadAction<TOnboardingTourScenario>) => {
			state.status = 'preparing';
			state.scenario = action.payload;
			state.stepId = ONBOARDING_TOUR_STEPS[action.payload][0].id;
		},
		startOnboardingTour: (state, action: PayloadAction<IOnboardingTourMocks>) => {
			state.status = 'active';
			state.mocks = action.payload;
		},
		stopOnboardingTour: (state) => ({ ...initialState, checklist: state.checklist }),
		goToOnboardingTourStep: (state, action: PayloadAction<string>) => {
			if (findOnboardingTourStep(state.scenario, action.payload)) state.stepId = action.payload;
		},
		nextOnboardingTourStep: (state) => {
			state.stepId = getAdjacentOnboardingTourStep(state.scenario, state.stepId, 1)?.id ?? state.stepId;
		},
		prevOnboardingTourStep: (state) => {
			state.stepId = getAdjacentOnboardingTourStep(state.scenario, state.stepId, -1)?.id ?? state.stepId;
		},
		startOnboardingChecklist: (state, action: PayloadAction<TOnboardingTourScenario>) => {
			state.checklist = { ...initialState.checklist, scenario: action.payload };
		},
		restoreOnboardingChecklist: (state, action: PayloadAction<TSavedOnboardingChecklist | null>) => {
			state.checklist = { ...initialState.checklist, ...action.payload };
		},
		openOnboardingChecklist: (state, action: PayloadAction<TOnboardingTourScenario | undefined>) => {
			if (action.payload && action.payload !== state.checklist.scenario)
				state.checklist = { ...initialState.checklist, scenario: action.payload };
			state.checklist.isOpen = true;
		},
		closeOnboardingChecklist: (state) => {
			state.checklist.isOpen = false;
		},
		hideOnboardingChecklist: (state) => {
			state.checklist.hidden = true;
		},
		toggleOnboardingChecklistItem: (state, action: PayloadAction<string>) => {
			const { done } = state.checklist;
			state.checklist.done = done.includes(action.payload) ? done.filter((id) => id !== action.payload) : [...done, action.payload];
		},
		updateOnboardingTourEntity: (state, action: PayloadAction<{ entityCode: string; data: Partial<IEntityData> & Pick<IEntityData, 'id'> }>) => {
			const { entityCode, data } = action.payload;
			if (!state.mocks.entities[entityCode]) return;
			state.mocks.entities[entityCode] = state.mocks.entities[entityCode].map((item) => (item.id === data.id ? { ...item, ...data } : item));
		},
		updateOnboardingTourTask: (state, action: PayloadAction<Partial<ITask> & Pick<ITask, 'id'>>) => {
			if (!state.mocks.tasks) return;
			state.mocks.tasks = state.mocks.tasks.map((task) => (task.id === action.payload.id ? { ...task, ...action.payload } : task));
		},
	},
});

export const {
	prepareOnboardingTour,
	startOnboardingTour,
	stopOnboardingTour,
	goToOnboardingTourStep,
	nextOnboardingTourStep,
	prevOnboardingTourStep,
	startOnboardingChecklist,
	restoreOnboardingChecklist,
	openOnboardingChecklist,
	closeOnboardingChecklist,
	hideOnboardingChecklist,
	toggleOnboardingChecklistItem,
	updateOnboardingTourEntity,
	updateOnboardingTourTask,
} = onboardingTourReducer.actions;

export default onboardingTourReducer.reducer;
