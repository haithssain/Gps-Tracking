'use client';

import dynamic from 'next/dynamic';
import { io } from 'socket.io-client';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Bike,
  Building2,
  Check,
  CircleHelp,
  CreditCard,
  Fence,
  LoaderCircle,
  LogOut,
  MapPinned,
  Plus,
  Radio,
  Settings2,
  Truck,
  Wifi,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { z } from 'zod';
import { useTenantBrand } from './brand-provider';
import { Button } from './ui/button';
import {
  apiRequest,
  API_ORIGIN,
  createDevice,
  createGeofence,
  getAssets,
  getDevices,
  getGeofenceEvents,
  getGeofences,
  type Asset,
  type Device,
  type Geofence,
  type GeofenceEvent,
  type LiveGeofenceAlert,
  type Session,
} from '@/lib/api';
import { normalizedPositionSchema } from '@gps-tracking/shared-types';

const MapCanvas = dynamic(() => import('./map-canvas'), {
  ssr: false,
  loading: () => (
    <div className="grid h-full min-h-[440px] place-items-center bg-slate-100 text-sm text-slate-500">
      Chargement de la carte…
    </div>
  ),
});

const livePositionSchema = z.object({
  deviceId: z.string().uuid(),
  position: normalizedPositionSchema,
});
const liveAlertSchema = z.object({
  deviceId: z.string().uuid(),
  geofenceId: z.string().uuid(),
  eventType: z.enum(['ENTER', 'EXIT']),
  occurredAt: z.string().datetime({ offset: true }),
});

type DashboardView = 'overview' | 'geofences' | 'billing' | 'branding';

function isOnline(device: Device): boolean {
  return Boolean(
    device.lastSeenAt &&
      Date.now() - new Date(device.lastSeenAt).getTime() < 5 * 60_000,
  );
}

