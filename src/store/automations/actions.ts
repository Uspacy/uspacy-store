import { createAsyncThunk } from '@reduxjs/toolkit';
import { uspacySdk } from '@uspacy/sdk';
import { IAutomation } from '@uspacy/sdk/lib/models/automations';
import { IErrorsAxiosResponse } from '@uspacy/sdk/lib/models/errors';

export const fetchAutomations = createAsyncThunk(
	'automations/fetchAutomations',
	async (
		{ page, list, search, sortBy, sortOrder }: { page: number; list?: number; search?: string; sortBy?: string; sortOrder?: 'asc' | 'desc' },
		thunkAPI,
	) => {
		try {
			const res = await uspacySdk.automationsService.getAutomations(page, list, search, sortBy, sortOrder);
			return res.data;
		} catch (e) {
			return thunkAPI.rejectWithValue('Failure');
		}
	},
);

// a plain id keeps the executions of the automation running, the object form can cancel them as well
export const deleteAutomation = createAsyncThunk(
	'automations/deleteAutomations',
	async (params: number | { id: number; cancelExecutions?: boolean }, thunkAPI) => {
		const { id, cancelExecutions } = typeof params === 'number' ? { id: params, cancelExecutions: undefined } : params;

		try {
			await uspacySdk.automationsService.deleteAutomation(id, cancelExecutions);

			return id;
		} catch (e) {
			return thunkAPI.rejectWithValue('Failure');
		}
	},
);

export const toggleAutomation = createAsyncThunk(
	'automations/toggleAutomation',
	async ({ id, body }: { id: number; body: IAutomation }, thunkAPI) => {
		try {
			await uspacySdk.automationsService.toggleAutomation(id, body);
			return id;
		} catch (e) {
			return thunkAPI.rejectWithValue((e as IErrorsAxiosResponse)?.response?.data || 'Failure');
		}
	},
);
