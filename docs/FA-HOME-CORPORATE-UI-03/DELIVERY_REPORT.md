# FA-HOME-CORPORATE-UI-03: Field Assist corporate home screen

Date: 2026-12-10. Scope: layout, copy and colour only. Builds on FA-HOME-UI-REFRESH-02.

## Files changed (under `mobileFieldStaff/`)

| File | Change |
|---|---|
| `src/screens/HomeScreen.js` | Corporate header, time-based greeting, quick actions, next visit, follow-up strip, MY WORK row, collapsed lists |
| `src/components/AttendanceCard.js` | Compact row with status accent; success shown as an Android toast |
| `src/components/FieldSessionCard.js` | "Field work plan" heading, cobalt button |
| `src/theme/tokens.js` | `homeColors` palette |
| `App.js` | Bottom tab icons (outline) and active colour (cobalt); same six tabs and routes |
| `src/utils/greeting.js` (new) | Greeting bands and first name |
| `__tests__/greeting.test.mjs` (new) | Tests for the above |

No backend, database, API call, permission, attendance rule, route or offline-sync behavior changed. Check In, Check Out and field session handlers are the same.

## Limits from the existing data

- **Open requests:** Home fetches only the 3 newest requirements. With fewer than 3, the count of open ones is exact. With 3, it is a minimum, shown as "02+" (or "—" if none of the 3 is open). An exact total needs a new count query, which was out of scope.
- **Filtered lists:** My Work has no filters. Assigned, Due today, Overdue and both halves of the follow-up strip open it unfiltered, as before. Open requests opens My Orders, which lists all requirements.
- **Next visit:** the data has no visit time, distance or route. It shows the top overdue or due-today follow-up, and Open goes to the customer profile.
- **Header:** the app has no menu, so the existing app icon sits in that place. The logo is the app's current one, not the one drawn in the snapshot.

## Differences from the snapshot

- A collapsed row, "Schemes, follow-ups and requests", sits below MY WORK. Home is the only way to open a scheme, and no other screen lists these follow-ups.
- The active field session still reads "Field session active" with its start time and END FIELD SESSION.
- Attendance errors and pending-upload notes still show inside the card. Only success messages moved to a toast.

## Test results

| Check | Result |
|---|---|
| Unit tests: greeting, attendance, attendance location, attendance sessions, visitor register, visitor queue recovery, sync recovery | 64 passed, 0 failed |
| `geofence.test.js` | Did not run: uses Jest `describe`, and Jest is not set up |
| ESLint (undefined / unused names, changed files) | 0 errors, 4 unused-variable warnings in code not changed here |
| Android release build (`assembleRelease`, debug signing key) | Successful |

### Screen checks

Run in a browser (`react-native-web`) with sign-in, server, GPS and attendance mocked. This is **not** a device test, and the bottom tab bar is not part of it.

- Greeting at 04:59, 05:00, 11:59, 12:00, 16:59 and 17:00.
- Attendance: not checked in, working, checked out, check in again, on leave, setup pending, loading.
- Check in, check out, start session and end session each called the expected handler.
- Customer, Nearby, Start Visit, each MY WORK metric, the follow-up strip, next visit, schemes, list rows, notifications and avatar each went to the expected destination.
- No data, offline and loading states.
- Widths 393, 360 and 320 dp, and 320 dp with text 1.3 times larger: nothing off screen, touch targets 48 dp or more.

### Phone check

Redmi Note 5 Pro, 2026-12-10: installed over the existing app and launched with no crash. Header through MY WORK fit on one screen with live data. The first install wrapped "Checked out · 03:58 PM"; the "CHECK IN AGAIN" label now sits on two lines, and the rebuilt app shows the status on one line.

Open requests showed "—" on this account. That means either the 3 newest requirements are all closed or the requirements list did not load; this was not confirmed.

Not tested on the phone: the buttons and cards, the collapsed lists, field session, offline use, large text.

## Screenshots (browser render, sample data)

![Home](images/home.png)

Others in [images/](images/): lists expanded, active session, 360 dp, 320 dp with large text, attendance states, no data, offline, loading.
