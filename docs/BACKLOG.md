# Khel.com Backlog

**Goal:** one real venue takes a real, paid booking from a real customer.

Source: static code audit of 2026-12-31. Confirm each bug by reproducing it before fixing it.

## Now (in this order)

- [ ] **Unpaid online bookings marked `confirmed` with Ticket/Check-In access.** Done when: online bookings stay `pending` until verified webhook confirms them, check-in/complete/no-show/extension are blocked server-side for unpaid online rows, expired/failed holds free the slot, and late payments never double-book (recorded for refund).
- [x] **Secure `/api/admin/applications/notify`.** Done when: signed-out and non-admin requests are rejected and send no email.
- [x] **Fix the `commission_rate` unit mismatch** (0–1 vs. divided by 100). Done when: a 10% rate gives the same commission in checkout, analytics and admin config. *(Live checkout not yet tested.)*
- [x] **Booking insert fails because `gen_random_bytes` is not found in `generate_check_in_code()`** *(also fixed `regenerate_venue_checkin_qr(uuid)` and `venues.checkin_qr_token` default).*
- [ ] **Fix checkout on `/venues/[slug]`** and remove the legacy `/book` path. Done when: hold → pay → webhook → confirmed works in the Safepay sandbox.

## Next: finish the booking loop

- [ ] Check that the server applies discounts, peak rates, bundles and extras to the amount charged
- [ ] Show real availability in the time chips (`get_available_time_chips`)
- [x] Venue page hardcodes a 10-minute hold instead of using `hold_expiry_minutes` from `app_config`
- [ ] **Per-venue commission rate:** treat `app_config.commission_rate` as the base rate for all venues; let admins (admin-only) set an override rate for a specific venue. Label the current admin config field "Base commission rate" with help text explaining it, and keep existing bookings at the rate they were booked with.
- [ ] Save walk-ins to the database so they block online slots (today: `localStorage` only)
- [ ] Let customers cancel (RLS blocks it); decide the refund rule first
- [ ] Show venue name, resource and slot time in My Bookings
- [ ] Owner booking cards should show the booking date and customer name
- [ ] Time extension (`+15m/+30m/+60m`) does not check overlapping bookings or charge for the extra time
- [ ] Decide whether staff can check in a late customer before the slot ends
- [ ] Send a booking confirmation (email or notification)
- [ ] **Simpler booking screen:** choose date, then resource, then time, then see a summary.
- [ ] **Squad hold ("Hold for squad"):**
  - Holds a slot for 5 minutes without opening payment, so the customer can check that friends are free.
  - One squad hold per slot per customer: no renewing, and no re-holding the same or an overlapping time on the same or a related resource (room and its units).
  - One active squad hold per user at a time.
  - Weekly limit: Normal 1, Pro 3. Week resets Monday, Pakistan time (`Asia/Karachi`). Used, expired, or cancelled holds all count.
  - `"Book & pay"` during a squad hold switches to the payment hold **only once**. If payment is not completed, the slot is released and no new squad hold is allowed for it.
  - Direct `"Book & pay"` does **not** use up a squad hold.
  - Payment hold uses `hold_expiry_minutes`; squad hold length and weekly limits have separate admin settings.
  - While held, other customers cannot hold, book, or pay for that slot. Server enforces this and all limits.
  - Limit repeated unpaid payment holds so they cannot be used as free squad holds.
  - Fix existing bugs: `hold_resource_time` does not check the weekly limit, and the profile page hold count always shows `0`.

## Next: let a real venue onboard

- [ ] Fix admin sign-in being blocked by the admin layout
- [ ] Fix `/partner/verify` being blocked and applicant photo uploads returning 401
- [ ] Keep one application approval path, and fix rejection permissions
- [ ] Save new branches to Supabase (today: `localStorage` only)
- [ ] Match publish readiness checks to the database trigger (business email and phone)
- [ ] Make `approved → published` work

## Before launch

- [ ] Merge the two `notifications` table definitions
- [ ] Persist extra stock and limits, and pricing templates
- [ ] Test that one owner can't read or change another owner's data
- [ ] Let `venue_staff` sign in (move to Now if your pilot venue needs staff)
- [ ] Add forgot/reset password
- [ ] Give admin a way to handle refunds
- [ ] Deploy to a hosted staging project and repeat the whole booking flow there
- [ ] **Concurrency test for bookings:**
  - Send two hold requests at the same moment for the same slot: exactly one succeeds.
  - Repeat with a full room against one unit inside it, and with overlapping times.
  - Repeat with an online hold against a walk-in.
  - If any allows a double booking, fix it in the database, not only on screen.

## Later (don't start yet)

- Reviews and feed moderation, report queues
- Payout automation
- Multi-role permissions, custom role editor
- Out-of-service policy
- Admin analytics, broadcast notifications, navigation cleanup
- Favorites, OAuth, rescheduling, wallet, push, multi-language

## Idea inbox

-
