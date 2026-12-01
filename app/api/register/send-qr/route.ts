import { NextRequest, NextResponse } from 'next/server'
import { adminClient } from '@/lib/admin/server'
import { DEFAULT_EVENT_TEMPLATES } from '@/lib/email/providers'
import {
  getOrgSmtpConfig,
  resolveAppOrigin,
  sendAndLogEventEmail,
  type EventEmailContext,
  type RegistrationEmailTarget,
} from '@/lib/email/server'

// Public endpoint called immediately after public_register_online succeeds.
// Requires matching registrationId + badgeToken so it cannot be abused to spam arbitrary guests.
export async function POST(req: NextRequest) {
  let body: Record<string, unknown>
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  }

  const registrationId = typeof body.registrationId === 'string' ? body.registrationId.trim() : ''
  const badgeToken = typeof body.badgeToken === 'string' ? body.badgeToken.trim() : ''
  if (!registrationId || !badgeToken) {
    return NextResponse.json({ skipped: true, reason: 'missing_token' })
  }

  const admin = adminClient()
  const { data: reg, error: regErr } = await admin
    .from('registrations')
    .select('id, event_id, first_name, last_name, full_name, email, company_email, registration_id, badge_token, registration_status')
    .eq('registration_id', registrationId)
    .eq('badge_token', badgeToken)
    .single()

  if (regErr || !reg || reg.registration_status !== 'approved') {
    return NextResponse.json({ skipped: true, reason: 'not_eligible' })
  }

  const { data: eventData } = await admin
    .from('events')
    .select(
      'id, name, event_date, start_time, location, city, venue_name, venue_address, venue_type, virtual_link, organization_id, organizations(name)'
    )
    .eq('id', reg.event_id)
    .single()

  if (!eventData) {
    return NextResponse.json({ skipped: true, reason: 'event_not_found' })
  }

  const smtp = await getOrgSmtpConfig(eventData.organization_id)
  if (!smtp) {
    return NextResponse.json({ skipped: true, reason: 'no_email_account' })
  }

  // Load saved QR ticket template for this event, or fall back to the default QR ticket template
  const { data: savedTpl } = await admin
    .from('event_email_templates')
    .select('enabled, auto_send_on_register, include_qr, subject, body')
    .eq('event_id', eventData.id)
    .eq('template_key', 'qr_ticket')
    .single()

  const defaultQr = DEFAULT_EVENT_TEMPLATES.find((t) => t.template_key === 'qr_ticket')!
  const enabled = savedTpl ? Boolean(savedTpl.enabled) : defaultQr.enabled
  const autoSend = savedTpl ? Boolean(savedTpl.auto_send_on_register) : defaultQr.auto_send_on_register

  if (!enabled || !autoSend) {
    return NextResponse.json({ skipped: true, reason: 'auto_send_disabled' })
  }

  const res = await sendAndLogEventEmail({
    smtp,
    event: eventData as unknown as EventEmailContext,
    reg: reg as unknown as RegistrationEmailTarget,
    templateKey: 'qr_ticket',
    subjectTemplate: savedTpl?.subject || defaultQr.subject,
    bodyTemplate: savedTpl?.body || defaultQr.body,
    includeQr: savedTpl ? Boolean(savedTpl.include_qr) : true,
    appOrigin: resolveAppOrigin(req.nextUrl.origin),
  })

  return NextResponse.json({ sent: res.ok, error: res.error || null })
}
