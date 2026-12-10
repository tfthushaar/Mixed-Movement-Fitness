# Developer guide

How Metakai Trainer is built, run, tested and deployed.

## What's in the repository

```
app/        Metakai Train, the member app: Expo (React Native) for Android, iOS and the web
coach/      Metakai Coach, the dashboard for gym owners and trainers: Vite + React
supabase/   The backend: database schema and row level security, edge functions, a live isolation test
scripts/    Web build, Android release, exercise data and icon generators
docs/       This guide and the README's screenshots
```

| | Production | Vercel project | Root |
|---|---|---|---|
| Member app | https://mixed-movement-fitness.vercel.app | `mixed-movement-fitness` | `app/` |
| Dashboard | https://mmf-studio.vercel.app | `mmf-studio` | `coach/` |
| Backend | Supabase project `metakai-trainer` (`ifveqsscwlvixyybpgbm`), Mumbai | | `supabase/` |

Pushing to `main` deploys both apps. The demo is at https://mmf-studio.vercel.app/#/demo (owner and trainer) and https://mixed-movement-fitness.vercel.app/demo (member); the demo gym's join code is `mmf-demo` and it resets on the first visit each day (`supabase/functions/demo`). Each Vercel project builds only when its own folder changed since its last deployment (`ignoreCommand` in its `vercel.json`, comparing with `VERCEL_GIT_PREVIOUS_SHA`).

## Architecture

**One platform, many gyms.** A gym registers on the dashboard and gets a join code (`/join/<code>` in the member app). Everything else hangs off that gym:

- `gyms`: name, code, branding (colours, logo, welcome, light or dark), the features members start with, whether trainers see every member, a privacy contact.
- `profiles`: one per account, with its gym and role: `owner`, `trainer` or `member`. Staff sign in with a username (stored as `<username>@staff.metakai.app`); members with a phone number (`<91XXXXXXXXXX>@phone.metakai.app`) or an email. No mail is ever sent to those addresses.
- `members`: a member's trainer, the categories they share, whether the cloud keeps everything or only what they share, and leaderboard opt-in.
- `member_rows`: the member app's own tables, row by row (JSON), synced from the device.
- `member_summaries`: figures the app works out (targets, trend weight, adherence, readiness, lifts) so the dashboard shows exactly what the member sees.
- Coaching: `programs` (a member's workouts, or the gym's templates), `coach_targets`, `messages`, `checkins`, `trainer_notes`.
- Feed: `posts` (news, events, competitions ranked on a metric) and `post_rsvps`.
- `consents` (what each person agreed to, when, and the document version) and `ai_quota` (daily AI allowances).

**Isolation is in the database.** Row level security decides every read and write. Helper functions (`my_gym()`, `is_staff()`, `is_owner()`, `coaches(member)`, `can_view(member, category)`) answer "which gym is the caller in" and "may they coach this member", so data never crosses gyms and coaches see only the categories a member shares. `table_category()` maps each synced table to a sharing category; `app/src/lib/gymShare.ts` mirrors it. Accounts are only created by edge functions that check a gym code first; public sign-up is off.

Platform admins (`profiles.platform_admin`) can open any gym from the dashboard's All gyms page and act as its owner: `profiles.viewing_gym` is the gym they have open, and `my_gym()` follows it.

**The member app is offline-first.** It keeps its SQLite database (sql.js in IndexedDB on the web) as the main copy. `app/src/modules/gym/sync.ts` sends changed rows (`synced_at <> updated_at`, deletes included as tombstones) a few seconds after each edit, pulls rows changed elsewhere (`server_at` cursor with a two-minute overlap), and merges by `updated_at`, newest wins, on the server too (`member_rows_newest` trigger). One malformed row never stops the rest. Coach programs become routines in Train (`routines.source = 'coach'`), coach targets replace the phase's calorie and macro overrides while the member follows them, and the gym's colours drive the theme while the member keeps them on.

**Edge functions** (`supabase/functions`):

| Function | Who calls it | What it does |
|---|---|---|
| `join` | anyone with a gym link | creates a member account, puts it in the gym (and with the trainer, for a trainer's code), records consent; limited per network address |
| `register-gym` | anyone | creates a gym and its owner; limited per network address |
| `staff` | signed in | owners add trainers and remove people; staff reset passwords; anyone deletes their own account; owners delete the gym |
| `ai` | signed in | AI through Groq on the gym's key, with per-person, per-photo and per-gym daily limits |

**AI** is only where it saves effort. Members: meals typed in their own words or photographed, recipe ideas, short weekly notes; the app's AI router (`app/src/core/aiRouter.ts`) uses the gym's AI first and the person's own Gemini or Groq key if they added one. Coaches: a member brief, a draft reply to a check-in, a program from one sentence (exercise names are matched to the app's library in `coach/src/lib/exercises.ts`), and who to contact today. Staff prompts are fixed in the function; the dashboard sends only the figures on screen, without contact details.

