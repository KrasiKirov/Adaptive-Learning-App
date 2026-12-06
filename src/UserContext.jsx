// UserContext.js
import React, { createContext, useState, useContext } from 'react';
import { Navigate, Outlet } from 'react-router-dom';

const STORAGE_KEY = 'user';

const UserContext = createContext(null);

export const useUser = () => useContext(UserContext);

function loadUser() {
  try {
    return JSON.parse(sessionStorage.getItem(STORAGE_KEY));
  } catch {
    return null;
  }
}

// The logged-in user and their login token. Kept in sessionStorage so a page
// refresh doesn't log you out; closing the tab does.
export const UserProvider = ({ children }) => {
  const [user, setUserState] = useState(loadUser);

  const setUser = (next) => {
    if (next) {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } else {
      sessionStorage.removeItem(STORAGE_KEY);
    }
    setUserState(next);
  };

  return (
    <UserContext.Provider value={{ user, setUser }}>
      {children}
    </UserContext.Provider>
  );
};

// Wraps routes that need a login; sends everyone else to /login.
export const RequireAuth = () => {
  const { user } = useUser();
  return user?.token ? <Outlet /> : <Navigate to="/login" replace />;
};
