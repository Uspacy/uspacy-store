import { createAsyncThunk } from '@reduxjs/toolkit';
import { uspacySdk } from '@uspacy/sdk';

import { emulateLoading, getOnboardingTourMocks, toMockResponse } from '../onboardingTour/helpers';

export const getForms = createAsyncThunk('forms/getForms', async (params: Record<string, string | number> | undefined, { getState }) => {
	try {
		const mockForms = (await getOnboardingTourMocks(getState))?.forms;
		if (mockForms) return emulateLoading(toMockResponse(mockForms, params?.page));

		const res = (await uspacySdk.resourcesService.getResources('form', params)).data;
		return { data: res.data, meta: res.meta };
	} catch (e) {
		return e;
	}
});
