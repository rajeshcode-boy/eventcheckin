export type EmailProviderId = 'google' | 'microsoft' | 'zoho' | 'custom'

export interface EmailProviderPreset {
  id: EmailProviderId
  label: string
  shortLabel: string
  host: string
  port: number
  secure: boolean
  hint: string
}

export const EMAIL_PROVIDER_PRESETS: Record<EmailProviderId, EmailProviderPreset> = {
  google: {
    id: 'google',
    label: 'Google / Gmail',
    shortLabel: 'Google',
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    hint: 'Use your Gmail or Google Workspace email and a 16-character Google App Password (recommended with 2-Step Verification).',
  },
  microsoft: {
    id: 'microsoft',
    label: 'Microsoft 365 / Outlook',
    shortLabel: 'Microsoft',
    host: 'smtp.office365.com',
    port: 587,
    secure: false,
    hint: 'Use your Outlook / Microsoft 365 email. Ensure "Authenticated SMTP" is enabled in Microsoft 365 Admin or use an App Password.',
  },
  zoho: {
    id: 'zoho',
    label: 'Zoho Mail',
    shortLabel: 'Zoho',
    host: 'smtp.zoho.com',
    port: 465,
    secure: true,
    hint: 'Use smtp.zoho.com (or smtp.zoho.in for India data centers) with your Zoho email and App-Specific Password.',
  },
  custom: {
    id: 'custom',
    label: 'Custom Email (SMTP / IMAP Server)',
    shortLabel: 'Custom',
    host: '',
    port: 587,
    secure: false,
    hint: 'Enter the outgoing mail server host, port (465 for SSL or 587 for STARTTLS), and credentials from your email provider or hosting panel.',
  },
}

export type EmailTemplateCategory = 'qr_ticket' | 'venue_update' | 'follow_up' | 'custom'

export interface EventEmailTemplateInput {
  template_key: string
  name: string
  category: EmailTemplateCategory
  enabled: boolean
  auto_send_on_register: boolean
  include_qr: boolean
  subject: string
  body: string
}

export const TEMPLATE_PLACEHOLDERS = [
  { key: '{{first_name}}', label: 'First Name' },
  { key: '{{full_name}}', label: 'Full Name' },
  { key: '{{event_name}}', label: 'Event Name' },
  { key: '{{event_date}}', label: 'Event Date' },
  { key: '{{event_time}}', label: 'Start Time' },
  { key: '{{venue}}', label: 'Venue / Location' },
  { key: '{{registration_id}}', label: 'Registration ID' },
  { key: '{{pass_url}}', label: 'Digital Pass Link' },
  { key: '{{org_name}}', label: 'Organization Name' },
]

export const DEFAULT_EVENT_TEMPLATES: EventEmailTemplateInput[] = [
  {
    template_key: 'qr_ticket',
    name: 'QR Code Ticket',
    category: 'qr_ticket',
    enabled: true,
    auto_send_on_register: true,
    include_qr: true,
    subject: 'Your QR Check-in Pass for {{event_name}}',
    body: `Hi {{first_name}},

You are confirmed for {{event_name}}!

Event Details:
- Date: {{event_date}} {{event_time}}
- Venue: {{venue}}
- Registration ID: {{registration_id}}

Please show the QR code below (or open your digital pass at {{pass_url}}) at the entrance desk for instant check-in.

We look forward to seeing you there!
{{org_name}}`,
  },
  {
    template_key: 'venue_update',
    name: 'Venue Update',
    category: 'venue_update',
    enabled: true,
    auto_send_on_register: false,
    include_qr: true,
    subject: 'Important Venue & Check-in Update: {{event_name}}',
    body: `Hi {{first_name}},

Here is an important update ahead of {{event_name}} on {{event_date}}:

Updated Venue / Arrival Instructions:
{{venue}}

Doors open ahead of {{event_time}}. Keep your Registration ID ({{registration_id}}) and QR pass handy for fast entry.

Best regards,
{{org_name}}`,
  },
  {
    template_key: 'follow_up',
    name: 'Follow-up',
    category: 'follow_up',
    enabled: true,
    auto_send_on_register: false,
    include_qr: false,
    subject: 'Thank you for joining {{event_name}}!',
    body: `Hi {{first_name}},

Thank you for being part of {{event_name}}! We hope you had a great experience connecting and learning with us.

If you have any questions or feedback, simply reply to this email.

Warm regards,
{{org_name}}`,
  },
  {
    template_key: 'custom',
    name: 'Custom Announcement',
    category: 'custom',
    enabled: true,
    auto_send_on_register: false,
    include_qr: false,
    subject: 'Update from {{event_name}}',
    body: `Hi {{first_name}},

We wanted to share an update regarding {{event_name}} ({{event_date}}).

Write your custom message here...

Best regards,
{{org_name}}`,
  },
]

export function renderEmailTemplate(
  template: string,
  vars: Record<string, string | null | undefined>
): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, key: string) => {
    const val = vars[key]
    return typeof val === 'string' ? val : ''
  })
}
