import { configureStore } from '@reduxjs/toolkit';
import { combineReducers } from '@reduxjs/toolkit';
import { createTransform, persistReducer, persistStore } from 'redux-persist';
import storage from 'redux-persist/lib/storage';

import authSlice from '@/store/slices/authSlice';
import loanSlice from '@/store/slices/loanSlice';
import wagmiSlice from '@/store/slices/wagmiSlice';

// In-flight flags must never outlive the page. A phone that closed the tab mid-request (e.g. the
// 2026-12-01 outage, when fetchUser hung) saved isLoading: true, and every later visit — signed out
// by then — sat on <Loading /> forever (ProtectedRoute shows it while isLoading && !signed in).
// Stripped on save AND on restore, so phones already holding a stuck flag recover on next open.
type PersistedAuth = Record<string, unknown>;
const dropInFlightAuthFlags = (auth: PersistedAuth): PersistedAuth => ({
   ...auth,
   isLoading: false,
   isSigningOut: false,
   error: null
});
const authInFlightTransform = createTransform<PersistedAuth, PersistedAuth>(dropInFlightAuthFlags, dropInFlightAuthFlags, {
   whitelist: ['auth']
});

const persistConfig = {
   key: 'root',
   storage,
   whitelist: ['auth'], // Only persist auth slice
   transforms: [authInFlightTransform]
};

const rootReducer = combineReducers({
   auth: authSlice,
   loans: loanSlice,
   wagmi: wagmiSlice
});

const persistedReducer = persistReducer(persistConfig, rootReducer);

export const store = configureStore({
   reducer: persistedReducer,
   middleware: (getDefaultMiddleware) =>
      getDefaultMiddleware({
         serializableCheck: {
            ignoredActions: ['persist/PERSIST', 'persist/REHYDRATE']
         }
      }),
   devTools: import.meta.env.MODE !== 'production'
});

export const persistor = persistStore(store);

export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;
