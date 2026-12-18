import crypto from 'crypto';

const CHARS = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const RESERVED = new Set(['api', 'admin', 'login', 'index', 'create', 'go', 'assets']);

function generateCode(length = 5) {
  const bytes = crypto.randomBytes(length);
  let code = '';
  for (let i = 0; i < length; i++) {
    code += CHARS[bytes[i] % CHARS.length];
  }
  return code;
}

async function redisCommand(command) {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

  if (!url || !token) {
    throw new Error('Vercel-এ Upstash Redis ডাটাবেস যুক্ত করা হয়নি');
  }

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(command)
  });

  if (!response.ok) {
    throw new Error('Database request failed');
  }

  return response.json();
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  let body = {};
  if (req.body) {
    try {
      body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
    } catch {
      return res.status(400).json({ error: 'Invalid JSON' });
    }
  }

  const targetUrl = (req.query?.url || body.url || '').trim();
  const customCode = (req.query?.custom || body.customCode || '').trim();

  if (!targetUrl) {
    return res.status(400).json({ error: 'দয়া করে আপনার মূল লিংকটি দিন' });
  }

  try {
    const parsed = new URL(targetUrl);
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      return res.status(400).json({ error: 'শুধুমাত্র http:// বা https:// লিংক দেওয়া যাবে' });
    }
  } catch {
    return res.status(400).json({ error: 'সঠিক URL ফরম্যাট নয়' });
  }

  try {
    let shortCode = null;

    if (customCode) {
      if (!/^[a-zA-Z0-9_-]{2,32}$/.test(customCode)) {
        return res.status(400).json({
          error: 'কাস্টম নামে শুধু ইংরেজি অক্ষর, সংখ্যা, - বা _ ব্যবহার করুন (২-৩২ অক্ষর)'
        });
      }
      if (RESERVED.has(customCode.toLowerCase())) {
        return res.status(400).json({ error: 'এই নামটি সংরক্ষিত, অন্য একটি নাম দিন' });
      }

      const result = await redisCommand(['SET', `link:${customCode}`, targetUrl, 'NX']);
      if (result.result !== 'OK') {
        return res.status(409).json({ error: 'এই নামটি আগেই ব্যবহার করা হয়েছে, অন্য নাম দিন' });
      }
      shortCode = customCode;
    } else {
      for (let attempt = 0; attempt < 5; attempt++) {
        const candidate = generateCode(5);
        const result = await redisCommand(['SET', `link:${candidate}`, targetUrl, 'NX']);
        if (result.result === 'OK') {
          shortCode = candidate;
          break;
        }
      }
    }

    if (!shortCode) {
      return res.status(500).json({ error: 'লিংক তৈরি করা যায়নি, আবার চেষ্টা করুন' });
    }

    const proto = req.headers['x-forwarded-proto'] || 'https';
    const host = req.headers.host;

    return res.status(200).json({
      success: true,
      code: shortCode,
      shortUrl: `${proto}://${host}/${shortCode}`
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Server error' });
  }
}
