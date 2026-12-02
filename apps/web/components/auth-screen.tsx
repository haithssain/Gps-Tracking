'use client';

import { useState, type FormEvent } from 'react';
import { ArrowRight, LockKeyhole, RadioTower } from 'lucide-react';
import { useTenantBrand } from './brand-provider';
import { Button } from './ui/button';
import { login, register, type Session } from '@/lib/api';

export function AuthScreen({
  onAuthenticated,
}: {
  onAuthenticated: (session: Session) => void;
}) {
  const brand = useTenantBrand();
  const [registering, setRegistering] = useState(false);
  const [resellerId, setResellerId] = useState(brand.id);
  const [companyName, setCompanyName] = useState(brand.companyName);
  const [organizationName, setOrganizationName] = useState('');
  const [billingEmail, setBillingEmail] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const session = registering
        ? await register({
            companyName,
            organizationName,
            billingEmail,
            email,
            password,
          })
        : await login(resellerId, email, password);
      onAuthenticated(session);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Une erreur est survenue.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="relative grid min-h-screen place-items-center overflow-hidden bg-[#101a2d] px-5 py-12 text-white">
      <div className="pointer-events-none absolute -left-32 top-12 h-96 w-96 rounded-full bg-brand/10 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-48 right-0 h-[34rem] w-[34rem] rounded-full bg-cyan-400/10 blur-3xl" />
      <section className="relative grid w-full max-w-5xl overflow-hidden rounded-[2rem] border border-white/10 bg-[#152238]/90 shadow-2xl lg:grid-cols-[1.05fr_.95fr]">
        <div className="hidden flex-col justify-between border-r border-white/10 p-12 lg:flex">
          <div>
            <div className="flex items-center gap-3">
              {brand.logoUrl ? (
                <img
                  src={brand.logoUrl}
                  alt=""
                  className="h-10 w-10 rounded-xl object-contain"
                />
              ) : (
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-brand text-ink">
                  <RadioTower size={20} />
                </span>
              )}
              <span className="font-semibold tracking-tight">{brand.companyName}</span>
            </div>
            <p className="mt-20 text-xs font-bold uppercase tracking-[.25em] text-brand">
              GPS fleet intelligence
            </p>
            <h1 className="mt-5 max-w-md text-5xl font-semibold leading-[1.08] tracking-[-.05em]">
              Votre flotte, <span className="text-brand">en mouvement.</span>
            </h1>
            <p className="mt-6 max-w-sm text-sm leading-6 text-slate-400">
              Une vue claire et sécurisée de vos véhicules, équipements et actifs,
              partout où ils se trouvent.
            </p>
          </div>
          <div className="flex items-center gap-3 text-xs text-slate-400">
            <span className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_12px_#34d399]" />
            Connexion chiffrée · données isolées par organisation
          </div>
        </div>

        <div className="px-7 py-9 sm:px-12 sm:py-12">
          <div className="mb-9 lg:hidden">
            <div className="flex items-center gap-3">
              {brand.logoUrl ? (
                <img src={brand.logoUrl} alt="" className="h-9 w-9 rounded-lg object-contain" />
              ) : (
                <span className="grid h-9 w-9 place-items-center rounded-lg bg-brand text-ink">
                  <RadioTower size={18} />
                </span>
              )}
              <span className="font-semibold">{brand.companyName}</span>
            </div>
          </div>
          <div className="mb-8">
            <span className="grid h-11 w-11 place-items-center rounded-2xl bg-white/5 text-brand ring-1 ring-white/10">
              <LockKeyhole size={19} />
            </span>
            <p className="mt-6 text-xs font-bold uppercase tracking-[.2em] text-brand">
              Espace sécurisé
            </p>
            <h2 className="mt-2 text-3xl font-semibold tracking-tight">
              {registering ? 'Créer votre espace' : 'Bon retour'}
            </h2>
            <p className="mt-2 text-sm text-slate-400">
              {registering
                ? 'Configurez votre compte flotte pour commencer.'
                : 'Connectez-vous pour suivre vos actifs en direct.'}
            </p>
          </div>

          <form className="grid gap-4" onSubmit={submit}>
            {registering ? (
              <>
                <Field label="Entreprise revendeur">
                  <input
                    autoComplete="organization"
                    maxLength={150}
                    onChange={(event) => setCompanyName(event.target.value)}
                    required
                    value={companyName}
                  />
                </Field>
                <Field label="Organisation / flotte">
                  <input
                    autoComplete="organization"
                    maxLength={150}
                    onChange={(event) => setOrganizationName(event.target.value)}
                    required
                    value={organizationName}
                  />
                </Field>
                <Field label="Courriel de facturation">
                  <input
                    autoComplete="email"
                    onChange={(event) => setBillingEmail(event.target.value)}
                    required
                    type="email"
                    value={billingEmail}
                  />
                </Field>
              </>
            ) : !brand.id ? (
              <Field label="Identifiant revendeur">
                <input
                  autoComplete="off"
                  onChange={(event) => setResellerId(event.target.value)}
                  required
                  value={resellerId}
                />
              </Field>
            ) : (
              <div className="rounded-xl border border-white/10 bg-white/[.03] px-4 py-3 text-xs text-slate-400">
                Espace : <strong className="text-slate-200">{brand.companyName}</strong>
              </div>
            )}
            <Field label="Adresse courriel">
              <input
                autoComplete="email"
                onChange={(event) => setEmail(event.target.value)}
                required
                type="email"
                value={email}
              />
            </Field>
            <Field label="Mot de passe">
              <input
                autoComplete={registering ? 'new-password' : 'current-password'}
                minLength={12}
                onChange={(event) => setPassword(event.target.value)}
                required
                type="password"
                value={password}
              />
              <small className="text-[11px] text-slate-500">12 caractères minimum</small>
            </Field>
            {brand.brandingError && (
              <p className="rounded-xl border border-amber-400/20 bg-amber-400/10 px-4 py-3 text-xs text-amber-200">
                La personnalisation du domaine est temporairement indisponible.
              </p>
            )}
            {error && (
              <p role="alert" className="rounded-xl border border-rose-400/20 bg-rose-400/10 px-4 py-3 text-sm text-rose-200">
                {error}
              </p>
            )}
            <Button className="mt-2 w-full" disabled={busy} size="lg" type="submit">
              {busy ? 'Veuillez patienter…' : registering ? 'Créer mon espace' : 'Se connecter'}
              {!busy && <ArrowRight size={16} />}
            </Button>
          </form>

          <button
            className="mt-6 w-full py-2 text-sm text-slate-400 transition hover:text-white"
            onClick={() => {
              setRegistering((value) => !value);
              setError('');
            }}
            type="button"
          >
            {registering ? 'J’ai déjà un compte' : 'Créer un nouvel espace'}
          </button>
        </div>
      </section>
    </main>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="grid gap-2 text-xs font-medium text-slate-300">
      {label}
      {children}
    </label>
  );
}
