import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { TOKEN_KEY } from '../api/client';
import * as svc from '../api/services';

const AuthContext = createContext(null);
export const useAuth = () => useContext(AuthContext);

const readToken = () => {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
};

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(Boolean(readToken()));

  useEffect(() => {
    if (!readToken()) return;
    svc
      .fetchMe()
      .then((d) => setUser(d.user))
      .catch(() => {
        try { localStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ }
      })
      .finally(() => setLoading(false));
  }, []);

  const saveSession = useCallback(({ token, user: u }) => {
    try { localStorage.setItem(TOKEN_KEY, token); } catch { /* ignore */ }
    setUser(u);
    return u;
  }, []);

  const login = useCallback((email, password) => svc.login({ email, password }).then(saveSession), [saveSession]);
  const signup = useCallback((name, email, password) => svc.signup({ name, email, password }).then(saveSession), [saveSession]);
  const logout = useCallback(() => {
    try { localStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ }
    setUser(null);
  }, []);

  const value = useMemo(() => ({ user, loading, login, signup, logout }), [user, loading, login, signup, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
