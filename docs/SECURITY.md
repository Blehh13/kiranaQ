# Security

## Accounts

- Passwords are hashed with scrypt (N = 32768) and a random salt.
- Sessions are random tokens that last 30 days. The database holds only their hash. People can see and end their own sessions, and a password reset ends all of them.
- Browsers hold the token in an HttpOnly cookie and never see its value. The phone keeps it in secure storage.
- Writes that rely on the cookie must come from our own pages. Requests from other sites are refused.
- Login, sign-up, reset and AI endpoints have rate limits, stored by hashed address.

## Who can see what

Every request passes one gate: route, sign-in, role, limit, input check, handler, output check. Every write is also logged. The access rules sit in the server code, not on the screens.

| Data | Who sees it |
|---|---|
| A shop's stock, sales and prices | Its owner. Not the lane admin, and not a platform admin |
| What a shop can supply | Others see at most the quantity they asked for |
| Customer name, address, phone | The customer, the shop that took the order, the rider carrying it |
| Ledger entries | The two shops on the entry. Anyone in the lane can check that the chain is intact |
| Delivery position and photo | People on that order |
| A lane you are not in | Looks the same as one that does not exist |

Platform admins are created only from the command line (`pnpm admin`).

## Delivery proof (ASLI)

The rider's phone signs order, rider, time, position, photo fingerprint, movement fingerprint and app version with a P-256 key. The server checks the signature and compares the place and time. The stored record is checked again every time it is opened, so a row edited in the database shows as invalid.

What it proves: the registered phone signed exactly this data. It is strong evidence, not certainty. It does **not** rule out:

- a person who fakes their GPS position, or photographs the wrong place
- a lost or lent phone
- a wrong phone clock (only times in the future are flagged)

Keys are made in the Android Keystore, in a security chip where the phone has one. The phone reports this and KiranaQ records it as "reported". The server does not yet check Android's attestation certificate, so no screen says "attested". Software keys and demo keys are labelled as such. In a demo, "simulated" is inside the signed record and cannot be removed.

Photos stay on the rider's phone. A rider can share one if a delivery is questioned, and the server accepts only the exact file that was signed. Camera metadata is removed before signing.

## Money

KiranaQ never receives, holds or moves money. It makes a UPI link that opens in the payer's own app. Opening the link changes nothing. A payment counts only when the receiver confirms it. Amounts come from stored prices, in whole paise.

The ledger is a hash chain per lane. Each entry includes the hash of the one before, and shops sign that hash. An edited, missing or inserted entry is found by the chain check. Someone with full control of the database could rebuild the chain, but not the shops' signatures.

## AI

- Grok is called only from the server. The key never reaches a browser or phone. Requests ask xAI not to store them (`store: false`).
- The order reader gets the text of the order. Munshi sends order codes instead of customer names.
- What people type is treated as data. A model cannot run a query, set a price, change stock, pick a rider or mark anything paid. Its output must fit a schema, then pass our own catalogue and access rules.
- A change suggested by Munshi runs only after a person taps Confirm, with that person's permissions.

A customer who types their own name or address into an order sends it to xAI when a Grok key is set and the rules could not read the text. Say so in your privacy notice.

## On the phone

The database is encrypted (SQLCipher), with its key in secure storage. Android backups are off. Signing out deletes that person's data. Messages between phones are signed and numbered; the radio link is encrypted by Nearby Connections.

## Before real customers

- Have someone outside the project review it. There has been no external audit or penetration test.
- Check Android's attestation certificate on the server.
- Set `DEMO_MODE=off`, or run the demo on its own installation.
- Write a privacy notice and a retention period for addresses, positions and photos, under India's data protection law.
- Put a firewall or bot protection in front of sign-up and login.
- The Content Security Policy allows inline scripts, which the theme script and React streaming use. Move to nonces.
