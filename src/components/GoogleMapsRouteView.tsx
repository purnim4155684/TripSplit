/// <reference types="google.maps" />
import { useEffect, useRef, useState } from 'react';
import {
  AdvancedMarker,
  APIProvider,
  Map as GoogleMap,
  Pin,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import type { RouteStop, TravelMode } from '../types/trip';

interface GoogleMapsRouteViewProps {
  stops: RouteStop[];
}

type ComputeRoutesPromise = ReturnType<
  typeof google.maps.routes.Route.computeRoutes
>;

function mapTravelModeToGmp(mode: TravelMode | null | undefined): google.maps.TravelModeString {
  switch (mode) {
    case 'walk':
      return 'WALKING';
    case 'bike':
      return 'BICYCLING';
    case 'bus':
    case 'train':
      return 'TRANSIT';
    default:
      return 'DRIVING';
  }
}

function serializeStop(stop: RouteStop): string {
  if (typeof stop.lat === 'number' && typeof stop.lng === 'number') {
    return `${stop.lat},${stop.lng}`;
  }
  return stop.name.trim();
}

function toWaypointLocation(stop: RouteStop): string | google.maps.LatLngLiteral {
  if (typeof stop.lat === 'number' && typeof stop.lng === 'number') {
    return { lat: stop.lat, lng: stop.lng };
  }
  return stop.name.trim();
}

function RoutePolylineLayer({ stops }: { stops: RouteStop[] }) {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const inFlightRef = useRef<{ key: string; promise: ComputeRoutesPromise } | null>(null);
  const stopsRef = useRef(stops);

  const [routeSummary, setRouteSummary] = useState<{
    distanceKm: string;
    durationText: string;
  } | null>(null);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    stopsRef.current = stops;
  });

  const ordered = [...stops].sort((a, b) => a.order - b.order);
  const requestKey = ordered
    .map((s) => `${serializeStop(s)}:${s.travelModeFromPrev ?? 'origin'}`)
    .join('|');

  useEffect(() => {
    const sorted = [...stopsRef.current].sort((a, b) => a.order - b.order);
    if (sorted.length < 2) {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      setRouteSummary(null);
      setRouteError(null);
      return;
    }

    if (!routesLib || !map) return;

    if (lastFetchedKeyRef.current === requestKey) {
      polylinesRef.current.forEach((p) => {
        if (p.getMap() !== map) p.setMap(map);
      });
      return;
    }

    let cancelled = false;
    let activePromise: ComputeRoutesPromise;

    if (inFlightRef.current?.key === requestKey) {
      activePromise = inFlightRef.current.promise;
    } else {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];

      const origin = toWaypointLocation(sorted[0]);
      const destination = toWaypointLocation(sorted[sorted.length - 1]);
      const intermediates = sorted.slice(1, -1).map((s) => ({
        location: toWaypointLocation(s),
      }));

      // Use DRIVING for multi-stop intermediate routing when legs mix modes, or matching mode
      const primaryMode =
        sorted.some((s) => s.travelModeFromPrev === 'walk') && sorted.length === 2
          ? 'WALKING'
          : mapTravelModeToGmp(sorted[1]?.travelModeFromPrev);

      const request: google.maps.routes.ComputeRoutesRequest = {
        origin,
        destination,
        ...(intermediates.length > 0 ? { intermediates } : {}),
        travelMode: primaryMode === 'TRANSIT' && intermediates.length > 0 ? 'DRIVING' : primaryMode,
        fields: ['path', 'distanceMeters', 'durationMillis', 'viewport'],
      };

      activePromise = routesLib.Route.computeRoutes(request);
      inFlightRef.current = { key: requestKey, promise: activePromise };
    }

    setLoading(true);
    setRouteError(null);

    activePromise
      .then(({ routes }) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;
        setLoading(false);

        if (!routes || routes.length === 0) {
          setRouteSummary(null);
          setRouteError('No drivable route found between these stops.');
          return;
        }

        const primaryRoute = routes[0];
        const newPolylines = primaryRoute.createPolylines();
        newPolylines.forEach((polyline: google.maps.Polyline) => {
          polyline.setOptions({
            strokeColor: '#1D4ED8',
            strokeWeight: 5,
          });
          polyline.setMap(map);
        });
        polylinesRef.current = newPolylines;

        if (primaryRoute.viewport) {
          map.fitBounds(primaryRoute.viewport);
        }

        const km = ((primaryRoute.distanceMeters ?? 0) / 1000).toFixed(1);
        const mins = Math.round((primaryRoute.durationMillis ?? 0) / 60000);
        const hrs = Math.floor(mins / 60);
        const remMins = mins % 60;
        setRouteSummary({
          distanceKm: `${km} km`,
          durationText: hrs > 0 ? `${hrs}h ${remMins}m` : `${remMins}m`,
        });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;
        setLoading(false);
        const msg = err instanceof Error ? err.message : String(err);
        if (
          msg.includes('RESOURCE_EXHAUSTED') ||
          msg.includes('OVER_QUERY_LIMIT') ||
          msg.includes('429')
        ) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        setRouteError('Could not calculate live route path for these stops.');
      });

    return () => {
      cancelled = true;
    };
  }, [routesLib, map, requestKey]);

  useEffect(() => {
    return () => {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, []);

  if (!loading && !routeError && !routeSummary) return null;

  return (
    <div className="px-5 py-2.5 border-t border-[#E5E2DC] bg-[#FAF9F6] flex flex-wrap items-center justify-between gap-2 text-xs">
      {loading && <span className="text-[#57534E]">Calculating multi-stop route...</span>}
      {routeError && <span className="text-[#B91C1C]">{routeError}</span>}
      {routeSummary && !loading && !routeError && (
        <div className="flex items-center gap-3 text-[#18181B]">
          <span>Estimated Road Route</span>
          <span aria-hidden="true" className="text-[#57534E]">·</span>
          <span className="font-mono tabular-nums font-medium">{routeSummary.distanceKm}</span>
          <span aria-hidden="true" className="text-[#57534E]">·</span>
          <span className="font-mono tabular-nums font-medium">{routeSummary.durationText}</span>
        </div>
      )}
    </div>
  );
}

export function GoogleMapsRouteView({ stops }: GoogleMapsRouteViewProps) {
  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;

  if (!apiKey || apiKey === 'MY_GOOGLE_MAPS_API_KEY') {
    return (
      <div className="bg-white border border-[#E5E2DC] rounded-xl p-6 text-sm text-[#57534E]">
        Google Maps API key is not configured in this environment. Use the Editorial Journey Map above to inspect and edit your route.
      </div>
    );
  }

  const ordered = [...stops].sort((a, b) => a.order - b.order);
  const stopsWithCoords = ordered.filter(
    (s): s is RouteStop & { lat: number; lng: number } =>
      typeof s.lat === 'number' && typeof s.lng === 'number',
  );
  const center =
    stopsWithCoords.length > 0
      ? { lat: stopsWithCoords[0].lat, lng: stopsWithCoords[0].lng }
      : { lat: 26.9124, lng: 75.7873 };

  return (
    <div className="bg-white border border-[#E5E2DC] rounded-xl overflow-hidden">
      <div className="px-5 py-3.5 border-b border-[#E5E2DC] flex items-center justify-between gap-4">
        <div>
          <h3 className="text-sm font-semibold text-[#18181B]">Interactive Geographic Map</h3>
          <p className="text-xs text-[#57534E]">
            Live multi-stop route visualization via Google Maps Platform
          </p>
        </div>
      </div>
      <div className="w-full h-[420px]">
        <APIProvider apiKey={apiKey} language="en" region="IN">
          <GoogleMap
            defaultCenter={center}
            defaultZoom={6}
            mapId="DEMO_MAP_ID"
            gestureHandling="greedy"
            internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
            style={{ width: '100%', height: '100%' }}
          >
            {stopsWithCoords.map((stop, idx) => (
              <AdvancedMarker
                key={stop.id}
                position={{ lat: stop.lat, lng: stop.lng }}
                title={`${idx + 1}. ${stop.name}`}
              >
                <Pin
                  background={idx === 0 ? '#15803D' : idx === stopsWithCoords.length - 1 ? '#B91C1C' : '#1D4ED8'}
                  borderColor="#18181B"
                  glyphColor="#FFFFFF"
                  glyphText={String(idx + 1)}
                />
              </AdvancedMarker>
            ))}
            <RoutePolylineLayer stops={ordered} />
          </GoogleMap>
        </APIProvider>
      </div>
    </div>
  );
}
