'use client';

import { useEffect, useState } from 'react';
import { AuthScreen } from '@/components/auth-screen';
import { Dashboard } from '@/components/dashboard';
import { sessionSchema, type Session } from '@/lib/api';

const sessionStorageKey = 'gps-tracking-session';

export default function HomePage() {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const stored = window.sessionStorage.getItem(sessionStorageKey);
    if (stored) {
      try {
        const parsed = sessionSchema.safeParse(JSON.parse(stored));
        if (parsed.success) {
          setSession(parsed.data);
        } else {
          window.sessionStorage.removeItem(sessionStorageKey);
        }
      } catch {
        window.sessionStorage.removeItem(sessionStorageKey);
      }
    }
    setReady(true);
  }, []);

  function signIn(nextSession: Session) {
    window.sessionStorage.setItem(sessionStorageKey, JSON.stringify(nextSession));
    setSession(nextSession);
  }

  function signOut() {
    window.sessionStorage.removeItem(sessionStorageKey);
    setSession(null);
  }

  if (!ready) {
    return (
      <main className="grid min-h-screen place-items-center text-sm text-slate-500">
        Chargement de votre espace…
      </main>
    );
  }
  return session ? (
    <Dashboard session={session} onSignOut={signOut} />
  ) : (
    <AuthScreen onAuthenticated={signIn} />
  );
}
