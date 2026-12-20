const DEVCONGRESS_WORDMARK_URL = 'https://devcongress.org/images/logo-nav%402x.png';

const MARKDOWN_LINK_PATTERN = /\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g;
const STANDALONE_MARKDOWN_LINK_PATTERN = /^\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)$/;
const BARE_URL_PATTERN = /(https?:\/\/[^\s<>"')]+)/g;

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function textLine(value: string, fallback = ''): string {
  return value
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim() || fallback;
}

function safeHttpUrl(value: string): string | null {
  const candidate = value.trim();

  if (!candidate || candidate.length > 2048) return null;

  try {
    const url = new URL(candidate);

    if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password || !url.hostname) {
      return null;
    }

    return url.toString();
  } catch {
    return null;
  }
}

function linkifyText(raw: string): string {
  const parts: string[] = [];
  let cursor = 0;

  for (const match of raw.matchAll(MARKDOWN_LINK_PATTERN)) {
    const index = match.index ?? 0;
    const [full, label, rawUrl] = match;
    const url = safeHttpUrl(rawUrl);

    if (index > cursor) {
      parts.push(linkifyBareUrls(raw.slice(cursor, index)));
    }

    if (url) {
      parts.push(
        `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" style="color:#C80D68;font-weight:700;text-decoration:underline;">${escapeHtml(label.trim())}</a>`,
      );
    } else {
      parts.push(escapeHtml(full));
    }

    cursor = index + full.length;
  }

  if (cursor < raw.length) {
    parts.push(linkifyBareUrls(raw.slice(cursor)));
  }

  return parts.join('');
}

function linkifyBareUrls(raw: string): string {
  const parts: string[] = [];
  let cursor = 0;

  for (const match of raw.matchAll(BARE_URL_PATTERN)) {
    const index = match.index ?? 0;
    const [rawUrl] = match;
    const trimmed = rawUrl.replace(/[.,;:!?]+$/, '');
    const trailing = rawUrl.slice(trimmed.length);
    const url = safeHttpUrl(trimmed);

    if (index > cursor) {
      parts.push(escapeHtml(raw.slice(cursor, index)));
    }

    if (url) {
      parts.push(
        `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" style="color:#C80D68;font-weight:700;text-decoration:underline;word-break:break-word;">${escapeHtml(trimmed)}</a>`,
      );
    } else {
      parts.push(escapeHtml(trimmed));
    }

    if (trailing) {
      parts.push(escapeHtml(trailing));
    }

    cursor = index + rawUrl.length;
  }

  if (cursor < raw.length) {
    parts.push(escapeHtml(raw.slice(cursor)));
  }

  return parts.join('');
}

function renderBodyHtml(body: string): string {
  const blocks = body
    .replace(/\r\n/g, '\n')
    .trim()
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean);

  return blocks.map((block) => {
    const buttonMatch = block.match(STANDALONE_MARKDOWN_LINK_PATTERN);

    if (buttonMatch) {
      const url = safeHttpUrl(buttonMatch[2]);

      if (url) {
        return `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:6px 0 24px;"><tr><td align="center" bgcolor="#E8117F" style="background:#E8117F;border-radius:6px;"><a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:13px 22px;color:#FFFFFF;font-size:15px;font-weight:800;line-height:1.2;text-decoration:none;">${escapeHtml(buttonMatch[1].trim())}</a></td></tr></table>`;
      }
    }

    const lines = block.split('\n').map((line) => linkifyText(line)).join('<br />');

    return `<p class="email-copy" style="margin:0 0 18px;color:#333333;font-size:16px;line-height:1.65;">${lines}</p>`;
  }).join('');
}

function renderPlainTextBody(body: string): string {
  return body
    .replace(/\r\n/g, '\n')
    .trim()
    .replace(MARKDOWN_LINK_PATTERN, (full, label: string, rawUrl: string) => {
      const url = safeHttpUrl(rawUrl);

      return url ? `${label.trim()}: ${url}` : full;
    });
}

export function conferenceUpdateEmail(input: {
  recipientName: string;
  subject: string;
  body: string;
  audienceScope?: 'attendees' | 'all_community';
}): { html: string; text: string } {
  const isAllCommunity = input.audienceScope === 'all_community';
  const greetingName = textLine(input.recipientName, 'Friend');
  const eyebrow = isAllCommunity ? 'Community update' : 'Attendee update';
  const footer = isAllCommunity
    ? 'An update from DevCongress for DevCon26.'
    : 'An update about your DevCon26 registration.';
  const safeSubject = escapeHtml(textLine(input.subject, 'DevCon26 update'));
  const safeGreeting = escapeHtml(greetingName);
  const bodyHtml = renderBodyHtml(input.body);
  const plainBody = renderPlainTextBody(input.body);

  return {
    html: `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><title>${safeSubject}</title><style>:root{color-scheme:light dark;supported-color-schemes:light dark}@media (prefers-color-scheme:dark){.email-body,.email-canvas{background:#111111!important}.email-shell,.email-content{background:#1C1C1C!important;border-color:#3A3A3A!important}.email-heading,.email-header-context{color:#E5E5E5!important}.email-copy,.email-footer{color:#B8B8B8!important}}</style></head>`
      + `<body class="email-body" style="margin:0;background:#F5F2E8;color:#111111;font-family:Inter,'Helvetica Neue',Arial,sans-serif;">`
      + `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" class="email-canvas" style="width:100%;background:#F5F2E8;"><tr><td align="center" style="padding:32px 16px;">`
      + `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" class="email-shell" style="width:100%;max-width:620px;background:#FFFFFF;border:2px solid #111111;border-radius:8px;border-collapse:separate;overflow:hidden;">`
      + `<tr><td bgcolor="#111111" style="padding:21px 30px;background:#111111;"><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td valign="middle"><img src="${DEVCONGRESS_WORDMARK_URL}" width="152" alt="DevCongress" style="display:block;width:152px;max-width:100%;height:auto;border:0;color:#FFFFFF;font-size:18px;font-weight:700;"></td><td align="right" class="email-header-context" style="color:#FFFFFF;font-family:'Courier New',monospace;font-size:10px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;">${eyebrow}</td></tr></table></td></tr>`
      + `<tr><td style="font-size:0;line-height:0;"><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td width="52%" height="6" bgcolor="#E8117F" style="height:6px;background:#E8117F;">&nbsp;</td><td width="18%" height="6" bgcolor="#6A38F0" style="height:6px;background:#6A38F0;">&nbsp;</td><td width="30%" height="6" bgcolor="#F5E642" style="height:6px;background:#F5E642;">&nbsp;</td></tr></table></td></tr>`
      + `<tr><td class="email-content" style="padding:36px 34px 32px;background:#FFFFFF;">`
      + `<p style="margin:0 0 10px;color:#C80D68;font-family:'Courier New',monospace;font-size:11px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;">DevCon26</p>`
      + `<h1 class="email-heading" style="margin:0 0 22px;color:#111111;font-size:30px;font-weight:800;line-height:1.15;letter-spacing:-.02em;">${safeSubject}</h1>`
      + `<p class="email-copy" style="margin:0 0 18px;color:#111111;font-size:16px;line-height:1.6;">Hi ${safeGreeting},</p>`
      + bodyHtml
      + `<p class="email-footer" style="margin:24px 0 0;padding-top:20px;border-top:1px solid #DDD6C8;color:#777777;font-size:13px;line-height:1.6;">${footer}</p>`
      + `</td></tr></table></td></tr></table></body></html>`,
    text: `Hi ${greetingName},\n\n${plainBody}\n\n${footer}`,
  };
}