export function Dashboard({
  session,
  onSignOut,
}: {
  session: Session;
  onSignOut: () => void;
}) {
  const brand = useTenantBrand();
  const [view, setView] = useState<DashboardView>('overview');
  const [devices, setDevices] = useState<Device[]>([]);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [geofences, setGeofences] = useState<Geofence[]>([]);
  const [events, setEvents] = useState<GeofenceEvent[]>([]);
  const [alerts, setAlerts] = useState<LiveGeofenceAlert[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [imei, setImei] = useState('');
  const [protocol, setProtocol] = useState('teltonika');
  const [traccarDeviceId, setTraccarDeviceId] = useState('');
  const [iccid, setIccid] = useState('');
  const [geofenceName, setGeofenceName] = useState('');
  const [drawing, setDrawing] = useState(false);
  const [draftCoordinates, setDraftCoordinates] = useState<[number, number][]>([]);
  const [companyName, setCompanyName] = useState(brand.companyName);
  const [customDomain, setCustomDomain] = useState('');
  const [primaryColor, setPrimaryColor] = useState(brand.primaryColor);
  const [logoUrl, setLogoUrl] = useState(brand.logoUrl);
  const devicesRef = useRef(devices);
  const geofencesRef = useRef(geofences);

  useEffect(() => {
    devicesRef.current = devices;
  }, [devices]);

  useEffect(() => {
    geofencesRef.current = geofences;
  }, [geofences]);

  useEffect(() => {
    let active = true;
    const socket = io(`${API_ORIGIN}/tracking`, {
      auth: { token: session.accessToken },
      transports: ['websocket'],
    });

    async function loadWorkspace() {
      try {
        await apiRequest('/auth/me', session.accessToken);
        const [deviceRows, assetRows, fenceRows, eventRows] = await Promise.all([
          getDevices(session.accessToken),
          getAssets(session.accessToken),
          getGeofences(session.accessToken),
          getGeofenceEvents(session.accessToken),
        ]);
        if (active) {
          setDevices(deviceRows);
          setAssets(assetRows);
          setGeofences(fenceRows);
          setEvents(eventRows);
          setError('');
        }
      } catch (cause) {
        if (active) {
          setError(cause instanceof Error ? cause.message : 'Chargement impossible.');
        }
      }
    }

    socket.on('position.updated', (data: unknown) => {
      const parsed = livePositionSchema.safeParse(data);
      if (!parsed.success) {
        return;
      }
      setDevices((current) =>
        current.map((device) =>
          device.id === parsed.data.deviceId
            ? {
                ...device,
                lastSeenAt: parsed.data.position.time,
                latitude: parsed.data.position.latitude,
                longitude: parsed.data.position.longitude,
              }
            : device,
        ),
      );
    });
    socket.on('geofence.alert', (data: unknown) => {
      const parsed = liveAlertSchema.safeParse(data);
      if (!parsed.success) {
        return;
      }
      const alert = parsed.data;
      setAlerts((current) => [alert, ...current].slice(0, 5));
      setEvents((current) => [
        {
          id: `${alert.geofenceId}-${alert.occurredAt}`,
          eventType: alert.eventType,
          occurredAt: alert.occurredAt,
          geofenceName:
            geofencesRef.current.find((fence) => fence.id === alert.geofenceId)?.name ??
            'Zone',
          imei: devicesRef.current.find((device) => device.id === alert.deviceId)?.imei ?? '',
        },
        ...current,
      ]);
    });
    socket.on('connect_error', () => {
      if (active) {
        setNotice('Le flux en direct est indisponible. Les données seront actualisées via l’API.');
      }
    });

    void loadWorkspace();
    return () => {
      active = false;
      socket.disconnect();
    };
  }, [session.accessToken]);

  const onlineCount = useMemo(
    () => devices.filter(isOnline).length,
    [devices],
  );
  const canManage = session.user.role !== 'VIEWER';
  const isAdmin = session.user.role === 'ADMIN';

  async function submitDevice(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const device = await createDevice(session.accessToken, {
        imei,
        protocol,
        ...(traccarDeviceId ? { traccarDeviceId: Number(traccarDeviceId) } : {}),
        ...(iccid ? { iccid } : {}),
      });
      setDevices((current) => [device, ...current]);
      setImei('');
      setIccid('');
      setTraccarDeviceId('');
      setNotice('Appareil ajouté. Son statut passera actif après la provision de la SIM.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Création impossible.');
    } finally {
      setBusy(false);
    }
  }

  function addDraftPoint(point: [number, number]) {
    setDraftCoordinates((coordinates) => [...coordinates, point]);
  }

  async function saveGeofence(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (draftCoordinates.length < 3) {
      setError('Tracez au moins trois sommets sur la carte.');
      return;
    }
    const first = draftCoordinates[0];
    if (!first) {
      return;
    }
    setBusy(true);
    setError('');
    try {
      const fence = await createGeofence(session.accessToken, {
        name: geofenceName,
        area: {
          type: 'Polygon',
          coordinates: [[...draftCoordinates, first]],
        },
      });
      setGeofences((current) => [fence, ...current]);
      setGeofenceName('');
      setDraftCoordinates([]);
      setDrawing(false);
      setNotice('Géozone enregistrée.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Création de la géozone impossible.');
    } finally {
      setBusy(false);
    }
  }

  async function startBilling(path: '/billing/connect/onboarding' | '/billing/checkout') {
    setBusy(true);
    setError('');
    try {
      const result = await apiRequest<{ url: string }>(path, session.accessToken, {
        method: 'POST',
      });
      window.location.assign(result.url);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Ouverture de Stripe impossible.');
      setBusy(false);
    }
  }

  async function saveBranding(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await apiRequest('/settings/branding', session.accessToken, {
        method: 'PUT',
        body: JSON.stringify({
          companyName,
          customDomain,
          primaryColor,
          logoUrl,
        }),
      });
      setNotice('Identité de marque enregistrée. Elle sera visible après rechargement du domaine.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Enregistrement impossible.');
    } finally {
      setBusy(false);
    }
  }

  const allNavigation: {
    id: DashboardView;
    label: string;
    icon: typeof Activity;
  }[] = [
    { id: 'overview', label: 'Vue d’ensemble', icon: Activity },
    { id: 'geofences', label: 'Géozones', icon: Fence },
    { id: 'billing', label: 'Facturation', icon: CreditCard },
    { id: 'branding', label: 'Marque blanche', icon: Settings2 },
  ];
  const navigation = allNavigation.filter(
    ({ id }) => isAdmin || (id !== 'billing' && id !== 'branding'),
  );

  return (
    <main className="min-h-screen lg:pl-[250px]">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[250px] flex-col border-r border-slate-200 bg-[#101a2d] px-4 py-6 text-slate-300 lg:flex">
        <div className="flex items-center gap-3 px-3">
          {brand.logoUrl ? (
            <img src={brand.logoUrl} alt="" className="h-9 w-9 rounded-xl object-contain" />
          ) : (
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-brand text-ink">
              <Radio size={18} />
            </span>
          )}
          <strong className="max-w-[160px] truncate text-sm text-white">
            {brand.companyName}
          </strong>
        </div>

        <p className="mb-3 mt-12 px-3 text-[10px] font-bold uppercase tracking-[.2em] text-slate-500">
          Espace flotte
        </p>
        <nav className="grid gap-1">
          {navigation.map(({ id, label, icon: Icon }) => (
            <button
              aria-current={view === id ? 'page' : undefined}
              className={`flex items-center gap-3 rounded-xl px-3 py-3 text-left text-sm transition ${
                view === id
                  ? 'bg-white/10 font-semibold text-brand'
                  : 'text-slate-400 hover:bg-white/5 hover:text-white'
              }`}
              key={id}
              onClick={() => setView(id)}
              type="button"
            >
              <Icon size={17} />
              {label}
            </button>
          ))}
        </nav>

        <div className="mt-8 rounded-2xl border border-white/10 bg-white/[.04] p-4">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-400">Actifs en ligne</span>
            <span className="flex items-center gap-1.5 font-semibold text-emerald-300">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              {onlineCount}
            </span>
          </div>
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full bg-brand transition-all"
              style={{
                width: `${devices.length ? (onlineCount / devices.length) * 100 : 0}%`,
              }}
            />
          </div>
        </div>

        <div className="mt-auto border-t border-white/10 pt-5">
          <div className="flex items-center gap-3 px-2">
            <span className="grid h-9 w-9 place-items-center rounded-full bg-brand/15 text-xs font-bold text-brand">
              {session.user.role.slice(0, 1)}
            </span>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-white">{session.user.role}</p>
              <p className="truncate text-[10px] text-slate-500">
                {session.user.organizationId.slice(0, 8)}
              </p>
            </div>
            <button
              aria-label="Déconnexion"
              className="ml-auto rounded-lg p-2 text-slate-400 hover:bg-white/10 hover:text-white"
              onClick={onSignOut}
              type="button"
            >
              <LogOut size={16} />
            </button>
          </div>
        </div>
      </aside>

      <section className="mx-auto max-w-[1600px] px-4 py-5 sm:px-7 lg:px-9 lg:py-8">
        <header className="mb-7 flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="mb-1 text-[10px] font-bold uppercase tracking-[.2em] text-slate-400">
              {brand.companyName}
            </p>
            <h1 className="text-2xl font-semibold tracking-tight text-ink">
              {navigation.find((item) => item.id === view)?.label}
            </h1>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-700 sm:flex">
              <Wifi size={14} /> Flux sécurisé
            </span>
            <Button
              className="lg:hidden"
              onClick={onSignOut}
              size="sm"
              variant="outline"
            >
              <LogOut size={14} /> Quitter
            </Button>
          </div>
        </header>

        {brand.brandingError && (
          <Notice tone="warning">
            La personnalisation du domaine est temporairement indisponible.
          </Notice>
        )}
        {notice && (
          <Notice onClose={() => setNotice('')} tone="success">
            {notice}
          </Notice>
        )}
        {error && (
          <Notice onClose={() => setError('')} tone="error">
            {error}
          </Notice>
        )}
        {alerts.length > 0 && (
          <div className="fixed right-4 top-4 z-50 grid w-[min(360px,calc(100vw-2rem))] gap-2">
            {alerts.map((alert) => (
              <div
                className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-white p-4 shadow-xl"
                key={`${alert.geofenceId}-${alert.occurredAt}`}
              >
                <AlertTriangle className="mt-0.5 shrink-0 text-amber-500" size={17} />
                <div className="text-xs">
                  <strong className="block text-slate-800">
                    {alert.eventType === 'ENTER' ? 'Entrée en géozone' : 'Sortie de géozone'}
                  </strong>
                  <span className="mt-1 block text-slate-500">
                    {geofences.find((fence) => fence.id === alert.geofenceId)?.name ?? 'Zone'}
                  </span>
                </div>
                <button
                  aria-label="Fermer l’alerte"
                  className="ml-auto text-slate-400 hover:text-slate-700"
                  onClick={() =>
                    setAlerts((current) => current.filter((value) => value !== alert))
                  }
                  type="button"
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        )}
        {notice && (
          <p className="mb-4 flex items-center gap-2 text-xs text-slate-500">
            <CircleHelp size={13} /> Les données sont isolées par organisation.
          </p>
        )}

        {view === 'overview' && (
          <Overview
            assets={assets}
            devices={devices}
            drawing={drawing}
            draftCoordinates={draftCoordinates}
            geofences={geofences}
            canManage={canManage}
            onAddDraftPoint={addDraftPoint}
            onCreateDevice={submitDevice}
            onSetDrawing={setDrawing}
            onSetDraftCoordinates={setDraftCoordinates}
            onSetError={setError}
            onSetGeofenceName={setGeofenceName}
            onSubmitGeofence={saveGeofence}
            busy={busy}
            geofenceName={geofenceName}
            iccid={iccid}
            imei={imei}
            protocol={protocol}
            setIccid={setIccid}
            setImei={setImei}
            setProtocol={setProtocol}
            setTraccarDeviceId={setTraccarDeviceId}
            traccarDeviceId={traccarDeviceId}
          />
        )}
        {view === 'geofences' && (
          <GeofencePanel
            drawing={drawing}
            draftCoordinates={draftCoordinates}
            events={events}
            geofences={geofences}
            canManage={canManage}
            onAddDraftPoint={addDraftPoint}
            onSetDrawing={setDrawing}
            onSetDraftCoordinates={setDraftCoordinates}
            onSubmit={saveGeofence}
            busy={busy}
            devices={devices}
            geofenceName={geofenceName}
            setGeofenceName={setGeofenceName}
          />
        )}
        {view === 'billing' && (
          <BillingPanel
            busy={busy}
            onConnect={() => void startBilling('/billing/connect/onboarding')}
            onCheckout={() => void startBilling('/billing/checkout')}
          />
        )}
        {view === 'branding' && (
          <BrandingPanel
            busy={busy}
            companyName={companyName}
            customDomain={customDomain}
            logoUrl={logoUrl}
            primaryColor={primaryColor}
            onSubmit={saveBranding}
            setCompanyName={setCompanyName}
            setCustomDomain={setCustomDomain}
            setLogoUrl={setLogoUrl}
            setPrimaryColor={setPrimaryColor}
          />
        )}
        <footer className="mt-8 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-5 text-[11px] text-slate-400">
          <span>© {new Date().getFullYear()} {brand.companyName}</span>
          <span>Localisation chiffrée · accès réservé à votre organisation</span>
        </footer>
      </section>
    </main>
  );
}

function Overview({
  assets,
  devices,
  canManage,
  drawing,
  draftCoordinates,
  geofences,
  onAddDraftPoint,
  onCreateDevice,
  onSetDrawing,
  onSetDraftCoordinates,
  onSetError,
  onSetGeofenceName,
  onSubmitGeofence,
  busy,
  geofenceName,
  iccid,
  imei,
  protocol,
  setIccid,
  setImei,
  setProtocol,
  setTraccarDeviceId,
  traccarDeviceId,
}: {
  assets: Asset[];
  devices: Device[];
  canManage: boolean;
  drawing: boolean;
  draftCoordinates: [number, number][];
  geofences: Geofence[];
  onAddDraftPoint: (point: [number, number]) => void;
  onCreateDevice: (event: FormEvent<HTMLFormElement>) => void;
  onSetDrawing: (drawing: boolean) => void;
  onSetDraftCoordinates: (coordinates: [number, number][]) => void;
  onSetError: (message: string) => void;
  onSetGeofenceName: (name: string) => void;
  onSubmitGeofence: (event: FormEvent<HTMLFormElement>) => void;
  busy: boolean;
  geofenceName: string;
  iccid: string;
  imei: string;
  protocol: string;
  setIccid: (iccid: string) => void;
  setImei: (imei: string) => void;
  setProtocol: (protocol: string) => void;
  setTraccarDeviceId: (id: string) => void;
  traccarDeviceId: string;
}) {
  const online = devices.filter(isOnline).length;
  return (
    <div className="grid gap-5">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Appareils" value={devices.length} detail="Dans votre organisation" icon={Radio} />
        <StatCard label="En ligne" value={online} detail="Position récente" icon={Wifi} />
        <StatCard label="En attente" value={devices.length - online} detail="Aucune position récente" icon={CircleHelp} />
        <StatCard label="Actifs" value={assets.length} detail="Véhicules et équipements" icon={Truck} />
      </div>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-panel">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[.18em] text-slate-400">
              Suivi en direct
            </p>
            <h2 className="mt-1 text-base font-semibold">Carte de la flotte</h2>
          </div>
          <div className="flex flex-wrap gap-2">
            {canManage && (
              <>
                <Button
                  onClick={() => {
                    onSetDrawing(!drawing);
                    onSetDraftCoordinates([]);
                    onSetError('');
                  }}
                  size="sm"
                  variant={drawing ? 'secondary' : 'outline'}
                >
                  <Fence size={15} />
                  {drawing ? 'Annuler le tracé' : 'Dessiner une géozone'}
                </Button>
                {drawing && (
                  <form className="flex flex-wrap gap-2" onSubmit={onSubmitGeofence}>
                    <input
                      className="h-8 w-40"
                      maxLength={100}
                      onChange={(event) => onSetGeofenceName(event.target.value)}
                      placeholder="Nom de la zone"
                      required
                      value={geofenceName}
                    />
                    <Button disabled={busy || draftCoordinates.length < 3} size="sm">
                      <Check size={14} /> Enregistrer
                    </Button>
                  </form>
                )}
              </>
            )}
          </div>
        </div>
        <div className="h-[420px] sm:h-[500px]">
          <MapCanvas
            devices={devices}
            drawing={drawing}
            draftCoordinates={draftCoordinates}
            geofences={geofences}
            onAddDraftPoint={onAddDraftPoint}
          />
        </div>
        {drawing && (
          <div className="border-t border-slate-100 px-5 py-3 text-xs text-slate-500">
            Cliquez sur la carte pour ajouter des sommets. Au moins trois points sont nécessaires.
            <span className="ml-2 font-semibold text-brand">{draftCoordinates.length} points</span>
          </div>
        )}
      </section>

      <div className="grid gap-5 xl:grid-cols-[1.4fr_.8fr]">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-panel">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[.18em] text-slate-400">Inventaire</p>
              <h2 className="mt-1 text-base font-semibold">Appareils GPS</h2>
            </div>
            <span className="rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-500">
              {devices.length} total
            </span>
          </div>
          {canManage && (
            <form className="mb-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-[1fr_.8fr_.65fr_1fr_auto]" onSubmit={onCreateDevice}>
            <input
              className="h-10"
              inputMode="numeric"
              maxLength={20}
              minLength={14}
              onChange={(event) => setImei(event.target.value)}
              pattern="[0-9]{14,20}"
              placeholder="IMEI (14–20 chiffres)"
              required
              value={imei}
            />
            <input
              className="h-10"
              maxLength={50}
              onChange={(event) => setProtocol(event.target.value)}
              placeholder="Protocole"
              required
              value={protocol}
            />
            <input
              className="h-10"
              inputMode="numeric"
              min={1}
              onChange={(event) => setTraccarDeviceId(event.target.value)}
              placeholder="ID Traccar"
              type="number"
              value={traccarDeviceId}
            />
            <input
              className="h-10"
              inputMode="numeric"
              maxLength={25}
              minLength={10}
              onChange={(event) => setIccid(event.target.value)}
              placeholder="ICCID de la SIM"
              value={iccid}
            />
            <Button disabled={busy} type="submit">
              {busy ? <LoaderCircle className="animate-spin" size={15} /> : <Plus size={15} />}
              Ajouter
            </Button>
            </form>
          )}
          <DeviceTable devices={devices} />
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-panel">
          <div className="mb-4 flex items-center gap-2">
            <Building2 className="text-brand" size={18} />
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[.18em] text-slate-400">Actifs assignés</p>
              <h2 className="mt-1 text-base font-semibold">Véhicules & matériel</h2>
            </div>
          </div>
          <div className="grid gap-2">
            {assets.map((asset) => (
              <div className="flex items-center gap-3 rounded-xl bg-slate-50 p-3" key={asset.id}>
                <span className="grid h-9 w-9 place-items-center rounded-lg bg-white text-slate-500">
                  {asset.assetType === 'EBIKE' ? <Bike size={17} /> : <Truck size={17} />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{asset.name}</p>
                  <p className="text-[11px] text-slate-400">{asset.imei ?? asset.assetType}</p>
                </div>
                {asset.deviceId && (
                  <span className="h-2 w-2 rounded-full bg-emerald-400" title="Traceur assigné" />
                )}
              </div>
            ))}
            {!assets.length && (
              <EmptyState text="Les véhicules et équipements apparaîtront ici lorsqu’ils seront associés à un traceur." />
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

function GeofencePanel({
  drawing,
  draftCoordinates,
  events,
  geofences,
  canManage,
  onAddDraftPoint,
  onSetDrawing,
  onSetDraftCoordinates,
  onSubmit,
  busy,
  devices,
  geofenceName,
  setGeofenceName,
}: {
  drawing: boolean;
  draftCoordinates: [number, number][];
  events: GeofenceEvent[];
  geofences: Geofence[];
  canManage: boolean;
  onAddDraftPoint: (point: [number, number]) => void;
  onSetDrawing: (drawing: boolean) => void;
  onSetDraftCoordinates: (coordinates: [number, number][]) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  busy: boolean;
  devices: Device[];
  geofenceName: string;
  setGeofenceName: (name: string) => void;
}) {
  return (
    <div className="grid gap-5">
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-panel">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[.18em] text-slate-400">Géorepérage</p>
            <h2 className="mt-1 text-base font-semibold">Zones et alertes de passage</h2>
          </div>
          {canManage && (
            <form className="flex flex-wrap gap-2" onSubmit={onSubmit}>
              {drawing && (
              <input
                className="h-9 w-40"
                maxLength={100}
                onChange={(event) => setGeofenceName(event.target.value)}
                placeholder="Nom de la zone"
                required
                value={geofenceName}
              />
              )}
              <Button
                onClick={() => {
                  onSetDrawing(!drawing);
                  onSetDraftCoordinates([]);
                }}
                size="sm"
                type="button"
                variant={drawing ? 'secondary' : 'outline'}
              >
                <MapPinned size={15} /> {drawing ? 'Annuler' : 'Tracer une zone'}
              </Button>
              {drawing && (
                <Button disabled={busy || draftCoordinates.length < 3} size="sm">
                  <Check size={14} /> Enregistrer
                </Button>
              )}
            </form>
          )}
        </div>
        <div className="h-[440px]">
          <MapCanvas
            devices={devices}
            drawing={drawing}
            draftCoordinates={draftCoordinates}
            geofences={geofences}
            onAddDraftPoint={onAddDraftPoint}
          />
        </div>
        {drawing && (
          <p className="border-t border-slate-100 px-5 py-3 text-xs text-slate-500">
            Cliquez pour placer les sommets de la zone · {draftCoordinates.length} points
          </p>
        )}
      </section>
      <div className="grid gap-5 xl:grid-cols-2">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-panel">
          <h2 className="mb-4 text-base font-semibold">Zones configurées</h2>
          <div className="grid gap-2">
            {geofences.map((fence) => (
              <div className="flex items-center justify-between rounded-xl bg-slate-50 px-4 py-3" key={fence.id}>
                <div>
                  <p className="text-sm font-medium">{fence.name}</p>
                  <p className="mt-1 text-[11px] text-slate-400">
                    Entrée {fence.alertOnEnter ? 'active' : 'inactive'} · Sortie {fence.alertOnExit ? 'active' : 'inactive'}
                  </p>
                </div>
                <span className={`rounded-full px-2.5 py-1 text-[10px] ${fence.isActive ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
                  {fence.isActive ? 'Active' : 'Inactive'}
                </span>
              </div>
            ))}
            {!geofences.length && <EmptyState text="Aucune géozone configurée." />}
          </div>
        </section>
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-panel">
          <h2 className="mb-4 text-base font-semibold">Derniers événements</h2>
          <div className="grid gap-2">
            {events.slice(0, 8).map((event) => (
              <div className="flex items-center gap-3 rounded-xl bg-slate-50 px-4 py-3" key={event.id}>
                <span className={`grid h-8 w-8 place-items-center rounded-lg ${event.eventType === 'ENTER' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>
                  <ArrowUpRight size={15} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold">
                    {event.imei || 'Traceur'} · {event.eventType === 'ENTER' ? 'Entrée' : 'Sortie'} {event.geofenceName}
                  </p>
                  <p className="mt-1 text-[10px] text-slate-400">{new Date(event.occurredAt).toLocaleString('fr-CA')}</p>
                </div>
              </div>
            ))}
            {!events.length && <EmptyState text="Les entrées et sorties seront visibles après les premières positions." />}
          </div>
        </section>
      </div>
    </div>
  );
}

function BillingPanel({
  busy,
  onConnect,
  onCheckout,
}: {
  busy: boolean;
  onConnect: () => void;
  onCheckout: () => void;
}) {
  return (
    <section className="mx-auto grid max-w-3xl gap-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-panel sm:p-8">
      <div className="grid h-12 w-12 place-items-center rounded-2xl bg-brand/15 text-brand">
        <CreditCard size={22} />
      </div>
      <div>
        <p className="text-[10px] font-bold uppercase tracking-[.2em] text-slate-400">Stripe Connect</p>
        <h2 className="mt-2 text-xl font-semibold">Facturation et abonnement</h2>
        <p className="mt-2 max-w-xl text-sm leading-6 text-slate-500">
          Reliez votre compte Stripe pour recevoir directement les paiements de vos clients.
          La commission de plateforme est appliquée automatiquement aux abonnements.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Button disabled={busy} onClick={onConnect} size="lg" variant="outline">
          Connecter Stripe <ArrowUpRight size={16} />
        </Button>
        <Button disabled={busy} onClick={onCheckout} size="lg">
          {busy ? <LoaderCircle className="animate-spin" size={16} /> : <CreditCard size={16} />}
          Gérer l’abonnement
        </Button>
      </div>
      <p className="flex items-start gap-2 rounded-xl bg-slate-50 p-4 text-xs leading-5 text-slate-500">
        <CircleHelp className="mt-0.5 shrink-0" size={15} />
        L’activation ou la suspension des cartes SIM suit l’état confirmé par Stripe et le fournisseur SIM configuré.
      </p>
    </section>
  );
}

function BrandingPanel({
  busy,
  companyName,
  customDomain,
  logoUrl,
  primaryColor,
  onSubmit,
  setCompanyName,
  setCustomDomain,
  setLogoUrl,
  setPrimaryColor,
}: {
  busy: boolean;
  companyName: string;
  customDomain: string;
  logoUrl: string;
  primaryColor: string;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  setCompanyName: (value: string) => void;
  setCustomDomain: (value: string) => void;
  setLogoUrl: (value: string) => void;
  setPrimaryColor: (value: string) => void;
}) {
  return (
    <section className="mx-auto grid max-w-3xl gap-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-panel sm:p-8">
      <div>
        <p className="text-[10px] font-bold uppercase tracking-[.2em] text-slate-400">Marque blanche</p>
        <h2 className="mt-2 text-xl font-semibold">Votre identité sur la plateforme</h2>
        <p className="mt-2 text-sm leading-6 text-slate-500">
          Configurez votre domaine, votre couleur et votre logo. Pointez le domaine vers le déploiement
          de l’application pour activer la résolution automatique du tenant.
        </p>
      </div>
      <form className="grid gap-4 sm:grid-cols-2" onSubmit={onSubmit}>
        <label className="grid gap-2 text-xs font-medium text-slate-600 sm:col-span-2">
          Nom de l’entreprise
          <input
            maxLength={150}
            onChange={(event) => setCompanyName(event.target.value)}
            required
            value={companyName}
          />
        </label>
        <label className="grid gap-2 text-xs font-medium text-slate-600 sm:col-span-2">
          Domaine personnalisé
          <input
            autoCapitalize="none"
            maxLength={253}
            onChange={(event) => setCustomDomain(event.target.value)}
            placeholder="suivi.exemple.ca"
            value={customDomain}
          />
        </label>
        <label className="grid gap-2 text-xs font-medium text-slate-600">
          Couleur principale
          <span className="flex h-11 items-center gap-3 rounded-xl border border-slate-200 px-3">
            <input
              aria-label="Choisir la couleur principale"
              className="h-7 w-9 border-0 p-0"
              onChange={(event) => setPrimaryColor(event.target.value)}
              type="color"
              value={primaryColor}
            />
            <span className="font-mono text-xs">{primaryColor}</span>
          </span>
        </label>
        <label className="grid gap-2 text-xs font-medium text-slate-600">
          Logo (URL HTTPS)
          <input
            onChange={(event) => setLogoUrl(event.target.value)}
            placeholder="https://exemple.ca/logo.png"
            type="url"
            value={logoUrl}
          />
        </label>
        <Button className="sm:col-span-2 sm:justify-self-start" disabled={busy} type="submit">
          {busy ? <LoaderCircle className="animate-spin" size={15} /> : <Check size={15} />}
          Enregistrer l’identité
        </Button>
      </form>
    </section>
  );
}

function DeviceTable({ devices }: { devices: Device[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] border-collapse text-left">
        <thead>
          <tr className="border-b border-slate-100 text-[9px] font-bold uppercase tracking-[.15em] text-slate-400">
            <th className="px-3 py-3">Appareil</th>
            <th className="px-3 py-3">Protocole</th>
            <th className="px-3 py-3">SIM</th>
            <th className="px-3 py-3">État</th>
            <th className="px-3 py-3">Dernière position</th>
          </tr>
        </thead>
        <tbody>
          {devices.map((device) => (
            <tr className="border-b border-slate-50 last:border-0" key={device.id}>
              <td className="px-3 py-4">
                <strong className="block text-xs font-semibold text-slate-700">
                  {device.modelName || 'Traceur GPS'}
                </strong>
                <small className="mt-1 block text-[10px] text-slate-400">{device.imei}</small>
              </td>
              <td className="px-3 py-4">
                <span className="rounded-md bg-slate-100 px-2 py-1 text-[10px] text-slate-500">
                  {device.protocol}
                </span>
              </td>
              <td className="px-3 py-4">
                <span className={`text-[10px] font-medium ${device.simStatus === 'ACTIVE' ? 'text-emerald-700' : 'text-amber-700'}`}>
                  {device.simStatus}
                </span>
              </td>
              <td className="px-3 py-4">
                <span className="flex items-center gap-2 text-[10px] text-slate-500">
                  <span className={`h-1.5 w-1.5 rounded-full ${isOnline(device) ? 'bg-emerald-400' : 'bg-amber-400'}`} />
                  {isOnline(device) ? 'En ligne' : 'En attente'}
                </span>
              </td>
              <td className="px-3 py-4 text-[10px] text-slate-500">
                {device.latitude !== null && device.longitude !== null
                  ? `${device.latitude.toFixed(5)}, ${device.longitude.toFixed(5)}`
                  : '—'}
              </td>
            </tr>
          ))}
          {!devices.length && (
            <tr>
              <td className="px-3 py-10 text-center text-xs text-slate-400" colSpan={5}>
                Aucun traceur enregistré pour le moment.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

function StatCard({
  label,
  value,
  detail,
  icon: Icon,
}: {
  label: string;
  value: number;
  detail: string;
  icon: typeof Activity;
}) {
  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-panel">
      <div className="flex items-center justify-between">
        <span className="text-xs text-slate-500">{label}</span>
        <span className="grid h-8 w-8 place-items-center rounded-lg bg-brand/15 text-brand">
          <Icon size={16} />
        </span>
      </div>
      <strong className="mt-3 block text-3xl font-semibold tracking-tight">{value}</strong>
      <small className="mt-1 block text-[11px] text-slate-400">{detail}</small>
    </article>
  );
}

function EmptyState({ text }: { text: string }) {
  return (
    <p className="rounded-xl border border-dashed border-slate-200 px-4 py-7 text-center text-xs leading-5 text-slate-400">
      {text}
    </p>
  );
}

function Notice({
  children,
  tone,
  onClose,
}: {
  children: React.ReactNode;
  tone: 'success' | 'warning' | 'error';
  onClose?: () => void;
}) {
  const toneClass = {
    success: 'border-emerald-200 bg-emerald-50 text-emerald-800',
    warning: 'border-amber-200 bg-amber-50 text-amber-800',
    error: 'border-rose-200 bg-rose-50 text-rose-800',
  }[tone];
  return (
    <div className={`mb-4 flex items-center gap-3 rounded-xl border px-4 py-3 text-xs ${toneClass}`} role="status">
      <CircleHelp size={15} />
      <span className="flex-1">{children}</span>
      {onClose && (
        <button className="px-1 text-base leading-none" onClick={onClose} type="button">
          ×
        </button>
      )}
    </div>
  );
}
