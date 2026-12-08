import React from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

const ProtectedRoute = ({ children, allowedRole }) => {
  const { currentUser, userRole, loading } = useAuth();

  if (loading) {
    return (
      <div style={{
        display: 'flex',
        justifyContent: 'center',
        alignItems: 'center',
        height: '100vh',
        backgroundColor: '#111',
        color: '#fff',
        fontFamily: 'sans-serif'
      }}>
        <h2>Checking credentials...</h2>
      </div>
    );
  }

  if (!currentUser) {
    // If user is trying to access partner routes, redirect to partner login, else user login
    const redirectPath = allowedRole === 'partner' ? '/food-partner/login' : '/user/login';
    return <Navigate to={redirectPath} replace />;
  }

  if (allowedRole && userRole !== allowedRole) {
    return <Navigate to="/" replace />;
  }

  return children;
};

export default ProtectedRoute;
