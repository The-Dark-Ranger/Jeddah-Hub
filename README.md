# Jeddah Hub

![Jeddah Hub: the website and member dashboard of the Global Shapers Community Jeddah Hub](.github/social-preview.png)

[![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white)](https://nextjs.org)
[![React](https://img.shields.io/badge/React-19-149ECA?logo=react&logoColor=white)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Firebase](https://img.shields.io/badge/Firebase-Auth%20%2B%20Firestore-DD2C00?logo=firebase&logoColor=white)](https://firebase.google.com)
[![Vercel](https://img.shields.io/badge/Hosted%20on-Vercel-000000?logo=vercel&logoColor=white)](https://vercel.com)
[![Languages](https://img.shields.io/badge/Languages-English%20%7C%20%D8%A7%D9%84%D8%B9%D8%B1%D8%A8%D9%8A%D8%A9-0f5a9f)](https://jeddahhub.org/ar)
[![Licence: all rights reserved](https://img.shields.io/badge/Licence-All%20rights%20reserved-555555)](LICENSE)

The official website of **Jeddah Hub**, my local chapter of the
[World Economic Forum's Global Shapers Community](https://www.globalshapers.org/),
a network of young people driving change in their cities. It is two things in
one Next.js app:

- a **bilingual public website** (English and Arabic, light and dark) that tells
  the hub's story and showcases its initiatives, activities and news, and
- a **role-based dashboard** that Shapers, initiative leads, impact officers and
  the curatorship use to run the hub day to day.

Nothing here is a template or a demo: every feature exists because the hub
needed it.

**Live site:** [jeddahhub.org](https://jeddahhub.org) ·
**How it works (diagrams):** [docs/HOW-IT-WORKS.md](docs/HOW-IT-WORKS.md) ·
**Developer guide:** [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) ·
**Changelog:** [docs/CHANGELOG.md](docs/CHANGELOG.md)

## Contents

- [At a glance](#at-a-glance)
- [Features](#features)
- [Tech stack](#tech-stack)
- [Getting started](#getting-started)
- [Environment variables](#environment-variables)
- [Scripts](#scripts)
- [Project structure](#project-structure)
- [Testing](#testing)
- [Deployment](#deployment)
- [Security](#security)
- [Privacy](#privacy)
- [Maintainer](#maintainer)
- [Licence](#licence)

## At a glance

```mermaid
flowchart LR
    subgraph People
        V([Visitor])
        M([Member])
        C([Curatorship])
    end
    subgraph Vercel["Vercel · Next.js 16"]
        PUB[Public pages<br/>server-rendered, cached 60 s]
        DASH[Dashboard<br/>role-based]
        API[API routes<br/>accounts · forms · email · uploads]
        JOB[Scheduled job<br/>activity reminders]
    end
    subgraph Firebase
        AUTH[Authentication]
        FS[(Firestore<br/>+ security rules)]
    end
    RS[Resend<br/>email]
    GC[Google Calendar<br/>the hub's account]

    V --> PUB
    M --> DASH
    C --> DASH
    PUB -->|public reads| FS
    DASH -->|reads and writes,<br/>checked by the rules| FS
    DASH --> AUTH
    DASH --> API
    V -->|contact, newsletter,<br/>activity forms| API
    API -->|admin: accounts| AUTH
    API --> FS
    API --> RS
    API <-->|events and replies| GC
    JOB --> FS
    JOB --> RS
    RS -->|confirmations, receipts,<br/>invites, decisions, reminders| E([Inboxes])
    GC -->|calendar invites| E
```

Every permission is enforced twice: in the interface, so people only see what
is relevant to them, and in the **Firestore security rules**
([`firestore.rules`](firestore.rules)), which are the real authorization
boundary and have their own [tests](#testing).

## Features

### Public website

| Page | What it offers |
|---|---|
| **Home** | The hub's story and place in the World Economic Forum network, impact numbers, the current Hub Activities, featured initiatives, our Shapers and partners. |
| **Who We Are** | The current curatorship, active Shapers and alumni, each with a bio in English and Arabic, photo and social links. |
| **Initiatives** | Every project the hub runs or has run, searchable and filterable, with a Spotlight chosen from the dashboard; a detail page per initiative (challenge, goal, impact, key facts, timeline, gallery, team). |
| **Hub Activities** | What the hub is running now and its past activities, with a page for each: date and place, **Add to calendar**, an optional registration form and an after-event feedback form (star ratings) built by the organisers. Registering sends a confirmation email, and a reminder the day before. An activity can also carry an **interactive page**: an HTML page or small site the organisers upload, shown in a sandbox. A hidden activity appears nowhere on the site. |
| **News** | Articles by Shapers and curators with a cover photo and a gallery, likes, sharing and related stories. |
| **Become a Shaper** | Recruitment page with a live member count, linking to the World Economic Forum's application platform. |
| **Contact** | Message form checked for bots and spam on the server; the hub gets a copy by email and the visitor a receipt in their language. Newsletter signup confirmed from the subscriber's inbox (double opt-in), then a welcome email with one-click unsubscribe. |
| **Privacy Policy, Terms of Use** | What is collected and why. |

Also: **search** across pages, initiatives, activities and posts (from the bar,
the phone menu or Ctrl/⌘ K), full right-to-left layout in Arabic, light and
dark themes, short share links (`jeddahhub.org/projects/tech-j-shore`) with
each page's own preview in chat apps, a branded loading screen, and layouts
tested at phone, tablet and desktop sizes.

### Member dashboard

Every member has:

- an **Overview**: what is waiting for them, what's next on the calendar, and
  **Your Requests** (everything they asked for and where it stands). New
  Shapers also get a short **Getting Started** list;
- the **Calendar**: the hub's events in month, week and list views. With the
  hub's Google account linked, Google emails the invites and members' replies
  show on each event ([setup](docs/GOOGLE_CALENDAR.md));
- the **Member Directory**: find people by name, role, initiative or bio. It
  never shows an email address;
- **emails about decisions** on their requests, proposals and posts.

What else they can do depends on their role:

| Role | What they can do |
|---|---|
| **Shaper / Alumni** | Manage their profile and password, browse and join initiatives, propose initiatives, propose Hub Activities and workshops with the full form (a Curator or Vice Curator approves them), write news posts with photos, sign the Community Charter. |
| **Initiative lead (Lead / Co-Lead)** | Everything a Shaper can, plus run their initiative: edit its content and photos, review join and leave requests, ask for members to be added or removed or to change role (the Curator or Vice Curator approves), export a member report, and read the responses to their initiative's activities. |
| **Impact Officer** | Manage initiatives and Hub Activities, read and export activity responses, decide initiative proposals and team requests, pick the spotlight, and review and publish posts. |
| **Curator / Vice Curator** | Everything: add and remove members (logins are created automatically with a one-time password, and a new one can be issued by email), approve proposals and requests, manage every initiative and activity, feature initiatives, Charter sign-off and downloading who signed, moderate posts, read contact messages, export the newsletter list. |

## Tech stack

| Area | Technology |
|---|---|
| Framework | [Next.js 16](https://nextjs.org) (App Router), [React 19](https://react.dev), TypeScript |
| Languages | [next-intl](https://next-intl.dev): English and Arabic, right-to-left layout |
| Data and sign-in | [Firebase](https://firebase.google.com) Authentication and Firestore. The browser uses the client SDK; public pages read Firestore over REST with caching; the server uses the Admin SDK for accounts, form submissions and uploads |
| Styling | CSS Modules and a hand-built design system (no UI framework) |
| Email | [Resend](https://resend.com) from the verified `jeddahhub.org` domain, one sender per kind of email |
| Calendar | Google Calendar API, through the hub's own Google account |
| Scheduled work | [Vercel Schedules](https://vercel.com/docs/schedules), set in [`vercel.json`](vercel.json) |
| Bot protection | Google reCAPTCHA v3 (loaded only when a form is used), [Vercel BotID](https://vercel.com/docs/botid), Vercel Bot Protection |
| Exports | [ExcelJS](https://github.com/exceljs/exceljs) for `.xlsx`, loaded only when a report is downloaded |
| Token checks | [jose](https://github.com/panva/jose) verifies Firebase ID tokens in API routes |
| Hosting | [Vercel](https://vercel.com), server code in the Mumbai region, close to the visitors and the database |

## Getting started

**You need:** Node.js 24 LTS, the version production runs (set in
`package.json` under `engines`), and a Firebase project with
**Authentication** (Email/Password) and **Firestore** enabled. Java 17 or newer
is only needed for the tests, which run Firebase's emulators.

```bash
npm install
cp .env.example .env.local   # then fill in the values (see below)
npm run dev                  # http://localhost:3000
```

Without the Firebase values the public pages still render, just without live
data.

## Environment variables

Set these in `.env.local` for local work and in the Vercel project for
production. [`.env.example`](.env.example) lists them with notes on where each
value comes from. Never commit real values.

| Variable | Needed for | Notes |
|---|---|---|
| `NEXT_PUBLIC_FIREBASE_API_KEY`, `…_AUTH_DOMAIN`, `…_PROJECT_ID`, `…_STORAGE_BUCKET`, `…_MESSAGING_SENDER_ID`, `…_APP_ID` | Everything | The Firebase web-app settings. Public by design: access is controlled by `firestore.rules`. |
| `FIREBASE_SERVICE_ACCOUNT` | Accounts, forms, uploads | Server only. The service account's JSON key on one line. |
| `NEXT_PUBLIC_RECAPTCHA_SITE_KEY`, `RECAPTCHA_SECRET_KEY` | Public forms, sign-in | Without the secret, the forms refuse every submission rather than skip the check. |
| `RESEND_API_KEY` | Email | Without it, emails are skipped. |
| `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET` | Calendar invites | From the hub's Google Cloud project ([docs/GOOGLE_CALENDAR.md](docs/GOOGLE_CALENDAR.md)). Without them, events still save but no invites are sent. |
| `GOOGLE_CALENDAR_ACCOUNT` | Optional | The only Google account that may be linked; defaults to the hub's. |
| `NEWSLETTER_EMAIL`, `CONTACT_EMAIL`, `MEMBERS_EMAIL`, `ACTIVITIES_EMAIL` | Optional | Sender addresses; default to `newsletter@`, `contact@`, `members@` and `activities@jeddahhub.org`. |
| `CONTACT_INBOX` | Optional | Where contact messages and records go; defaults to the hub's inbox. |
| `EMAIL_DAILY_LIMIT` | Optional | Most emails visitors can trigger per day; default 200. |
| `NEXT_PUBLIC_SITE_URL` | Optional | Canonical URL for metadata and the sitemap; default `https://jeddahhub.org`. |

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Local development server |
| `npm run build` / `npm run start` | Production build, and serve it locally |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript, no output |
| `npm run check` | Typecheck and lint together; run before every pull request |
| `npm run test:rules` | Tests `firestore.rules` in the Firestore emulator (needs Java 17+) |
| `npm run test:e2e` | Tests the site's main functions in a real browser against Firebase's emulators (needs Java 17+ and Microsoft Edge or Chrome) |
| `npm run deploy:rules` | Publishes `firestore.rules` and indexes to Firebase |

## Project structure

```
src/
├── app/
│   ├── [locale]/                # Every page, under /en and /ar
│   │   ├── page.tsx             # Home; other public pages pair a server page.tsx
│   │   ├── …                    #   with an interactive *Client.tsx
│   │   └── dashboard/
│   │       ├── curator/         # Curator / Vice Curator tools (initiatives, roster, members, …)
│   │       ├── impact/          # Impact Officer posts (Initiatives and Activities are shared with curators)
│   │       └── shaper/          # Pages every member has (profile, calendar, directory, charter, …)
│   ├── search-index.json/       # What the site's search looks through
│   └── api/                     # Server routes: accounts, forms, uploads, calendar, checks
│       └── jobs/                # Scheduled work (activity reminders)
├── components/                  # Shared UI (navbar, footer, home sections, form builders)
│   ├── calendar/                # The hub calendar
│   └── dashboard/               # Shared dashboard pieces (search, pickers, banners)
├── context/                     # Auth and theme providers
├── i18n/                        # Language routing
└── lib/                         # Firebase, data loading, security helpers, utilities
    └── emails/                  # Email templates (one file per kind, shared layout)

messages/en.json, ar.json        # Every interface string, in both languages
public/                          # Logos, images, security.txt
tests/firestore-rules/           # Security-rules tests
tests/e2e/                       # Browser tests of the main functions
docs/                            # How it works, developer guide, calendar setup, changelog
firestore.rules                  # The authorization boundary, documented inline
vercel.json                      # Scheduled jobs
```

The [developer guide](docs/DEVELOPMENT.md) explains where each kind of change
goes and the conventions the code follows.

## Testing

- **Security rules:** `npm run test:rules` starts the Firestore emulator on a
  throwaway `demo-` project and checks who can read and write what: team
  changes, theme colours, photos, posts and likes, the Charter, activity
  proposals, Roster requests, private collections and roles. Run it whenever
  `firestore.rules` changes.
- **Functions:** `npm run test:e2e` opens the site in a real browser against
  Firebase's emulators with made-up members, so the real database is never
  touched and no email is sent. It signs in as each role and follows the main
  functions from start to finish: changing a password, signing the Charter,
  news posts with photos, proposing and approving a Hub Activity, replacing a
  forgotten password, the calendar and its invites, search, and activity
  reminders. Google and Resend are stand-ins.
  It also opens every page in both languages on phone and desktop sizes,
  checking for errors and sideways scrolling, and tests the safety helpers
  directly (what emails do with a typed name, which photo addresses load).
- **Code:** `npm run check` (TypeScript and ESLint) must pass; every pull
  request also gets a Vercel preview build, and GitHub's CodeQL scans it for
  security problems.

## Deployment

```mermaid
flowchart LR
    PR[Pull request] --> CHK[Vercel preview<br/>build check] -->|passes| MAIN[Squash-merge to main]
    MAIN --> SITE[Vercel deploys<br/>jeddahhub.org]
    MAIN -->|rules changed| RULES[npm run deploy:rules]
```

- **Website:** every merge to `main` deploys to Vercel. `main` is protected:
  changes arrive only through a pull request whose Vercel check passed.
- **Security rules:** after a change to `firestore.rules` is merged and its
  tests pass, `npm run deploy:rules` publishes it. Sign in once first with
  `npx firebase-tools login`.
- **Scheduled jobs:** the ones in [`vercel.json`](vercel.json) start with the
  production deployment. They are off on previews.

## Security

- **Authorization** lives in [`firestore.rules`](firestore.rules): only curators
  grant roles, people can only act in their own name, and every request type
  has its own reviewer.
- **Accounts** start with a random one-time password that must be replaced at
  first sign-in, and only a confirmed email address gets in: the database and
  the server refuse an unconfirmed one too.
- **Forgotten passwords** are replaced through a link emailed to the member. It
  works once, within an hour. The page answers the same for every address, so it
  never shows who is a member, and a network that keeps guessing is shut out
  and reported to the hub.
- **Sessions** end 14 days after signing in, and on a shared computer after
  30 minutes without activity. A new password or a removal signs the member
  out everywhere at once: the rules refuse every older sign-in straight away.
- **Sign-in** slows down after each wrong password and then locks; the server
  limits attempts per account and per network across every instance.
- **Changes from other websites** (forged cross-site requests) are refused
  before any route runs. Admin actions and uploads have daily limits.
- **Uploaded interactive pages** run in a sandbox with no access to the site's
  sign-ins, cookies or data. Scheduled jobs have no public address.
- **Public forms** go through server routes only: rate limits, bot traps,
  BotID, reCAPTCHA, input checks and duplicate protection.
- **Pages** send a content security policy and the other standard security
  headers; styles built from user data are sanitized, links are limited to
  `http(s)`, emails escape every value a person typed, and spreadsheet
  exports neutralize formulas.
- **Secrets** live only in Vercel's environment settings, never in the code.
  GitHub blocks pushes that contain a known kind of key, alerts on vulnerable
  dependencies, and runs CodeQL on every change.

To report a vulnerability, see [SECURITY.md](.github/SECURITY.md).

## Privacy

Members' names, photos, bios and event sign-ups live in Firestore, not in this
repository; the code contains no one's personal information or credentials.
Public pages only read `public_profiles`, which never holds an email address.
The site's Privacy Policy and Terms of Use describe what is collected and why.

## Maintainer

Built and maintained by **Mohammed Alshawi**
([@The-Dark-Ranger](https://github.com/The-Dark-Ranger)), Curator of Jeddah Hub
2026/2027. Jeddah Hub is part of the
[Global Shapers Community](https://www.globalshapers.org/), an initiative of
the [World Economic Forum](https://www.weforum.org/).

## Licence

Copyright © 2026 Mohammed Alshawi. **All rights reserved.**

The repository is public so the code can be read, but it is not open source.
GitHub's Terms of Service allow viewing and forking any public repository on
GitHub. Beyond that, no one may use, copy, modify or share the code without
written permission (see [LICENSE](LICENSE)). To ask, use the
[contact form](https://jeddahhub.org/en/contact).

The names and logos of Jeddah Hub, the Global Shapers Community, the World
Economic Forum and the hub's partners belong to their owners.
