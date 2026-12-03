import {
  configureStore,
  createSlice,
  type PayloadAction,
} from "@reduxjs/toolkit";
import type { Frame, State } from "../../shared/schemas/ipc";
const slice = createSlice({
  name: "terminal",
  initialState: { snapshot: null, frame: null } as {
    snapshot: State | null;
    frame: Frame | null;
  },
  reducers: {
    snapshot: (state, action: PayloadAction<State>) => {
      state.snapshot = action.payload;
    },
    frame: (state, action: PayloadAction<Frame | null>) => {
      state.frame = action.payload;
    },
  },
});
export const store = configureStore({ reducer: { terminal: slice.reducer } });
export const terminal = slice.actions;
export type RootState = ReturnType<typeof store.getState>;
