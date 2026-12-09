import { useState, type FormEvent } from 'react'
import { HeartPulse } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { Alert, Button, Field, Input } from '../components/ui'

type Mode = 'signin' | 'signup' | 'reset'

export function Login() {
  const [mode, setMode] = useState<Mode>('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [fullName, setFullName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true); setError(null); setInfo(null)
    try {
      if (mode === 'signin') {
        const { error } = await supabase.auth.signInWithPassword({ email, password })
        if (error) throw error
      } else if (mode === 'signup') {
        if (password.length < 10) throw new Error('Use a password of at least 10 characters.')
        const { data, error } = await supabase.auth.signUp({
          email, password,
          options: { data: { full_name: fullName }, emailRedirectTo: window.location.origin },
        })
        if (error) throw error
        if (!data.session) setInfo('Account created. Check your email to confirm it, then sign in. A System Administrator must approve your access.')
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/reset-password` })
        if (error) throw error
        setInfo('If that email has an account, a password reset link has been sent.')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-teal-900 to-slate-900 p-4">
      <div className="w-full max-w-md rounded-2xl bg-white p-7 shadow-xl">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-teal-700 text-white"><HeartPulse className="h-6 w-6" /></div>
          <div>
            <h1 className="text-lg font-semibold text-slate-900">BMH Ward Intelligence</h1>
            <p className="text-sm text-slate-500">Benjamin Mkapa Hospital · Performance reporting</p>
          </div>
        </div>
        <form onSubmit={submit} className="space-y-4">
          {mode === 'signup' && (
            <Field label="Full name"><Input required value={fullName} onChange={(e) => setFullName(e.target.value)} autoComplete="name" /></Field>
          )}
          <Field label="Email"><Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></Field>
          {mode !== 'reset' && (
            <Field label="Password"><Input type="password" required value={password} onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} minLength={mode === 'signup' ? 10 : undefined} /></Field>
          )}
          {error && <Alert tone="red">{error}</Alert>}
          {info && <Alert tone="teal">{info}</Alert>}
          <Button type="submit" loading={busy} className="w-full">
            {mode === 'signin' ? 'Sign in' : mode === 'signup' ? 'Create account' : 'Send reset link'}
          </Button>
        </form>
        <div className="mt-5 flex flex-wrap justify-between gap-2 text-sm">
          {mode !== 'signin' && <button className="text-teal-700 hover:underline" onClick={() => setMode('signin')}>Back to sign in</button>}
          {mode === 'signin' && <button className="text-teal-700 hover:underline" onClick={() => setMode('signup')}>Request an account</button>}
          {mode === 'signin' && <button className="text-slate-500 hover:underline" onClick={() => setMode('reset')}>Forgot password?</button>}
        </div>
        <p className="mt-6 text-xs text-slate-400">Access is restricted to authorised BMH staff. All activity is recorded in an audit trail.</p>
      </div>
    </div>
  )
}

export function ResetPassword() {
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ tone: 'red' | 'teal'; text: string } | null>(null)
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (password.length < 10) { setMsg({ tone: 'red', text: 'Use at least 10 characters.' }); return }
    setBusy(true)
    const { error } = await supabase.auth.updateUser({ password })
    setBusy(false)
    setMsg(error ? { tone: 'red', text: error.message } : { tone: 'teal', text: 'Password updated. You can continue to the dashboard.' })
  }
  return (
    <div className="mx-auto mt-20 max-w-md rounded-2xl bg-white p-7 shadow">
      <h1 className="mb-4 text-lg font-semibold">Set a new password</h1>
      <form onSubmit={submit} className="space-y-4">
        <Field label="New password"><Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" /></Field>
        {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
        <div className="flex gap-2"><Button type="submit" loading={busy}>Update password</Button><a href="/" className="px-3 py-2 text-sm text-teal-700">Dashboard</a></div>
      </form>
    </div>
  )
}

export function PendingApproval({ email, onSignOut, onRefresh }: { email: string; onSignOut: () => void; onRefresh: () => void }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-100 p-4">
      <div className="max-w-md rounded-2xl bg-white p-7 text-center shadow">
        <h1 className="text-lg font-semibold">Waiting for approval</h1>
        <p className="mt-2 text-sm text-slate-600">Your account <b>{email}</b> has been created. A System Administrator has been notified and must assign your role and department before you can see hospital reports.</p>
        <div className="mt-5 flex justify-center gap-2">
          <Button variant="secondary" onClick={onRefresh}>Check again</Button>
          <Button variant="ghost" onClick={onSignOut}>Sign out</Button>
        </div>
      </div>
    </div>
  )
}
