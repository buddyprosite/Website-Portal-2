# Buddy Pro access portal

Customers enter a shared access password, type their rented account email, and tap **Check once**. The page then stays live and shows the latest sign-in code or link (one card per type) as soon as the email reaches your Gmail. You manage rentals, filters, the mailbox and settings from `/admin`.

## How it works

- A permanent IMAP IDLE connection to Gmail pushes new mail to the server immediately.
- Each email is parsed, matched against the filters you set in **Admin > Languages**, and held in memory for 60 minutes.
- Customer pages get new results over live push (Server-Sent Events). They also re-check every N seconds (admin setting) as a safety net.
- A card shows only emails sent to the address the customer entered, and only inside the time window (admin setting, 1 to 4 minutes).
- The mailbox is read once and shared by every customer, so many customers waiting at once cost one Gmail connection.

## Run locally

Needs Node 22.13 or newer.

```bash
npm install
ACCESS_PASSWORD=choose-one ADMIN_PASSWORD=choose-another npm start
```

Open http://localhost:3000 and http://localhost:3000/admin. If you leave the passwords out, random ones are printed in the console on first start.

Try it without Gmail: add `DEV_MOCK=1` and POST fake emails to `/dev/inject` (never in production). Run the tests with `npm test`.

## Deploy on Railway

1. Push this folder to GitHub.
2. In Railway: **New project > Deploy from GitHub repo**.
3. **Add a Volume** to the service and mount it at `/data`.
4. Set these variables on the service:
   - `DATA_DIR` = `/data`
   - `NODE_ENV` = `production`
   - `SESSION_SECRET` = a long random string (keep it stable; it also protects the saved Gmail password)
   - `ACCESS_PASSWORD` = the first customer password
   - `ADMIN_PASSWORD` = the first admin password
5. Keep the service at **1 replica** (it holds the Gmail connection).
6. **Settings > Networking**: generate a domain or attach your own. HTTPS is automatic.
7. Open `/admin`, go to **Mailbox**, enter your Gmail address and app password, and tap Test connection, then Save.

The first-start passwords only seed the database. After that, change them in **Admin > Settings**.

### Gmail setup

1. Google account > Security > turn on 2-Step Verification.
2. Security > App passwords > create one.
3. Gmail > Settings > Forwarding and POP/IMAP > turn IMAP on.

## Notes

- Only emails whose sender contains the **sender text** (default `netflix`, set under Admin > Mailbox) are read.
- The default English and Spanish filters were written from screenshots with truncated text. Check them against real emails and use **Unmatched emails** to find gaps.
- Rate limiting and lockout are in memory, so they reset on restart.
