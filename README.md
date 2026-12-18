# CCM Facilities

A cleaning-team app for Cambridge Central Mosque. Cleaners clock in and out, tick off the daily
rota and work through jobs. The manager sees who is on shift, assigns jobs, and gets
timesheets. Data is shared live across every phone through Supabase.

It is built from the cleaner-made demo and styled in the mosque's brand: gold `#baa769`, charcoal
`#363636`, Montserrat text, a serif heading font and the CCM emblem.

## Set up the backend (one time, about 5 minutes)
1. In Supabase, create a new project (the free plan is fine) in region **London (eu-west-2)**.
2. Open **SQL Editor → New query**, paste all of [`supabase/setup.sql`](supabase/setup.sql), and press **Run**.
   The last result should list `jubair.cleaner` and `jubair.manager`.
3. Open **Project Settings → API**, copy the **Project URL** and the **publishable / anon key**, and put
   them in [`config.js`](config.js).

To move to CCM's official Supabase account later, repeat these three steps there.

## Run locally
```powershell
python -m http.server 8765
```

## Trial accounts
`jubair.manager` (Manager) and `jubair.cleaner` (Cleaner). Passwords are as agreed. A manager
adds more people on the **Team** tab, and they can sign in straight away.

## How security works
- Logins use Supabase Auth with hashed passwords. Usernames map to internal addresses
  (`username@staff.example.com`) that never receive mail.
- Row-level security: cleaners see only their own shifts and jobs. They can only move a job
  along (seen, started, done, note), not edit its details. Managers see everything.
- Removing a team member blocks their login but keeps their hours in the timesheets.
- The key in `config.js` is the public key Supabase intends for browsers. It is safe to publish.

## Files
- `index.html`, `styles.css`, `app.js`: the app
- `store.js`: the only code that talks to Supabase. It keeps a live local copy for instant taps.
- `rota.js`: the 90-task rota from the original demo
- `config.js`: Supabase URL and key
- `supabase/setup.sql`: tables, security rules, live updates and trial accounts
- `manifest.webmanifest`, `sw.js`, `assets/`: install to the Android home screen

## Android
Open the hosted HTTPS link in Chrome, then choose **⋮ → Add to Home screen / Install app**.
For a Play Store listing later, wrap it with Capacitor or Bubblewrap (a Trusted Web Activity).

## Not done yet
- Push notifications for new jobs. Jobs appear live while the app is open, but there is no alert when it is closed.
- Photos are stored inside the job record (resized). Move them to Supabase Storage if jobs get photo-heavy.
- Changing a password from the app. For now, do it in the Supabase dashboard.
