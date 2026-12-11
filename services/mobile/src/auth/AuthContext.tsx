import React, { createContext, useCallback, useContext } from 'react';
import { revokeSession } from '../api/client';
import { endSession } from './token-storage';

interface AuthContextValue {
  /** Rejects if this phone could not forget the session. The user is then still where they were, and can try again. */
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({ logout: async () => {} });

export function AuthProvider({
  children,
  onLogout,
}: {
  children: React.ReactNode;
  onLogout: () => void;
}) {
  const logout = useCallback(async () => {
    // Here first: without a connection, or while something is being renewed, the session ends all the same (SEC-01).
    const ended = await endSession();
    // Then the server, so that it invalidates the refresh token (no cookie on native). Nobody waits for it.
    void revokeSession(ended);
    onLogout();
  }, [onLogout]);

  return <AuthContext.Provider value={{ logout }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}
