require('dns').setDefaultResultOrder('ipv4first');
const express = require('express');
const helmet = require('helmet');
const path = require('path');
const { pruneLogs } = require('./db');
const auth = require('./auth');
const { seedLanguages } = require('./seed');
const { watcher } = require('./mail');

auth.seedPasswords();
seedLanguages();

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(
  helmet({
    contentSecurityPolicy: {
      useDefaults: true,
      directives: { 'upgrade-insecure-requests': null, 'style-src': ["'self'"], 'script-src': ["'self'"] },
    },
  })
);
app.use((req, res, next) => {
  res.set('X-Robots-Tag', 'noindex, nofollow');
  if (req.path.startsWith('/api') || req.path.startsWith('/admin/api')) res.set('Cache-Control', 'no-store');
  next();
});
app.use(express.json({ limit: '1mb' }));

app.get('/health', (req, res) => res.json({ ok: true, mailbox: watcher.status.connected }));
app.get('/robots.txt', (req, res) => res.type('text/plain').send('User-agent: *\nDisallow: /\n'));

if (process.env.DEV_MOCK === '1' && process.env.NODE_ENV !== 'production') {
  app.post('/dev/inject', (req, res) => {
    const m = watcher.injectTest(req.body || {});
    res.json({ ok: !!m });
  });
  console.log('[dev] DEV_MOCK is on: POST /dev/inject adds fake emails. Never enable in production.');
}

app.use('/api', require('./customer'));
app.use('/admin/api', require('./admin'));

const pub = path.join(__dirname, '..', 'public');
app.get('/admin', (req, res) => res.sendFile(path.join(pub, 'admin.html')));
app.use(express.static(pub, { index: 'index.html', extensions: ['html'] }));

const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`Portal listening on port ${port}`));

watcher.start();
pruneLogs();
setInterval(pruneLogs, 6 * 3600000).unref();

process.on('unhandledRejection', (e) => console.error('unhandledRejection', e));
process.on('SIGTERM', () => {
  watcher.stop();
  process.exit(0);
});
