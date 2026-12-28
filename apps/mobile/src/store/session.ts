import { create } from 'zustand';

interface SessionState {
  status: 'starting' | 'signed-out' | 'signed-in';
  setStatus: (status: SessionState['status']) => void;
}

/** Whether someone is signed in. Tokens live in the API client and secure storage, not here. */
export const useSession = create<SessionState>()((set) => ({
  status: 'starting',
  setStatus: (status) => {
    set({ status });
  },
}));
