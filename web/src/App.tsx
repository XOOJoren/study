import { Navigate, Route, Routes } from 'react-router'
import AppLayout from './auth/AppLayout.tsx'
import RequireAdmin from './auth/RequireAdmin.tsx'
import RequireAuth from './auth/RequireAuth.tsx'
import LoginPage from './pages/login/login.tsx'
import MembersPage from './pages/members/members.tsx'
import NotFoundPage from './pages/not-found/not-found.tsx'
import ProfilePage from './pages/profile/profile.tsx'

// The root component: which screen belongs to which URL (design memo, Appendix A).
//   /login                public
//   /profile              any signed-in user (UC3): the Member dashboard
//   /members              Admins only (UC4, UC7, UC8): the Admin dashboard
//   /members/:id/edit     Admins only (UC5, UC6): the member list with the edit modal open
// The guards only decide what to show. The Go API checks the session and the role on
// every request itself (memo section 6).
export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/profile" replace />} />
      <Route path="/login" element={<LoginPage />} />
      <Route element={<RequireAuth />}>
        <Route element={<AppLayout />}>
          <Route path="/profile" element={<ProfilePage />} />
          <Route element={<RequireAdmin />}>
            {/* The edit modal is a child route with no screen of its own: the list stays mounted
                and MembersPage opens the modal from the URL. */}
            <Route path="/members" element={<MembersPage />}>
              <Route path=":id/edit" element={null} />
            </Route>
          </Route>
        </Route>
      </Route>
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  )
}
