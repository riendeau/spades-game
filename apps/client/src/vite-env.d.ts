/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SERVER_URL?: string;
}

// Dev-only console/E2E helpers. Assigned only when import.meta.env.DEV.
interface Window {
  __triggerEffect?: (effectId: string, teamId?: 'team1' | 'team2') => void;
  __blipSocket?: () => void;
}
