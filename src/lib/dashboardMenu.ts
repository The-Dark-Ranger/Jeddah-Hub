'use client';

/* The dashboard's menu, shared with the site's navbar. The dashboard shell
 * publishes its member's pages (already translated, since the navbar sits
 * outside the dashboard's messages) while it is mounted; on phones and
 * tablets the navbar's menu drawer shows them in place of the public
 * site's sections. */
import { useSyncExternalStore } from 'react';
import type { DashIconName } from '@/components/dashboard/DashIcon';

export interface DashboardMenuItem { href: string; label: string; icon: DashIconName }
/** Pages that belong together, e.g. the member's own and their role's work. */
export interface DashboardMenuGroup { title: string; items: DashboardMenuItem[] }
export interface DashboardMenu {
  groups: DashboardMenuGroup[];
  signOut: () => void;
}

let current: DashboardMenu | null = null;
const listeners = new Set<() => void>();

export function publishDashboardMenu(menu: DashboardMenu | null) {
  current = menu;
  listeners.forEach(l => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useDashboardMenu(): DashboardMenu | null {
  return useSyncExternalStore(subscribe, () => current, () => null);
}

/** Whether a dashboard page is the one being shown. */
export function isDashboardPage(href: string, pathname: string) {
  return href === '/dashboard' ? pathname === '/dashboard' : pathname.startsWith(href);
}
