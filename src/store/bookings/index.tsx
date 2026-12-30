import { createSlice, PayloadAction } from '@reduxjs/toolkit';
import { ECreateEntity, IBooking } from '@uspacy/sdk/lib/models/booking';
import { IResource } from '@uspacy/sdk/lib/models/resources';

import { prepareResourceInToBooking } from '../../helpers/prepareData';
import { BOOKINGS_PER_PAGE, getBookings } from './actions';
import { IBookingMeta, IState, SecondLevelKeys, ThirdLevelKeys, UpdateBookingPayload } from './types';

const initialBookingState: IBooking = {
	general: {
		name: '',
		description: '',
		duration: {
			value: 30,
			customTime: null,
		},
		coffeeBreak: {
			value: 15,
			customTime: null,
		},
		timezone: '',
		emailReminder: {
			value: 30,
			customTime: null,
		},
		calendarReminder: {
			value: 10,
			customTime: null,
		},
		type: 'task',
		participants: [],
		showPicture: true,
		canEditOthers: true,
		responsible: null,
	},
	userData: {
		formName: '',
		entity: ECreateEntity.activity,
		source: '',
		fields: [],
		language: 'en',
	},
	meetHours: {
		active: true,
		values: [],
	},
	additionalRestrictions: {
		specialDays: [],
		daysBeforeEvent: {
			active: true,
			value: 60,
		},
		hoursBeforeEvent: {
			active: true,
			value: 4,
		},
		maxMeetingsPerDay: {
			active: false,
			value: 0,
			considerEventsInSpace: true,
		},
	},
};

const initialState: IState = {
	booking: initialBookingState,
	invalidBookingFields: [],
	bookingList: [],
	loading: false,
	nextPageRequestId: null,
	loadingDetail: false,
	meta: {
		currentPage: 0,
		total: 0,
		totalActiveByPortal: 0,
		totalActiveForUser: 0,
		totalPages: 0,
	},
};

interface PageRequestMeta {
	arg?: number;
	requestId: string;
}

/**
 * Adding and removing a booking moves the rest of them between the pages of the backend,
 * so the next page is counted from the bookings that are already in the list
 */
const getPages = (loaded: number, total: number, currentPage: number): Pick<IBookingMeta, 'currentPage' | 'totalPages'> => {
	const totalPages = Math.ceil(total / BOOKINGS_PER_PAGE);
	return {
		totalPages,
		currentPage: loaded >= total ? totalPages : Math.min(currentPage, Math.floor(loaded / BOOKINGS_PER_PAGE)),
	};
};

