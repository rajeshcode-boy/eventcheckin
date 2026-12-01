import { NextRequest, NextResponse } from 'next/server'
import { adminClient } from '@/lib/admin/server'
import {
  bearerToken,
  canManageEventServer,
  getAuthenticatedProfile,
  getOrgSmtpConfig,
  resolveAppOrigin,
  sendAndLogEventEmail,
  type EventEmailContext,
  type RegistrationEmailTarget,
} from '@/lib/email/server'

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const profile = await getAuthenticatedProfile(bearerToken(req.headers))
  if (!profile) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { id: eventId } = await context.params
  const allowed = await canManageEventServer(
    profile.id,
    eventId,
    profile.organization_id,
    profile.role
  )
  if (!allowed) {
    return NextResponse.json({ error: 'You do not have permission to send event emails' }, { status: 403 })
  }

  let body: Record<string, unknown>
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const templateKey = String(body.templateKey || 'custom')
  const subjectTemplate = String(body.subject || '').trim()
  const bodyTemplate = String(body.body || '').trim()
  const includeQr = Boolean(body.includeQr)
  const audience = String(body.audience || 'approved')
  const registrationId = typeof body.registrationId === 'string' ? body.registrationId : null
  const testTo = typeof body.testTo === 'string' ? body.testTo.trim() : ''

  if (!subjectTemplate || !bodyTemplate) {
    return NextResponse.json({ error: 'Subject and email body are required.' }, { status: 400 })
  }

  const admin = adminClient()
  const { data: eventData, error: eventErr } = await admin
    .from('events')
    .select(
      'id, name, event_date, start_time, location, city, venue_name, venue_address, venue_type, virtual_link, organization_id, organizations(name)'
    )
    .eq('id', eventId)
    .single()

  if (eventErr || !eventData) {
    return NextResponse.json({ error: 'Event not found' }, { status: 404 })
  }

  const smtp = await getOrgSmtpConfig(eventData.organization_id)
  if (!smtp) {
    return NextResponse.json(
      { error: 'No email account linked. Go to Organization Settings to link Google, Microsoft, Zoho, or custom email first.' },
      { status: 400 }
    )
  }

  const eventCtx = eventData as unknown as EventEmailContext
  const appOrigin = resolveAppOrigin(req.nextUrl.origin)

  // Mode 1: Send a test email to the organizer
  if (testTo) {
    const sampleReg: RegistrationEmailTarget = {
      id: 'test',
      first_name: profile.full_name?.split(' ')[0] || 'Alex',
      last_name: profile.full_name?.split(' ').slice(1).join(' ') || '',
      full_name: profile.full_name || 'Alex Organizer',
      email: testTo,
      company_email: null,
      registration_id: 'TEST01',
      badge_token: null,
    }
    const res = await sendAndLogEventEmail({
      smtp,
      event: eventCtx,
      reg: sampleReg,
      templateKey,
      subjectTemplate,
      bodyTemplate,
      includeQr,
      appOrigin,
      overrideRecipientEmail: testTo,
    })
    if (!res.ok) {
      return NextResponse.json({ error: res.error || 'Failed to send test email' }, { status: 502 })
    }
    return NextResponse.json({ sent: 1, failed: 0, total: 1 })
  }

  // Mode 2: Send to a single attendee or bulk audience
  let query = admin
    .from('registrations')
    .select('id, first_name, last_name, full_name, email, company_email, registration_id, badge_token, registration_status, checkins(checked_in_at)')
    .eq('event_id', eventId)

  if (registrationId) {
    query = query.eq('id', registrationId)
  } else if (audience === 'approved') {
    query = query.eq('registration_status', 'approved')
  } else if (audience === 'all_active') {
    query = query.not('registration_status', 'in', '("cancelled","rejected")')
  }

  const { data: rows, error: rowsErr } = await query
  if (rowsErr) {
    return NextResponse.json({ error: 'Could not load attendees' }, { status: 500 })
  }

  type RegRow = RegistrationEmailTarget & {
    registration_status: string
    checkins?: { checked_in_at: string }[] | null
  }
  let targets = (rows ?? []) as unknown as RegRow[]
  if (!registrationId && audience === 'checked_in') {
    targets = targets.filter((r) => Array.isArray(r.checkins) && r.checkins.length > 0)
  }

  const withEmail = targets.filter((r) => Boolean((r.email || r.company_email || '').trim()))
  if (withEmail.length === 0) {
    return NextResponse.json({ error: 'No matching attendees with an email address found.' }, { status: 400 })
  }

  let sent = 0
  let failed = 0
  const errors: string[] = []

  // Send sequentially in small batches to respect SMTP provider rate limits
  for (const reg of withEmail) {
    const res = await sendAndLogEventEmail({
      smtp,
      event: eventCtx,
      reg,
      templateKey,
      subjectTemplate,
      bodyTemplate,
      includeQr,
      appOrigin,
    })
    if (res.ok) {
      sent++
    } else {
      failed++
      if (res.error && errors.length < 5) {
        errors.push(`${reg.email || reg.company_email}: ${res.error}`)
      }
    }
  }

  if (sent > 0 && !registrationId) {
    await admin
      .from('event_email_templates')
      .update({ last_sent_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq('event_id', eventId)
      .eq('template_key', templateKey)
  }

  return NextResponse.json({
    sent,
    failed,
    total: withEmail.length,
    errors,
  })
}
