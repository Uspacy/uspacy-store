import { createSlice, PayloadAction } from '@reduxjs/toolkit';
import { IEntityData } from '@uspacy/sdk/lib/models/crm-entities';
import { ITask } from '@uspacy/sdk/lib/models/tasks';

import { IOnboardingTourMocks, IState, TOnboardingTourScenario } from './types';

const initialState: IState = {
	status: 'idle',
	scenario: null,
	mocks: {
		entities: {},
		timelines: {},
	},
};

const onboardingTourReducer = createSlice({
	name: 'onboardingTour',
	initialState,
	reducers: {
		prepareOnboardingTour: (state, action: PayloadAction<TOnboardingTourScenario>) => {
			state.status = 'preparing';
			state.scenario = action.payload;
		},
		startOnboardingTour: (state, action: PayloadAction<IOnboardingTourMocks>) => {
			state.status = 'active';
			state.mocks = action.payload;
		},
		stopOnboardingTour: () => initialState,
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

export const { prepareOnboardingTour, startOnboardingTour, stopOnboardingTour, updateOnboardingTourEntity, updateOnboardingTourTask } =
	onboardingTourReducer.actions;

export default onboardingTourReducer.reducer;
