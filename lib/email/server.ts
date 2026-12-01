import { adminClient } from '@/lib/admin/server'
import { decryptSecret } from '@/lib/email/crypto'
import { renderEmailTemplate } from '@/lib/email/providers'
import { sendEventEmail, type SmtpConfig } from '@/lib/email/mailer'

// Server-only helpers for loading organization SMTP configs and sending event emails.

export function bearerToken(headers: Headers): string | null {
  return headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? null
}

export async function getAuthenticatedProfile(accessToken: string | null) {
  if (!accessToken) return null
  const admin = adminClient()
  const { data: userData, error } = await admin.auth.getUser(accessToken)
  if (error || !userData.user) return null

  const { data: profile } = await admin
    .from('profiles')
    .select('id, organization_id, role, email, full_name')
    .eq('id', userData.user.id)
    .single()

  if (!profile) return null
  return profile as {
    id: string
    organization_id: string
    role: 'admin' | 'staff'
    email: string
    full_name: string
  }
}

export async function canManageEventServer(
  userId: string,
  eventId: string,
  userOrgId: string,
  userOrgRole: string
): Promise<boolean> {
  const admin = adminClient()
  const { data: ev } = await admin
    .from('events')
    .select('id, organization_id')
    .eq('id', eventId)
    .single()
  if (!ev || ev.organization_id !== userOrgId) return false
  if (userOrgRole === 'admin') return true

  const { data: member } = await admin
    .from('event_members')
    .select('role')
    .eq('event_id', eventId)
    .eq('user_id', userId)
    .single()

  return member?.role === 'owner' || member?.role === 'manager'
}

export async function getOrgSmtpConfig(organizationId: string): Promise<SmtpConfig | null> {
  const admin = adminClient()
  const { data, error } = await admin
    .from('organization_email_accounts')
    .select('*')
    .eq('organization_id', organizationId)
    .eq('is_active', true)
    .single()

  if (error || !data) return null

  return {
    host: data.smtp_host,
    port: data.smtp_port,
    secure: Boolean(data.smtp_secure),
    user: data.smtp_user,
    pass: decryptSecret(data.smtp_pass_encrypted),
    fromName: data.from_name,
    fromEmail: data.from_email,
    replyTo: data.reply_to,
  }
}

export interface EventEmailContext {
  id: string
  name: string
  event_date: string
  start_time: string | null
  location: string
  city: string | null
  venue_name: string | null
  venue_address: string | null
  venue_type: string | null
  virtual_link: string | null
  organization_id: string
  organizations?: { name: string } | { name: string }[] | null
}

export interface RegistrationEmailTarget {
  id: string
  first_name: string | null
  last_name: string | null
  full_name: string | null
  email: string | null
  company_email: string | null
  registration_id: string | null
  badge_token: string | null
}

export function formatEventVenue(event: EventEmailContext): string {
  if (event.venue_type === 'virtual') {
    return event.virtual_link ? `Online (${event.virtual_link})` : 'Online / Virtual Event'
  }
  const parts = [event.venue_name, event.venue_address, event.city || event.location].filter(Boolean)
  return parts.length > 0 ? parts.join(', ') : event.location || 'TBA'
}

export function formatEventTime(time: string | null): string {
  if (!time) return ''
  const [h, m] = time.split(':').map(Number)
  if (Number.isNaN(h) || Number.isNaN(m)) return ''
  return new Date(2000, 0, 1, h, m).toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  })
}

export function resolveAppOrigin(fallbackOrigin?: string): string {
  return process.env.NEXT_PUBLIC_APP_URL || fallbackOrigin || 'https://www.eventcheckin.tech'
}

export function buildTemplateVars(
  event: EventEmailContext,
  reg: RegistrationEmailTarget,
  appOrigin: string
): Record<string, string> {
  const orgRaw = Array.isArray(event.organizations) ? event.organizations[0] : event.organizations
  const orgName = orgRaw?.name || 'EventCheckin Organizer'
  const fullName =
    reg.full_name?.trim() ||
    [reg.first_name, reg.last_name].filter(Boolean).join(' ').trim() ||
    'Guest'
  const firstName = reg.first_name?.trim() || fullName.split(' ')[0] || 'Guest'
  const passUrl = reg.badge_token ? `${appOrigin}/pass/${reg.badge_token}` : ''

  return {
    first_name: firstName,
    full_name: fullName,
    event_name: event.name,
    event_date: event.event_date,
    event_time: formatEventTime(event.start_time),
    venue: formatEventVenue(event),
    registration_id: reg.registration_id || '',
    pass_url: passUrl,
    org_name: orgName,
  }
}

export async function sendAndLogEventEmail(params: {
  smtp: SmtpConfig
  event: EventEmailContext
  reg: RegistrationEmailTarget
  templateKey: string
  subjectTemplate: string
  bodyTemplate: string
  includeQr: boolean
  appOrigin: string
  overrideRecipientEmail?: string
}): Promise<{ ok: boolean; error?: string }> {
  const admin = adminClient()
  const recipient = (
    params.overrideRecipientEmail ||
    params.reg.email ||
    params.reg.company_email ||
    ''
  ).trim()

  if (!recipient) {
    return { ok: false, error: 'Guest has no email address' }
  }

  const vars = buildTemplateVars(params.event, params.reg, params.appOrigin)
  const subject = renderEmailTemplate(params.subjectTemplate, vars)
  const textBody = renderEmailTemplate(params.bodyTemplate, vars)
  const passUrl = vars.pass_url || null
  const qrValue = passUrl || params.reg.registration_id || null

  try {
    await sendEventEmail(params.smtp, {
      to: recipient,
      subject,
      textBody,
      eventName: params.event.name,
      registrationId: params.reg.registration_id,
      passUrl,
      qrValue,
      includeQr: params.includeQr,
    })

    if (!params.overrideRecipientEmail) {
      await admin.from('event_email_logs').insert({
        event_id: params.event.id,
        registration_id: params.reg.id,
        template_key: params.templateKey,
        recipient_email: recipient,
        subject,
        status: 'sent',
      })
    }

    return { ok: true }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'SMTP send failed'
    if (!params.overrideRecipientEmail) {
      await admin.from('event_email_logs').insert({
        event_id: params.event.id,
        registration_id: params.reg.id,
        template_key: params.templateKey,
        recipient_email: recipient,
        subject,
        status: 'failed',
        error_message: message.slice(0, 500),
      })
    }
    return { ok: false, error: message }
  }
}
