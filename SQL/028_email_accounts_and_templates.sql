-- Step 28: Organization-level linked email accounts (SMTP for Gmail, Microsoft, Zoho, Custom)
-- and per-event email templates (QR ticket, venue update, follow-up, custom) + send logs.

CREATE TABLE IF NOT EXISTS organization_email_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE UNIQUE,
  provider TEXT NOT NULL CHECK (provider IN ('google', 'microsoft', 'zoho', 'custom')),
  smtp_host TEXT NOT NULL,
  smtp_port INTEGER NOT NULL DEFAULT 587,
  smtp_secure BOOLEAN NOT NULL DEFAULT FALSE,
  smtp_user TEXT NOT NULL,
  smtp_pass_encrypted TEXT NOT NULL,
  from_name TEXT NOT NULL,
  from_email TEXT NOT NULL,
  reply_to TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  last_verified_at TIMESTAMPTZ,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Keep credentials strictly server-side (accessed via service-role API routes after auth check).
ALTER TABLE organization_email_accounts ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS event_email_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  template_key TEXT NOT NULL,
  name TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('qr_ticket', 'venue_update', 'follow_up', 'custom')),
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  auto_send_on_register BOOLEAN NOT NULL DEFAULT FALSE,
  include_qr BOOLEAN NOT NULL DEFAULT FALSE,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  last_sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (event_id, template_key)
);

ALTER TABLE event_email_templates ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Event managers can view email templates"
  ON event_email_templates FOR SELECT
  USING (event_can(event_id, 'manage_event'));

CREATE POLICY "Event managers can insert email templates"
  ON event_email_templates FOR INSERT
  WITH CHECK (event_can(event_id, 'manage_event'));

CREATE POLICY "Event managers can update email templates"
  ON event_email_templates FOR UPDATE
  USING (event_can(event_id, 'manage_event'))
  WITH CHECK (event_can(event_id, 'manage_event'));

CREATE POLICY "Event managers can delete email templates"
  ON event_email_templates FOR DELETE
  USING (event_can(event_id, 'manage_event'));

CREATE TABLE IF NOT EXISTS event_email_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  registration_id UUID REFERENCES registrations(id) ON DELETE SET NULL,
  template_key TEXT NOT NULL,
  recipient_email TEXT NOT NULL,
  subject TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('sent', 'failed')),
  error_message TEXT,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_event_email_logs_event_id ON event_email_logs(event_id, sent_at DESC);

ALTER TABLE event_email_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Event managers can view email logs"
  ON event_email_logs FOR SELECT
  USING (event_can(event_id, 'manage_event'));
