import { useState } from 'react'
import { NavLink, Outlet } from 'react-router-dom'
import { LogOut, Menu, X, HeartPulse } from 'lucide-react'
import clsx from 'clsx'
import { NAV, NAV_GROUPS } from './nav'
import { NotificationBell } from './NotificationBell'
import { useAuth } from '../auth/AuthProvider'
import { can } from '../lib/permissions'
import { ROLE_LABELS } from '../lib/labels'
import { useReferenceData } from '../lib/useReferenceData'

export function Layout() {
  const { profile, signOut } = useAuth()
  const { deptById } = useReferenceData()
  const [open, setOpen] = useState(false)
  const items = NAV.filter((n) => !n.requires || can(profile, n.requires))
  const dept = profile?.department_id ? deptById.get(profile.department_id)?.name : null

  const sidebar = (
    <nav className="flex h-full flex-col">
      <div className="flex items-center gap-2 px-4 py-4">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-700 text-white"><HeartPulse className="h-5 w-5" /></div>
        <div className="leading-tight">
          <p className="text-sm font-semibold text-white">BMH Ward Intelligence</p>
          <p className="text-[11px] text-teal-200">Benjamin Mkapa Hospital</p>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto px-2 pb-4">
        {NAV_GROUPS.map((g) => {
          const group = items.filter((i) => i.group === g)
          if (!group.length) return null
          return (
            <div key={g} className="mt-3">
              <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-teal-300/70">{g}</p>
              {group.map((i) => (
                <NavLink key={i.to} to={i.to} end={i.to === '/'} onClick={() => setOpen(false)}
                  className={({ isActive }) => clsx('flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm',
                    isActive ? 'bg-white/15 font-medium text-white' : 'text-teal-100 hover:bg-white/10 hover:text-white')}>
                  <i.icon className="h-4 w-4 shrink-0" />{i.label}
                </NavLink>
              ))}
            </div>
          )
        })}
      </div>
    </nav>
  )

  return (
    <div className="flex h-screen bg-slate-50">
      <aside className="hidden w-64 shrink-0 bg-teal-900 lg:block">{sidebar}</aside>
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-slate-900/50" onClick={() => setOpen(false)} />
          <aside className="relative h-full w-64 bg-teal-900">
            <button aria-label="Close menu" className="absolute right-2 top-4 rounded p-1 text-teal-100" onClick={() => setOpen(false)}><X className="h-5 w-5" /></button>
            {sidebar}
          </aside>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center justify-between border-b border-slate-200 bg-white px-3 sm:px-5">
          <button aria-label="Open menu" className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden" onClick={() => setOpen(true)}><Menu className="h-5 w-5" /></button>
          <div className="hidden text-sm text-slate-500 lg:block">Ward & Department Performance Intelligence</div>
          <div className="flex items-center gap-2">
            <NotificationBell />
            <div className="hidden text-right leading-tight sm:block">
              <p className="text-sm font-medium text-slate-800">{profile?.full_name || profile?.email}</p>
              <p className="text-xs text-slate-500">{profile ? ROLE_LABELS[profile.role] : ''}{dept ? ` · ${dept}` : ''}</p>
            </div>
            <button aria-label="Sign out" title="Sign out" onClick={signOut} className="rounded-lg p-2 text-slate-600 hover:bg-slate-100"><LogOut className="h-5 w-5" /></button>
          </div>
        </header>
        <main className="flex-1 overflow-y-auto p-3 sm:p-6"><Outlet /></main>
      </div>
    </div>
  )
}
