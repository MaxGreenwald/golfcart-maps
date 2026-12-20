# Renter texts and Google review requests: turning them on

Built in the partner Worker (`lib/partner_sms.js`, `lib/partner_texting.js`, `lib/partner_texting_store.js`).
Everything below is **off** until the steps in "To turn it on" are done. While off, each message is saved in the
shop's message log (portal, "Texts and review requests") as "Would send" and nothing leaves the Worker.

## What shops get

- Welcome text at booking, with the map link, return time and "Reply STOP to opt out."
- Reminder text a shop-chosen number of minutes before the return time (uses the existing "Return reminders" lead time).
- Google review request after the return time (text or email, shop setting). By default the renter page asks everyone:
  every renter sees the shop's Google review link, with an optional private "tell the shop" link beside it.
  A shop can turn on the "how was it?" gate instead (thumbs up goes to Google, thumbs down opens a private note).
  It is off by default because Google's policy discourages review gating.
- Consent checkbox on each booking. A number without it is never texted and never queued.
- STOP handling: the provider webhook (`POST /sms/inbound`, signature checked) adds the number to a suppression list that
  covers every shop; START removes it. The provider's own STOP handling stays on as well.
- Quiet hours (default 9 PM to 8 AM in the renter's time zone), per-shop limit (60 texts per hour) and per-number limit
  (6 per day). Held texts wait; over-limit texts are dropped and logged.
- Message log per shop (last 100, phone numbers masked), plus a feedback list for thumbs-down notes.

## To turn it on (needs Max)

1. Twilio account (a Golf Cart Maps LLC account, paid with a one-time virtual card per the spend rule).
2. A sending number: a local 10-digit number, or a toll-free number (see costs).
3. US registration, because the carriers block unregistered traffic:
   - Local number: A2P 10DLC brand plus a campaign. With an EIN, use a Low Volume Standard brand and a "Low Volume Mixed"
     campaign. Without an EIN, a Sole Proprietor brand (1 number, 3,000 segments a day cap).
   - Toll-free: toll-free verification instead (no 10DLC fees).
   - Both reviews ask for the opt-in flow, sample messages and a privacy policy page that covers texting.
     The opt-in here is the shop's consent box at booking (stored with a timestamp), and every text names the shop and says
     how to reply STOP. golfcartmap.com's privacy policy needs a texting paragraph first (Max decision, AGENTS.md rule 16).
4. Worker secrets and vars (preview first, then production): `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`,
   `TWILIO_FROM` or `TWILIO_MESSAGING_SERVICE_SID`, `SMS_WEBHOOK_URL`. Point the number's incoming-message webhook at
   `https://<worker host>/sms/inbound` (HTTP POST) and set `SMS_WEBHOOK_URL` to that exact URL.
5. Last, `RENTER_SMS=on`. Review requests by email also need `RENTER_EMAIL=on` (already how renter email works).
6. Send one real text to Max's phone from the preview Worker before production.

## Cost (Twilio, US, checked Dec 14 2026)

| Item | Price | Source |
| --- | --- | --- |
| Outbound SMS, per segment | $0.0083 | twilio.com/en-us/sms/pricing/us |
| Carrier fee on 10DLC, per outbound segment | $0.0035 to $0.0062 by carrier | same page, "Carrier fees" |
| Inbound SMS (a STOP reply), per message | $0.0083 | same page |
| Local number | $1.15 per month | same page |
| Toll-free number | $2.15 per month | same page |
| 10DLC brand (Sole Prop or Low Volume Standard) | $4.50 one time | help.twilio.com A2P 10DLC pricing article |
| 10DLC campaign vetting | $15 one time | same article |
| 10DLC campaign fee | $1.50 per month (low-volume mixed), $2 (sole prop), $10 (standard) | same article |

A welcome text is about 2 segments, the reminder 1 to 2, the review ask 1 to 2. Call it 5 segments per renter at about
$0.013 each: **about $0.065 per renter**.

- Fixed: about $2.65 a month (number plus low-volume campaign), $19.50 one time to register.
- Example: 300 renters a month is about $20 of usage plus the fixed $2.65, so **about $22 a month** for one busy shop.
- Toll-free route: $2.15 a month and no 10DLC fees, but verification is required and throughput is lower.

Prices can change without notice; re-check before signing up.

## Google review gate: policy risk

Google's Maps user content policy says not to "selectively solicit positive reviews" (support.google.com/contributionpolicy/answer/7400114).
The default is therefore "ask everyone": every renter gets the Google review link, and a private note to the shop is offered beside it,
not instead of it. The thumbs-up/down gate stays available as a shop setting that is off by default, and its help text says Google's
policy discourages gating.

## Data this stores (rule 16: Max decides)

Per booking: phone, consent box and its time, message log lines (body, status), review answers (thumbs, optional note
and contact). Message log lines go 30 days after they were written, review tokens that were never answered after 30 days,
answered reviews and notes after 180 days. Phone numbers on the suppression list are kept so a STOP keeps working.
