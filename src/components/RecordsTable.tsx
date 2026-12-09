import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { FileSearch } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { fmtDate } from '../lib/format'
import { Alert, Badge, Button, EmptyState, Field, Select, Spinner, Table, Td, Th } from './ui'
import { FilterBar, emptyFilters, type FilterState } from './Filters'

export interface Column<T> {
  header: string
  render: (row: T) => ReactNode
  className?: string
}

interface Props<T> {
  table: string
  select: string
  columns: Column<T>[]
  searchColumn?: string
  dateColumn?: string
  orderBy?: string
  emptyTitle: string
  emptyBody: ReactNode
  statusFilter?: { column: string; label: string; options: Record<string, string> }
}

const PAGE = 50

/** Generic, filterable, paginated table for extracted records. Every row links back to its source document. */
export function RecordsTable<T extends { id: string; document_id?: string | null; report_date?: string | null; needs_review?: boolean }>({
  table, select, columns, searchColumn, dateColumn = 'report_date', orderBy, emptyTitle, emptyBody, statusFilter,
}: Props<T>) {
  const [filters, setFilters] = useState<FilterState>(emptyFilters())
  const [status, setStatus] = useState('')
  const [reviewOnly, setReviewOnly] = useState(false)
  const [rows, setRows] = useState<T[] | null>(null)
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(0)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setRows(null)
    let q = supabase.from(table).select(select, { count: 'exact' })
    if (filters.departmentId) q = q.eq('department_id', filters.departmentId)
    if (filters.wardId) q = q.eq('ward_id', filters.wardId)
    if (filters.from) q = q.gte(dateColumn, filters.from)
    if (filters.to) q = q.lte(dateColumn, filters.to)
    if (filters.search && searchColumn) q = q.ilike(searchColumn, `%${filters.search.replace(/[%_]/g, '')}%`)
    if (status && statusFilter) q = q.eq(statusFilter.column, status)
    if (reviewOnly) q = q.eq('needs_review', true)
    const { data, error, count } = await q.order(orderBy ?? dateColumn, { ascending: false, nullsFirst: false }).range(page * PAGE, page * PAGE + PAGE - 1)
    if (error) setError(error.message)
    setRows((data as unknown as T[]) ?? [])
    setTotal(count ?? 0)
  }, [table, select, filters, status, reviewOnly, page, dateColumn, orderBy, searchColumn, statusFilter])

  useEffect(() => { void load() }, [load])
  useEffect(() => { setPage(0) }, [filters, status, reviewOnly])

  return (
    <>
      <FilterBar value={filters} onChange={setFilters} showSearch={!!searchColumn} extra={statusFilter && (
        <Field label={statusFilter.label}>
          <Select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All</option>
            {Object.entries(statusFilter.options).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
        </Field>
      )} />
      <div className="mb-3 flex items-center justify-between text-sm">
        <label className="flex items-center gap-2 text-slate-600"><input type="checkbox" checked={reviewOnly} onChange={(e) => setReviewOnly(e.target.checked)} />Only items flagged for human verification</label>
        <span className="text-slate-500">{total} record(s)</span>
      </div>
      {error && <div className="mb-3"><Alert tone="red">{error}</Alert></div>}
      <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
        {!rows ? <Spinner /> : rows.length === 0 ? (
          <div className="p-4"><EmptyState icon={<FileSearch className="h-8 w-8" />} title={emptyTitle}>{emptyBody}</EmptyState></div>
        ) : (
          <Table head={<tr>{columns.map((c) => <Th key={c.header} className={c.className}>{c.header}</Th>)}<Th>Source</Th></tr>}>
            {rows.map((r) => (
              <tr key={r.id}>
                {columns.map((c) => <Td key={c.header} className={c.className}>{c.render(r)}</Td>)}
                <Td className="whitespace-nowrap">
                  <p className="text-xs">{fmtDate(r.report_date ?? null)}</p>
                  {r.document_id && <Link className="text-xs text-teal-700 underline" to={`/documents?id=${r.document_id}`}>Source document</Link>}
                  {r.needs_review && <div className="mt-1"><Badge tone="amber">Verify</Badge></div>}
                </Td>
              </tr>
            ))}
          </Table>
        )}
      </div>
      {total > PAGE && (
        <div className="mt-3 flex items-center justify-end gap-2 text-sm">
          <Button variant="secondary" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</Button>
          <span>Page {page + 1} of {Math.ceil(total / PAGE)}</span>
          <Button variant="secondary" disabled={(page + 1) * PAGE >= total} onClick={() => setPage(page + 1)}>Next</Button>
        </div>
      )}
    </>
  )
}
