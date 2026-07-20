const express = require('express');
const https = require('https');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 3001;
const CONFIG_PATH = path.join(__dirname, 'config.json');

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Load tokens from config file
function loadConfig() {
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      const data = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
      return { idToken: data.idToken || '', xsrfToken: data.xsrfToken || '' };
    }
  } catch (e) {}
  return { idToken: '', xsrfToken: '' };
}

// Save tokens to config file
function saveConfig(tokens) {
  try {
    fs.writeFileSync(CONFIG_PATH, JSON.stringify(tokens, null, 2));
  } catch (e) {}
}

let storedTokens = loadConfig();

// Watch config file for changes
let configWatchTimeout = null;
fs.watchFile(CONFIG_PATH, { interval: 1000 }, () => {
  clearTimeout(configWatchTimeout);
  configWatchTimeout = setTimeout(() => {
    const newConfig = loadConfig();
    if (newConfig.idToken !== storedTokens.idToken || newConfig.xsrfToken !== storedTokens.xsrfToken) {
      storedTokens = newConfig;
      console.log('Config reloaded');
    }
  }, 500);
});

app.post('/api/auth/tokens', (req, res) => {
  const { idToken, xsrfToken } = req.body;
  if (!idToken) return res.status(400).json({ error: 'idToken required' });
  storedTokens.idToken = idToken;
  storedTokens.xsrfToken = xsrfToken || '';
  saveConfig(storedTokens);
  res.json({ ok: true });
});

app.get('/api/auth/status', (req, res) => {
  res.json({ connected: !!storedTokens.idToken });
});

app.post('/api/auth/logout', (req, res) => {
  storedTokens = { idToken: '', xsrfToken: '' };
  saveConfig(storedTokens);
  res.json({ ok: true });
});

// Private proxy (authenticated)
app.all('/eldorado/*', (req, res) => {
  if (!storedTokens.idToken) return res.status(401).json({ error: 'Not authenticated' });

  const eldoradoPath = req.params[0];
  const qs = req.url.includes('?') ? req.url.split('?')[1] : '';

  let cookie = `__Host-EldoradoIdToken=${storedTokens.idToken}`;
  if (storedTokens.xsrfToken) cookie += `; __Host-XSRF-TOKEN=${storedTokens.xsrfToken}`;

  const headers = { 'Cookie': cookie, 'Accept': 'application/json', 'swagger': 'Swagger request' };
  if (storedTokens.xsrfToken) headers['x-xsrf-token'] = storedTokens.xsrfToken;

  const bodyStr = (req.method !== 'GET' && req.method !== 'HEAD' && req.body) ? JSON.stringify(req.body) : null;
  if (bodyStr) { headers['Content-Type'] = 'application/json'; headers['Content-Length'] = Buffer.byteLength(bodyStr); }

  const options = { hostname: 'www.eldorado.gg', port: 443, path: `/api/${eldoradoPath}${qs ? '?' + qs : ''}`, method: req.method, headers };

  const proxyReq = https.request(options, (proxyRes) => {
    let body = '';
    proxyRes.on('data', chunk => body += chunk);
    proxyRes.on('end', () => {
      res.status(proxyRes.statusCode);
      try { res.json(JSON.parse(body)); } catch { res.send(body); }
    });
  });
  proxyReq.on('error', e => res.status(502).json({ error: e.message }));
  if (bodyStr) proxyReq.write(bodyStr);
  proxyReq.end();
});

// Public proxy (no auth needed - for competitor lookup)
app.get('/public/offers', (req, res) => {
  const { searchQuery, gameId, category, lowestPrice, highestPrice, pageSize, pageIndex, offerSortingCriterion, isAscending, deliveryTime } = req.query;

  const params = new URLSearchParams();
  if (searchQuery) params.set('searchQuery', searchQuery);
  if (gameId) params.set('gameId', gameId);
  if (category) params.set('category', category);
  if (lowestPrice) params.set('lowestPrice', lowestPrice);
  if (highestPrice) params.set('highestPrice', highestPrice);
  if (deliveryTime) params.set('deliveryTime', deliveryTime);
  params.set('pageSize', pageSize || '50');
  params.set('pageIndex', pageIndex || '1');
  if (offerSortingCriterion) params.set('offerSortingCriterion', offerSortingCriterion);
  if (isAscending !== undefined) params.set('isAscending', isAscending);

  const qs = params.toString();
  const options = {
    hostname: 'www.eldorado.gg',
    port: 443,
    path: `/api/v1/item-management/offers?${qs}`,
    method: 'GET',
    headers: { 'Accept': 'application/json', 'swagger': 'Swagger request' }
  };

  const proxyReq = https.request(options, (proxyRes) => {
    let body = '';
    proxyRes.on('data', chunk => body += chunk);
    proxyRes.on('end', () => {
      res.status(proxyRes.statusCode);
      try { res.json(JSON.parse(body)); } catch { res.send(body); }
    });
  });
  proxyReq.on('error', e => res.status(502).json({ error: e.message }));
  proxyReq.end();
});

// Public predefined offers
app.get('/public/predefined', (req, res) => {
  const { gameId, category, pageIndex, pageSize } = req.query;
  const params = new URLSearchParams();
  if (gameId) params.set('gameId', gameId);
  if (category) params.set('category', category);
  params.set('pageIndex', pageIndex || '1');
  params.set('pageSize', pageSize || '50');

  const options = {
    hostname: 'www.eldorado.gg',
    port: 443,
    path: `/api/predefinedOffers/game?${params.toString()}`,
    method: 'GET',
    headers: { 'Accept': 'application/json', 'swagger': 'Swagger request' }
  };

  const proxyReq = https.request(options, (proxyRes) => {
    let body = '';
    proxyRes.on('data', chunk => body += chunk);
    proxyRes.on('end', () => {
      res.status(proxyRes.statusCode);
      try { res.json(JSON.parse(body)); } catch { res.send(body); }
    });
  });
  proxyReq.on('error', e => res.status(502).json({ error: e.message }));
  proxyReq.end();
});

app.listen(PORT, () => {
  console.log(`\n  Eldorado Dashboard: http://localhost:${PORT}\n`);
});
