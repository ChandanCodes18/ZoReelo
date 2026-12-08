import React, { createContext, useContext, useState, useEffect } from 'react';
import api from '../api';

const AuthContext = createContext(null);

export const AuthProvider = ({ children }) => {
  const [currentUser, setCurrentUser] = useState(null);
  const [userRole, setUserRole] = useState(null); // 'user' or 'partner'
  const [loading, setLoading] = useState(true);

  // Check login status on app mount
  const checkAuthStatus = async () => {
    try {
      const response = await api.get('/api/auth/me');
      if (response.data && response.data.user) {
        setCurrentUser(response.data.user);
        setUserRole(response.data.role);
      } else {
        setCurrentUser(null);
        setUserRole(null);
      }
    } catch (error) {
      setCurrentUser(null);
      setUserRole(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    checkAuthStatus();
  }, []);

  const loginUser = (user, role) => {
    setCurrentUser(user);
    setUserRole(role);
  };

  const logout = async () => {
    setLoading(true);
    try {
      if (userRole === 'partner') {
        await api.get('/api/auth/food-Partner/logout');
      } else {
        await api.get('/api/auth/user/logout');
      }
    } catch (error) {
      console.error('Logout error:', error);
    } finally {
      setCurrentUser(null);
      setUserRole(null);
      setLoading(false);
    }
  };

  return (
    <AuthContext.Provider value={{ currentUser, userRole, loading, loginUser, logout, checkAuthStatus }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
