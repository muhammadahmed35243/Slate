import { createSlice, nanoid } from '@reduxjs/toolkit';

const toastSlice = createSlice({
  name: 'toasts',
  initialState: [],
  reducers: {
    toastAdded: {
      reducer: (state, { payload }) => { state.push(payload); },
      prepare: (kind, message) => ({ payload: { id: nanoid(), kind, message } }),
    },
    toastRemoved: (state, { payload: id }) => state.filter((t) => t.id !== id),
  },
});

export const { toastAdded, toastRemoved } = toastSlice.actions;
export default toastSlice.reducer;
