'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { supabase } from '@/lib/supabase'
import {
  DEFAULT_EVENT_TEMPLATES,
  TEMPLATE_PLACEHOLDERS,
  type EmailTemplateCategory,
  type EventEmailTemplateInput,
} from '@/lib/email/providers'
import type { RegistrationRow } from '@/components/RegistrationSettings'
import { useConfirm } from '@/components/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Badge } from '@/components/ui/badge'
import { Alert } from '@/components/ui/alert'
import { CustomSelect } from '@/components/ui/custom-select'
import { cn } from '@/lib/utils'
import {
  Mail,
  QrCode,
  MapPin,
  MessageSquareHeart,
  Sparkles,
  Plus,
  Save,
  Send,
  CheckCircle2,
  AlertTriangle,
  Trash2,
  ExternalLink,
} from 'lucide-react'

interface SavedTemplateRow extends EventEmailTemplateInput {
  id?: string
  last_sent_at?: string | null
}

function categoryIcon(cat: EmailTemplateCategory) {
  switch (cat) {
    case 'qr_ticket':
      return <QrCode size={15} className="text-emerald-600 dark:text-emerald-400" />
    case 'venue_update':
      return <MapPin size={15} className="text-blue-600 dark:text-blue-400" />
    case 'follow_up':
      return <MessageSquareHeart size={15} className="text-purple-600 dark:text-purple-400" />
    default:
      return <Sparkles size={15} className="text-amber-600 dark:text-amber-400" />
  }
}

