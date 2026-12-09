import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { supabase } from './supabase'
import type { Department, Ward } from './types'

interface RefData {
  departments: Department[]
  wards: Ward[]
  deptById: Map<string, Department>
  wardById: Map<string, Ward>
  reload: () => Promise<void>
  loading: boolean
}

const Ctx = createContext<RefData | null>(null)

export function ReferenceDataProvider({ children }: { children: ReactNode }) {
  const [departments, setDepartments] = useState<Department[]>([])
  const [wards, setWards] = useState<Ward[]>([])
  const [loading, setLoading] = useState(true)

  const reload = useCallback(async () => {
    const [d, w] = await Promise.all([
      supabase.from('departments').select('*').order('name'),
      supabase.from('wards').select('*').order('name'),
    ])
    setDepartments((d.data as Department[]) ?? [])
    setWards((w.data as Ward[]) ?? [])
    setLoading(false)
  }, [])

  useEffect(() => { void reload() }, [reload])

  const value = useMemo<RefData>(() => ({
    departments, wards, loading, reload,
    deptById: new Map(departments.map((d) => [d.id, d])),
    wardById: new Map(wards.map((w) => [w.id, w])),
  }), [departments, wards, loading, reload])

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useReferenceData(): RefData {
  const v = useContext(Ctx)
  if (!v) throw new Error('useReferenceData must be used inside ReferenceDataProvider')
  return v
}
