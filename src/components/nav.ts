import {
  Activity, BarChart3, Bed, BedDouble, Bot, Building2, FileStack, FileText, FolderUp,
  LayoutDashboard, ListChecks, MessageSquareText, Settings, ShieldAlert, Trophy, Users, Wrench,
  type LucideIcon,
} from 'lucide-react'
import type { Capability } from '../lib/permissions'

export interface NavItem {
  to: string
  label: string
  icon: LucideIcon
  requires?: Capability
  group: 'Overview' | 'Reports' | 'Intelligence' | 'Clinical & operational' | 'AI & reporting' | 'Administration'
}

export const NAV: NavItem[] = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, group: 'Overview' },
  { to: '/upload', label: 'Upload Reports', icon: FolderUp, requires: 'upload', group: 'Reports' },
  { to: '/whatsapp', label: 'WhatsApp Import', icon: MessageSquareText, requires: 'upload', group: 'Reports' },
  { to: '/documents', label: 'All Documents', icon: FileStack, group: 'Reports' },
  { to: '/departments', label: 'Department Reports', icon: Building2, group: 'Reports' },
  { to: '/achievements', label: 'Achievements', icon: Trophy, group: 'Intelligence' },
  { to: '/challenges', label: 'Challenges', icon: ShieldAlert, group: 'Intelligence' },
  { to: '/follow-up', label: 'Follow-up Tracker', icon: ListChecks, group: 'Intelligence' },
  { to: '/pressure-sores', label: 'Pressure Sores', icon: Activity, group: 'Clinical & operational' },
  { to: '/long-stay', label: 'Long-Stay Patients', icon: BedDouble, group: 'Clinical & operational' },
  { to: '/equipment', label: 'Equipment Inventory', icon: Wrench, group: 'Clinical & operational' },
  { to: '/census', label: 'Patient Census', icon: Bed, group: 'Clinical & operational' },
  { to: '/analysis', label: 'AI Analysis', icon: BarChart3, group: 'AI & reporting' },
  { to: '/reports', label: 'Management Reports', icon: FileText, group: 'AI & reporting' },
  { to: '/assistant', label: 'AI Assistant', icon: Bot, group: 'AI & reporting' },
  { to: '/users', label: 'User Management', icon: Users, requires: 'manage_users', group: 'Administration' },
  { to: '/settings', label: 'Settings', icon: Settings, group: 'Administration' },
]

export const NAV_GROUPS: NavItem['group'][] = ['Overview', 'Reports', 'Intelligence', 'Clinical & operational', 'AI & reporting', 'Administration']

