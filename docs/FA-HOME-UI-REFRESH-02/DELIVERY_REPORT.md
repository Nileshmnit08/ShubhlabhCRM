# FA-HOME-UI-REFRESH-02: Field Assist home screen redesign

Date: 2026-12-10. Scope: presentation only.

## Files changed (under `mobileFieldStaff/src/`)

| File | Change |
|---|---|
| `screens/HomeScreen.js` | New layout: header, greeting, quick actions, next visit, follow-up strip, 2x2 summary cards, schemes, detail lists |
| `components/AttendanceCard.js` | Compact card (render and styles only) |
| `components/FieldSessionCard.js` | Navy card with green start action (render and styles only) |
| `theme/tokens.js` | Added `homeColors`; existing tokens unchanged |

No database, API, business rule, permission or offline-sync code changed. The queries and count calculations on Home are the same. The attendance and field-session handlers are the same.

## Where the screen differs from the reference

| Reference | Built | Reason |
|---|---|---|
| Hamburger menu | App icon | The app has no menu or drawer |
| "Online · synced 2m ago" | "Online", "Offline", waiting / failed / syncing | No last-sync time is recorded |
| Next visit time and distance, "Open route" | Top overdue or due-today follow-up, "Open" (customer profile) | The work queue has no visit time, distance or route |
| "2/8 visits completed", "4 follow-ups due" | Follow-ups due today and overdue | Home has no completed or assigned visit figures |
| "3 Open" requirements | "N recent" | Home fetches only the 3 newest requirements |
| 240 points, 60 to next reward | Active scheme names and end dates | No reward points data |
| Five bottom tabs | Six tabs, unchanged | Removing the Profile tab needs product-owner approval |

Other points:
- Assigned Work, Due Today and Overdue open My Work, which has no filters. This is the same destination as before.
- "More priority visits", "Follow-ups" and "Recent requirements" stay below Schemes, because no other screen lists these follow-ups.
- Customer, Nearby and Start Visit moved from a fixed bottom bar into the page, under the field-session card.
- Start Visit opens the customer list, as before.
- The greeting text is "Good morning" at any time of day, as before. The role line was removed.
- The app is light theme only, so there is no dark mode.
- If the work list cannot be loaded, counts show "—" instead of 0.

## Test results

| Check | Result |
|---|---|
| `attendance`, `attendanceLocation`, `attendanceSessions`, `visitorRegister`, `visitorQueueRecovery` tests | 61 passed, 0 failed |
| `sync_recovery.test.js` | Passed (13 checks) |
| `geofence.test.js` | Did not run: uses Jest `describe`, and Jest is not set up |
| ESLint (undefined / unused names, 4 changed files) | 0 errors, 2 unused-variable warnings in unchanged handler code |
| Android release build (`assembleRelease`, debug signing key) | Successful |

The project has no lint configuration of its own.

### Screen checks

These ran in a browser (`react-native-web`) with sign-in, server, GPS and attendance mocked. They are **not** a device test.

- Attendance states: not checked in, working, checked out, check in again, on leave, setup pending, loading.
- Check in, check out, start session and end session each called the expected handler.
- Customer, Nearby, Start Visit, the four summary cards, the follow-up strip, next visit, schemes, list rows, notifications and avatar each went to the expected destination.
- No data, offline and loading states.
- Widths 393, 360 and 320 dp, and 320 dp with text 1.3 times larger: nothing off screen, touch targets 48 dp or more.

### Phone check

Redmi Note 5 Pro, 2026-12-10: installed over the existing app, launched with no crash, and the new home screen showed live data. A check-in was made from the Home card on the phone; it showed the spinner, then "Checked in. Saved to server." and CHECK OUT.

Not tested on the phone: check out, field session start and end, the other buttons and cards, offline use, large text.

The log shows a push-token error ("Please set a valid API key" from Firebase). It comes from the app's Firebase setup, not from this change.

## Screenshots (browser render, sample data)

![Home](images/home.png)

Others in [images/](images/): full page, active session, 360 dp, 320 dp with large text, attendance states, no data, offline, loading.
