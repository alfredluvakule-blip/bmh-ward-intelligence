import type { AppRole, Profile } from './types'

/** Mirrors the database RLS helpers. The database is the authority; this only shapes the UI. */
const HOSPITAL_WIDE: AppRole[] = ['system_admin', 'hospital_management', 'director_nursing', 'nursing_officer', 'report_viewer']
const UPLOADERS: AppRole[] = ['system_admin', 'hospital_management', 'director_nursing', 'nursing_officer', 'ward_incharge', 'department_head']
const GLOBAL_EDITORS: AppRole[] = ['system_admin', 'director_nursing', 'nursing_officer', 'hospital_management']
const AUDIT_READERS: AppRole[] = ['system_admin', 'hospital_management']

export type Capability =
  | 'upload'
  | 'manage_users'
  | 'manage_settings'
  | 'view_audit_log'
  | 'hospital_wide'
  | 'view_patient_identifiers'
  | 'edit_records'

export function can(profile: Pick<Profile, 'role' | 'active' | 'can_view_patient_identifiers'> | null | undefined, cap: Capability): boolean {
  if (!profile || !profile.active) return false
  const r = profile.role
  switch (cap) {
    case 'upload': return UPLOADERS.includes(r)
    case 'manage_users':
    case 'manage_settings': return r === 'system_admin'
    case 'view_audit_log': return AUDIT_READERS.includes(r)
    case 'hospital_wide': return HOSPITAL_WIDE.includes(r)
    case 'view_patient_identifiers': return profile.can_view_patient_identifiers
    case 'edit_records': return GLOBAL_EDITORS.includes(r) || r === 'ward_incharge' || r === 'department_head'
  }
}

/** Department-scoped roles must be attached to a department to be useful. */
export function needsDepartment(role: AppRole): boolean {
  return role === 'ward_incharge' || role === 'department_head'
}
