const { createHash } = require('node:crypto');

const RESEND_API = 'https://api.resend.com';
const DEFAULT_FORWARD_TO = 'timothy.o.ojo@gmail.com';
// Production maps lower-case aliases to private destinations outside the public repo.
const ALIASES = new Map(Object.entries(JSON.parse(process.env.INBOUND_ALIASES || '{}')));
const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;

function forwardingGroups(to) {
  const groups = new Map();
  // Use Resend's delivery addresses, never names or untrusted message headers.
  for (const entry of [to].flat()) {
    if (typeof entry !== 'string') continue;
    const address = (entry.match(/<([^<>]+)>\s*$/)?.[1] || entry).trim().toLowerCase();
    if (!/^[^\s@<>,]+@epimerlabs\.com$/.test(address)) continue;
    const destination = ALIASES.get(address) || DEFAULT_FORWARD_TO;
    if (!groups.has(destination)) groups.set(destination, new Set());
    groups.get(destination).add(address);
  }
  if (!groups.size) groups.set(DEFAULT_FORWARD_TO, new Set([to].flat().filter(Boolean)));
  return groups;
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  if (!process.env.INBOUND_TOKEN || req.query.token !== process.env.INBOUND_TOKEN) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const event = req.body || {};
  if (event.type !== 'email.received') {
    return res.status(200).json({ ignored: event.type || 'unknown' });
  }

  const emailId = event.data && (event.data.email_id || event.data.id);
  if (!emailId) {
    console.error('No email id in webhook payload:', JSON.stringify(event).slice(0, 500));
    return res.status(200).json({ ignored: 'no email id' });
  }

  const auth = { Authorization: `Bearer ${process.env.RESEND_API_KEY}` };

  const emailRes = await fetch(`${RESEND_API}/emails/receiving/${emailId}`, { headers: auth });
  if (!emailRes.ok) {
    console.error('Failed to fetch received email:', emailRes.status, await emailRes.text());
    return res.status(502).json({ error: 'fetch failed' });
  }
  const email = await emailRes.json();

  const attachments = [];
  let skippedAttachments = 0;
  try {
    const listRes = await fetch(`${RESEND_API}/emails/receiving/${emailId}/attachments`, { headers: auth });
    if (listRes.ok) {
      const list = await listRes.json();
      let total = 0;
      for (const att of list.data || []) {
        total += att.size || 0;
        if (total > MAX_ATTACHMENT_BYTES) { skippedAttachments++; continue; }
        const fileRes = await fetch(att.download_url);
        if (!fileRes.ok) { skippedAttachments++; continue; }
        const buf = Buffer.from(await fileRes.arrayBuffer());
        attachments.push({
          filename: att.filename || 'attachment',
          content: buf.toString('base64'),
          content_type: att.content_type,
        });
      }
    }
  } catch (err) {
    console.error('Attachment handling error:', err);
    skippedAttachments++;
  }

  // Send separately so recipients never see each other's inboxes or private aliases.
  let failed = false;
  for (const [destination, addresses] of forwardingGroups(email.to)) {
    const recipient = [...addresses].join(', ');
    const noteLines = [`Forwarded from ${recipient} (sent by ${email.from})`];
    if (skippedAttachments > 0) {
      noteLines.push(`${skippedAttachments} attachment(s) too large to forward; view in Resend dashboard.`);
    }
    const note = noteLines.join(' — ');

    const payload = {
      from: 'Epimer Labs Mail <hello@epimerlabs.com>',
      to: [destination],
      reply_to: email.from,
      subject: `[${recipient}] ${email.subject || '(no subject)'}`,
      attachments,
      text: `${note}\n\n${email.text || ''}`,
    };
    if (email.html) {
      payload.html = `<p style="color:#888;font-size:12px">${note}</p><hr>${email.html}`;
    }

    // A webhook retry after partial delivery must not duplicate the successful copy.
    const key = createHash('sha256').update(`${emailId}:${destination}`).digest('hex');
    const sendRes = await fetch(`${RESEND_API}/emails`, {
      method: 'POST',
      headers: { ...auth, 'Content-Type': 'application/json', 'Idempotency-Key': key },
      body: JSON.stringify(payload),
    });
    if (!sendRes.ok) {
      console.error('Forward send failed:', sendRes.status, await sendRes.text());
      failed = true;
    }
  }

  if (failed) return res.status(502).json({ error: 'forward failed' });
  return res.status(200).json({ forwarded: true });
};

module.exports.config = { maxDuration: 60 };
