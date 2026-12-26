import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import Loader from './Loader';
import EmptyState from './EmptyState';

/** Client-side guard for UX only. The server enforces auth and roles on every API call. */
export default function ProtectedRoute({ roles, children }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <Loader label="Checking your session…" />;
  if (!user) return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  if (roles && !roles.includes(user.role)) {
    return (
      <div className="container">
        <EmptyState icon="🚫" title="Admins only">
          Your account does not have access to this page.
        </EmptyState>
      </div>
    );
  }
  return children;
}
