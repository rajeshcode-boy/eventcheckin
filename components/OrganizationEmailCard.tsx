'use client'

import { useCallback, useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { EMAIL_PROVIDER_PRESETS, type EmailProviderId } from '@/lib/email/providers'
import { Card } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Alert } from '@/components/ui/alert'
import { cn } from '@/lib/utils'
import {
  Mail,
  CheckCircle2,
  AlertCircle,
  Eye,
  EyeOff,
  Send,
  Trash2,
  Server,
} from 'lucide-react'

interface LinkedEmailAccount {
  id: string
  provider: EmailProviderId
  smtp_host: string
  smtp_port: number
  smtp_secure: boolean
  smtp_user: string
  from_name: string
  from_email: string
  reply_to: string | null
  is_active: boolean
  last_verified_at: string | null
  last_error: string | null
  has_password: boolean
}

const PROVIDER_ORDER: EmailProviderId[] = ['google', 'microsoft', 'zoho', 'custom']

export default function OrganizationEmailCard({
  organizationName,
  isAdmin,
}: {
  organizationName: string
  isAdmin: boolean
}) {
  const [account, setAccount] = useState<LinkedEmailAccount | null>(null)
  const [loading, setLoading] = useState(true)
  const [provider, setProvider] = useState<EmailProviderId>('google')
  const [smtpHost, setSmtpHost] = useState(EMAIL_PROVIDER_PRESETS.google.host)
  const [smtpPort, setSmtpPort] = useState(String(EMAIL_PROVIDER_PRESETS.google.port))
  const [smtpSecure, setSmtpSecure] = useState(EMAIL_PROVIDER_PRESETS.google.secure)
  const [smtpUser, setSmtpUser] = useState('')
  const [smtpPass, setSmtpPass] = useState('')
  const [showPass, setShowPass] = useState(false)
  const [fromName, setFromName] = useState(organizationName || '')
  const [fromEmail, setFromEmail] = useState('')
  const [replyTo, setReplyTo] = useState('')
  const [testRecipient, setTestRecipient] = useState('')
  const [saving, setSaving] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const authHeader = async (): Promise<Record<string, string>> => {
    const { data } = await supabase.auth.getSession()
    const token = data.session?.access_token
    return token ? { Authorization: `Bearer ${token}` } : {}
  }

  const loadAccount = useCallback(async () => {
    setLoading(true)
    try {
      const headers = await authHeader()
      const res = await fetch('/api/organization/email-account', { headers })
      if (res.ok) {
        const json = await res.json()
        const acc = json.account as LinkedEmailAccount | null
        setAccount(acc)
        if (acc) {
          setProvider(acc.provider)
          setSmtpHost(acc.smtp_host)
          setSmtpPort(String(acc.smtp_port))
          setSmtpSecure(acc.smtp_secure)
          setSmtpUser(acc.smtp_user)
          setFromName(acc.from_name)
          setFromEmail(acc.from_email)
          setReplyTo(acc.reply_to || '')
        } else if (organizationName && !fromName) {
          setFromName(organizationName)
        }
      }
    } catch {
      // Ignore initial load error
    } finally {
      setLoading(false)
    }
  }, [organizationName])

  useEffect(() => {
    loadAccount()
  }, [loadAccount])

  const selectProvider = (next: EmailProviderId) => {
    setProvider(next)
    setError('')
    setNotice('')
    const preset = EMAIL_PROVIDER_PRESETS[next]
    if (next !== 'custom') {
      setSmtpHost(preset.host)
      setSmtpPort(String(preset.port))
      setSmtpSecure(preset.secure)
    } else if (!smtpHost || Object.values(EMAIL_PROVIDER_PRESETS).some((p) => p.host === smtpHost && p.id !== 'custom')) {
      setSmtpHost('')
      setSmtpPort('587')
      setSmtpSecure(false)
    }
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setNotice('')
    setSaving(true)

    try {
      const headers = await authHeader()
      const res = await fetch('/api/organization/email-account', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({
          provider,
          smtp_host: smtpHost.trim(),
          smtp_port: Number(smtpPort),
          smtp_secure: smtpSecure,
          smtp_user: smtpUser.trim(),
          smtp_pass: smtpPass,
          from_name: fromName.trim(),
          from_email: (fromEmail || smtpUser).trim(),
          reply_to: replyTo.trim() || null,
          test_recipient: testRecipient.trim() || null,
        }),
      })

      const json = await res.json()
      if (!res.ok) {
        setError(json.error || 'Could not verify and save email settings.')
        return
      }

      setAccount(json.account)
      setSmtpPass('')
      setNotice(
        json.testEmailSentTo
          ? `Email account verified, saved, and a test email was sent to ${json.testEmailSentTo}!`
          : 'Email account verified and connected successfully!'
      )
    } catch {
      setError('Network error while verifying email settings.')
    } finally {
      setSaving(false)
    }
  }

  const handleDisconnect = async () => {
    setError('')
    setNotice('')
    setRemoving(true)
    try {
      const headers = await authHeader()
      const res = await fetch('/api/organization/email-account', {
        method: 'DELETE',
        headers,
      })
      if (res.ok) {
        setAccount(null)
        setSmtpPass('')
        setNotice('Email account disconnected.')
      } else {
        setError('Could not disconnect email account.')
      }
    } finally {
      setRemoving(false)
    }
  }

  const activePreset = EMAIL_PROVIDER_PRESETS[provider]

  return (
    <Card className="p-6 rounded-2xl border-border shadow-xs space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Mail size={19} />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-bold text-foreground">Email Sending Account</h2>
              {account ? (
                <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30 font-semibold text-[11px] gap-1">
                  <CheckCircle2 size={11} />
                  Connected ({EMAIL_PROVIDER_PRESETS[account.provider]?.shortLabel || account.provider})
                </Badge>
              ) : (
                <Badge variant="outline" className="text-muted-foreground text-[11px] gap-1">
                  <AlertCircle size={11} />
                  Not Linked
                </Badge>
              )}
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              Link your Google, Microsoft, Zoho, or custom email server to automatically send QR tickets, venue updates, and follow-ups from your own address.
            </p>
          </div>
        </div>

        {account && isAdmin && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleDisconnect}
            disabled={removing}
            className="rounded-full text-xs text-destructive border-destructive/30 hover:bg-destructive/10 gap-1.5"
          >
            <Trash2 size={13} />
            {removing ? 'Removing...' : 'Disconnect'}
          </Button>
        )}
      </div>

      {error && <Alert variant="error">{error}</Alert>}
      {notice && <Alert variant="success">{notice}</Alert>}

      {loading ? (
        <p className="text-xs text-muted-foreground">Loading email configuration...</p>
      ) : (
        <form onSubmit={handleSave} className="space-y-4">
          {/* Provider Selector */}
          <div>
            <label className="block text-xs font-semibold text-foreground mb-2">
              Choose Email Provider
            </label>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {PROVIDER_ORDER.map((id) => {
                const p = EMAIL_PROVIDER_PRESETS[id]
                const selected = provider === id
                return (
                  <button
                    key={id}
                    type="button"
                    disabled={!isAdmin}
                    onClick={() => selectProvider(id)}
                    className={cn(
                      'flex flex-col items-start rounded-xl border p-3 text-left transition-all cursor-pointer disabled:opacity-60',
                      selected
                        ? 'border-primary bg-primary/5 ring-1 ring-primary/30'
                        : 'border-border bg-card hover:bg-muted/40'
                    )}
                  >
                    <span className="text-xs font-bold text-foreground">{p.shortLabel}</span>
                    <span className="text-[10px] text-muted-foreground mt-0.5 line-clamp-1">
                      {id === 'custom' ? 'SMTP / IMAP Host' : p.host}
                    </span>
                  </button>
                )
              })}
            </div>
            <p className="mt-2 rounded-xl border border-border/70 bg-muted/30 px-3 py-2 text-[11px] text-muted-foreground">
              {activePreset.hint}
            </p>
          </div>

          {/* Sender Identity */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="email-from-name" className="block text-xs font-semibold text-foreground mb-1">
                Sender Display Name
              </label>
              <Input
                id="email-from-name"
                value={fromName}
                onChange={(e) => setFromName(e.target.value)}
                placeholder={organizationName || 'e.g. Acme Events'}
                disabled={!isAdmin}
                required
                className="h-9 text-xs rounded-xl"
              />
            </div>
            <div>
              <label htmlFor="email-from-addr" className="block text-xs font-semibold text-foreground mb-1">
                Sender Email Address
              </label>
              <Input
                id="email-from-addr"
                type="email"
                value={fromEmail}
                onChange={(e) => setFromEmail(e.target.value)}
                placeholder="events@yourdomain.com"
                disabled={!isAdmin}
                required
                className="h-9 text-xs rounded-xl"
              />
            </div>
          </div>

          {/* Server Credentials */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label htmlFor="smtp-host" className="block text-xs font-semibold text-foreground mb-1">
                <span className="inline-flex items-center gap-1">
                  <Server size={12} className="text-muted-foreground" />
                  Outgoing Mail Server (SMTP Host)
                </span>
              </label>
              <Input
                id="smtp-host"
                value={smtpHost}
                onChange={(e) => setSmtpHost(e.target.value)}
                placeholder="smtp.yourdomain.com"
                disabled={!isAdmin}
                required
                className="h-9 text-xs rounded-xl font-mono"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="smtp-port" className="block text-xs font-semibold text-foreground mb-1">
                  Port
                </label>
                <Input
                  id="smtp-port"
                  type="number"
                  value={smtpPort}
                  onChange={(e) => {
                    const v = e.target.value
                    setSmtpPort(v)
                    if (v === '465') setSmtpSecure(true)
                    else if (v === '587') setSmtpSecure(false)
                  }}
                  placeholder="587"
                  disabled={!isAdmin}
                  required
                  className="h-9 text-xs rounded-xl font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-foreground mb-1">
                  Encryption
                </label>
                <button
                  type="button"
                  disabled={!isAdmin}
                  onClick={() => setSmtpSecure((s) => !s)}
                  className="h-9 w-full rounded-xl border border-input bg-background px-2 text-[11px] font-semibold text-foreground hover:bg-muted/50 cursor-pointer"
                >
                  {smtpSecure ? 'SSL/TLS' : 'STARTTLS'}
                </button>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="smtp-user" className="block text-xs font-semibold text-foreground mb-1">
                Email Username / Login
              </label>
              <Input
                id="smtp-user"
                value={smtpUser}
                onChange={(e) => {
                  setSmtpUser(e.target.value)
                  if (!fromEmail) setFromEmail(e.target.value)
                }}
                placeholder="you@yourdomain.com"
                disabled={!isAdmin}
                required
                className="h-9 text-xs rounded-xl"
              />
            </div>

            <div>
              <label htmlFor="smtp-pass" className="block text-xs font-semibold text-foreground mb-1">
                Password / App Password
              </label>
              <div className="relative">
                <Input
                  id="smtp-pass"
                  type={showPass ? 'text' : 'password'}
                  value={smtpPass}
                  onChange={(e) => setSmtpPass(e.target.value)}
                  placeholder={account ? '•••••••• (leave blank to keep saved)' : 'Enter password or app password'}
                  disabled={!isAdmin}
                  required={!account}
                  className="h-9 pr-9 text-xs rounded-xl"
                />
                <button
                  type="button"
                  onClick={() => setShowPass((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                  aria-label={showPass ? 'Hide password' : 'Show password'}
                >
                  {showPass ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="email-reply-to" className="block text-xs font-semibold text-foreground mb-1">
                Reply-To Email (Optional)
              </label>
              <Input
                id="email-reply-to"
                type="email"
                value={replyTo}
                onChange={(e) => setReplyTo(e.target.value)}
                placeholder="support@yourdomain.com"
                disabled={!isAdmin}
                className="h-9 text-xs rounded-xl"
              />
            </div>

            <div>
              <label htmlFor="email-test-to" className="block text-xs font-semibold text-foreground mb-1">
                Send Test Email To (Optional)
              </label>
              <Input
                id="email-test-to"
                type="email"
                value={testRecipient}
                onChange={(e) => setTestRecipient(e.target.value)}
                placeholder="your-inbox@example.com"
                disabled={!isAdmin}
                className="h-9 text-xs rounded-xl"
              />
            </div>
          </div>

          {isAdmin ? (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-border/50">
              <span className="text-[11px] text-muted-foreground">
                {account?.last_verified_at
                  ? `Last verified: ${new Date(account.last_verified_at).toLocaleString()}`
                  : 'Credentials are encrypted before saving.'}
              </span>
              <Button
                type="submit"
                disabled={saving}
                className="rounded-full bg-primary text-primary-foreground font-semibold text-xs gap-1.5"
              >
                <Send size={13} />
                {saving
                  ? 'Verifying & Saving...'
                  : testRecipient.trim()
                  ? 'Save, Verify & Send Test'
                  : 'Verify & Save Email Account'}
              </Button>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              Only organization admins can configure the email sending account.
            </p>
          )}
        </form>
      )}
    </Card>
  )
}