export default function EventEmailTab({
  eventUuid,
  organizationId,
  registrations,
  canManage = true,
}: {
  eventUuid: string
  organizationId: string
  registrations: RegistrationRow[]
  canManage?: boolean
}) {
  const { confirm, dialog } = useConfirm()
  const [templates, setTemplates] = useState<SavedTemplateRow[]>(DEFAULT_EVENT_TEMPLATES)
  const [selectedKey, setSelectedKey] = useState<string>('qr_ticket')
  const [linkedAccount, setLinkedAccount] = useState<{ from_name: string; from_email: string } | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [sending, setSending] = useState(false)
  const [testing, setTesting] = useState(false)
  const [audience, setAudience] = useState<'approved' | 'all_active' | 'checked_in'>('approved')
  const [testEmail, setTestEmail] = useState('')
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const bodyRef = useRef<HTMLTextAreaElement | null>(null)

  const authHeader = async (): Promise<Record<string, string>> => {
    const { data } = await supabase.auth.getSession()
    const token = data.session?.access_token
    return token ? { Authorization: `Bearer ${token}` } : {}
  }

  const loadData = useCallback(async () => {
    setLoading(true)
    try {
      const [headers, userRes, tplRes] = await Promise.all([
        authHeader(),
        supabase.auth.getUser(),
        supabase
          .from('event_email_templates')
          .select('id, template_key, name, category, enabled, auto_send_on_register, include_qr, subject, body, last_sent_at')
          .eq('event_id', eventUuid)
          .order('created_at'),
      ])

      if (userRes.data.user?.email && !testEmail) {
        setTestEmail(userRes.data.user.email)
      }

      const accRes = await fetch('/api/organization/email-account', { headers })
      if (accRes.ok) {
        const accJson = await accRes.json()
        setLinkedAccount(
          accJson.account
            ? { from_name: accJson.account.from_name, from_email: accJson.account.from_email }
            : null
        )
      }

      const saved = (tplRes.data ?? []) as SavedTemplateRow[]
      const savedMap = new Map(saved.map((t) => [t.template_key, t]))

      // Merge saved templates with defaults, plus any extra custom templates
      const merged: SavedTemplateRow[] = DEFAULT_EVENT_TEMPLATES.map(
        (def) => savedMap.get(def.template_key) ?? { ...def }
      )
      for (const s of saved) {
        if (!DEFAULT_EVENT_TEMPLATES.some((d) => d.template_key === s.template_key)) {
          merged.push(s)
        }
      }
      setTemplates(merged)
    } finally {
      setLoading(false)
    }
  }, [eventUuid])

  useEffect(() => {
    loadData()
  }, [loadData])

  const activeTemplate: SavedTemplateRow = useMemo(
    () => templates.find((t) => t.template_key === selectedKey) ?? templates[0] ?? DEFAULT_EVENT_TEMPLATES[0]!,
    [templates, selectedKey]
  )

  const updateActive = (patch: Partial<SavedTemplateRow>) => {
    setNotice('')
    setError('')
    setTemplates((prev) =>
      prev.map((t) => (t.template_key === activeTemplate.template_key ? { ...t, ...patch } : t))
    )
  }

  const insertPlaceholder = (placeholder: string) => {
    const el = bodyRef.current
    if (!el) {
      updateActive({ body: `${activeTemplate.body}${placeholder}` })
      return
    }
    const start = el.selectionStart ?? activeTemplate.body.length
    const end = el.selectionEnd ?? activeTemplate.body.length
    const next =
      activeTemplate.body.slice(0, start) + placeholder + activeTemplate.body.slice(end)
    updateActive({ body: next })
    requestAnimationFrame(() => {
      el.focus()
      const pos = start + placeholder.length
      el.setSelectionRange(pos, pos)
    })
  }

  const handleSaveTemplate = async () => {
    if (!activeTemplate.name.trim() || !activeTemplate.subject.trim() || !activeTemplate.body.trim()) {
      setError('Template name, subject, and body are required.')
      return
    }
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const payload = {
        event_id: eventUuid,
        organization_id: organizationId,
        template_key: activeTemplate.template_key,
        name: activeTemplate.name.trim(),
        category: activeTemplate.category,
        enabled: activeTemplate.enabled,
        auto_send_on_register: activeTemplate.auto_send_on_register,
        include_qr: activeTemplate.include_qr,
        subject: activeTemplate.subject.trim(),
        body: activeTemplate.body,
        updated_at: new Date().toISOString(),
      }

      const { data, error: saveErr } = await supabase
        .from('event_email_templates')
        .upsert(payload, { onConflict: 'event_id,template_key' })
        .select('id, last_sent_at')
        .single()

      if (saveErr) {
        setError('Could not save email template. Try again.')
        return
      }

      updateActive({ id: data?.id })
      setNotice(`Saved "${activeTemplate.name}" template.`)
    } finally {
      setSaving(false)
    }
  }

  const handleAddCustomTemplate = () => {
    const key = `custom_${Date.now().toString(36)}`
    const next: SavedTemplateRow = {
      template_key: key,
      name: 'New Custom Email',
      category: 'custom',
      enabled: true,
      auto_send_on_register: false,
      include_qr: false,
      subject: 'Update for {{event_name}}',
      body: `Hi {{first_name}},\n\nWrite your custom update for {{event_name}} here...\n\nBest regards,\n{{org_name}}`,
    }
    setTemplates((prev) => [...prev, next])
    setSelectedKey(key)
    setNotice('')
    setError('')
  }

  const handleDeleteCustomTemplate = async (tpl: SavedTemplateRow) => {
    if (!(await confirm({
      title: `Delete "${tpl.name}"?`,
      description: 'This custom email template will be removed from this event.',
      confirmLabel: 'Delete',
      destructive: true,
    }))) return

    if (tpl.id) {
      await supabase.from('event_email_templates').delete().eq('id', tpl.id)
    }
    setTemplates((prev) => prev.filter((t) => t.template_key !== tpl.template_key))
    setSelectedKey('qr_ticket')
  }

  const audienceCounts = useMemo(() => {
    const approved = registrations.filter((r) => r.registration_status === 'approved').length
    const allActive = registrations.filter(
      (r) => !['cancelled', 'rejected'].includes(r.registration_status)
    ).length
    const checkedIn = registrations.filter(
      (r) => Array.isArray(r.checkins) && r.checkins.length > 0
    ).length
    return { approved, all_active: allActive, checked_in: checkedIn }
  }, [registrations])

  const handleSendTest = async () => {
    if (!testEmail.trim()) {
      setError('Enter an email address to send the test email.')
      return
    }
    setTesting(true)
    setError('')
    setNotice('')
    try {
      const headers = await authHeader()
      const res = await fetch(`/api/events/${eventUuid}/emails/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({
          templateKey: activeTemplate.template_key,
          subject: activeTemplate.subject,
          body: activeTemplate.body,
          includeQr: activeTemplate.include_qr,
          testTo: testEmail.trim(),
        }),
      })
      const json = await res.json()
      if (!res.ok) {
        setError(json.error || 'Could not send test email.')
        return
      }
      setNotice(`Test email sent to ${testEmail.trim()}!`)
    } finally {
      setTesting(false)
    }
  }

  const handleSendToAttendees = async () => {
    const count = audienceCounts[audience]
    if (count === 0) {
      setError('There are no attendees in the selected audience.')
      return
    }

    const ok = await confirm({
      title: `Send "${activeTemplate.name}" to ${count} attendee${count === 1 ? '' : 's'}?`,
      description: `Emails will be sent from ${linkedAccount?.from_email || 'your linked email account'}.`,
      confirmLabel: `Send to ${count} Attendee${count === 1 ? '' : 's'}`,
    })
    if (!ok) return

    setSending(true)
    setError('')
    setNotice('')
    try {
      // Save latest edits before sending
      await handleSaveTemplate()

      const headers = await authHeader()
      const res = await fetch(`/api/events/${eventUuid}/emails/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({
          templateKey: activeTemplate.template_key,
          subject: activeTemplate.subject,
          body: activeTemplate.body,
          includeQr: activeTemplate.include_qr,
          audience,
        }),
      })
      const json = await res.json()
      if (!res.ok) {
        setError(json.error || 'Failed to send emails.')
        return
      }
      setNotice(
        `Sent ${json.sent} of ${json.total} email${json.total === 1 ? '' : 's'}${
          json.failed > 0 ? ` (${json.failed} failed)` : '!'
        }`
      )
    } finally {
      setSending(false)
    }
  }

  if (loading) {
    return <p className="text-xs text-muted-foreground py-4">Loading email templates...</p>
  }

  return (
    <div className="space-y-5">
      {dialog}

      {/* Organization Email Connection Status */}
      {linkedAccount ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3">
          <div className="flex items-center gap-2.5 text-xs">
            <CheckCircle2 size={16} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span className="text-foreground font-medium">
              Sending from <strong>{linkedAccount.from_name}</strong> ({linkedAccount.from_email})
            </span>
          </div>
          <Link
            href="/organization"
            className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
          >
            <span>Change email account</span>
            <ExternalLink size={12} />
          </Link>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3">
          <div className="flex items-center gap-2.5 text-xs">
            <AlertTriangle size={16} className="text-amber-600 dark:text-amber-400 shrink-0" />
            <span className="text-foreground font-medium">
              Link a Google, Microsoft, Zoho, or custom email account in Organization Settings to send QR tickets and attendee emails.
            </span>
          </div>
          <Button
            size="sm"
            variant="outline"
            className="rounded-full text-xs font-semibold"
            render={<Link href="/organization" />}
            nativeButton={false}
          >
            Link Email Account →
          </Button>
        </div>
      )}

      {error && <Alert variant="error">{error}</Alert>}
      {notice && <Alert variant="success">{notice}</Alert>}

      <div className="grid gap-5 lg:grid-cols-[260px_minmax(0,1fr)] items-start">
        {/* Left: Template List */}
        <div className="space-y-2">
          <div className="flex items-center justify-between px-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Attendee Emails
            </span>
            {canManage && (
              <button
                type="button"
                onClick={handleAddCustomTemplate}
                className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline cursor-pointer"
              >
                <Plus size={13} />
                Add Custom
              </button>
            )}
          </div>

          <div className="space-y-1.5">
            {templates.map((tpl) => {
              const active = tpl.template_key === activeTemplate.template_key
              const isExtraCustom =
                !DEFAULT_EVENT_TEMPLATES.some((d) => d.template_key === tpl.template_key)
              return (
                <div
                  key={tpl.template_key}
                  onClick={() => {
                    setSelectedKey(tpl.template_key)
                    setError('')
                    setNotice('')
                  }}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') setSelectedKey(tpl.template_key)
                  }}
                  className={cn(
                    'flex items-center justify-between gap-2 rounded-xl border p-3 transition-all cursor-pointer',
                    active
                      ? 'border-primary bg-primary/5 ring-1 ring-primary/25'
                      : 'border-border bg-card hover:bg-muted/40'
                  )}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="shrink-0">{categoryIcon(tpl.category)}</span>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-foreground truncate">{tpl.name}</p>
                      <p className="text-[10px] text-muted-foreground">
                        {tpl.category === 'qr_ticket'
                          ? tpl.enabled && tpl.auto_send_on_register
                            ? 'Auto-send on registration'
                            : 'Manual send'
                          : tpl.include_qr
                          ? 'Includes QR Pass'
                          : 'Email update'}
                      </p>
                    </div>
                  </div>

                  {isExtraCustom && canManage && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        handleDeleteCustomTemplate(tpl)
                      }}
                      className="text-muted-foreground hover:text-destructive p-1 cursor-pointer"
                      title="Delete custom template"
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                </div>
              )
            })}
          </div>
        </div>

        {/* Right: Template Editor & Sender */}
        <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/50 pb-3">
            <div className="flex items-center gap-2">
              {categoryIcon(activeTemplate.category)}
              <h3 className="text-base font-bold text-foreground">{activeTemplate.name}</h3>
              {activeTemplate.include_qr && (
                <Badge variant="outline" className="text-[10px] font-semibold">
                  QR Code Attached
                </Badge>
              )}
            </div>

            {canManage && (
              <Button
                type="button"
                size="sm"
                onClick={handleSaveTemplate}
                disabled={saving}
                className="rounded-full text-xs font-semibold gap-1.5"
              >
                <Save size={13} />
                {saving ? 'Saving...' : 'Save Template'}
              </Button>
            )}
          </div>

          {/* Toggles */}
          <div className="flex flex-wrap gap-4 rounded-xl border border-border/60 bg-muted/30 p-3">
            {activeTemplate.category === 'qr_ticket' && (
              <label className="flex items-center gap-2 text-xs font-medium text-foreground cursor-pointer">
                <Switch
                  checked={activeTemplate.enabled && activeTemplate.auto_send_on_register}
                  disabled={!canManage}
                  onCheckedChange={(checked) =>
                    updateActive({ enabled: checked, auto_send_on_register: checked })
                  }
                />
                <span>Auto-send QR ticket email when an attendee registers</span>
              </label>
            )}

            <label className="flex items-center gap-2 text-xs font-medium text-foreground cursor-pointer">
              <Switch
                checked={activeTemplate.include_qr}
                disabled={!canManage}
                onCheckedChange={(checked) => updateActive({ include_qr: checked })}
              />
              <span>Attach scannable QR Code &amp; Digital Pass link</span>
            </label>
          </div>

          {/* Name & Subject */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-foreground mb-1">
                Email Label
              </label>
              <Input
                value={activeTemplate.name}
                onChange={(e) => updateActive({ name: e.target.value })}
                disabled={!canManage}
                className="h-9 text-xs rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-foreground mb-1">
                Subject Line
              </label>
              <Input
                value={activeTemplate.subject}
                onChange={(e) => updateActive({ subject: e.target.value })}
                disabled={!canManage}
                placeholder="Email subject..."
                className="h-9 text-xs rounded-xl"
              />
            </div>
          </div>

          {/* Body + Variables */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
              <label className="text-xs font-semibold text-foreground">
                Message Content
              </label>
              <span className="text-[11px] text-muted-foreground">
                Click a tag to insert:
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5 mb-2">
              {TEMPLATE_PLACEHOLDERS.map((p) => (
                <button
                  key={p.key}
                  type="button"
                  disabled={!canManage}
                  onClick={() => insertPlaceholder(p.key)}
                  className="rounded-full border border-border bg-muted/50 px-2.5 py-0.5 text-[11px] font-medium text-foreground hover:bg-primary/10 hover:border-primary/40 transition-colors cursor-pointer disabled:opacity-50"
                >
                  + {p.label}
                </button>
              ))}
            </div>

            <textarea
              ref={bodyRef}
              rows={9}
              value={activeTemplate.body}
              onChange={(e) => updateActive({ body: e.target.value })}
              disabled={!canManage}
              className="w-full rounded-xl border border-input bg-background px-3 py-2.5 text-xs leading-relaxed text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>

          {/* Send & Test Actions */}
          {canManage && (
            <div className="rounded-xl border border-border bg-muted/20 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-bold text-foreground flex items-center gap-1.5">
                    <Mail size={14} className="text-primary" />
                    Send to Registered Attendees
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Send this email immediately to your selected attendee group or send a test first.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto] items-end pt-1">
                <div>
                  <label className="block text-[11px] font-semibold text-muted-foreground mb-1">
                    Recipient Audience
                  </label>
                  <CustomSelect
                    value={audience}
                    onChange={(v) => setAudience(v as 'approved' | 'all_active' | 'checked_in')}
                    options={[
                      {
                        value: 'approved',
                        label: `Approved Registered Attendees (${audienceCounts.approved})`,
                      },
                      {
                        value: 'all_active',
                        label: `All Active Guests incl. Pending (${audienceCounts.all_active})`,
                      },
                      {
                        value: 'checked_in',
                        label: `Checked-in Attendees Only (${audienceCounts.checked_in})`,
                      },
                    ]}
                  />
                </div>

                <Button
                  type="button"
                  onClick={handleSendToAttendees}
                  disabled={sending || !linkedAccount}
                  className="rounded-full bg-primary text-primary-foreground text-xs font-semibold gap-1.5 h-9 px-4"
                >
                  <Send size={13} />
                  {sending
                    ? 'Sending...'
                    : `Send to ${audienceCounts[audience]} Attendee${audienceCounts[audience] === 1 ? '' : 's'}`}
                </Button>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border/50">
                <Input
                  type="email"
                  value={testEmail}
                  onChange={(e) => setTestEmail(e.target.value)}
                  placeholder="Enter email for a quick test..."
                  className="h-8 max-w-xs text-xs rounded-xl"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleSendTest}
                  disabled={testing || !linkedAccount}
                  className="rounded-full text-xs h-8"
                >
                  {testing ? 'Sending test...' : 'Send Test Email'}
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
