# Changelog

What changed on the site, newest first. Where a pull request is named, it has
the full description and how it was tested.

## December 2026

### 21 December, phones (not yet live)
- Text on phones is no longer shrunk: an old rule made everything about 6% smaller on screens under 480px. No text anywhere is smaller than 13px (it was 12px).
- Initiatives on phones: taller pictures, larger titles and descriptions (four lines instead of three), larger labels and links. The initiative page's story, facts and team read larger too.
- Buttons and links on phones (dashboard actions, tabs, the footer's small print) are tall enough to tap. Every public and dashboard page was checked at 360px and 390px wide: none is wider than the screen.
- Fixed: the Member Directory showed letters instead of most members' photos (photos saved inside a profile were refused), and its banner showed a single stray photo. Cards and profiles now show every photo, and the banner has none.

### 21 December
- Hub Activities, clearer switches:
  - **Hidden** takes an activity off the whole site: the homepage, the Activities page, search, the sitemap, the calendar and its own page.
  - **Move to past events** (archive) moves a visible activity from the homepage to Past Activities. It no longer hides it too.
  - The dashboard labels each one Live, Past event or Hidden. The five activities archived before this were also hidden, so they stay off the site until **Show on site** is pressed.
- **Activities** is in the bar and the phone menu. On small laptops the bar drops Home to fit, since the logo goes home.
- Search: results are grouped (Pages, Initiatives, Activities, News) with filters and pictures, and what matched is marked. A word with one typo still matches. Before typing it shows what was opened recently, on this device only. It starts loading when the search button is pointed at.
- Calendar: visible activities with a start date show as Public events (read-only, linked to their page). On wide screens an **Up next** panel sits beside the month and week.
- Member Directory: a banner with the hub's numbers, cards in each role's colour, sorting (role, name, most initiatives), and a profile window with the whole bio, teams and links.
- Initiative pictures, on the Initiatives page, its related initiatives and the dashboards, are shown whole and never cropped, over a blurred copy, with a sharper copy for high-resolution screens.
- Fixed: on a short screen the dashboard sidebar squeezed the member card until the photo and name were cut off. Long names now wrap onto a second line.
- Fixed: hovering the selected filter on Hub Activities hid its text.

### 20 December, documentation
- README, How it works and the developer guide brought up to date with everything added since November: the calendar, interactive pages, search, the Member Directory, forgotten passwords, emails about decisions, and activity dates and reminders.

### 20 December, night ([#230](https://github.com/The-Dark-Ranger/Jeddah-Hub/pull/230))
- Hub Activities have a real start date and time (Jeddah time) in the editor. The old free-text date is optional, for other wording such as a range. The page offers **Add to calendar**.
- Registering with an email address sends a confirmation with the date, place and a calendar file, in the page's language.
- **Reminders**: the day before, everyone who registered with an email gets one. A private job on Vercel (`schedules` in vercel.json) runs at about 10:00, 13:00 and 16:00 in Jeddah; the later runs retry what failed. Nobody is reminded twice unless the activity moves.
- firestore.rules: members' proposals may carry the start date.

### 20 December, evening ([#229](https://github.com/The-Dark-Ranger/Jeddah-Hub/pull/229))
- **Activities page** (`/activities`): what the hub is running now, and past (archived) activities, which had no page once they left the homepage. Ones a curator only hid aren't listed. Linked from the homepage, the footer and each activity.
- **Search**, from the bar, the phone menu or Ctrl/⌘ K: pages, initiatives, activities and posts, in both languages, and the member's own pages inside the dashboard. It reads `/search-index.json`, which holds only what visitors can already see.
- **Member Directory** in every member's dashboard: find people by name, role, initiative or bio, with their teams and social links. It shows public profiles only, never an email address.
- **Getting Started** on a Shaper's Overview: complete your profile, sign the Charter, join an initiative. Each step is ticked when done, and the list goes away when all are, or when hidden.

### 20 December ([#228](https://github.com/The-Dark-Ranger/Jeddah-Hub/pull/228))
- Signing in:
  - **Forgot password?** on the sign-in page emails a link to choose a new password (once, within an hour). The page answers the same for any address, so it never shows who is a member. Until now only a curator could help.
  - Only a hub member's address gets that email; any other is refused without saying so. A network that keeps trying other addresses is ignored for a day and the hub inbox is told. The link's code stays out of server logs and visitor statistics, and passwords that are easy to guess are refused.
  - Changing a password, there or on My Profile, signs out the member's other devices at once and emails them a notice.
  - The reminder to replace a one-time password now stays until it's done. Closing the tab used to end it.
  - The page also points people who aren't members to Become a Shaper.
- Emails: members are told what was decided about a join or leave request, a proposed initiative, an activity (with the reviewer's note) or a post, and when they're put on a team. Each is sent once, in English and Arabic.
- Dashboard:
  - The Overview has **Your Requests**: everything a member asked for and where it stands.
  - The menu is in two groups, the member's own pages (My Hub) and their role's work (Management, Impact). Write a Post is now My Posts, My Hub Activities is My Activities, and Blog Posts is News Posts.
  - A short footer (help, privacy, terms) instead of the public site's full one.
  - In Arabic, team roles on the Overview are translated and the Quick Actions arrows no longer flip on hover. Post previews only end in … when something was cut.
  - Removed the leftover Jeddah Retreat 2026 button.
- Texts: My Profile points to Who We Are (there is no Our Shapers page), Become a Shaper no longer says both "rolling basis" and "once or twice a year", and «منسّق» and «خرّيج» are spelled one way throughout.
- Public footer: a Member Login link (Dashboard when signed in).
- Security: Next.js 16.5.3 and other updates within the same major versions, fixing the 2 open advisories (semver). npm audit: 0.

### 11 December ([#227](https://github.com/The-Dark-Ranger/Jeddah-Hub/pull/227))
- Short, clean links:
  - A page opened from a link with tracking tags (Instagram's and Facebook's `utm_…` and `fbclid` on a link in a bio) moves to the same address without them, so what a visitor copies or shares stays short. Tags the site uses are kept.
  - Links without a language part work, e.g. `jeddahhub.org/activities/funding-your-dreams`, and open in the reader's own language.
  - The share buttons on activities, initiatives and news posts copy that short link (`jeddahhub.org/activities/<name>`, `/projects/<name>`, `/news/<name>`). Activities and initiatives used to copy the address bar, tracking tags and all.
- Link previews (WhatsApp, Instagram, X, search results):
  - Each activity and initiative shows its own title, line and picture (initiatives in the page's language) and its own address. Activities used to show the homepage's preview.
  - Pages without an address of their own no longer claim the homepage's, so search engines no longer treat them as copies of it.

### 9 December, night ([#226](https://github.com/The-Dark-Ranger/Jeddah-Hub/pull/226))
- Hub Activities on the homepage:
  - The whole picture shows, never cropped: it is fitted inside its frame, with a blurred copy of itself filling the rest of the frame.
  - Clicking the picture opens the activity's page, like **View Details**.
  - Moving between activities slides the next one in while the last fades out, and the section's colour eases from one activity's colour to the next. The section keeps one height throughout, so the page below doesn't jump. With reduced motion turned on, it only fades.
- GitHub: removed the old `feature/activity-html-embed` branch (an early draft of the interactive pages, done in #220). The preview link now follows the `Preview` branch.

### 9 December, evening ([#225](https://github.com/The-Dark-Ranger/Jeddah-Hub/pull/225))
- Security check of the whole site:
  - Every server route needs the right sign-in and role, has rate limits and checks what it's sent. External links are cleaned before they're shown, and the security headers are in place. 0 known vulnerabilities (npm audit), and no open code scanning, Dependabot or secret scanning alerts.
  - The interactive-page editor now shows only an uploaded page's own address (the database rules already allowed nothing else).
- Updates within the same major versions: Next.js 16.5.1, next-intl 4.17.1, Firebase 13.4, Firebase Admin 14.6, jose 6.3.1, jszip 3.10.2, BotID, Speed Insights, Playwright and type packages.
- Unused code removed: a helper nothing called, three calendar styles, and four unused texts in both languages. Helpers used only inside their own file are no longer exported.
- Layout, checked page by page at five screen sizes in both languages:
  - Role Assignments no longer runs off the side on a desktop with the sidebar (1024px wide). Its form keeps two columns until there's room for four.
  - Footer links, the World Economic Forum links on the homepage and the calendar's text buttons are now at least 24px tall to tap.
  - The dashboard's Overview has its own icon, so it doesn't look like the menu's Home link.

### 9 December, later ([#224](https://github.com/The-Dark-Ranger/Jeddah-Hub/pull/224))
- Dashboard on phones and tablets: the strip of tabs under the bar is gone. Its pages are now in the bar's menu (☰), under the member's group name (Management, Impact, My Hub), with one **Home** link above them that goes back to the public site; there the menu shows the site's usual sections and the Dashboard button again. Sign Out sits at the bottom of the menu. On a desktop the sidebar is unchanged.

### 9 December ([#223](https://github.com/The-Dark-Ranger/Jeddah-Hub/pull/223))
- Hub Activities: the leads of the initiative an activity belongs to can now read its registration and after-event responses too, like the member who created it: **View Responses** on Dashboard > My Hub Activities, read and mark read only, that activity's only (firestore.rules, with tests).

### 8 December, evening
- Hub Activities: the member who created an activity or workshop (their proposal was approved) can now read its registration and after-event responses, alongside curators, vice curators and impact officers, for logging its impact. On Dashboard > My Hub Activities, their activity shows **View Responses**, with the number of new ones; it opens the same list as the curators' (answers, star averages, spreadsheet download), and opening it marks them read. They see only their own activities' responses, can't change or delete them, and other members see none (firestore.rules, with tests).

### 8 December, after going live
- Calendar: events already in the hub's Google Calendar now show on the site, so members see everything that's coming, including what was sent before the site was linked. Every few minutes the site reads the hub account's calendar (30 days back to 6 months ahead) and copies its events: the hub's own and invites it was sent, with the guests who are members and their replies. They're read-only on the site ("From the hub's Google Calendar", or the sender's name), follow changes made in Google, and go when deleted there. Private, cancelled and declined events, and out-of-office, focus time and birthdays, are left out. Curators, vice curators and impact officers can hide one that isn't for members; it stays in Google and stays hidden. Nothing is ever sent back to Google for these, so nobody gets a second invite.
- Dashboard: a "What's next" list on every member's Overview shows the next five events on the hub calendar (on now and new ones marked), each opening on the Calendar. Fixed: opening an event from a link while the calendar's events were already loaded (as from the dashboard) didn't open it.
- Interactive pages: the frame on the activity page now fits the page, so a long page (a registration page, say) scrolls with the activity page instead of inside a box, which was awkward on phones. Pages that fill the screen (a game, a deck) keep the usual frame, and so does a page whose height follows the frame's own. Moving to another page of a site (its RSVP page) fits again. The site adds a small script to each uploaded page for this; it sends only the page's height and path (never its query, which can hold an RSVP code) and only to this site. In the editor, the preview has Phone and Computer views, the computer one drawn at full desktop width and scaled to fit.
- Security: 0 known vulnerabilities (npm audit), and no open code scanning, Dependabot or secret scanning alerts on GitHub.

### 8 December, before going live
- Checked the whole site before it goes live: every public page signed out, and every dashboard page as a curator, a Shaper and an impact officer, on six screen sizes from a small phone to a wide desktop, in English and Arabic, for anything wider than the screen, browser errors, broken pictures, controls without a name, controls too small to tap and page structure. Nothing was wider than the screen, and no page reported an error.
- Each dashboard page now has one main heading (Initiatives, Role Assignments, Roster, Blog Posts and the post editor, Messages, Export Emails, Join Initiatives, My Initiatives and My Profile had none), so screen readers announce the page and can jump to it. They look the same as before.
- Security: 0 known vulnerabilities. The Excel exports' library (exceljs, already its latest version) brought in two outdated helpers with advisories (unzipper, and glob through archiver-utils); both are now on patched versions. The site only writes Excel files, in the browser, so neither was reachable, but nothing is flagged now. The server loads exceljs as a plain package instead of bundling it, which the patched unzipper needs.

### 8 December, evening
- Hub Activities' interactive page can now be a whole site, not just one HTML file: its pages, scripts, style sheets, pictures (WebP, PNG, JPEG, SVG…), fonts, sounds and data files. In the activity editor, choose the files, choose a folder, pick a .zip, or drop any of these on the field; a progress bar shows the upload. Folders are kept, so the pages' relative links (assets/hero.webp, config.js, rsvp.html) work as on the author's computer, and loose files uploaded without their folders are still found by name. The site opens on index.html; another page can be picked as the start page without uploading again. Clutter (__MACOSX, .DS_Store) is left out, files of other kinds are listed as left out, and pictures over the per-file limit are made smaller to fit. Up to 900 KB a file, 120 files and 15 MB in all. Each file is its own document (`embed_files`), and the site lists them; everything is served from /api/embed/<id>/<path> in the same sandbox as before, so links between pages and emailed links with a query string (an RSVP link) work. A single HTML file is stored as before. Browser tests upload a test site as a folder, as loose files and as a .zip, and check its pages, script, pictures, data, links and sandbox.

### 8 December, later
- Calendar: saving an event moves the calendar to its date and highlights it, so an event whose date was changed is shown where it now is; the form shows the weekday under the date. Tapping the month or week's name goes to any date, and the address keeps the date and view.
- Calendar: curators, vice curators and impact officers can tick "Invite everyone in the hub": every current member (not alumni) gets the Google Calendar invite by email and can add it to their calendar in one tap, and the event shows how many are going. Members also see what's new since their last visit on any device: a red count on the navbar's calendar icon, a "New since your last visit" list there and on the Calendar, and New tags on the events. The link in every invite opens that event on the site.
- Calendar, easier to use and redesigned: a List view of what's coming up (Week, Month and List on phones and computers, remembered for next time); swipe the days on a phone to change week or month; on a computer, arrow keys move, T goes to today, N adds an event and W / M / L change the view, and a + on each day (month or week) adds an event on it. Events on now carry a Now tag, past ones are dimmed, end times show in the lists, Friday and Saturday are shaded, and a placeholder shows while it loads. The toolbar, week strip, month grid, week columns and event rows have a new, lighter look, with the views on a row of their own on phones. Browser tests cover all of it, on six screen sizes in English and Arabic.

### 8 December
- Calendar, checked from start to finish with its Google link: a member saving an event, a curator linking the hub's Google Calendar (another Google account, or a sign-in without calendar access, is refused), invites going out with the right guests, times and weekly repeats, replies coming back, edits, a skipped week, deleting (the invites are cancelled first), and the hub removing the site's access (curators are asked to link again, and events saved meanwhile wait). Fixed: events saved before the calendar was linked got their invites only at the next 10-minute check; they now go out as soon as it is linked. Fixed: an open event's details didn't update, so it could show "Sending the invites…" and old replies until reopened; they now update live. An event with a start time and no end time is now 90 minutes long in the invite too, as on the calendar. Browser tests run all of this against a stand-in for Google (no email is sent), and the calendar on six screen sizes, from phones to wide desktops, in English and Arabic.

### 7 December
- Hub Activities can carry an interactive page: in the activity editor, "Interactive page (optional)" takes an HTML file (one page with its own styles, scripts, pictures and fonts, up to 900 KB), and the activity's page shows it in a frame with an "Open full screen" link. A request from a member shows the reviewer a Preview link to try it first. The file runs in a sandbox with an empty origin of its own, so its scripts can't read the site's sign-ins, cookies or data or act as the visitor; it can still send its own forms and open links. Files are stored one per document (`embeds`), uploaded and read through the server with a daily limit per member, and never written by browsers directly. The page shows a loading placeholder until the file is ready (it can no longer get stuck on it) and a short notice instead of a blank frame if it can't load. Full screen enlarges the same frame over the page (the browser's own full screen where available), so it opens and closes any number of times on phones and computers without restarting the page; Reload starts it over and a link opens it in a new tab. Large files (a few hundred KB) are read reliably. The editor shows a live preview after uploading. Browser tests cover six screen sizes, from phones to wide desktops.

### 2 December (later)
- Patched dependencies: minimatch 11.0.10 (two denial-of-service advisories: slow compiling of long wildcard patterns, and a pattern cache that could fill memory), cross-spawn 7.1.2, fast-xml-parser 5.12.1 and websocket-driver 0.8.3. 0 known vulnerabilities. These are used by the tooling and the Firebase libraries; the site never passes visitors' text to them.

### 2 December
- The security rules from 14 November are live on the database. They had never been deployed, so curators' newer dashboard actions (giving a pending assignment its login, changing a member's status) were refused.
- Curators' Initiatives page, Role Assignments and post lists show every item, including ones saved without a date: sorting in the database query used to leave those out, so the Initiatives page could say "No initiatives found" and offer to load the defaults.
- Phones, Arabic: the "Become a Shaper" and "Partner With Us" buttons at the foot of every page were tall ovals; they're normal buttons again. The Overview's greeting keeps the "!" after the member's name in Arabic.
- Theme: a first visit follows the device's light or dark setting and keeps following it (it used to be saved as if chosen); only the theme button saves a choice.
- Security: an account's sign-in limit counts per network, so nobody can hold a member at "too many attempts" from elsewhere. Initiative leads' team changes must be exactly one ordinary entry (no hidden removals, no oversized entries). The photo routes refuse made-up parameters, won't decode oversized images, and don't keep a failed resize for a year. Asking for the newsletter again resends the same valid link instead of replacing it.
- Impact officers' "Waiting for you" counts only the activity requests they can decide. Saving, archiving or featuring an initiative shows on the public site straight away.

## November 2026

### 29 November
- Fixed: inviting a member, creating their login, resetting a one-time password and removing a member all failed on the live site ("Failed to Send"). Firebase's server library couldn't load there: one of its parts (jwks-rsa 4) loads another (jose 6) in a way Vercel's servers refuse, though it worked on a computer. It now uses jwks-rsa 3, and a test loads the library the way the live site does.

### 26 November
- Calendar invites through the hub's Google account: a curator links jeddahglobalshapers@gmail.com once (Dashboard > Calendar > Link Google Calendar; setup in docs/GOOGLE_CALENDAR.md), allowing calendar events only. From then on, every event is copied into the hub's Google Calendar with the invited members as guests, so Google emails the invites and its updates and cancellations, and members reply from their own calendar app. Replies show on each event within about 10 minutes. Deleting an event cancels its invites first. Events saved before linking, or while Google was unreachable, catch up on the next check. Only the hub's account can be linked; its key is kept where no browser can read it. Needs GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET in Vercel.

### 25 November
- Calendar saves for real: events are stored in the database (calendar_events) and show up for everyone straight away, without reloading. It uses the real members, initiatives and roles; the example events and "Preview as" are gone. The database rules enforce who may add, edit and delete what (the same limits as the screens), and only the server will be able to record invite replies. Leads choose which of their initiatives a deadline is for. Until the hub's Google Calendar is linked, no invites are sent: people are listed on the event, and the form and event say so. After merging, publish the rules with `npm run deploy:rules`.

### 22 November
- Calendar, first look (example events only: nothing is saved and no emails are sent): a Calendar page in the dashboard for every member, with a week view on phones and a large month view and a seven-column week on laptops, and a calendar icon in the navbar on every page for signed-in members, showing this week's events. Four kinds of event: Initiative, Hub (organised by the hub, including public Hub Activities, which carry a Public tag), External (organised by others) and Deadline. Every member can add events for initiatives they're on, hub events and external events, and edit their own; initiative leads also edit their initiatives' events and add deadlines; curators, vice curators and impact officers manage everything. Members can invite up to 15 people per event, and the form says how many invites saving will send. Event details show who is organising and attending with their replies, and who is double-booked. On phones the type filters sit behind one Types button. "Preview as" switches between the curator, initiative lead and member views without changing anyone's real role.

### 17 November
- Phones: the dashboard's post list (Blog Posts) no longer makes the page wider than the screen when a post has a long title, which made the browser zoom the whole dashboard out. Long titles now wrap.

### 14 November
- Faster everywhere: public pages are built ahead and served from Vercel's CDN instead of being rendered on every visit (a cookie read in the page frame made every page render per request), and refresh within a minute of a dashboard edit as before. About half of the site's text (the dashboard's and the legal pages') no longer travels with every public page. Avatars, gallery thumbnails and cards load photo copies sized for them instead of the full photo. The site icon is 16 KB instead of 295 KB. The loading screen shows only on the first page of a visit, and briefly.
- Newsletter: signing up now sends a link to confirm the address, and only then is it on the list (double opt-in), so nobody can sign up someone else. Every signup gets the same "check your inbox" answer, so the form can't reveal who is subscribed.
- Contact form: the visitor's receipt confirms the message arrived but no longer repeats it, so the form can't be used to send someone else's words from the hub's address.
- Sign-in: attempts count against an account only once reCAPTCHA has passed, so nobody can lock a member out just by sending their address. A blocked reCAPTCHA (an ad blocker) is named as the problem. A confirmation link opened without a connection says so, instead of "expired".
- Security: email addresses can't carry extra fields into reply links; only the Curator can set a curator's password or remove their account, however the role is written; limits count an IPv6 connection as one network; a site-wide daily ceiling on contact messages and form answers; the email budget stops sending if it can't be checked; emails link only to jeddahhub.org in production; a narrower content security policy. The database rules now check sizes and types on initiatives, proposals, activity requests and post tags, compare roles however they are capitalised, and let reviewers change only a request's outcome.
- Dashboards: impact officers can review and publish everyone's posts (they could only see their own), and use the curators' Initiatives page with its proposal and team-change queues (their separate Projects page left a removed lead able to edit). A failed load now says so with a Try Again button everywhere, instead of showing "No messages yet" or an empty list, and a dropped connection at sign-in no longer shows "pending role assignment". Buttons can't save twice (one click, one initiative); team changes read the team fresh and save the request's outcome in the same step. Windows close with Escape and keep keyboard focus inside. Profile changes show in the sidebar straight away. Messages are marked replied only once you say you sent the reply. Notifications show in the reader's language. Plain explanations replace raw error codes.
- Phones and tablets: form fields no longer zoom the page on iPhone, long links and addresses wrap instead of being cut off, arrows point the right way in Arabic, Arabic text keeps its letter joins, buttons are at least 40 px to tap, dashboard windows fit the screen with the browser's toolbars, the navbar switches to the menu below 900 px instead of wrapping its links, and very wide screens keep a readable width.
- Language: 176 English and 141 Arabic strings edited for grammar, consistency and flow (for example "Initiatives" throughout the dashboard instead of "Projects", and one Arabic term for each idea).
- Up to date: Firebase 13.3, Firebase Admin 14.5.1, next-intl 4.15, jose 6.2.17, BotID 1.5.13, Playwright 1.65.1. 0 known vulnerabilities.

### 12 November (later)
- The email that confirms a member's address now comes from members@jeddahhub.org, branded and in the language of the sign-in page, and its link opens jeddahhub.org. It replaced Firebase's plain English email ("Verify your email for project-460222031412", from a firebaseapp.com address). Opened on the same browser, the link goes straight on to the dashboard; on another device it confirms and asks the member to sign in; a used or expired link says so.
- Newsletter: the welcome email has a working unsubscribe link (a page that asks first) and mail apps' one-click Unsubscribe button, instead of "reply with unsubscribe".
- Dashboards: everyone starts on the Overview, now first in every sidebar. Its new "Waiting for you" list counts every queue the member's role decides on (messages, posts to review, initiative proposals, join, leave, add and removal requests, role changes, activity proposals and form answers; for leads, their teams' requests), each linking to where it's handled. Curators and impact officers see the member count. The Overview's cards and the sidebar share one set of icons, and "Mark as read" is easier to tap.
- Cleanup: the Overview is shorter despite doing more; strings no longer used are removed.

### 12 November
- Up to date and patched: Next.js 16.4.6, which fixes seven security problems in Next.js (among them a way past the image service's refusal of SVG files); Firebase 13.2, which fixes errors when a sign-in is restored from the browser's storage; the Firebase Admin SDK 14 on the server, with its newer database client; Speed Insights 2.1 and Playwright 1.65. The security audit is at 0 known vulnerabilities. The site is built and developed on Node.js 24, the same version as production.
- Emails escape the names they carry everywhere, including the hidden preview line and the title, so a name can never add markup to an email. The plain-text version of an invite shows names as typed (an apostrophe used to show as "&#39;").
- Photo previews in the dashboard only load addresses a photo can come from: an uploaded photo, an inline one, or an http(s) link.
- Profile photos are saved as their own photo, like initiative photos, instead of inside the profile, so the profiles every public page reads get smaller as members update their photos.
- Public pages read the database with three tries of 10 seconds instead of two of 20, after the server logs showed occasional dropped connections to Firestore. Visitors keep seeing the last copy while a refresh fails.
- The sign-in page no longer reads "Keep me signed in" while the server builds the page, which logged a warning on every visit.
- GitHub: CodeQL now checks every change for security problems, and the empty wiki tab is gone. The README, developer guide and How it works now describe the sign-in and session rules from 10 November.
- Cleanup: an unused style, an unused function in the security rules, the Realtime Database addresses in the content security policy (the site doesn't use one) and out-of-date comments.
- The security rules from 10 November are live on the database: only a confirmed email address, a sign-in from the last 14 days, and one not signed out everywhere since can read or change anything a member can.

### 11 November
- Phones: with the menu open, the page underneath no longer scrolls and the top bar no longer slides away, which left the menu hanging below a gap. Closing the menu returns to the same place on the page.
- Phones and tablets: Member Login now sits only in the menu, like the Dashboard and Sign out buttons, so the top bar shows just the logo, theme, language and menu.

### 10 November
- Only confirmed email addresses get in: a member whose address isn't confirmed is sent a link when they sign in and sees nothing else until they open it. The database and the server refuse an unconfirmed account too, so this can't be skipped.
- Sessions have limits: every sign-in ends after 14 days, and on a shared computer ("Keep me signed in" unticked) after 30 minutes without activity. The sign-in page says why a session ended.
- Signing out everywhere takes effect at once: when a curator sends a member a new password or removes them, every session that member had stops working straight away, not up to an hour later. Open pages notice within minutes, or as soon as the tab is used again.
- Sign-in is slower to attack: each wrong password makes the next try wait (1, 2, 4, then 8 seconds) before the lockout, and the server answers repeated attempts on one account more slowly. The server now checks the sign-in form's hidden bot field and fill time too.
- Forged requests are refused everywhere: any change sent from another website's page (a hidden form in a member's browser, for example) is turned away before it reaches any route or page, not only the forms.
- Admin changes have daily limits that hold across every server: account changes (create, reset, remove) and refreshing the public pages, alongside the existing limits on invites and photo uploads.

### 8 November
- Previews stay private: the code no longer names the preview address or the Vercel account. The bot check recognises a preview by the address it is reached at.

### 3 November
- Sign-in is stronger: the server now limits attempts (10 per account every 15 minutes, 60 per network an hour), and clearing the browser can't reset that. A disabled account answers like a wrong password. A failed password is cleared from the field. "Keep me signed in on this device" can be unticked on a shared computer, which ends the session when the browser closes. The page warns when Caps Lock is on, and a member who is already signed in goes straight to the dashboard.

### 2 November
- Active Projects: opening a team no longer stretches the project's photo, and the whole photo now shows instead of being cropped; the team opens below with room for two columns of members. Adding a member is a search by name (English or Arabic), alphabetical, and no longer offers someone already asked for. Larger buttons on phones, and the search no longer makes phones zoom in. In dark mode, page content no longer shows through the navbar.
- Community Charter: Read & sign now opens the Charter at the top, so members read down to the sign-off, and the Curator and Vice Curator can download who has signed as Excel or CSV.
- Active Projects: projects now use the page's full width, one per row with the photo beside the text and more space, and stack neatly on tablets and phones.
- My Profile: removed the extra Change password button; the form and the one-time password reminder stay.
- Hub Activities: every member can propose an activity or workshop from My Hub Activities with the same full form leads have (photos, dates, highlights, registration and feedback forms). A Curator or Vice Curator approves it before it goes live. Members follow what happened to each request, can correct one while it waits, see the reviewer's note if it is declined and send it again, and can ask for changes to activities they proposed. Curators get one review queue with search and counts, see only what would change on a live activity, and approving saves everything at once.
- News: posts can have a cover photo and up to 12 more photos, shown on the News page, at the top of the post and as a gallery. A shared post now shows its own title, summary and picture.
- Community Charter: members type the name on their account (a different name has to be typed again) and tick one box saying they have read the Charter and will adhere to it. The record holds the account name and the server's time, and can't be edited afterwards.
- Change password: the button now goes down to the form, from My Profile and from the reminder, including right after signing in with a one-time password. 
- Initiatives page: removed the summary strip (active initiatives, Shapers involved, focus areas).
- Fixes found by the new browser tests: the X, LinkedIn and WhatsApp buttons on a news post shared an empty link; Arabic pages showed Hijri dates and different digits from the server, which made the browser rebuild the whole page (dates are now the same everywhere); on phones up to 400px wide the news header's wave covered its subtitle; signing in with a one-time password now opens the Change password form; the sign-in page no longer refuses someone on a slow phone as "too fast".
- Other fixes: a curator opening a post waiting for review sees its real status; the post editor's button says what it will do (save a draft, submit, publish); downloads work in Safari and Firefox; published and removed posts and activities show on the public site straight away; legacy-format team members count on the dashboard home; the activity editor closes with Esc, only asks before discarding real changes, fills a phone's screen, and catches a bad button link before saving.
- Faster: the dashboard home reads the initiatives once instead of up to five times, and news cards load a small version of each photo. Tidier: the dashboard sidebar fills its column and the role badge stays on one line.
- Up to date: Vercel Analytics and Speed Insights 2, BotID 1.5.12, jose 6.2.15, and a dependency fix that takes the security audit to 0 known vulnerabilities.
- New browser tests (`npm run test:e2e`) follow the main functions from start to finish, and open every page in both languages on phone and desktop sizes; more security-rules tests.

## October 2026

### 29 October
- The repository is marked all rights reserved (`LICENSE`): the code can be viewed on GitHub but not used, copied or shared without permission.
- Repository cleanup: a detailed README, a developer guide (docs/DEVELOPMENT.md), a security policy, security-rules tests (`npm run test:rules`) and one-command rules deploys (`npm run deploy:rules`); the unused rules-deploy workflow, dead translation strings and local AI-assistant files removed from the repository; the four request queues on the Initiatives dashboard share one component (approving a member addition now uses the green button).
- Phones and desktop: project pages no longer scroll sideways on phones (long names in the team grid end in "…"); no text renders smaller than 12px; footer links, "Back to top", share buttons, the Roster role picker and dashboard "Manage" links are finger-sized; dashboards no longer jump when the Community Charter reminder appears; form labels are linked to their fields (tapping a label focuses it; screen readers announce it); the newsletter box and photo-URL box have names; the spreadsheet code (about 900 KB) loads only when a report is downloaded, not with Active Projects and the initiative dashboards.
- Curators can email a member a new one-time password from Role Assignments → Members (it signs them out everywhere; the curator never sees it); the login page no longer has "Forgot password?".
- Penetration test fixes: accounts still on the old default password were reset or signed out; colours and photo addresses can no longer inject styles into public pages; photos upload through the server with a daily limit and can't be listed in bulk; leads can't change a project's web address; "Incoming" members have no public profile until they sign in; posts from other websites to the forms are refused; links in the visitor's copy of a contact message are no longer clickable; a crash in the image route is fixed; `security.txt` added.
- Security audit fixes: a lead can only add a plain Member (wherever it sits in the list) and can't remove another lead; members' own posts accept only the editor's fields, with size limits and no self-added likes; guest likes must be a real guest id (no oversized values); only the Curator can create, reset or remove an account a Curator role is waiting for.

### 28 October
- Roster: team roles are editable in place. Curators change them directly; initiative leads get the Roster for their own teams and their role changes wait for Curator or Vice Curator approval (count on the dashboard's Roster card).
- Vercel BotID: an invisible bot check on the contact, newsletter and activity forms and the login; automated requests are refused. (#191)
- Vercel Speed Insights: real visitors' page-load speed (Core Web Vitals), anonymous; Privacy Policy updated.
- Vercel Web Analytics: anonymous visit statistics (no cookies); Privacy Policy updated to say so.
- Members whose Role Assignments note says "Incoming" stay off Who We Are and the member counts until their first sign-in.
- Every invite is recorded: an email to the hub inbox (who, role, by whom, when; never the password) and an "Invited" note with a count in Role Assignments; the invite's role and name come from the saved assignment.
- Co-Lead team role with the same rights as a Lead; team roles are picked from a list; the Impact Officer team panel now grants lead rights; leads can change the team one plain member at a time.
- Activity registration and feedback forms now go through a protected server route (reCAPTCHA, limits, answers validated, one response per email); direct database writes are refused.
- Rate limits that hold across every server instance, a daily budget for visitor-triggered email, and stricter email address checks.
- Branded invite email with the sign-in address and one-time password, in the dashboard language; logins are created automatically before inviting.
- Alumni can be dismissed from Pending Assignments and reviewed later (invite, restore or remove).
- Loading screen stays one second and follows the light or dark theme; only that theme's small logo is downloaded.
- Server code moved to Vercel's Mumbai region, next to our visitors and the database (it ran in the US).
- Readable filled buttons in dark mode and an accessible language switch (accessibility score 100).
- Cleanup: one shared activity editor and initiative form (Impact Officers now get the full form, and their new initiatives get readable addresses), a data-driven dashboard menu, one legal-page template, a shared bot-trap field, and unused styles and strings removed.

- Premium loading screen on reload: frosted logo, ring of light, live progress, smoother exit. (#183)
- Jeddah Hub and World Economic Forum logos in every email. (#182)
- Contact form checked for bots and spam on the server; browsers can no longer write messages directly. (#181)
- Newsletter keeps each address once, with server-side bot checks. (#180)

### 27 October
- Contact form emails: a copy to the hub and a receipt to the visitor, in their language; separate senders per email type; richer bilingual templates. (#176, #177)
- Newsletter welcome no longer lists "Global updates"; reply forwarding tried and removed. (#178, #179)
- Sending domain jeddahhub.org verified with Resend.

### 26 October
- One shared role-coloured banner for the dashboard home and My Profile; blog drafts kept on the device until saved. (#175)
- Each role has its own colour on Who We Are and the dashboards. (#174)
- Faster for visitors: Firebase only loads when needed; initiative photos moved out of the records. (#173)
- Error screens instead of crashes; dashboards checked on every device. (#172)

### 25 October (later)
- Privacy Policy and Terms of Use rewritten for visitors. (#169 to #171)
- Mobile menu tidied. (#168)

### 25 October
- Code cleanup: typed Firestore records, zero lint warnings, header comments on every file, unused code removed, dependencies updated (Next.js 16.4.3, Firebase 13). (#167)
- Removed em dashes and machine-sounding wording; one Arabic spelling throughout. (#166)
- Initiatives page: summary strip, swipeable filters on phones, designed covers; tidier initiative dashboards with search. (#165)
- Mobile navigation drawer redesigned, with labelled theme and language switches. (#164)
- After-event feedback form for activities, with star ratings and separate exports. (#163)
- Members panel: remove any member from the Hub with a confirmed click. (#162)
- One-time passwords for new members instead of a shared password. (#161)

### 20 October
- Show-password eye on every password field; fixed a blank Arabic login page. (#160)
- Blocked spoofed names and emails, refused scanner probes, enabled bot protection. (#159)
- Sanitised links and spreadsheet exports; login protected against bots. (#158)

### 19 October
- Members who have signed in leave Pending Assignments automatically. (#157)
- Lighter theme reveal animation on phones. (#156)
- Hardened role management; phone fixes for switches, colour swatches and the roster. (#155)
- "View more" for long assignment and status lists. (#154)
- Spotlight clears when removed; 600-character bios; phone fixes. (#153)
- Shaper/Alumni status for curators; dashboards fit on phones. (#152)
- Flowchart docs, refreshed README, dead code removed. (#151)
- Searchable member and initiative pickers. (#150)
- Selectable spotlight, Community Charter sign-off, live member counts, clean news URLs. (#148, #149)
- Public pages load their content on the server, so they show instantly on any device. (#147)
- New members appear on Who We Are automatically; accounts created on the server. (#143 to #146)

### 15 October
- Simpler registration forms, curator-picked featured initiatives, larger photos. (#136 to #142)
- 404 page, richer articles, contact and legal pages, scroll reveal, dashboard search. (#135)

### 11 to 14 October
- World Economic Forum design, activity pictures and colours, richer dashboard, splash screen. (#132 to #134)
- Security, performance and UX overhaul: dependencies, API hardening, transitions, theme, navigation. (#130, #131)

## Earlier

For everything before October 2026, see the
[commit history](https://github.com/The-Dark-Ranger/Jeddah-Hub/commits/main).