**Watches.** Phones read Health Connect (Android) and Apple Health (iOS) through `app/src/modules/wearables`; that data syncs to the account like everything else, so it also appears on the web and for coaches. Browsers can't read health apps; the web build gets live heart rate over Web Bluetooth in Chrome and Edge (`heartRate.web.ts`).

**Layout follows the window.** `app/src/ui/responsive.tsx` turns the tab bar into a side rail and the card screens into columns on wide browser windows; single screens keep a readable width. The dashboard uses fluid CSS grids and `clamp()`, with a side rail on computers and bottom navigation on phones.

## Running it

Requirements: Node.js 22+, and for Android builds Android Studio and JDK 17.

```bash
# Member app
cd app && npm install
npx expo start --web          # or: npx expo run:android
npm test && npm run typecheck

# Dashboard
cd coach && npm install
npm run dev
npm test && npm run typecheck
```

Both apps read public values from their committed `.env` (`app/.env`: `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_KEY`, `EXPO_PUBLIC_MEMBER_APP_URL`; `coach/.env`: the `VITE_` equivalents). The key is Supabase's anon key, which only opens what row level security allows. Never put the service role key or the Groq key in either app.

## Backend

```bash
npx supabase login
npx supabase link --project-ref ifveqsscwlvixyybpgbm
npx supabase db push --remote -p <database password>
npx supabase functions deploy --use-api
npx supabase secrets set GROQ_API_KEY=<key>     # AI; stays on the server
npx supabase config push                         # auth settings from supabase/config.jsonc
```

Migrations are append-only. Supabase gives `anon` and `authenticated` execute rights on new functions by default; each migration revokes them and grants only what the apps call (internal helpers such as `forget_coaching` and `ai_take` stay unreachable). New tables need explicit grants and policies.

`supabase/tests/isolation.mjs` checks the live project end to end: two gyms, a member in each, and every read that must or must not cross between them, plus sharing, leaving and deleting. It creates its own test gyms and removes them.

```bash
SUPABASE_URL=https://ifveqsscwlvixyybpgbm.supabase.co SUPABASE_ANON_KEY=<anon key> node supabase/tests/isolation.mjs
```

## Building and deploying

- **Web:** `bash scripts/build-web.sh` builds the member app into `app/dist` with a service worker for offline use. Vercel runs the same build from `app/vercel.json`, and `npm run build` in `coach/`.
- **Android:** `bash scripts/release-android.sh` builds a signed bundle and APK into `dist/` using the keystore described in that script. The package is `com.tfthushaar.metakaitrain`, separate from the original Metakai app. Tagged pushes (`v*`) also build an APK in GitHub Actions when the signing secrets are set.
- **iOS:** EAS Build (`npx eas-cli build --platform ios`). Apple Health needs an Apple Developer account.

The app's identity (name, link scheme, package ID) lives in `app/src/core/appInfo.ts`, checked against `app.json` by a test.

## Testing

- `app`: Jest. Pure logic in `src/lib`, database code on a real SQLite (`src/testing/sqliteDb.ts`), the sync engine (`src/modules/gym/__tests__`), and guards for web pitfalls: dialogs must come from `ui/Alert` (react-native-web's `Alert` does nothing), back navigation from `ui/nav`, and platform files must share their twin's extension.
- `coach`: Vitest. Attention flags, exercise matching, chart scales, and the feature list against the app's registry.
- Browser checks: the member and coach apps have been driven end to end against the live backend (joining from a gym link, logging, sync, coaching, feed, leaderboards, AI, dialogs, sliders by mouse and touch, phone and desktop layouts).

## Legal (India)

`app/public/legal/` has the privacy policy, terms (including data processing terms for gyms) and grievance redressal, written for the Digital Personal Data Protection Act 2023 and DPDP Rules 2025, the IT Act 2000 with the SPDI Rules 2011, and the IT (Intermediary Guidelines) Rules 2021. Fill in the bracketed company details and have a lawyer review them before launch. What the product does to support them:

- Notice and consent at joining (not pre-ticked), with a parent or guardian for under-18s; consents are stored with their version.
- Members choose what coaches see, can download their data, leave a gym (which deletes that gym's coaching data) and delete their account (which deletes their data).
- Gyms set a contact for privacy questions, shown to their members.
- Data is stored in India (Supabase, Mumbai); gyms are isolated by row level security.

## Operating notes

- Supabase's free plan pauses a project after a week without traffic and has no point-in-time backups. Move to a paid plan before real gyms rely on it.
- AI runs on one Groq key with daily limits per person and per gym (`supabase/functions/ai/index.ts`). Raise them with a paid Groq plan.
- Members can't receive password reset emails (phone sign-ins have no mailbox); staff reset passwords from the dashboard.
- There are no push notifications yet: new messages, replies and posts show as badges when the app is opened.
