'use client';

import { useEffect, useRef, useState } from 'react';
import maplibregl, {
  type GeoJSONSource,
  type Map as MapLibreMap,
  type Marker,
  type StyleSpecification,
} from 'maplibre-gl';
import type { FeatureCollection, Geometry, GeoJsonProperties } from 'geojson';
import type { Device, Geofence } from '@/lib/api';
import { useTenantBrand } from './brand-provider';

const defaultStyle: StyleSpecification = {
  version: 8,
  sources: {
    openstreetmap: {
      type: 'raster',
      tiles: [
        process.env.NEXT_PUBLIC_MAP_TILE_URL ??
          'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      ],
      tileSize: 256,
      attribution: '© OpenStreetMap contributors',
    },
  },
  layers: [
    {
      id: 'openstreetmap',
      type: 'raster',
      source: 'openstreetmap',
    },
  ],
};

interface MapCanvasProps {
  devices: Device[];
  geofences: Geofence[];
  drawing: boolean;
  draftCoordinates: [number, number][];
  onAddDraftPoint: (point: [number, number]) => void;
}

function geofenceCollection(
  geofences: Geofence[],
): FeatureCollection<Geometry, GeoJsonProperties> {
  return {
    type: 'FeatureCollection',
    features: geofences.map((fence) => ({
      type: 'Feature',
      id: fence.id,
      properties: { name: fence.name, active: fence.isActive },
      geometry: fence.area,
    })),
  };
}

function draftCollection(
  coordinates: [number, number][],
): FeatureCollection<Geometry, GeoJsonProperties> {
  if (coordinates.length >= 3) {
    const first = coordinates[0];
    if (first) {
      return {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            properties: {},
            geometry: {
              type: 'Polygon',
              coordinates: [[...coordinates, first]],
            },
          },
        ],
      };
    }
  }
  return {
    type: 'FeatureCollection',
    features:
      coordinates.length >= 2
        ? [
            {
              type: 'Feature',
              properties: {},
              geometry: { type: 'LineString', coordinates },
            },
          ]
        : [],
  };
}

export default function MapCanvas({
  devices,
  geofences,
  drawing,
  draftCoordinates,
  onAddDraftPoint,
}: MapCanvasProps) {
  const brand = useTenantBrand();
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markersRef = useRef(new Map<string, Marker>());
  const framesRef = useRef(new Map<string, number>());
  const drawingRef = useRef(drawing);
  const addPointRef = useRef(onAddDraftPoint);
  const centeredRef = useRef(false);
  const [mapReady, setMapReady] = useState(false);

  useEffect(() => {
    drawingRef.current = drawing;
  }, [drawing]);

  useEffect(() => {
    addPointRef.current = onAddDraftPoint;
  }, [onAddDraftPoint]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }

    const style =
      process.env.NEXT_PUBLIC_MAP_STYLE_URL ?? defaultStyle;
    const map = new maplibregl.Map({
      container,
      style,
      center: [-73.5673, 45.5017],
      zoom: 9,
    });
    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl(), 'top-right');
    map.on('load', () => setMapReady(true));
    map.on('click', (event) => {
      if (drawingRef.current) {
        addPointRef.current([
          Number(event.lngLat.lng.toFixed(6)),
          Number(event.lngLat.lat.toFixed(6)),
        ]);
      }
    });

    return () => {
      for (const frame of framesRef.current.values()) {
        cancelAnimationFrame(frame);
      }
      framesRef.current.clear();
      for (const marker of markersRef.current.values()) {
        marker.remove();
      }
      markersRef.current.clear();
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) {
      return;
    }

    const fences = geofenceCollection(geofences);
    if (map.getSource('geofences')) {
      (map.getSource('geofences') as GeoJSONSource).setData(fences);
    } else {
      map.addSource('geofences', { type: 'geojson', data: fences });
      map.addLayer({
        id: 'geofence-fill',
        source: 'geofences',
        type: 'fill',
        paint: {
          'fill-color': brand.primaryColor,
          'fill-opacity': 0.16,
        },
      });
      map.addLayer({
        id: 'geofence-outline',
        source: 'geofences',
        type: 'line',
        paint: {
          'line-color': brand.primaryColor,
          'line-width': 2,
          'line-opacity': 0.9,
        },
      });
    }

    const draft = draftCollection(draftCoordinates);
    if (map.getSource('geofence-draft')) {
      (map.getSource('geofence-draft') as GeoJSONSource).setData(draft);
    } else {
      map.addSource('geofence-draft', { type: 'geojson', data: draft });
      map.addLayer({
        id: 'geofence-draft-fill',
        source: 'geofence-draft',
        type: 'fill',
        paint: {
          'fill-color': brand.primaryColor,
          'fill-opacity': 0.12,
        },
      });
      map.addLayer({
        id: 'geofence-draft-line',
        source: 'geofence-draft',
        type: 'line',
        paint: {
          'line-color': brand.primaryColor,
          'line-width': 3,
          'line-dasharray': [2, 1],
        },
      });
    }

    const activeIds = new Set(
      devices
        .filter(
          (device) => device.latitude !== null && device.longitude !== null,
        )
        .map((device) => device.id),
    );
    for (const [deviceId, marker] of markersRef.current) {
      if (!activeIds.has(deviceId)) {
        marker.remove();
        markersRef.current.delete(deviceId);
        const frame = framesRef.current.get(deviceId);
        if (frame !== undefined) {
          cancelAnimationFrame(frame);
          framesRef.current.delete(deviceId);
        }
      }
    }

    for (const device of devices) {
      if (device.latitude === null || device.longitude === null) {
        continue;
      }
      const target: [number, number] = [device.longitude, device.latitude];
      let marker = markersRef.current.get(device.id);
      if (!marker) {
        const element = document.createElement('span');
        element.className = 'vehicle-marker';
        element.setAttribute('role', 'img');
        element.setAttribute('aria-label', `Traceur ${device.imei}`);
        const popup = new maplibregl.Popup({ offset: 22 }).setText(
          `${device.modelName ?? 'Traceur GPS'} · ${device.imei}`,
        );
        marker = new maplibregl.Marker({ element, anchor: 'bottom' })
          .setLngLat(target)
          .setPopup(popup)
          .addTo(map);
        markersRef.current.set(device.id, marker);
        if (!centeredRef.current) {
          map.easeTo({ center: target, zoom: Math.max(map.getZoom(), 12) });
          centeredRef.current = true;
        }
        continue;
      }

      const previousFrame = framesRef.current.get(device.id);
      if (previousFrame !== undefined) {
        cancelAnimationFrame(previousFrame);
      }
      const start = marker.getLngLat();
      const beganAt = performance.now();
      const animate = (now: number) => {
        const progress = Math.min((now - beganAt) / 650, 1);
        const eased = 1 - (1 - progress) ** 3;
        marker?.setLngLat([
          start.lng + (target[0] - start.lng) * eased,
          start.lat + (target[1] - start.lat) * eased,
        ]);
        if (progress < 1) {
          framesRef.current.set(device.id, requestAnimationFrame(animate));
        } else {
          framesRef.current.delete(device.id);
        }
      };
      framesRef.current.set(device.id, requestAnimationFrame(animate));
    }
  }, [brand.primaryColor, devices, draftCoordinates, geofences, mapReady]);

  return (
    <div
      aria-label="Carte interactive des appareils et géozones"
      className={`h-full w-full ${drawing ? 'cursor-crosshair' : ''}`}
      ref={containerRef}
    />
  );
}
