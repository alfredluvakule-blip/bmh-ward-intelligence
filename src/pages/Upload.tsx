import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { PageHeader, Alert, Card, Table, Th, Td } from '../components/ui'
import { UploadPanel } from '../components/UploadPanel'
import { ProcessingBadge } from '../components/StatusBadge'
import { supabase } from '../lib/supabase'
import { fmtDateTime } from '../lib/format'
import type { DocumentRow } from '../lib/types'

export function UploadPage() {
  return (
    <>
      <PageHeader title="Upload Reports"
        subtitle="Upload ward and department reports in any format: PDF, Word, Excel, scanned images or photos of handwritten reports. Each file is fingerprinted so the same report is never counted twice, stored privately, and kept linked to every record extracted from it." />
      <div className="mb-4"><Alert tone="blue">After upload, files are read in the background: text and tables are extracted, photos and scans are read with OCR (Kiswahili and English), and compiled reports are split into one report per ward. Follow progress in All Documents.</Alert></div>
      <UploadPanel source="manual_upload" />
    </>
  )
}

export function WhatsAppImportPage() {
  return (
    <>
      <PageHeader title="WhatsApp Import"
        subtitle="Import a ward or department WhatsApp group export. Each message keeps its sender, date and time, and each attachment stays linked to the message it was shared with." />
      <div className="mb-4 grid gap-4 lg:grid-cols-2">
        <Alert tone="teal">
          <p className="font-medium">How to export a group chat</p>
          <ol className="mt-1 list-decimal space-y-0.5 pl-5">
            <li>Open the WhatsApp group on the phone.</li>
            <li>Android: ⋮ → More → Export chat. iPhone: tap the group name → Export Chat.</li>
            <li>Choose <b>Include media</b> so reports shared as PDFs, photos and documents come with it.</li>
            <li>Save the resulting <b>.zip</b> (or the .txt plus attachments) and upload it here.</li>
          </ol>
        </Alert>
        <Alert tone="blue">Upload the ZIP as it is. Every message is kept with its sender and time, every attached report or photo is read and linked to the message that shared it, and typed reports in messages are treated as ward reports. Importing the same export again does not create duplicates.</Alert>
      </div>
      <UploadPanel source="whatsapp_import" accept={['.zip', '.txt']} />
      <ImportedChats />
    </>
  )
}

function ImportedChats() {
  const [rows, setRows] = useState<DocumentRow[] | null>(null)
  useEffect(() => {
    const load = () => supabase.from('document_overview').select('*').in('file_kind', ['whatsapp_txt', 'whatsapp_zip']).is('duplicate_of', null)
      .order('uploaded_at', { ascending: false }).limit(50).then(({ data }) => setRows((data as DocumentRow[]) ?? []))
    void load()
    const t = setInterval(load, 8000)
    return () => clearInterval(t)
  }, [])
  if (!rows?.length) return null
  return (
    <Card title="Imported chats" className="mt-5">
      <Table head={<tr><Th>Export</Th><Th>Imported</Th><Th>Messages</Th><Th>Attachments</Th><Th>Ward reports</Th><Th>Status</Th></tr>}>
        {rows.map((r) => (
          <tr key={r.id}>
            <Td><Link className="font-medium text-teal-700 hover:underline" to={`/documents/${r.id}`}>{r.original_filename}</Link></Td>
            <Td className="text-xs">{fmtDateTime(r.uploaded_at)}</Td>
            <Td>{r.message_count}</Td>
            <Td>{r.attachment_count}</Td>
            <Td>{r.section_count}</Td>
            <Td><ProcessingBadge status={r.processing_status} /></Td>
          </tr>
        ))}
      </Table>
    </Card>
  )
}
