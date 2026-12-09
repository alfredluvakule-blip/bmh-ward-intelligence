import type { ReactNode } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider, useAuth } from './auth/AuthProvider'
import { ReferenceDataProvider } from './lib/useReferenceData'
import { isConfigured } from './lib/supabase'
import { can, type Capability } from './lib/permissions'
import { Layout } from './components/Layout'
import { Spinner, Alert } from './components/ui'
import { Login, PendingApproval, ResetPassword } from './pages/Login'
import { DashboardPage } from './pages/Dashboard'
import { UploadPage, WhatsAppImportPage } from './pages/Upload'
import { DocumentsPage } from './pages/Documents'
import { DocumentDetailPage } from './pages/DocumentDetail'
import { DepartmentsPage } from './pages/Departments'
import { AchievementsPage, CensusPage, ChallengesPage, EquipmentPage, FollowUpPage, LongStayPage, PressureSoresPage } from './pages/Modules'
import { AnalysisPage, AssistantPage, ReportsPage } from './pages/Upcoming'
import { UsersPage } from './pages/Users'
import { SettingsPage } from './pages/Settings'

function Guard({ cap, children }: { cap: Capability; children: ReactNode }) {
  const { profile } = useAuth()
  return can(profile, cap) ? <>{children}</> : <Alert tone="red">You do not have permission to open this page.</Alert>
}

function Shell() {
  const { session, profile, loading, signOut, refreshProfile } = useAuth()
  if (loading) return <Spinner label="Starting…" />
  if (!session) {
    return (
      <Routes>
        <Route path="*" element={<Login />} />
      </Routes>
    )
  }
  if (!profile || !profile.active) {
    return <PendingApproval email={session.user.email ?? ''} onSignOut={signOut} onRefresh={refreshProfile} />
  }
  return (
    <ReferenceDataProvider>
      <Routes>
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route element={<Layout />}>
          <Route index element={<DashboardPage />} />
          <Route path="upload" element={<Guard cap="upload"><UploadPage /></Guard>} />
          <Route path="whatsapp" element={<Guard cap="upload"><WhatsAppImportPage /></Guard>} />
          <Route path="documents" element={<DocumentsPage />} />
          <Route path="documents/:id" element={<DocumentDetailPage />} />
          <Route path="departments" element={<DepartmentsPage />} />
          <Route path="achievements" element={<AchievementsPage />} />
          <Route path="challenges" element={<ChallengesPage />} />
          <Route path="follow-up" element={<FollowUpPage />} />
          <Route path="pressure-sores" element={<PressureSoresPage />} />
          <Route path="long-stay" element={<LongStayPage />} />
          <Route path="equipment" element={<EquipmentPage />} />
          <Route path="census" element={<CensusPage />} />
          <Route path="analysis" element={<AnalysisPage />} />
          <Route path="reports" element={<ReportsPage />} />
          <Route path="assistant" element={<AssistantPage />} />
          <Route path="users" element={<Guard cap="manage_users"><UsersPage /></Guard>} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </ReferenceDataProvider>
  )
}

export default function App() {
  if (!isConfigured) {
    return (
      <div className="mx-auto mt-20 max-w-lg p-6">
        <Alert tone="amber">This site is not connected to its database yet. An administrator needs to set <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> (in Vercel: Project → Settings → Environment Variables, then redeploy; locally: in <code>.env.local</code>).</Alert>
      </div>
    )
  }
  return (
    <BrowserRouter>
      <AuthProvider>
        <Shell />
      </AuthProvider>
    </BrowserRouter>
  )
}
