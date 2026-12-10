import { createSlice, PayloadAction } from '@reduxjs/toolkit';
import { IEntityData } from '@uspacy/sdk/lib/models/crm-entities';
import { ITask } from '@uspacy/sdk/lib/models/tasks';

import { findOnboardingTourStep, getAdjacentOnboardingTourStep, ONBOARDING_TOUR_STEPS } from './scenarios';
import { IOnboardingProgress, IOnboardingTourMocks, IState, TOnboardingGuideView, TOnboardingTourScenario } from './types';

const initialState: IState = {
	status: 'idle',
	scenario: null,
	stepId: null,
	mocks: {
		entities: {},
		timelines: {},
	},
	progress: {
		checklistScenario: null,
		doneItems: {},
		passedScenarios: [],
		isChecklistHidden: false,
		language: null,
	},
	view: null,
};

const resetTour = ({ progress, view }: IState): IState => ({ ...initialState, progress, view });

const onboardingTourReducer = createSlice({
	name: 'onboardingTour',
	initialState,
	reducers: {
		prepareOnboardingTour: (state, action: PayloadAction<TOnboardingTourScenario>) => {
			state.status = 'preparing';
			state.scenario = action.payload;
			state.stepId = ONBOARDING_TOUR_STEPS[action.payload][0].id;
			state.view = null;
		},
		startOnboardingTour: (state, action: PayloadAction<IOnboardingTourMocks>) => {
			state.status = 'active';
			state.mocks = action.payload;
		},
		stopOnboardingTour: resetTour,
		pauseOnboardingTour: (state) => {
			if (state.status !== 'idle') state.status = 'paused';
		},
		resumeOnboardingTour: (state) => {
			if (state.status === 'paused') state.status = 'preparing';
		},
		goToOnboardingTourStep: (state, action: PayloadAction<string>) => {
			if (findOnboardingTourStep(state.scenario, action.payload)) state.stepId = action.payload;
		},
		nextOnboardingTourStep: (state) => {
			state.stepId = getAdjacentOnboardingTourStep(state.scenario, state.stepId, 1)?.id ?? state.stepId;
		},
		prevOnboardingTourStep: (state) => {
			state.stepId = getAdjacentOnboardingTourStep(state.scenario, state.stepId, -1)?.id ?? state.stepId;
		},
		finishOnboardingTour: (state, action: PayloadAction<TOnboardingGuideView | null>) => {
			const { scenario, progress } = state;
			if (!scenario) return;
			const passedScenarios = progress.passedScenarios.includes(scenario) ? progress.passedScenarios : [...progress.passedScenarios, scenario];
			return {
				...initialState,
				progress: { ...progress, checklistScenario: scenario, passedScenarios, isChecklistHidden: false },
				view: action.payload,
			};
		},
		setOnboardingChecklist: (state, action: PayloadAction<TOnboardingTourScenario>) => {
			state.progress.checklistScenario = action.payload;
			state.progress.isChecklistHidden = false;
		},
		restoreOnboardingProgress: (state, action: PayloadAction<Partial<IOnboardingProgress>>) => {
			state.progress = { ...initialState.progress, ...action.payload };
		},
		openOnboardingView: (state, action: PayloadAction<TOnboardingGuideView>) => {
			state.view = action.payload;
		},
		closeOnboardingView: (state) => {
			state.view = null;
		},
		toggleOnboardingChecklistItem: (state, action: PayloadAction<string>) => {
			const { checklistScenario, doneItems } = state.progress;
			if (!checklistScenario) return;
			const done = doneItems[checklistScenario] || [];
			doneItems[checklistScenario] = done.includes(action.payload) ? done.filter((id) => id !== action.payload) : [...done, action.payload];
		},
		completeOnboardingChecklist: (state) => {
			state.progress.isChecklistHidden = true;
			state.view = 'done';
		},
		hideOnboardingChecklist: (state) => {
			state.progress.isChecklistHidden = true;
		},
		setOnboardingLanguage: (state, action: PayloadAction<string | null>) => {
			state.progress.language = action.payload;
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
	pauseOnboardingTour,
	resumeOnboardingTour,
	goToOnboardingTourStep,
	nextOnboardingTourStep,
	prevOnboardingTourStep,
	finishOnboardingTour,
	setOnboardingChecklist,
	restoreOnboardingProgress,
	openOnboardingView,
	closeOnboardingView,
	toggleOnboardingChecklistItem,
	completeOnboardingChecklist,
	hideOnboardingChecklist,
	setOnboardingLanguage,
	updateOnboardingTourEntity,
	updateOnboardingTourTask,
} = onboardingTourReducer.actions;

export default onboardingTourReducer.reducer;
