import { createAsyncThunk } from '@reduxjs/toolkit';
import { uspacySdk } from '@uspacy/sdk';

export const BOOKINGS_PER_PAGE = 20;

/** Without a page it loads the list from the start, with a page it adds the page to the list */
export const getBookings = createAsyncThunk('booking/getBookings', async (page: number | undefined, thunkAPI) => {
	try {
		const res = (await uspacySdk.resourcesService.getResources('calendar', { page: page ?? 1, list: BOOKINGS_PER_PAGE })).data;
		return res;
	} catch (e) {
		return thunkAPI.rejectWithValue(e);
	}
});
