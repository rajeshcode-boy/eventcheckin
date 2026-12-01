import { describe, expect, it } from 'vitest'
import {
  DEFAULT_EVENT_TEMPLATES,
  EMAIL_PROVIDER_PRESETS,
  renderEmailTemplate,
} from '@/lib/email/providers'

describe('email providers and templates', () => {
  it('defines presets for google, microsoft, zoho, and custom', () => {
    expect(EMAIL_PROVIDER_PRESETS.google.host).toBe('smtp.gmail.com')
    expect(EMAIL_PROVIDER_PRESETS.microsoft.host).toBe('smtp.office365.com')
    expect(EMAIL_PROVIDER_PRESETS.zoho.host).toBe('smtp.zoho.com')
    expect(EMAIL_PROVIDER_PRESETS.custom.id).toBe('custom')
  })

  it('includes qr_ticket, venue_update, follow_up, and custom default templates', () => {
    const keys = DEFAULT_EVENT_TEMPLATES.map((t) => t.category)
    expect(keys).toEqual(['qr_ticket', 'venue_update', 'follow_up', 'custom'])
    const qr = DEFAULT_EVENT_TEMPLATES.find((t) => t.category === 'qr_ticket')!
    expect(qr.auto_send_on_register).toBe(true)
    expect(qr.include_qr).toBe(true)
  })

  it('renders template placeholders cleanly', () => {
    const result = renderEmailTemplate('Hi {{first_name}}, welcome to {{event_name}}! ID: {{registration_id}}', {
      first_name: 'Rajesh',
      event_name: 'Tech Summit',
      registration_id: 'ABC123',
    })
    expect(result).toBe('Hi Rajesh, welcome to Tech Summit! ID: ABC123')
  })
})
