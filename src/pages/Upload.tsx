import { PageHeader, Alert } from '../components/ui'
import { UploadPanel } from '../components/UploadPanel'

export function UploadPage() {
  return (
    <>
      <PageHeader title="Upload Reports"
        subtitle="Upload ward and department reports in any format: PDF, Word, Excel, scanned images or photos of handwritten reports. Each file is fingerprinted so the same report is never counted twice, stored privately, and kept linked to every record extracted from it." />
      <div className="mb-4"><Alert tone="blue">Files are stored now and queued for extraction. Text extraction, OCR and AI classification run in the background once those stages are switched on (Phases 2 and 3).</Alert></div>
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
        <Alert tone="blue">Upload the ZIP as it is, or the chat .txt together with its attachments. Message parsing and linking of attachments to messages is switched on in Phase 2; your exports are safely stored until then.</Alert>
      </div>
      <UploadPanel source="whatsapp_import" accept={['.zip', '.txt', '.pdf', '.docx', '.doc', '.xlsx', '.xls', '.jpg', '.jpeg', '.png', '.webp', '.heic']} />
    </>
  )
}
