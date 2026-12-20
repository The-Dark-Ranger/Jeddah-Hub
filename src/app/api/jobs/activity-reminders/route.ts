/* The daily job that reminds people of tomorrow's activities
 * (src/lib/activityReminders.ts). Vercel runs it from vercel.json's
 * `schedules` at about 10:00, 13:00 and 16:00 in Jeddah; the later runs pick
 * up whatever the first couldn't send. Its schedule trigger makes it private:
 * it has no address on the deployed site. Running it again is harmless. */
import { NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebaseAdmin';
import { emailConfigured } from '@/lib/email';
import { sendActivityReminders } from '@/lib/activityReminders';

export const maxDuration = 300;

export async function POST() {
  const app = adminApp();
  if (!app || !emailConfigured()) return NextResponse.json({ error: 'not_configured' }, { status: 503 });
  try {
    const result = await sendActivityReminders(app);
    console.info('[reminders]', JSON.stringify(result));
    return NextResponse.json(result, { status: result.failed > 0 ? 500 : 200 });
  } catch (err) {
    console.error('[reminders] failed:', err);
    return NextResponse.json({ error: 'failed' }, { status: 500 });
  }
}
