# Khel.com Backlog

**Goal:** one real venue takes a real, paid booking from a real customer.

Source: static code audit of 2026-12-31. Confirm each bug by reproducing it before fixing it.

## Now (in this order)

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
- [ ] Send a booking confirmation (email or notification)
- [ ] **Simpler booking screen:** choose date, then resource, then time, then see a summary.
- [ ] **Squad hold:** hold a resource for 5 minutes without paying (normal users: 1/week, Pro users: 3/week). Admin can change the hold length and weekly limits. Week resets Monday, Pakistan time (`Asia/Karachi`). One active hold per user; cancelled or expired holds still count. Server must enforce all limits (fix `hold_resource_time` not checking the weekly limit, and fix profile page hold count always showing `0`). Moving to payment grants the normal payment hold time once. Limit repeated unpaid payment holds.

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

## Later (don't start yet)

- Reviews and feed moderation, report queues
- Payout automation
- Multi-role permissions, custom role editor
- Out-of-service policy
- Admin analytics, broadcast notifications, navigation cleanup
- Favorites, OAuth, rescheduling, wallet, push, multi-language

## Idea inbox

-
