import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';

function isPrivateIpv4(ip) {
  const parts = ip.split('.').map((n) => parseInt(n, 10));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

function isPrivateIpv6(ip) {
  const lower = ip.toLowerCase();
  if (lower === '::1' || lower === '::') return true;
  if (lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80:')) return true;
  if (lower.startsWith('::ffff:')) {
    const mapped = lower.slice(7);
    if (net.isIPv4(mapped)) return isPrivateIpv4(mapped);
  }
  return false;
}

export function isBlockedAddress(addr) {
  const ipType = net.isIP(addr);
  if (ipType === 4) return isPrivateIpv4(addr);
  if (ipType === 6) return isPrivateIpv6(addr);
  return true;
}

export async function validateWebhookUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || rawUrl.length < 8 || rawUrl.length > 500) {
    throw new Error('Webhook URL must be a valid HTTP/HTTPS URL (8-500 characters).');
  }
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Webhook URL is not valid.');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Only http:// and https:// webhook URLs are allowed.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Webhook URL must not include embedded credentials.');
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) {
    throw new Error('Local or internal webhook destinations are not permitted.');
  }

  if (net.isIP(host)) {
    if (isBlockedAddress(host)) {
      throw new Error('Private or loopback IP destinations are not permitted.');
    }
    return parsed.toString();
  }

  let resolved;
  try {
    resolved = await dns.lookup(host, { all: true });
  } catch {
    throw new Error('Webhook hostname could not be resolved.');
  }
  if (!resolved.length || resolved.some((entry) => isBlockedAddress(entry.address))) {
    throw new Error('Webhook destination resolves to a blocked private or loopback address.');
  }

  return parsed.toString();
}

export async function dispatchWebhook({ url, event, payload, secret }) {
  const safeUrl = await validateWebhookUrl(url);
  const body = JSON.stringify({
    event,
    sent_at: new Date().toISOString(),
    data: payload,
  });

  const headers = {
    'Content-Type': 'application/json',
    'User-Agent': 'CycleTrack-Webhook/1.0',
    'X-CycleTrack-Event': String(event || 'test.ping'),
  };

  if (secret && typeof secret === 'string' && secret.trim().length > 0) {
    const digest = crypto.createHmac('sha256', secret.trim()).update(body).digest('hex');
    headers['X-CycleTrack-Signature'] = `sha256=${digest}`;
  }

  const start = Date.now();
  try {
    const res = await fetch(safeUrl, {
      method: 'POST',
      headers,
      body,
      redirect: 'manual',
      signal: AbortSignal.timeout(6000),
    });
    const latencyMs = Date.now() - start;
    return {
      statusCode: res.status,
      success: res.ok,
      latencyMs,
      error: res.ok ? '' : `Remote endpoint returned HTTP ${res.status}`,
    };
  } catch (err) {
    const latencyMs = Date.now() - start;
    return {
      statusCode: 0,
      success: false,
      latencyMs,
      error: err.name === 'TimeoutError' ? 'Request timed out after 6s' : (err.message || 'Delivery failed').slice(0, 280),
    };
  }
}
