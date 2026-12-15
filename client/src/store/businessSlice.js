import { createSlice } from '@reduxjs/toolkit';

// Which of my businesses the dashboard is showing (null = the first one).
const businessSlice = createSlice({
  name: 'business',
  initialState: { selectedId: null },
  reducers: {
    businessSelected(state, { payload }) {
      state.selectedId = payload;
    },
  },
});

export const { businessSelected } = businessSlice.actions;
export default businessSlice.reducer;
