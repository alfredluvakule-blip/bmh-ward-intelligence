import { useCallback, useEffect, useRef, useState } from 'react'
import { Bell, Check } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import clsx from 'clsx'
import { supabase } from '../lib/supabase'
import type { Notification } from '../lib/types'
import { fmtDateTime } from '../lib/format'

export function NotificationBell() {
  const [items, setItems] = useState<Notification[]>([])
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const navigate = useNavigate()

  const load = useCallback(async () => {
    const { data } = await supabase.from('notifications').select('*').order('created_at', { ascending: false }).limit(30)
    setItems((data as Notification[]) ?? [])
  }, [])

  useEffect(() => {
    void load()
    const t = setInterval(load, 60_000)
    return () => clearInterval(t)
  }, [load])

  useEffect(() => {
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [])

  const unread = items.filter((n) => !n.read_at).length

  async function markRead(ids: string[]) {
    if (!ids.length) return
    await supabase.from('notifications').update({ read_at: new Date().toISOString() }).in('id', ids)
    await load()
  }

  return (
    <div className="relative" ref={ref}>
      <button aria-label="Notifications" onClick={() => { setOpen(!open); if (!open) void load() }}
        className="relative rounded-lg p-2 text-slate-600 hover:bg-slate-100">
        <Bell className="h-5 w-5" />
        {unread > 0 && <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white">{unread}</span>}
      </button>
      {open && (
        <div className="absolute right-0 z-40 mt-2 w-80 max-w-[90vw] rounded-xl border border-slate-200 bg-white shadow-lg">
          <div className="flex items-center justify-between border-b border-slate-100 px-3 py-2">
            <span className="text-sm font-semibold">Notifications</span>
            {unread > 0 && (
              <button className="flex items-center gap-1 text-xs text-teal-700 hover:underline"
                onClick={() => markRead(items.filter((n) => !n.read_at).map((n) => n.id))}>
                <Check className="h-3 w-3" /> Mark all read
              </button>
            )}
          </div>
          <ul className="max-h-96 overflow-y-auto">
            {items.length === 0 && <li className="px-3 py-6 text-center text-sm text-slate-500">No notifications</li>}
            {items.map((n) => (
              <li key={n.id}>
                <button
                  className={clsx('block w-full px-3 py-2 text-left hover:bg-slate-50', !n.read_at && 'bg-teal-50/50')}
                  onClick={async () => { await markRead([n.id]); setOpen(false); if (n.link) navigate(n.link) }}>
                  <p className={clsx('text-sm', !n.read_at ? 'font-semibold text-slate-900' : 'text-slate-700')}>{n.title}</p>
                  {n.body && <p className="text-xs text-slate-500">{n.body}</p>}
                  <p className="mt-0.5 text-[11px] text-slate-400">{fmtDateTime(n.created_at)}</p>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
