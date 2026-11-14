// Checks the Gmail connection from THIS computer and times each step.
// PowerShell:
//   $env:GMAIL_USER="you@gmail.com"; $env:GMAIL_APP_PASSWORD="xxxx xxxx xxxx xxxx"; node test/gmail-check.js
const dns = require('dns');
const { ImapFlow } = require('imapflow');

const user = process.env.GMAIL_USER;
const pass = (process.env.GMAIL_APP_PASSWORD || '').replace(/\s+/g, '');
if (!user || !pass) {
  console.log('Set GMAIL_USER and GMAIL_APP_PASSWORD first (see the top of this file).');
  process.exit(1);
}
const t0 = Date.now();
const ms = () => String(Date.now() - t0).padStart(6) + 'ms';
const steps = [];
const note = (o) => {
  const s = `${o.msg || ''}${o.cmd ? ' ' + o.cmd : ''}`.trim();
  if (s && steps[steps.length - 1] !== s) steps.push(s);
};

(async () => {
  const ip = (await dns.promises.resolve4('imap.gmail.com'))[0];
  const client = new ImapFlow({
    host: ip,
    servername: 'imap.gmail.com',
    port: 993,
    secure: true,
    auth: { user, pass },
    logger: { debug: note, info: note, warn: note, error: note },
    disableCompression: true,
    disableAutoEnable: true,
    disableAutoIdle: true,
  });
  client.on('error', (e) => console.log(ms(), 'error:', e.message));
  const timer = setTimeout(() => {
    console.log(ms(), 'STALLED: no progress for 40s');
    console.log('Last steps:', steps.slice(-6).join(' > '));
    process.exit(2);
  }, 40000);

  await client.connect();
  console.log(ms(), 'logged in');
  const lock = await client.getMailboxLock('INBOX');
  console.log(ms(), 'inbox opened. Messages in inbox:', client.mailbox.exists);
  const uids = await client.search({ since: new Date(Date.now() - 3600000) }, { uid: true });
  console.log(ms(), 'messages since one hour ago (by date):', uids.length);
  lock.release();
  await client.logout();
  clearTimeout(timer);
  console.log(ms(), 'done. Gmail works from this computer.');
  process.exit(0);
})().catch((e) => {
  console.log(ms(), 'FAILED:', e.message);
  console.log('Last steps:', steps.slice(-6).join(' > '));
  process.exit(1);
});
