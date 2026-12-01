import nodemailer from 'nodemailer'
import QRCode from 'qrcode'

// Server-only SMTP mailer using organization-linked email accounts.

export interface SmtpConfig {
  host: string
  port: number
  secure: boolean
  user: string
  pass: string
  fromName: string
  fromEmail: string
  replyTo?: string | null
}

export interface SendEmailOptions {
  to: string
  subject: string
  textBody: string
  eventName: string
  registrationId?: string | null
  passUrl?: string | null
  qrValue?: string | null
  includeQr?: boolean
}

export function createSmtpTransport(config: SmtpConfig) {
  return nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: {
      user: config.user,
      pass: config.pass,
    },
    connectionTimeout: 12000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  })
}

export async function verifySmtpConnection(config: SmtpConfig): Promise<void> {
  const transporter = createSmtpTransport(config)
  await transporter.verify()
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function buildHtmlBody(opts: SendEmailOptions, hasQrAttachment: boolean): string {
  const paragraphs = opts.textBody
    .split(/\n{2,}/)
    .map((block) => {
      const lines = block
        .split('\n')
        .map((line) => escapeHtml(line))
        .join('<br />')
      return `<p style="margin: 0 0 14px 0; color: #1f2937; font-size: 15px; line-height: 1.6;">${lines}</p>`
    })
    .join('')

  const qrSection =
    hasQrAttachment || opts.passUrl
      ? `
      <div style="margin: 24px 0; padding: 20px; border: 1px solid #e5e7eb; border-radius: 14px; background-color: #f9fafb; text-align: center;">
        ${
          hasQrAttachment
            ? `<div style="margin-bottom: 12px;">
                 <img src="cid:qrcode-pass" alt="Event Check-in QR Code" width="210" height="210" style="display: inline-block; border-radius: 10px; border: 1px solid #e5e7eb; background: #ffffff; padding: 8px;" />
               </div>`
            : ''
        }
        ${
          opts.registrationId
            ? `<p style="margin: 0 0 10px 0; font-family: monospace; font-size: 13px; font-weight: 700; color: #111827; letter-spacing: 0.06em;">REGISTRATION ID: ${escapeHtml(opts.registrationId)}</p>`
            : ''
        }
        ${
          opts.passUrl
            ? `<a href="${escapeHtml(opts.passUrl)}" target="_blank" rel="noopener noreferrer" style="display: inline-block; padding: 10px 20px; background-color: #1a4439; color: #ffffff; text-decoration: none; border-radius: 9999px; font-size: 13px; font-weight: 600;">Open Digital Pass</a>`
            : ''
        }
      </div>`
      : ''

  return `<!DOCTYPE html>
<html>
  <body style="margin: 0; padding: 24px 12px; background-color: #f3f4f6; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
    <div style="max-width: 580px; margin: 0 auto; background-color: #ffffff; border-radius: 16px; border: 1px solid #e5e7eb; overflow: hidden;">
      <div style="background-color: #1a4439; padding: 20px 24px;">
        <p style="margin: 0; color: #a7f3d0; font-size: 11px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase;">Event Pass &amp; Updates</p>
        <h1 style="margin: 6px 0 0 0; color: #ffffff; font-size: 20px; font-weight: 700;">${escapeHtml(opts.eventName)}</h1>
      </div>
      <div style="padding: 24px;">
        ${paragraphs}
        ${qrSection}
      </div>
      <div style="padding: 14px 24px; background-color: #f9fafb; border-top: 1px solid #e5e7eb; text-align: center;">
        <p style="margin: 0; color: #6b7280; font-size: 11px;">Sent via EventCheckin</p>
      </div>
    </div>
  </body>
</html>`
}

export async function sendEventEmail(config: SmtpConfig, opts: SendEmailOptions): Promise<void> {
  const transporter = createSmtpTransport(config)

  let qrBuffer: Buffer | null = null
  if (opts.includeQr && (opts.qrValue || opts.passUrl)) {
    const payload = opts.qrValue || opts.passUrl!
    qrBuffer = await QRCode.toBuffer(payload, {
      type: 'png',
      width: 280,
      margin: 2,
      color: { dark: '#111827', light: '#ffffff' },
    })
  }

  const fromHeader = config.fromName
    ? `"${config.fromName.replace(/"/g, '')}" <${config.fromEmail}>`
    : config.fromEmail

  await transporter.sendMail({
    from: fromHeader,
    to: opts.to,
    replyTo: config.replyTo || config.fromEmail,
    subject: opts.subject,
    text: opts.textBody + (opts.passUrl ? `\n\nDigital Pass: ${opts.passUrl}` : ''),
    html: buildHtmlBody(opts, Boolean(qrBuffer)),
    attachments: qrBuffer
      ? [
          {
            filename: 'event-qr-pass.png',
            content: qrBuffer,
            cid: 'qrcode-pass',
          },
        ]
      : [],
  })
}
