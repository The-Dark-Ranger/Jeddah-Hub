/* Made-up members and content for the browser tests, written to the emulators
 * before the tests start (Playwright's globalSetup). */
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { readFileSync, readdirSync } from 'node:fs';
import { embedTypeOf } from '../../src/lib/embedPolicy';
import { startFakeGoogle } from './fakeGoogle';
import { ACTIVE_ACTIVITIES, EMBED_ACTIVITY_SLUG, EMBED_ID, EMBED_SITE_ID, EMBED_SITE_SLUG, PEOPLE, PHOTO_ID, PHOTO_PATH, PHOTO_URI, PUBLISHED_POST, SITE_FIXTURE } from './helpers';

export default async function seed() {
  // Google, for the calendar tests (tests/e2e/fakeGoogle.ts); stopped after the run.
  const google = await startFakeGoogle();

  // A safety catch: the Admin SDK would otherwise reach for a real project.
  process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8085';
  process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:9099';
  const app = getApps()[0] ?? initializeApp({ projectId: 'demo-jeddah-hub' });
  const auth = getAuth(app);
  const db = getFirestore(app);

  for (const p of Object.values(PEOPLE)) {
    // Every test member has confirmed their email, except the one who hasn't.
    await auth.createUser({ uid: p.uid, email: p.email, password: p.password, displayName: p.name, emailVerified: p !== PEOPLE.unconfirmed });
    await db.doc(`users/${p.uid}`).set({
      uid: p.uid, email: p.email, role: p.role, displayName: p.name,
      ...(p.nameAr ? { displayNameAr: p.nameAr } : {}), createdAt: '2026-01-01T00:00:00.000Z',
    });
    await db.doc(`public_profiles/${p.uid}`).set({ displayName: p.name, role: p.role, ...(p.nameAr ? { displayNameAr: p.nameAr } : {}) });
  }

  await db.doc(`media/${PHOTO_ID}`).set({
    data: PHOTO_URI, contentType: 'image/jpeg', uploadedBy: PEOPLE.curator.uid, createdAt: '2026-01-01T00:00:00.000Z',
  });

  await db.doc('initiatives/green-jeddah').set({
    title: 'Green Jeddah', description: 'Planting trees along the corniche.', category: 'Environment',
    status: 'active', slug: 'green-jeddah', imageUrl: PHOTO_PATH, members: [{ userId: PEOPLE.lead.uid, role: 'Lead' }], leads: [PEOPLE.lead.uid],
  });

  await db.doc('initiatives/clean-shores').set({
    title: 'Clean Shores',
    description: 'Monthly beach clean-ups along the Red Sea coast, run with local schools and volunteers, with every kilo of waste recorded and shared with the city so the next clean-up goes where it is needed most.',
    category: 'Environment', status: 'active', slug: 'clean-shores', stat: '2 tonnes of waste collected',
    members: [{ userId: PEOPLE.lead.uid, role: 'Member' }, { userId: PEOPLE.shaper.uid, role: 'Member' }],
  });

  await db.doc('blogs/seeded-post').set({
    ...PUBLISHED_POST, status: 'published', authorId: PEOPLE.curator.uid, authorName: PEOPLE.curator.name,
    authorRole: 'curator', createdAt: '2026-02-01T00:00:00.000Z', likedBy: [],
  });

  // A draft with a long title: on a phone it must wrap, not widen the page.
  await db.doc('blogs/long-title-draft').set({
    title: 'A Full Circle Moment: How One Book Travelled from Lisbon to Jeddah and Back Again',
    content: 'A draft kept for the phone layout test.', excerpt: 'A draft kept for the phone layout test.',
    status: 'draft', authorId: PEOPLE.curator.uid, authorName: PEOPLE.curator.name,
    authorRole: 'curator', createdAt: '2026-01-15T00:00:00.000Z', likedBy: [], tags: [],
  });

  await db.doc('settings/charter').set({ requireSignature: true });

  // A Hub Activity with an interactive page; hidden from the homepage so the
  // other tests' counts don't change.
  await db.doc(`embeds/${EMBED_ID}`).set({
    html: readFileSync(process.env.EMBED_FILE || 'tests/e2e/fixtures/embed.html', 'utf8'),
    uploadedBy: PEOPLE.curator.uid, createdAt: '2026-01-01T00:00:00.000Z',
  });
  // A whole site, as POST /api/embed/file and POST /api/embed store one.
  const files = [];
  for (const path of readdirSync(SITE_FIXTURE, { recursive: true, encoding: 'utf8' }).map(p => p.replace(/\\/g, '/')).sort()) {
    const type = embedTypeOf(path);
    if (!type) continue;
    const data = readFileSync(`${SITE_FIXTURE}/${path}`);
    const ref = await db.collection('embed_files').add({ data, type, size: data.length, uploadedBy: PEOPLE.curator.uid, createdAt: '2026-01-01T00:00:00.000Z' });
    files.push({ path, id: ref.id, type, size: data.length });
  }
  await db.doc(`embeds/${EMBED_SITE_ID}`).set({
    files, entry: 'index.html', size: files.reduce((n, f) => n + f.size, 0),
    uploadedBy: PEOPLE.curator.uid, createdAt: '2026-01-01T00:00:00.000Z',
  });
  await db.doc('initiatives/interactive-site').set({
    type: 'hub_activity', title: 'Interactive Site', slug: EMBED_SITE_SLUG, kind: 'workshop',
    description: 'An activity showing a whole uploaded site.', active: true, archived: true, embedUrl: `/api/embed/${EMBED_SITE_ID}`,
    createdAt: '2026-01-01T00:00:00.000Z',
  });
  await db.doc('initiatives/interactive-demo').set({
    type: 'hub_activity', title: 'Interactive Demo', slug: EMBED_ACTIVITY_SLUG, kind: 'workshop',
    description: 'An activity with its own interactive page.', active: true, archived: true, embedUrl: `/api/embed/${EMBED_ID}`,
    createdAt: '2026-01-01T00:00:00.000Z',
  });
  // Hidden by a curator: on no public page, not even its own.
  await db.doc('initiatives/secret-draft').set({
    type: 'hub_activity', title: 'Secret Draft', slug: 'secret-draft', kind: 'activity', active: false,
    description: 'Not ready yet.', startsAt: '2030-01-10T18:00', createdAt: '2026-01-01T00:00:00.000Z',
  });
  // Two live ones, so the homepage shows its activity carousel. The picture
  // is nearly square, so a frame that crops would cut its top and bottom.
  for (const [n, a] of ACTIVE_ACTIVITIES.entries()) {
    await db.doc(`initiatives/${a.slug}`).set({
      type: 'hub_activity', kind: 'workshop', active: true, ...a, imageUrl: '/logo.png',
      createdAt: `2026-02-0${2 - n}T00:00:00.000Z`,
    });
  }

  // Compile the most used pages up front: the dev server builds each page on
  // its first visit, which could otherwise run into a test's time limit.
  for (const path of ['/en', '/en/login', '/en/dashboard', '/en/dashboard/shaper/profile', '/en/dashboard/shaper/activities', '/en/dashboard/curator/activities', '/en/dashboard/shaper/calendar', '/en/news', '/en/news/trees-along-the-corniche', `/api/embed/${EMBED_ID}`, `/api/embed/${EMBED_SITE_ID}/index.html`]) {
    await fetch(`http://localhost:3100${path}`).catch(() => {});
  }

  return () => new Promise<void>(resolve => google.close(() => resolve()));
}
