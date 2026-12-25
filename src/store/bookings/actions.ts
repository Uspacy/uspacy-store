import { createAsyncThunk } from '@reduxjs/toolkit';
import { uspacySdk } from '@uspacy/sdk';

// the page of bookings has no pagination, the backend returns 20 of them by default
const BOOKINGS_LIMIT = 1000;

export const getBookings = createAsyncThunk('booking/getBookings', async (_, thunkAPI) => {
	try {
		const res = (await uspacySdk.resourcesService.getResources('calendar', { list: BOOKINGS_LIMIT })).data;
		return res;
	} catch (e) {
		return thunkAPI.rejectWithValue(e);
	}
});
