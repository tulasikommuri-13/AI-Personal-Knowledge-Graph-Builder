import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { CardSkeleton } from '../ui/Feedback';

export function ProtectedRoute() {
  const { token, loading } = useAuth();

  if (loading) {
    return (
      <div className="mx-auto flex min-h-[100svh] max-w-xl flex-col justify-center gap-4 px-5 py-12">
        <p className="text-[16px] font-medium text-blue-800">Checking your Knovi-AI session…</p>
        <CardSkeleton lines={3} />
      </div>
    );
  }

  if (!token) {
    return <Navigate to="/login" replace />;
  }

  return <Outlet />;
}
