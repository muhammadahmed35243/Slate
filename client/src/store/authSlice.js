import { createSlice } from '@reduxjs/toolkit';

// Who is logged in. The tokens stay inside supabase-js and are never copied into Redux.
const authSlice = createSlice({
  name: 'auth',
  initialState: { status: 'loading', user: null }, // loading | in | out
  reducers: {
    sessionChanged(state, { payload: user }) {
      state.status = user ? 'in' : 'out';
      state.user = user;
    },
  },
});

export const { sessionChanged } = authSlice.actions;
export default authSlice.reducer;