const bookingsReducer = createSlice({
	name: 'bookingsReducer',
	initialState,
	reducers: {
		updateBooking: <T extends keyof IBooking, K extends SecondLevelKeys<IBooking, T>, L extends ThirdLevelKeys<IBooking, T, K>>(
			state,
			action: PayloadAction<UpdateBookingPayload<T, K, L>>,
		) => {
			const { keyFirstLevel, keySecondLevel, keyThirdLevel, value } = action.payload;
			switch (true) {
				case !!keyThirdLevel && !!keySecondLevel: {
					state.booking = {
						...state.booking,
						[keyFirstLevel]: {
							...state.booking[keyFirstLevel],
							[keySecondLevel]: {
								...state.booking[keyFirstLevel][keySecondLevel],
								...value,
							},
						},
					};
					break;
				}
				default: {
					state.booking = {
						...state.booking,
						[keyFirstLevel]: {
							...state.booking[keyFirstLevel],
							[keySecondLevel]: value,
						},
					};
					break;
				}
			}
		},
		setBookingData: (state, action: PayloadAction<Partial<IBooking>>) => {
			state.booking = {
				...state.booking,
				...action.payload,
			};
		},
		clearBooking: (state) => {
			state.booking = initialBookingState;
		},
		addBooking: (state, action: PayloadAction<IBooking>) => {
			// the list comes from the backend sorted from the newest
			state.bookingList.unshift(action.payload);
			state.nextPageRequestId = null;
			const total = state.meta.total + 1;
			state.meta = {
				...state.meta,
				...getPages(state.bookingList.length, total, state.meta.currentPage),
				total,
				totalActiveByPortal: state.meta.totalActiveByPortal + 1,
				totalActiveForUser: state.meta.totalActiveForUser + 1,
			};
		},
		removeBooking: {
			// an admin can remove a booking of a colleague, it is not one of their own active bookings
			prepare: (id: IBooking['id'], isOwner = true) => ({ payload: id, meta: { isOwner } }),
			reducer: (state, action: PayloadAction<IBooking['id'], string, { isOwner: boolean } | undefined>) => {
				// a booking opened by a link may be on a page that is not loaded yet
				const removedBooking = [...state.bookingList, state.booking].find((booking) => booking.id === action.payload);
				if (!removedBooking) return;

				// an app built with an older version of the store sends the action without the meta
				const isOwner = action.meta?.isOwner ?? true;
				const removedActive = removedBooking.active ? 1 : 0;
				state.bookingList = state.bookingList.filter((booking) => booking.id !== action.payload);
				state.nextPageRequestId = null;
				const total = state.meta.total - 1;
				state.meta = {
					...state.meta,
					...getPages(state.bookingList.length, total, state.meta.currentPage),
					total,
					totalActiveByPortal: state.meta.totalActiveByPortal - removedActive,
					totalActiveForUser: state.meta.totalActiveForUser - (isOwner ? removedActive : 0),
				};
			},
		},
		setLoadingDetail: (state, action: PayloadAction<boolean>) => {
			state.loadingDetail = action.payload;
		},
		updateBookingInList: (state, action: PayloadAction<{ booking: IBooking; isChangeActive?: boolean; isOwner?: boolean }>) => {
			const { booking, isChangeActive, isOwner = true } = action.payload;
			const bookingIndex = state.bookingList.findIndex((it) => it.id === booking.id);
			// the counters change even for a booking on a page that is not loaded yet
			if (bookingIndex !== -1) state.bookingList[bookingIndex] = booking;

			if (isChangeActive) {
				const change = booking.active ? 1 : -1;
				state.nextPageRequestId = null;
				state.meta = {
					...state.meta,
					totalActiveByPortal: state.meta.totalActiveByPortal + change,
					totalActiveForUser: state.meta.totalActiveForUser + (isOwner ? change : 0),
				};
			}
		},
		setInvalidBookingFields: (state, action: PayloadAction<unknown[]>) => {
			state.invalidBookingFields = action.payload;
		},
	},
	extraReducers: {
		[getBookings.fulfilled.type]: (state, action: PayloadAction<{ data: IResource[]; meta: IBookingMeta }, string, PageRequestMeta>) => {
			const { data, meta } = action.payload;
			const bookings = Array.isArray(data) ? data.map((resource) => prepareResourceInToBooking(resource)) : [];

			if (!action.meta.arg) {
				state.loading = false;
				state.bookingList = bookings;
				state.meta = meta;
				return;
			}

			// the list was changed or loaded again during the request, so its page and counters are out of date
			if (action.meta.requestId !== state.nextPageRequestId) return;

			state.nextPageRequestId = null;
			const loadedIds = new Set(state.bookingList.map(({ id }) => id));
			state.bookingList.push(...bookings.filter(({ id }) => !loadedIds.has(id)));
			state.meta = meta;
		},
		[getBookings.pending.type]: (state, action: PayloadAction<undefined, string, PageRequestMeta>) => {
			const { arg: page, requestId } = action.meta;
			state.nextPageRequestId = page ? requestId : null;
			if (!page) state.loading = true;
		},
		[getBookings.rejected.type]: (state, action: PayloadAction<unknown, string, PageRequestMeta>) => {
			const { arg: page, requestId } = action.meta;
			if (!page) state.loading = false;
			else if (requestId === state.nextPageRequestId) state.nextPageRequestId = null;
		},
	},
});

export const {
	updateBooking,
	clearBooking,
	addBooking,
	removeBooking,
	setBookingData,
	setLoadingDetail,
	updateBookingInList,
	setInvalidBookingFields,
} = bookingsReducer.actions;
export default bookingsReducer.reducer;
