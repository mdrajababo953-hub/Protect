async function redisGet(key) {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

  if (!url || !token) {
    throw new Error('Database not configured');
  }

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(['GET', key])
  });

  if (!response.ok) {
    throw new Error('Database request failed');
  }

  return response.json();
}

export default async function handler(req, res) {
  const code = req.query?.code;

  if (!code || typeof code !== 'string' || !/^[a-zA-Z0-9_-]{2,32}$/.test(code)) {
    return res.status(404).send('Link not found');
  }

  try {
    const data = await redisGet(`link:${code}`);
    const targetUrl = data?.result;

    if (!targetUrl) {
      return res.status(404).send('Link not found');
    }

    const parsed = new URL(targetUrl);
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      return res.status(400).send('Invalid destination');
    }

    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader('Referrer-Policy', 'no-referrer');
    return res.redirect(302, targetUrl);
  } catch {
    return res.status(500).send('Server error');
  }
}
