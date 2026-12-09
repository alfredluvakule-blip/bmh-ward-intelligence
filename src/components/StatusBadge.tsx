import { Badge, type Tone } from './ui'
import { CHALLENGE_STATUS_LABELS, STATUS_LABELS } from '../lib/labels'
import type { ChallengeStatus, ProcessingStatus } from '../lib/types'

const PROCESSING_TONES: Record<ProcessingStatus, Tone> = {
  uploaded: 'blue', queued: 'blue', extracting: 'violet', extracted: 'violet', classifying: 'violet',
  classified: 'green', needs_review: 'amber', failed: 'red', duplicate: 'slate',
}
export function ProcessingBadge({ status }: { status: ProcessingStatus }) {
  return <Badge tone={PROCESSING_TONES[status]}>{STATUS_LABELS[status]}</Badge>
}

const CHALLENGE_TONES: Record<ChallengeStatus, Tone> = {
  new: 'blue', reported: 'blue', under_follow_up: 'violet', in_progress: 'violet', resolved: 'green',
  partially_resolved: 'teal', reopened: 'red', pending_external_department: 'amber', unconfirmed: 'slate',
}
export function ChallengeStatusBadge({ status }: { status: ChallengeStatus }) {
  return <Badge tone={CHALLENGE_TONES[status]}>{CHALLENGE_STATUS_LABELS[status]}</Badge>
}
