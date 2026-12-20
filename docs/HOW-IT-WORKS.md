# How it works

A walkthrough of the site's main flows, one diagram each. For the overview,
tech stack and setup, see the [README](../README.md).

- [1. How a public page loads](#1-how-a-public-page-loads)
- [2. Adding a member](#2-adding-a-member)
- [3. Signing in and roles](#3-signing-in-and-roles)
- [4. Initiatives: proposals, joining and leaving](#4-initiatives-proposals-joining-and-leaving)
- [5. Hub Activities: registration and feedback](#5-hub-activities-registration-and-feedback)
- [6. News posts](#6-news-posts)
- [7. Community Charter sign-off](#7-community-charter-sign-off)
- [8. Contact form](#8-contact-form)
- [9. Newsletter signup](#9-newsletter-signup)
- [10. Emails](#10-emails)
- [11. Loading screen](#11-loading-screen)
- [12. Shipping a change](#12-shipping-a-change)
- [13. Hub calendar](#13-hub-calendar)
- [14. Search and the Member Directory](#14-search-and-the-member-directory)
- [Where data lives](#where-data-lives)

---

## 1. How a public page loads

Public pages (Home, Who We Are, Initiatives, Activities, News, and each initiative,
activity and post) get their content from the server, inside the page
itself. The browser doesn't have to fetch it after loading, so content
shows immediately on any phone or network.

```mermaid
flowchart LR
    V([Visitor]) -->|opens /en/projects| P[Next.js page<br/>on Vercel]
    P --> C{Public data<br/>cached?}
    C -->|yes, under 60 s old| H[Render HTML<br/>with content]
    C -->|no| F[(Firestore<br/>REST API)]
    F -->|same public rules<br/>as visitors| X[Swap inline photos<br/>for /api/img links]
    X --> H
    H --> V
    V -->|each photo once| I["/api/img<br/>(CDN-cached for a year)"]
```

- [`src/lib/publicData.ts`](../src/lib/publicData.ts) reads the public collections
  without credentials, so [`firestore.rules`](../firestore.rules) still decide what's
  visible. Results are cached for 60 seconds: dashboard edits appear on public pages
  within a minute.
- Photos stored inline in a document are served by
  [`/api/img`](../src/app/api/img/%5Bcollection%5D/%5Bid%5D/%5Bfield%5D/route.ts).
  Their URL carries a hash of the photo, so a changed photo gets a new URL.
- A read that stalls or drops is tried again (three tries, 10 seconds each).
  While a refresh fails, visitors keep getting the last cached copy; with no
  copy at all, each page falls back to loading the same data in the browser.

## 2. Adding a member

A curator adds someone in **Role Assignments**. The server creates their
login and lists them on Who We Are straight away.

```mermaid
sequenceDiagram
    actor C as Curator
    participant D as Dashboard<br/>(Role Assignments)
    participant A as /api/members/create-account
    participant Auth as Firebase Auth
    participant DB as Firestore
    participant M as /api/invite (Resend)

    C->>D: Name, email, role
    D->>A: POST with the curator's ID token
    A->>A: Curator or vice curator?<br/>(otherwise 401)
    A->>Auth: Create user with a random one-time password
    A->>DB: users/{uid}: role and name
    A->>DB: public_profiles/{uid}: name and role only
    D->>DB: role_assignments/{email}
    A-->>D: The one-time password, shown once
    C->>D: Send Invite
    D->>M: Invite (creates the login first if needed)
    M-->>M: Member gets sign-in details + one-time password
    M-->>M: Hub inbox gets a record: who, role, by whom, when
```

- Account creation needs admin rights, so it runs on the server with the
  `FIREBASE_SERVICE_ACCOUNT` key (a Vercel environment variable, never in the repo).
- Every new login gets its own random one-time password (`Tmp-XXXX-XXXX-XXXX`).
  It is shown to the curator once and never stored. **Send Invite** and
  **New one-time password** issue a fresh one, but only for someone who has
  never signed in; anyone who has keeps their own password.
- At their first sign-in the member is emailed a link to confirm their
  address, and gets no access until they open it (see section 3).
- Removing a **pending** assignment also deletes the unused login and the
  public listing, but only if the person has never signed in.
- A note containing **"Incoming"** (e.g. "Incoming Shaper") keeps the member
  off Who We Are, the homepage and the member counts until their first
  sign-in, which lists them automatically. Until then they have no public
  profile at all, so the database's public API has nothing to show either.
- A member's own password must be at least 8 characters. Someone who has
  lost theirs (including members who have already signed in) gets a new
  one-time password from **Role Assignments → Members → New password**: it
  is emailed only to them (the curator never sees it), signs them out of
  every device, and must be replaced at their next sign-in. Only the
  Curator can do this for a curator's account; nobody for their own.
- **Alumni** in Pending can be **dismissed**: set aside in a collapsible
  *Dismissed Alumni* section to review later, where a curator can still send
  an invite, restore them to Pending, or remove them.
- **Send Invite** emails the member their sign-in address and a fresh
  one-time password (creating their login first if needed), in the
  curator's dashboard language.
- **Members** (below Role Assignments) lists everyone with an account. Shaper
  and Alumni switch with one click; **Remove** (click, then click again to
  confirm) deletes the member everywhere: login, profiles, role assignment,
  charter signature, initiative teams and open requests. Nobody can remove
  themselves, and only the Curator can remove a curator.

## 3. Signing in and roles

```mermaid
flowchart TD
    S[Sign in] --> E{Email address<br/>confirmed?}
    E -->|no| L[A link is emailed;<br/>no access until it is opened]
    E -->|yes| U{users/uid<br/>has a role?}
    U -->|yes| R[Use it]
    U -->|no| A{role_assignments<br/>for this email?}
    A -->|yes| R2[Apply the assigned role]
    A -->|no| N[No role yet:<br/>dashboard shows nothing to manage]
    R --> PW{Signed in with a<br/>one-time password?}
    R2 --> PW
    PW -->|yes| B[Must set their own password<br/>on My Profile before anything else]
    PW -->|no| D[Overview: what is waiting<br/>for them, by role]
    B --> D
```

Every member starts on the **Overview** (`/dashboard`), also first in the
sidebar. Its "Waiting for you" list shows each queue their role works on that
has something in it, with a count and a link to where it's handled: for the
Curator and Vice Curator, unread messages, posts to review, proposed
initiatives, join, leave, add-member and removal requests, role changes,
activity proposals and new form answers; for impact officers, posts,
proposed initiatives, leave, add-member and removal requests, and activity
proposals; for initiative leads, their teams' join and leave requests.
Members who decide nothing don't get the list. A queue that couldn't be
checked (a dropped connection) is named as such, never shown as empty.

The Overview also shows the next calendar events (section 13), **Your
Requests** (what the member asked for and where it stands) and, for a Shaper
who hasn't finished them, **Getting Started**: complete your profile, sign the
Charter, join an initiative.

| Role | Can |
|---|---|
| Shaper / Alumni | Edit their profile, join or leave initiatives, propose initiatives and activities, write posts, sign the Charter |
| Initiative lead | Everything above, plus edit their own initiative, handle its join, add and remove requests, and ask for teammates' role changes in the Roster |
| Impact Officer | Manage initiatives and activities (the same Initiatives page as curators, with its request queues), review and publish posts, pick the spotlight |
| Curator / Vice Curator | Everything: roles and accounts, featured initiatives, messages, exports, Charter sign-off |

Each permission is enforced in the dashboard **and** in `firestore.rules`.
The rules are the real boundary: a member can never give themselves any role
or change it (only a curator can), can only edit their own profile fields, and
only the Curator can change a curator's record or make someone a curator.

**Sign-in attempts.** Each wrong password makes the next try wait (1, 2, 4,
then 8 seconds), then the form locks (30 seconds, doubling up to 15
minutes). The server ([`/api/verify-recaptcha`](../src/app/api/verify-recaptcha/route.ts))
checks the bot trap, the fill time and reCAPTCHA, then answers repeated tries
on one account more slowly and allows 10 tries per account from one network every 15 minutes
and 60 per network an hour, counted in the database so clearing the browser
doesn't reset them. Only attempts that pass reCAPTCHA are counted, and an
account's limit is per network, so nobody can lock a member out by sending
their address from elsewhere. The password check
itself is Firebase's, which has its own throttling. If the reCAPTCHA script
is blocked (an ad blocker), the page says so instead of failing vaguely.

**Sessions** ([`sessionPolicy.ts`](../src/lib/sessionPolicy.ts)):
- Every sign-in ends 14 days after the password was typed, on any device.
- With "Keep me signed in" unticked (a shared computer), the session also ends
  after 30 minutes without activity and when the browser closes.
- A new password (the member's own or from a curator), or a removal, writes the time to
  `session_revocations/{uid}` ([`revokeSessions.ts`](../src/lib/revokeSessions.ts)).
  The rules refuse every sign-in from before it at once; open pages notice
  within minutes, or as soon as the tab is used again.
- The database (`isSignedIn()` in the rules) and the server routes
  ([`serverAuth.ts`](../src/lib/serverAuth.ts)) apply the same checks, so
  none of this depends on the page. The sign-in page says why a session ended.

## 4. Initiatives: proposals, joining and leaving

```mermaid
flowchart LR
    subgraph Propose
        P1[Member proposes<br/>an initiative] --> P2[(initiative_requests<br/>pending)]
        P2 -->|curator or impact<br/>officer approves| P3[(initiatives)]
    end
    subgraph Membership
        J1[Shaper asks to join] --> J2[(join_requests)]
        J2 -->|lead or curator accepts| J3[added to members]
        L1[Member asks to leave] --> L2[(leave_requests)] --> L3[removed from members]
        A1[Lead asks to add<br/>or remove someone] --> A2[(member_add_requests /<br/>removal_requests)]
        A2 -->|curator or impact<br/>officer approves| J3
        R1[Lead changes a teammate's<br/>role in the Roster] --> R2[(role_change_requests)]
        R2 -->|Curator or Vice<br/>Curator approves| R3[role and leads updated]
    end
```

Team roles are **Member**, **Lead** and **Co-Lead** (picked from a list).
Leads and Co-Leads have the same rights: their uid is in the initiative's
`leads` array, which is what `firestore.rules` checks. A lead can change
the team only one person at a time: accept a join request (adding a plain
Member) or approve a leave, never removing another lead or co-lead. Adding
leads, or several people at once, stays with curators and impact officers.

In the **Roster**, curators change anyone's team role directly. Leads see
only the teams they lead; a role they pick there (never their own) becomes a
`role_change_requests` entry that only the Curator or Vice Curator can
approve, which then updates the role and the `leads` array together.

On the public Initiatives page, curators **feature** up to 3 initiatives on the
homepage. Curators and impact officers put one in the **Spotlight** card.

## 5. Hub Activities: registration and feedback

```mermaid
flowchart TD
    C[Curator or impact officer<br/>creates or edits one] --> I[(initiatives<br/>type: hub_activity)]
    M[Any member proposes one for<br/>the whole hub, or asks to<br/>change one they proposed] --> R[(activity_change_requests)]
    L[Initiative lead proposes<br/>or changes one for<br/>their initiative] --> R
    R -->|for the whole hub:<br/>Curator or Vice Curator| I
    R -->|tied to an initiative:<br/>also an Impact Officer| I
    R -->|declined, with a note| N[The sender sees why on<br/>My Activities and<br/>can fix it and send it again]
    I --> H[Homepage activity section<br/>in the activity's colour,<br/>arrows when there are several]
    I --> AL[Activities page:<br/>now running, and past ones]
    AL --> P
    I --> P[/activities/name page/]
    P --> F{Registration<br/>open?}
    F -->|yes| V[Visitor fills the<br/>registration form] --> API[/api/activities/respond<br/>bot checks + answers validated/] --> AR[(activity_responses<br/>formType: registration)]
    API -->|if they gave an email| CM[Confirmation email<br/>with a calendar file]
    AR -->|the day before| RM[Reminder email]
    F -->|no| X[Closed notice]
    P --> FB{After-event form<br/>opened?}
    FB -->|yes| FV[Attendee rates the event<br/>and answers questions] --> API2[/api/activities/respond/] --> FR[(activity_responses<br/>formType: feedback)]
    AR --> E[Responses viewed by tab<br/>and exported to Excel]
    FR --> E
```

Any member can propose an activity or workshop from **My Activities**, with
the same full form a curator uses: text, photos, colour, dates, button,
highlights, and registration and after-event forms. An unsent proposal stays on
the member's device until it is sent. Nothing goes live until a reviewer
approves it, and the reviewer sees the whole proposal or, for a change to a live
activity, only what would change. The activity and the request's outcome are
saved together, so a failed save can't create an activity twice. A member can
correct a request while it is waiting, and later ask for changes to the
activities they proposed, which go through the same approval.

Each activity has two forms built with the same editor: **Registration**
(before the event) and **After the event**. The after-event form starts closed
and only appears on the activity page once a curator clicks **Open feedback**.
It starts with three editable questions, including a 1 to 5 star rating; the
responses window shows each rating question's average.

Responses only reach the database through
[`/api/activities/respond`](../src/app/api/activities/respond/route.ts): rate
limits, a hidden bot-trap field and minimum fill time, Vercel BotID, reCAPTCHA, a check
that the activity and form are on and open, every answer checked against
that form's own questions (type, options, 1 to 5 ratings, lengths, required
ones), and one response per email per form.

**Hidden and archived.** Two separate switches
([`listedActivities.ts`](../src/lib/listedActivities.ts)). Hidden (`active`
false) takes an activity off every public page, its own included, and off
search, the sitemap and the calendar. Archived moves a visible activity from
the homepage to Past Activities.

**Date and reminders.** An activity's start is a Jeddah date and time
([`activityTime.ts`](../src/lib/activityTime.ts)). It gives the page its **Add to
calendar** button, and decides when the reminder goes out (section 10). Without
one, nobody is reminded.

**Interactive page.** An activity can carry an uploaded HTML page or small site
(`embeds`, below). It runs in a sandbox with no origin of its own, so it
can't reach the site's sign-ins, cookies or data.

## 6. News posts

A post can have a cover photo, shown on the News page and at the top of the
article, and up to 12 more photos, shown as a gallery under the text. Photos
upload through [`/api/media`](../src/app/api/media/route.ts) like other photos
on the site, and only their addresses are saved on the post, because the News
page reads every post at once. A shared post shows its own title, summary and
cover.

```mermaid
stateDiagram-v2
    [*] --> draft: member writes
    [*] --> published: curator or impact officer publishes directly
    draft --> pending_review: submit for review
    pending_review --> published: approve
    pending_review --> draft: reject
    published --> draft: unpublish
    note right of published
        Public at /news/post-title.
        Likes: one per person, enforced in the rules.
    end note
```

## 7. Community Charter sign-off

Members sign by typing the name on their account (English or Arabic) and
ticking one box: *"I have read the Community Charter and I will adhere to it."*
A different name is cleared and has to be typed again; capitals, spacing and
Arabic spelling variants don't count as different. `firestore.rules` enforces
the same thing, so the record always holds the account's name and the server's
time, and a signature can't be edited afterwards. The dashboard's **Read & sign**
button opens the Charter at the top, so members read down to the sign-off.

The Curator and Vice Curator can download who has signed as Excel or CSV (name,
email, role, name signed, time signed in UTC, member ID), including anyone who
signed and has since left. It's the way to move this data to another system, and
to keep a record before starting a new signing round.

```mermaid
flowchart TD
    C[Curator turns on<br/>'Require sign-off'] --> S[(settings/charter<br/>requireSignature: true)]
    S --> B{Active Shaper<br/>who hasn't signed?}
    B -->|yes| N[Dashboard banner:<br/>Read & sign] --> F[Charter page: type the<br/>account name + one tick]
    B -->|no, or alumni| Q[No banner]
    F --> G[(charter_signatures/uid)]
    G --> P[Curator panel:<br/>X of Y Shapers signed]
    P -->|any time| D[Download who signed<br/>as Excel or CSV]
    P -->|new term| R[Start a new signing round<br/>clears all signatures]
```

## 8. Contact form

Visitors can't write to the database themselves (`firestore.rules` refuses it),
so every message goes through one server route,
[`/api/contact/send`](../src/app/api/contact/send/route.ts), which checks it
before anything is saved or emailed.

```mermaid
flowchart TD
    V([Visitor sends a message]) --> RL{Rate limits<br/>per connection and<br/>per email address}
    RL -->|over the limit| E429[Too many attempts]
    RL --> TR{Bot traps:<br/>hidden field filled, or<br/>sent faster than a person?}
    TR -->|yes| FAKE[Answer 'sent',<br/>keep nothing]
    TR -->|no| CK{Name, topic, length,<br/>number of links OK?}
    CK -->|no| E400[Clear message<br/>in the visitor's language]
    CK -->|yes| RC{reCAPTCHA passes?}
    RC -->|no| E400
    RC -->|yes| MX{Email domain<br/>can receive mail?}
    MX -->|no| E400
    MX -->|yes| DUP{Same message from the<br/>same address in 24 h?}
    DUP -->|yes| OK[Answer 'sent']
    DUP -->|no| SAVE[(contact_messages)]
    SAVE --> MSG[Dashboard → Messages]
    SAVE --> HUB[Email to the hub inbox<br/>reply goes to the visitor]
    SAVE --> COPY[Receipt to the visitor<br/>in their language]
```

- The checks: a hidden "website" field and a minimum fill time catch simple bots;
  the name can't contain links or `<` `>`; the topic must be one of the five on the
  form; the message must be 10 to 5,000 characters with at most 3 links;
  reCAPTCHA must pass (a missing key refuses everything rather than letting
  messages through).
- The visitor's receipt confirms the message arrived (topic, time, reference)
  but doesn't repeat it, and greets them by first name only: it goes to
  whatever address was typed in, so repeating the text would let anyone send
  their own words to anyone under the hub's name. It is also limited per
  address and counts against the day's email budget.
- At most 300 messages a day are accepted site-wide, far above normal, so a
  flood from many networks can't bury the inbox. Addresses may only use
  letters, digits and `. _ + ' -` before the `@`, which keeps them from adding
  fields to the dashboard's reply links.

## 9. Newsletter signup

Double opt-in: nobody is on the list until the owner of the address confirms
it from their inbox, so the form can't put someone else's address on the
list. [`/api/newsletter/subscribe`](../src/app/api/newsletter/subscribe/route.ts)
is the only way in.

```mermaid
flowchart TD
    V([Visitor subscribes]) --> CHECKS[Rate limits, bot traps,<br/>reCAPTCHA, real mail domain]
    CHECKS -->|fails| ERR[Message in the<br/>visitor's language]
    CHECKS -->|passes| HAS{Address already<br/>on the list?}
    HAS -->|yes| SAME["'Check your inbox'<br/>(no email)"]
    HAS -->|no| PEND[(newsletter_pending<br/>address + random token)]
    PEND --> CE[Confirmation email<br/>in their language]
    CE --> PAGE[/newsletter/confirm page:<br/>press Confirm/]
    PAGE --> ADD[(newsletter_subscribers<br/>id = hash of the address)]
    ADD --> W[Welcome email with<br/>unsubscribe links]
    ADD --> X[Curator: Export Emails]
```

- Every answer is the same "check your inbox", on the list already or not, so
  the form can't reveal who is subscribed. At most three confirmation emails
  go to one address a day.
- The confirmation link opens a page that asks first (link scanners open every
  link), then [`/api/newsletter/confirm`](../src/app/api/newsletter/confirm/route.ts)
  checks the token and moves the address onto the list in one transaction.
  Links work for 7 days; unused requests are cleared out over time.
- The record's id is a hash of the lowercased address, so each address is on
  the list once.

**Leaving the list.** Each new subscription stores a random token. The
welcome email links to `/{locale}/unsubscribe?id=…&t=…`, a page that asks
first (link scanners open every link) and then calls
[`/api/newsletter/unsubscribe`](../src/app/api/newsletter/unsubscribe/route.ts),
which deletes the record if the token matches. Mail apps' own Unsubscribe
button posts to the same route directly (`List-Unsubscribe` and
`List-Unsubscribe-Post`, RFC 8058). A wrong token and an address that is no
longer on the list get the same answer, so the route can't reveal who is
subscribed. Replying "unsubscribe" still works too.

## 10. Emails

All email is sent through [Resend](https://resend.com) from the verified
`jeddahhub.org` domain. Each kind of email has its own module and sender.

```mermaid
flowchart LR
    subgraph Site["Server routes"]
        NS[/api/newsletter/subscribe<br/>and confirm/]
        CS[/api/contact/send/]
        IN[/api/invite/]
        CE[/api/members/confirm-email/]
        PW[/api/members/forgot-password<br/>and password-changed/]
        DE[/api/requests/decided/]
        AC[/api/activities/respond<br/>and the reminders job/]
    end
    subgraph Templates["src/lib/emails"]
        NL[newsletter.ts<br/>confirmation + welcome]
        CT[contact.ts<br/>hub copy + visitor receipt]
        LY[layout.ts<br/>header with both logos,<br/>footer, EN/AR, RTL]
    end
    NS --> NL
    CS --> CT
    IN --> MB[invite email]
    CE --> CF[confirm.ts<br/>confirm your address]
    PW --> PT[password.ts<br/>reset link + changed notice]
    DE --> DT[decision.ts<br/>what was decided]
    AC --> AT[activity.ts<br/>confirmation + reminder]
    AT --> LY
    PT --> LY
    DT --> LY
    NL --> LY
    CT --> LY
    CF --> LY
    LY --> SE[email.ts<br/>sendEmail]
    MB --> SE
    SE --> RS[Resend]
    RS -->|newsletter@| SUB([Subscriber])
    RS -->|contact@| HUBI([Hub inbox])
    RS -->|contact@| VIS([Visitor])
    RS -->|members@| MEM([Member])
    RS -->|activities@| REG([Registrant])
```

| Email | Sender | Language | Replies go to |
|---|---|---|---|
| Newsletter confirmation | `newsletter@` | The site language the visitor used | Hub inbox |
| Newsletter welcome (after confirming) | `newsletter@` | The site language the visitor used | Hub inbox |
| Contact: hub copy | `contact@` | English (notes when the visitor wrote in Arabic) | The visitor |
| Contact: visitor's receipt | `contact@` | The site language the visitor used | Hub inbox |
| Member invite | `members@` | The curator's dashboard language | Hub inbox |
| Invite record | `members@` | English, to the hub inbox; never contains the password | n/a |
| Confirm your email address | `members@` | The language of the sign-in page | Hub inbox |
| Choose a new password | `members@` | The language of the sign-in page | Hub inbox |
| Your password was changed | `members@` | The language of the page it was changed on | Hub inbox |
| Activity registration, and the reminder the day before | `activities@` | The language of the page they registered on | Hub inbox |
| What was decided about your request | `members@` | English and Arabic together (a member's language isn't stored) | Hub inbox |

- Every email has a plain-text version. The welcome email has a working
  unsubscribe link and one-click `List-Unsubscribe` headers (section 9).
- **Confirming an address.** At a member's first sign-in (and when they ask
  again, at most once a minute), [`/api/members/confirm-email`](../src/app/api/members/confirm-email/route.ts)
  asks Firebase for a one-time code with the Admin SDK and emails it from
  `members@`, linking to `/{locale}/login?mode=verifyEmail&oobCode=…`. The
  sign-in page applies the code: signed in on that browser, the member goes
  straight on to the dashboard; on another device they are told it worked and
  asked to sign in. Only if Resend can't send does the page fall back to
  Firebase's own, plainer email.
- **Forgotten password.** "Forgot password?" on the sign-in page calls
  [`/api/members/forgot-password`](../src/app/api/members/forgot-password/route.ts).
  It answers the same for every address and looks the account up after
  answering, so it can't be used to find out who is a member (3 emails an
  hour per address). Only a hub member's address gets an email; others are
  refused silently, and a network that tries 8 of them in a day is ignored
  for a day and reported to the hub inbox. The link opens
  `/{locale}/login#mode=resetPassword&oobCode=…` (after the #, so the code
  never reaches a server's logs, and statistics leave it out),
  where the member chooses a password and is signed in. If Resend isn't set
  up, the page falls back to Firebase's own email.
- **A changed password**, from that link or My Profile, calls
  [`/api/members/password-changed`](../src/app/api/members/password-changed/route.ts):
  it signs out the member's other devices at once (`session_revocations`,
  section 3) and emails them a notice.
- **Decisions.** When a reviewer decides a join or leave request, a proposed
  initiative, an activity or a post (or puts someone on a team), their
  browser names the request to
  [`/api/requests/decided`](../src/app/api/requests/decided/route.ts). The
  server reads the outcome from the database, checks the reviewer may decide
  it, and emails the member once. The Overview's **Your Requests** shows the
  same outcomes.
- **Activity reminders.** [`vercel.json`](../vercel.json) runs
  [`/api/jobs/activity-reminders`](../src/app/api/jobs/activity-reminders/route.ts)
  three times a day. It has no public address: only Vercel's scheduler can
  start it. It finds activities starting tomorrow (Jeddah time) and emails
  each registration once ([`activityReminders.ts`](../src/lib/activityReminders.ts)),
  at most 250 a run. New schedules are off on previews.
- The domain is set up for delivery: Resend's DKIM key and the `send.`
  return-path SPF record are published, and DMARC is `p=quarantine`: mail
  that claims to be from jeddahhub.org but fails those checks goes to spam.
  Anything new that sends as the domain must be set up with Resend (or its own
  DKIM) first, or its mail will be quarantined too.
- The Jeddah Hub and World Economic Forum logos travel **inside** each email as
  inline images ([`logos.ts`](../src/lib/emails/logos.ts)), not as links to the
  site, so email apps always show them and they don't appear as separate
  downloadable attachments in most apps.
- Anything a visitor typed is escaped before it goes into an email, and
  subjects are always a single line. Addresses with commas, angle brackets
  or quotes are refused, so one address can never become several.
- Limits that hold across every server instance live in the `rate_limits`
  collection (hashed keys, no IPs or emails stored, browsers can't access
  it): per visitor and per address per day, plus a daily budget for the
  emails visitors can trigger (`EMAIL_DAILY_LIMIT`, default 200).

## 11. Loading screen

A branded loading screen covers the page on a visitor's first page in a
session and on every full reload, so the site never appears half-drawn. It
uses the site's theme: light, or dark when the visitor chose dark or their
device prefers it.

```mermaid
flowchart TD
    L([Page starts loading]) --> Q{First page this session,<br/>or a reload?}
    Q -->|no| PAGE[Page shows directly]
    Q -->|yes| SP[Loading screen on the first frame:<br/>logo, name, progress bar]
    SP --> R{Page loaded<br/>and fonts ready?}
    R -->|yes| MIN[Stay one second]
    R -->|still waiting at 1.5 s| GO
    MIN --> GO[Bar completes, screen lifts away]
    GO --> PAGE
```

The decision, and the theme, are settled by a tiny script before the first
paint ([`initScripts.ts`](../src/lib/initScripts.ts)), so the screen never
flashes in late or in the wrong colours. Only the logo for that theme is
downloaded. Visitors who prefer reduced motion get a still version that simply
fades.

## 12. Shipping a change

```mermaid
flowchart LR
    B[Branch] --> CHK[npm run check<br/>npm run test:rules<br/>npm run test:e2e] --> PR[Pull request]
    PR --> VP[Vercel preview<br/>build check]
    PR --> CQ[CodeQL<br/>security scan]
    VP -->|passes| M[Squash-merge<br/>to main] --> PROD[Vercel deploys<br/>jeddahhub.org]
    M -->|firestore.rules changed| DR[npm run deploy:rules]
```

`main` is protected by the ruleset "Protect main: owner approval required".
A change reaches it only through a pull request whose Vercel check has passed,
never by a direct or force push, and only as a squash merge. Every pull request
from a collaborator needs the maintainer's approval (code owner review), given
after its latest push and with every review comment resolved. The maintainer
is the only one who can merge their own pull requests without an approval. After a change to `firestore.rules` is merged,
`npm run deploy:rules` publishes it to Firebase; run `npm run test:rules`
first (see [DEVELOPMENT.md](DEVELOPMENT.md#security-rules)).

## 13. Hub calendar

```mermaid
flowchart LR
    M[Member adds or edits<br/>an event] -->|allowed by<br/>firestore.rules| E[(calendar_events)]
    E --> S[/api/calendar/sync/]
    S <-->|events, replies| G[The hub's<br/>Google Calendar]
    G -->|invites, updates,<br/>cancellations| I([Invited members])
    I -->|reply from their<br/>own calendar| G
    G -->|the hub's own events,<br/>read-only on the site| S
    S --> E
    E --> D[Calendar page and<br/>What's next on the Overview]
```

- Any member can add hub and outside events, team members add their
  initiative's, and leads its deadlines. Only a curator, vice curator or impact
  officer can invite everyone in the hub.
- A curator links the hub's Google account once
  ([GOOGLE_CALENDAR.md](GOOGLE_CALENDAR.md)). Until then events still save, but
  no invites are sent.
- Visible Hub Activities with a start date show as read-only Public events,
  linked to their page ([`store.ts`](../src/lib/calendar/store.ts)).
- [`calendarGoogle.ts`](../src/lib/calendarGoogle.ts) copies events both ways.
  The link's key is kept where no browser can read it.

## 14. Search and the Member Directory

**Search** ([`SiteSearch.tsx`](../src/components/SiteSearch.tsx)) opens from the
bar, the phone menu or Ctrl/⌘ K. It loads
[`/search-index.json`](../src/app/search-index.json/route.ts) when first opened:
the title, a line of text and the address of each initiative, listed activity
and published post. That is only what visitors can already see, kept by the CDN
for a minute. Inside the dashboard it also finds the member's own pages.
Results come grouped by kind, best first, and a word one typo away still
matches ([`searchIndex.ts`](../src/lib/searchIndex.ts)). What the reader opened
recently is kept on their device only.

The **Member Directory** (Dashboard > Member Directory) lists people by name,
role, initiative and bio. It reads `public_profiles` and the initiatives' teams,
so it never shows an email address.

---

## Where data lives

| Collection | What | Who can read |
|---|---|---|
| `initiatives` | Initiatives and Hub Activities (`type: hub_activity`) | Everyone |
| `public_profiles` | Name, Arabic name, photo, bios, socials, role. **Never email.** | Everyone |
| `users` | Full member record, including email and the real role | The member, curators, impact officers |
| `role_assignments` | Pending roles, keyed by email | The invitee, curators, impact officers |
| `blogs` | News posts | Everyone if published, otherwise the author and reviewers |
| `media` | Uploaded photos, written only by `POST /api/media` (a real JPEG under 1 MB, a daily limit per member) and served by `/api/media/<id>` | Everyone, one photo at a time by its id; nobody can list them |
| `calendar_events` | The hub calendar's events (Dashboard > Calendar), copied by the server into the hub's Google Calendar, which emails the invites ([`calendarGoogle.ts`](../src/lib/calendarGoogle.ts)); `replies` and `google` are written only by the server. Events copied the other way, from the hub's Google Calendar (`source: 'invite'`, with `imported`), are written only by the server; managers may only mark one `hidden` | Every member |
| `calendar_settings` | Whether the hub's Google Calendar is linked, written only by the server | Every member |
| `server_secrets` | The Google link's key | Nobody (server only) |
| `calendar_seen` | When each member last looked at the calendar, so newer events show as New on any of their devices | Only that member |
| `embeds` | Hub Activities' interactive pages: one HTML file, or a whole site that lists its files (`embed_files`) by path with the page it opens on. Written only by `POST /api/embed` (under 900 KB a page, a site's files all the member's own, a daily limit per member) and served by `/api/embed/<id>` (a site: `/api/embed/<id>/<path>`) inside a sandbox ([`embedPolicy.ts`](../src/lib/embedPolicy.ts)) that cuts them off from the site | Everyone, one page at a time by its id; nobody can list them |
| `embed_files` | One file of an uploaded site (a page, script, style sheet, picture, font…), as bytes with its kind, written only by `POST /api/embed/file` (kinds in `EMBED_TYPES`, under 900 KB, a daily limit per member) | Everyone, one file at a time by its id; nobody can list them |
| `activity_responses` | Registration and after-event answers (`formType`), written only by the server after its checks | Curators, vice curators and impact officers (all); the member whose proposal created the activity (`proposedBy`) and the leads of its initiative (`initiativeId`), that activity's only, read and mark read |
| `rate_limits` | Server-side counters for sign-in, the public forms, admin actions and email (hashed keys) | Nobody (server only) |
| `session_revocations` | When each member was last signed out everywhere (a new password, a removal) | Nobody (server only; the rules check it) |
| `contact_messages`, `newsletter_subscribers` | Inbound messages and confirmed subscribers, written only by the server after its checks | Curators |
| `newsletter_pending` | Signups waiting for their confirmation link (address, token, time) | Nobody: server only |
| `settings`, `charter_signatures` | Charter sign-off switch and signatures | Members / curators and impact officers |
| `*_requests`, `notifications` | Proposals and membership requests | The requester and whoever reviews them |

The authoritative version, with every condition explained, is
[`firestore.rules`](../firestore.rules).
