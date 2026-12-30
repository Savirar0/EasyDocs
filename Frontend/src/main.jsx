import './index.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import Boards from './pages/Boards'
import { AuthProvider } from './context/AuthContext.jsx'
import { useAuth } from './context/auth'
import { createBrowserRouter, RouterProvider, Navigate, Outlet } from 'react-router-dom'
import Login from './pages/Login'
import Dashboard from './pages/Dashboard'
import CompanyRegistration from './pages/CompanyRegistration'

const ProtectedRoutes = () => {
  const { isAuthenticated, isAuthReady } = useAuth();

  if (!isAuthReady) return null;
  if (!isAuthenticated) return <Navigate to="/login" replace />;

  return <Outlet />;
}

const PublicOnlyRoute = ({ children }) => {
  const { isAuthenticated } = useAuth();
  if (isAuthenticated) return <Navigate to="/dashboard" replace />;
  return children;
};

const router = createBrowserRouter([
  {index: true, element:
    <PublicOnlyRoute>
      <Login />
    </PublicOnlyRoute>
  },
  {path: "/login", element:
    <PublicOnlyRoute>
      <Login />
    </PublicOnlyRoute>
  },
  {path: "/registration", element: <CompanyRegistration />},
  {
    element: <ProtectedRoutes />,
    children: [
      {
        element: <App />,
        children:[
          {path: "/dashboard", element: <Dashboard />},
          {path: "/boards", element: <Boards />},
        ]
      }
    ]
  }

]);

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <AuthProvider>
      <RouterProvider router={router} />
    </AuthProvider>
  </StrictMode>,
)
