import { Resend } from "resend"

export type EmailSendResult =
  | { status: "sent"; id: string }
  | { status: "skipped"; reason: "missing_api_key" }
  | { status: "failed"; error: string }

export type ResendLike = {
  emails: {
    send: (payload: {
      from: string
      to: string
      subject: string
      html: string
    }) => Promise<{ data?: { id?: string } | null; error?: { message?: string } | null }>
  }
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
}

function wrapBrandHtml(title: string, bodyHtml: string): string {
  return `<!doctype html>
<html>
  <body style="margin:0;padding:24px;background-color:#121420;color:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background-color:#181a28;border:1px solid rgba(255,255,255,0.1);border-radius:12px;overflow:hidden;">
      <tr>
        <td style="padding:20px 24px;border-bottom:1px solid rgba(255,255,255,0.08);background-color:#121420;">
          <span style="font-size:18px;font-weight:800;letter-spacing:-0.03em;color:#ffffff;">Khel<span style="color:#B0228C;">.com</span></span>
        </td>
      </tr>
      <tr>
        <td style="padding:24px;">
          <h1 style="margin:0 0 12px;font-size:20px;font-weight:700;color:#ffffff;">${escapeHtml(title)}</h1>
          ${bodyHtml}
        </td>
      </tr>
      <tr>
        <td style="padding:16px 24px;border-top:1px solid rgba(255,255,255,0.08);font-size:12px;color:#a1a1aa;">
          Khel.com Partner Operations · Automated Notification
        </td>
      </tr>
    </table>
  </body>
</html>`
}

export async function sendPartnerEmail(
  params: { to: string; subject: string; html: string },
  resendFactory?: (apiKey: string) => ResendLike,
): Promise<EmailSendResult> {
  const apiKey = process.env.RESEND_API_KEY?.trim()
  if (!apiKey) {
    console.warn("[partner-emails] RESEND_API_KEY is unset; skipping email send.")
    return { status: "skipped", reason: "missing_api_key" }
  }

  const from = process.env.EMAIL_FROM?.trim() || "Khel.com <onboarding@khel.com>"

  try {
    const client = resendFactory ? resendFactory(apiKey) : new Resend(apiKey)
    const result = await client.emails.send({
      from,
      to: params.to,
      subject: params.subject,
      html: params.html,
    })
    if (result.error) {
      return { status: "failed", error: result.error.message || "Resend API error" }
    }
    return { status: "sent", id: result.data?.id ?? "unknown" }
  } catch (err) {
    return {
      status: "failed",
      error: err instanceof Error ? err.message : "Unknown email error",
    }
  }
}

export async function sendApplicationReceivedEmail(
  params: { to: string; venueName: string; city?: string | null },
  resendFactory?: (apiKey: string) => ResendLike,
): Promise<EmailSendResult> {
  const venue = escapeHtml(params.venueName)
  const cityText = params.city ? ` in <strong>${escapeHtml(params.city)}</strong>` : ""
  const html = wrapBrandHtml(
    "We received your venue application",
    `<p style="margin:0 0 12px;line-height:1.6;color:#d4d4d8;">Thank you for choosing <strong>Khel.com</strong> as a partner. We have received your application for <strong>${venue}</strong>${cityText}.</p>
     <p style="margin:0;line-height:1.6;color:#a1a1aa;">Our verification team will review your business contact details, map pin, and venue photos and follow up shortly.</p>`,
  )
  return sendPartnerEmail(
    { to: params.to, subject: `Application received: ${params.venueName}`, html },
    resendFactory,
  )
}

export async function sendApplicationApprovedEmail(
  params: { to: string; venueName: string },
  resendFactory?: (apiKey: string) => ResendLike,
): Promise<EmailSendResult> {
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/+$/, "")
  const encodedEmail = encodeURIComponent(params.to)
  const signupUrl = `${appUrl}/signup?email=${encodedEmail}&next=/partner/dashboard`
  const loginUrl = `${appUrl}/login?next=/partner/dashboard`

  const html = wrapBrandHtml(
    "Your venue has been approved!",
    `<p style="margin:0 0 12px;line-height:1.6;color:#d4d4d8;">Great news — <strong>${escapeHtml(params.venueName)}</strong> has been approved on Khel.com.</p>
     <p style="margin:0 0 18px;line-height:1.6;color:#a1a1aa;">Sign up or sign in with <strong>${escapeHtml(params.to)}</strong> to automatically claim your venue and unlock your Partner Dashboard.</p>
     <p style="margin:0 0 16px;">
       <a href="${signupUrl}" style="display:inline-block;padding:10px 18px;background-color:#B0228C;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:600;">Claim Venue & Open Dashboard</a>
     </p>
     <p style="margin:0;font-size:13px;color:#a1a1aa;">Already have an account? <a href="${loginUrl}" style="color:#B0228C;">Sign in here</a>.</p>`,
  )
  return sendPartnerEmail(
    { to: params.to, subject: `Approved: ${params.venueName} is ready on Khel.com`, html },
    resendFactory,
  )
}

export async function sendApplicationRejectedEmail(
  params: { to: string; venueName: string; reason: string },
  resendFactory?: (apiKey: string) => ResendLike,
): Promise<EmailSendResult> {
  const html = wrapBrandHtml(
    "Update on your venue application",
    `<p style="margin:0 0 12px;line-height:1.6;color:#d4d4d8;">We reviewed your application for <strong>${escapeHtml(params.venueName)}</strong>, and it could not be approved at this time.</p>
     <div style="margin:0 0 14px;padding:12px 14px;background-color:#121420;border-left:3px solid #B0228C;border-radius:6px;color:#f4f4f5;">
       <strong>Reason:</strong> ${escapeHtml(params.reason)}
     </div>
     <p style="margin:0;line-height:1.6;color:#a1a1aa;">Please update the requested details and resubmit your application after 24 hours.</p>`,
  )
  return sendPartnerEmail(
    { to: params.to, subject: `Application update: ${params.venueName}`, html },
    resendFactory,
  )
}
