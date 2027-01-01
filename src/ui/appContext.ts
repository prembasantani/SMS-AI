import { createContext, useContext } from 'react';

export interface AppCtx {
  finishOnboarding: () => void;
}

export const AppContext = createContext<AppCtx>({ finishOnboarding: () => undefined });

export function useApp(): AppCtx {
  return useContext(AppContext);
}
