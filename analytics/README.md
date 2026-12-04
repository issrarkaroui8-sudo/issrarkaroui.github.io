# Website analytics & admin dashboard

The portfolio now records its own audience, much like Google Analytics, and shows it at
**`/admin.html`** (for example `https://issrarkaroui8-sudo.github.io/issrarkaroui.github.io/admin.html`).

GitHub Pages can only serve files, so the visits are stored in a free **Supabase** database.
Setup takes about 10 minutes and is done once.

## 1. Create the database

1. Create a free account at <https://supabase.com> and click **New project** (any name and region; keep the database password somewhere safe).
2. Open **SQL Editor → New query**, paste everything from [`schema.sql`](schema.sql) and click **Run**.

## 2. Create your admin account

1. **Authentication → Users → Add user → Create new user**: your e-mail and a strong password (tick *Auto confirm user*).
2. Back in **SQL Editor**, run this with your e-mail:
   ```sql
   insert into public.admins (user_id)
   select id from auth.users where email = 'you@example.com';
   ```
3. Recommended: **Authentication → Sign In / Providers → Email** → turn off **Allow new users to sign up**, so nobody else can create an account.

## 3. Connect the site

In Supabase open **Project Settings → API** (or **Data API**) and copy the **Project URL** and the **anon public** key into
[`config.js`](config.js):

```js
supabaseUrl: 'https://xxxx.supabase.co',
supabaseAnonKey: 'eyJhbGciOi...',
```

Commit and push. Open the site, accept the banner, then sign in at `admin.html` — your visit is there.
The anon key is designed to be public: the database rules only let it *add* events, never read, change or delete them.

## What is measured

| Question | Where in the dashboard |
|---|---|
| Did someone visit, and when? | Overview → *Latest visits*, **Visitors & sessions**, **Realtime** |
| From where? | **Locations** (country, region, city — approximate, from the IP; the IP itself is never stored), visitor's language and time zone |
| With which device? | **Devices** (mobile / tablet / desktop, OS, browser, screen size) |
| How long did they stay? | Engaged time (only while the tab is visible), per session and per page |
| What did they click? | **Clicks & events** (every clicked element with its page), key actions: CV downloads, e-mail/contact clicks, form, outbound links (Behance, LinkedIn…), videos played, scroll depth |
| How did they find the site? | **Sources** (channels: direct, social, search, referral, campaign; referring sites; UTM campaigns) |

Click any session to see its full timeline: arrival, each page and case study opened, time spent, every click.
KPIs (users, new users, sessions, page views, engagement rate, bounce rate) are compared with the previous period. **Download CSV** exports the raw data.

Tip: share links with UTM tags to know which post brought a visitor, e.g.
`…/issrarkaroui.github.io/?utm_source=linkedin&utm_medium=social&utm_campaign=cv-2026`.

## Privacy

- A consent banner (FR/EN) asks visitors before anything is recorded. To track without asking, set
  `requireConsent: false` in `config.js` — only do this if you're sure it's allowed where your visitors live (it is generally not for EU visitors).
- Visitors with *Do Not Track* / *Global Privacy Control* enabled, and automated browsers, are not tracked.
- Your own visits are ignored in any browser where you've signed in to the dashboard (toggle in the profile menu).
- The location lookup is done by the visitor's browser through `get.geojs.io`.
