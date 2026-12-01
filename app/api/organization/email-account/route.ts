import { NextRequest, NextResponse } from 'next/server'
import { adminClient } from '@/lib/admin/server'
import { encryptSecret, decryptSecret } from '@/lib/email/crypto'
import { verifySmtpConnection, sendEventEmail } from '@/lib/email/mailer'
import { bearerToken, getAuthenticatedProfile } from '@/lib/email/server'
import type { EmailProviderId } from '@/lib/email/providers'

const VALID_PROVIDERS: EmailProviderId[] = ['google', 'microsoft', 'zoho', 'custom']

export async function GET(req: NextRequest) {
  const profile = await getAuthenticatedProfile(bearerToken(req.headers))
  if (!profile) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const admin = adminClient()
  const { data } = await admin
    .from('organization_email_accounts')
    .select(
      'id, provider, smtp_host, smtp_port, smtp_secure, smtp_user, from_name, from_email, reply_to, is_active, last_verified_at, last_error, updated_at'
    )
    .eq('organization_id', profile.organization_id)
    .single()

  return NextResponse.json({
    account: data ? { ...data, has_password: true } : null,
  })
}

export async function POST(req: NextRequest) {
  const profile = await getAuthenticatedProfile(bearerToken(req.headers))
  if (!profile) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (profile.role !== 'admin') {
    return NextResponse.json({ error: 'Only organization admins can manage email accounts' }, { status: 403 })
  }

  let body: Record<string, unknown>
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const provider = String(body.provider || 'custom') as EmailProviderId
  if (!VALID_PROVIDERS.includes(provider)) {
    return NextResponse.json({ error: 'Unsupported email provider' }, { status: 400 })
  }

  const smtpHost = String(body.smtp_host || '').trim()
  const smtpPort = Number(body.smtp_port || 587)
  const smtpSecure = Boolean(body.smtp_secure)
  const smtpUser = String(body.smtp_user || '').trim()
  const rawPassword = typeof body.smtp_pass === 'string' ? body.smtp_pass : ''
  const fromName = String(body.from_name || '').trim()
  const fromEmail = String(body.from_email || smtpUser).trim()
  const replyTo = typeof body.reply_to === 'string' && body.reply_to.trim() ? body.reply_to.trim() : null
  const testRecipient = typeof body.test_recipient === 'string' ? body.test_recipient.trim() : ''

  if (!smtpHost || !smtpUser || !fromName || !fromEmail || !Number.isInteger(smtpPort) || smtpPort < 1 || smtpPort > 65535) {
    return NextResponse.json(
      { error: 'Please fill in SMTP host, port, username, sender name, and sender email.' },
      { status: 400 }
    )
  }

  const admin = adminClient()
  const { data: existing } = await admin
    .from('organization_email_accounts')
    .select('id, smtp_pass_encrypted')
    .eq('organization_id', profile.organization_id)
    .single()

  let plainPass = rawPassword
  if (!plainPass) {
    if (!existing?.smtp_pass_encrypted) {
      return NextResponse.json({ error: 'Password or App Password is required.' }, { status: 400 })
    }
    plainPass = decryptSecret(existing.smtp_pass_encrypted)
  }

  const smtpConfig = {
    host: smtpHost,
    port: smtpPort,
    secure: smtpSecure,
    user: smtpUser,
    pass: plainPass,
    fromName,
    fromEmail,
    replyTo,
  }

  let verifiedAt: string | null = null
  let lastError: string | null = null

  try {
    await verifySmtpConnection(smtpConfig)
    if (testRecipient) {
      await sendEventEmail(smtpConfig, {
        to: testRecipient,
        subject: 'Test Email — EventCheckin Email Account Connected',
        textBody: `Your organization's email account (${fromEmail}) is connected and ready to send QR tickets and attendee updates.`,
        eventName: 'EventCheckin Email Test',
        includeQr: false,
      })
    }
    verifiedAt = new Date().toISOString()
  } catch (err) {
    lastError = err instanceof Error ? err.message : 'Could not connect to SMTP server'
    return NextResponse.json(
      {
        error: `SMTP verification failed: ${lastError}`,
      },
      { status: 400 }
    )
  }

  const encryptedPass = rawPassword ? encryptSecret(rawPassword) : existing!.smtp_pass_encrypted

  const { data: saved, error: upsertError } = await admin
    .from('organization_email_accounts')
    .upsert(
      {
        organization_id: profile.organization_id,
        provider,
        smtp_host: smtpHost,
        smtp_port: smtpPort,
        smtp_secure: smtpSecure,
        smtp_user: smtpUser,
        smtp_pass_encrypted: encryptedPass,
        from_name: fromName,
        from_email: fromEmail,
        reply_to: replyTo,
        is_active: true,
        last_verified_at: verifiedAt,
        last_error: lastError,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'organization_id' }
    )
    .select(
      'id, provider, smtp_host, smtp_port, smtp_secure, smtp_user, from_name, from_email, reply_to, is_active, last_verified_at, last_error, updated_at'
    )
    .single()

  if (upsertError || !saved) {
    return NextResponse.json({ error: 'Could not save email account settings.' }, { status: 500 })
  }

  return NextResponse.json({
    account: { ...saved, has_password: true },
    tested: true,
    testEmailSentTo: testRecipient || null,
  })
}

export async function DELETE(req: NextRequest) {
  const profile = await getAuthenticatedProfile(bearerToken(req.headers))
  if (!profile) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (profile.role !== 'admin') {
    return NextResponse.json({ error: 'Only organization admins can remove email accounts' }, { status: 403 })
  }

  const admin = adminClient()
  await admin.from('organization_email_accounts').delete().eq('organization_id', profile.organization_id)
  return NextResponse.json({ ok: true })
}
