import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { ValidatedForm } from './ValidatedForm';
import { useAuth } from '../context/AuthContext';
import {
  APIProvider,
  Map as GoogleMap,
  AdvancedMarker,
  Pin,
  InfoWindow,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  MapPin,
  Search,
  Globe,
  ExternalLink,
  Compass,
  Box,
  Loader2,
  AlertCircle,
} from 'lucide-react';
import { CatalogProperty, GroundingSource, Property } from '../types/atoll';
const MaldivesVilla3D = lazy(() => import('./MaldivesVilla3D').then((module) => ({ default: module.MaldivesVilla3D })));

const MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';
const MALDIVES_CENTER = { lat: 3.2028, lng: 73.2207 };
const ATTRIBUTION_IDS = ['gmp_mcp_codeassist_v1_aistudio'];

interface ResolvedPlace {
  id: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
  rating?: number | null;
  ratingCount?: number | null;
  websiteUri?: string | null;
  googleMapsUri?: string | null;
  ephemeralPhotoUrl?: string | null;
}

interface SpatialAtlasModuleProps {
  properties: Property[];
  catalogProperties: CatalogProperty[];
  initialSearchQuery?: string | null;
  onClearInitialSearch: () => void;
}

interface InnerMapCanvasProps {
  searchQuery: string;
  searchNonce: number;
  onPlacesResolved: (places: ResolvedPlace[], selected: ResolvedPlace | null) => void;
  onStatusChange: (loading: boolean, error: string | null) => void;
}

function InnerMapCanvas({
  searchQuery,
  searchNonce,
  onPlacesResolved,
  onStatusChange,
}: InnerMapCanvasProps) {
  const map = useMap();
  const placesLib = useMapsLibrary('places');
  const [places, setPlaces] = useState<ResolvedPlace[]>([]);
  const [activePlace, setActivePlace] = useState<ResolvedPlace | null>(null);

  const runLivePlacesLookup = useCallback(
    async (queryText: string) => {
      if (!placesLib || !queryText.trim()) return;
      onStatusChange(true, null);
      try {
        const { places: found } = await placesLib.Place.searchByText({
          textQuery: queryText.includes('Maldives') ? queryText : `${queryText} Maldives`,
          fields: [
            'id',
            'displayName',
            'formattedAddress',
            'location',
            'rating',
            'userRatingCount',
            'websiteURI',
            'googleMapsURI',
            'photos',
          ],
          locationBias: {
            center: MALDIVES_CENTER,
            radius: 50000,
          },
          maxResultCount: 10,
        });

        const mapped: ResolvedPlace[] = ((found || []) as any[])
          .filter((p: any) => p.location)
          .map((p: any) => {
            const loc = p.location!;
            const lat = typeof loc.lat === 'function' ? loc.lat() : Number(loc.lat);
            const lng = typeof loc.lng === 'function' ? loc.lng() : Number(loc.lng);
            // Ephemeral Google Place photo URL displayed in InfoWindow only (never cached or persisted)
            const firstPhoto = p.photos?.[0];
            let ephemeralPhotoUrl: string | null = null;
            if (firstPhoto && typeof firstPhoto.getURI === 'function') {
              try {
                ephemeralPhotoUrl = firstPhoto.getURI({ maxWidth: 640 });
              } catch {
                ephemeralPhotoUrl = null;
              }
            }
            return {
              id: p.id || `${lat},${lng}`,
              name: p.displayName || queryText,
              address: p.formattedAddress || 'Maldives',
              lat,
              lng,
              rating: p.rating,
              ratingCount: p.userRatingCount,
              websiteUri: p.websiteURI,
              googleMapsUri: p.googleMapsURI,
              ephemeralPhotoUrl,
            };
          });

        setPlaces(mapped);
        const primary = mapped[0] || null;
        setActivePlace(primary);
        onPlacesResolved(mapped, primary);

        if (map && primary) {
          if (mapped.length === 1) {
            map.panTo({ lat: primary.lat, lng: primary.lng });
            map.setZoom(13);
          } else {
            const gMaps = (window as any).google?.maps;
            if (gMaps?.LatLngBounds) {
              const bounds = new gMaps.LatLngBounds();
              mapped.forEach((m) => bounds.extend({ lat: m.lat, lng: m.lng }));
              map.fitBounds(bounds, 64);
            } else {
              map.panTo({ lat: primary.lat, lng: primary.lng });
              map.setZoom(10);
            }
          }
        }
        onStatusChange(false, mapped.length === 0 ? 'No matching Maldives locations returned.' : null);
      } catch (err: any) {
        onStatusChange(false, err?.message || 'Unable to query Google Maps Places right now.');
      }
    },
    [placesLib, map, onPlacesResolved, onStatusChange]
  );

  useEffect(() => {
    if (placesLib && searchQuery.trim()) {
      runLivePlacesLookup(searchQuery);
    }
  }, [placesLib, searchQuery, searchNonce, runLivePlacesLookup]);

  return (
    <GoogleMap
      defaultCenter={MALDIVES_CENTER}
      defaultZoom={7}
      mapId="DEMO_MAP_ID"
      internalUsageAttributionIds={ATTRIBUTION_IDS}
      gestureHandling="greedy"
      className="w-full h-full"
    >
      {places.map((place) => {
        const isActive = activePlace?.id === place.id;
        return (
          <AdvancedMarker
            key={place.id}
            position={{ lat: place.lat, lng: place.lng }}
            title={place.name}
            onClick={() => {
              setActivePlace(place);
              onPlacesResolved(places, place);
              map?.panTo({ lat: place.lat, lng: place.lng });
            }}
          >
            <Pin
              background={isActive ? '#0f766e' : '#0f172a'}
              borderColor="#ffffff"
              glyphColor="#ffffff"
            />
          </AdvancedMarker>
        );
      })}

      {activePlace && (
        <InfoWindow
          position={{ lat: activePlace.lat, lng: activePlace.lng }}
          onCloseClick={() => setActivePlace(null)}
        >
          <div className="max-w-[260px] space-y-2 p-1 text-slate-900">
            {activePlace.ephemeralPhotoUrl && (
              <img
                src={activePlace.ephemeralPhotoUrl}
                alt={activePlace.name}
                referrerPolicy="no-referrer"
                className="w-full h-28 object-cover rounded-md"
              />
            )}
            <div>
              <p className="text-sm font-semibold text-slate-900">{activePlace.name}</p>
              <p className="text-xs text-slate-600 mt-0.5">{activePlace.address}</p>
              {typeof activePlace.rating === 'number' && (
                <p className="text-xs font-mono text-teal-800 mt-1">
                  ★ {activePlace.rating.toFixed(1)}
                  {activePlace.ratingCount ? ` (${activePlace.ratingCount.toLocaleString()} reviews)` : ''}
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
              {activePlace.googleMapsUri && (
                <a
                  href={activePlace.googleMapsUri}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-teal-800 font-medium hover:underline"
                >
                  <span>Open in Google Maps</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
              {activePlace.websiteUri && (
                <a
                  href={activePlace.websiteUri}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-slate-700 hover:underline"
                >
                  <span>Website</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          </div>
        </InfoWindow>
      )}
    </GoogleMap>
  );
}

export function SpatialAtlasModule({
  properties,
  catalogProperties,
  initialSearchQuery,
  onClearInitialSearch,
}: SpatialAtlasModuleProps) {
  const { getIdToken } = useAuth();
  const [activeTab, setActiveTab] = useState<'map' | 'villa3d'>('map');
  const [searchInput, setSearchInput] = useState(
    initialSearchQuery || properties[0]?.name || 'One&Only Reethi Rah Maldives'
  );
  const [committedQuery, setCommittedQuery] = useState(
    initialSearchQuery || properties[0]?.name || 'One&Only Reethi Rah Maldives'
  );
  const [searchNonce, setSearchNonce] = useState(1);
  const [mapLoading, setMapLoading] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);
  const [resolvedPlaces, setResolvedPlaces] = useState<ResolvedPlace[]>([]);
  const [selectedPlace, setSelectedPlace] = useState<ResolvedPlace | null>(null);

  // Live Gemini Grounded Lookup (strictly mutually exclusive: maps OR search)
  const [groundMode, setGroundMode] = useState<'maps' | 'search'>('maps');
  const [groundPrompt, setGroundPrompt] = useState(
    'Summarize transfer time from Velana International Airport (MLE), island atoll location, and nearby islands for One&Only Reethi Rah.'
  );
  const [groundLoading, setGroundLoading] = useState(false);
  const [groundError, setGroundError] = useState<string | null>(null);
  const [groundText, setGroundText] = useState<string>('');
  const [groundSources, setGroundSources] = useState<GroundingSource[]>([]);

  useEffect(() => {
    if (initialSearchQuery) {
      setActiveTab('map');
      setSearchInput(initialSearchQuery);
      setCommittedQuery(initialSearchQuery);
      setSearchNonce((n) => n + 1);
      setGroundPrompt(
        `Summarize atoll location, seaplane or speedboat transfer access from Velana International Airport (MLE), and resort highlights for ${initialSearchQuery}.`
      );
      onClearInitialSearch();
    }
  }, [initialSearchQuery, onClearInitialSearch]);

  const quickResorts = useMemo(() => {
    const items = properties.slice(0, 5).map((p) => ({
      label: p.name,
      query: `${p.name} ${p.atoll} Maldives`,
    }));
    if (items.length === 0 && catalogProperties.length > 0) {
      return catalogProperties.slice(0, 5).map((cp) => ({
        label: cp.name,
        query: `${cp.name} ${cp.atoll} Maldives`,
      }));
    }
    return items;
  }, [properties, catalogProperties]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchInput.trim()) return;
    setCommittedQuery(searchInput.trim());
    setSearchNonce((n) => n + 1);
  };

  const handleRunGroundedLookup = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!groundPrompt.trim()) return;
    setGroundLoading(true);
    setGroundError(null);
    try {
      const token = await getIdToken();
      if (!token) throw new Error('Sign in to run grounded resort intelligence.');
      const res = await fetch('/api/intel/ground', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          query: groundPrompt.trim(),
          mode: groundMode,
          lat: selectedPlace?.lat ?? 4.1755,
          lng: selectedPlace?.lng ?? 73.5093,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Grounded lookup failed.');
      setGroundText(data.text || '');
      setGroundSources(Array.isArray(data.sources) ? data.sources : []);
    } catch (err: any) {
      setGroundError(err?.message || 'Unable to run live grounded query.');
    } finally {
      setGroundLoading(false);
    }
  };

  const handlePlacesResolved = useCallback(
    (places: ResolvedPlace[], selected: ResolvedPlace | null) => {
      setResolvedPlaces(places);
      setSelectedPlace(selected);
    },
    []
  );

  const handleMapStatus = useCallback((loading: boolean, error: string | null) => {
    setMapLoading(loading);
    setMapError(error);
  }, []);

  return (
    <div className="space-y-6">
      {/* Header & Mode Switcher */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-xl font-bold tracking-tight text-slate-900">
            Maldives Spatial Atlas &amp; 3D Overwater Villa
          </h1>
          <p className="text-xs text-slate-500">
            Locate properties live on Google Maps, query grounded atoll intelligence with verifiable citations, or inspect the interactive 3D villa showcase
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
          <button
            type="button"
            onClick={() => setActiveTab('map')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
              activeTab === 'map'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Compass className="w-3.5 h-3.5" />
            <span>Maldives Atoll Map &amp; Grounding</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('villa3d')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
              activeTab === 'villa3d'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Box className="w-3.5 h-3.5" />
            <span>3D Overwater Villa Showcase</span>
          </button>
        </div>
      </section>

      {activeTab === 'map' ? (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Left: Interactive Google Maps Platform Canvas */}
          <section className="xl:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
            <div className="p-5 border-b border-slate-200 space-y-3">
              <ValidatedForm onSubmit={handleSearchSubmit} className="flex flex-wrap gap-2">
                <div className="relative flex-1 min-w-[220px]">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    placeholder="Search resort, island, or atoll (e.g., Soneva Jani Noonu Atoll)"
                    className="w-full h-10 pl-9 pr-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
                  />
                </div>
                <button
                  type="submit"
                  disabled={mapLoading}
                  className="px-4 h-10 rounded-lg bg-teal-900 text-white text-xs font-medium hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap"
                >
                  {mapLoading ? 'Locating…' : 'Locate on Map'}
                </button>
              </ValidatedForm>

              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-slate-500 mr-1">Quick locate:</span>
                {quickResorts.map((qr) => (
                  <button
                    key={qr.label}
                    type="button"
                    onClick={() => {
                      setSearchInput(qr.label);
                      setCommittedQuery(qr.query);
                      setSearchNonce((n) => n + 1);
                      setGroundPrompt(
                        `Summarize transfer options from Velana International Airport (MLE), atoll geography, and standout resort highlights for ${qr.label}.`
                      );
                    }}
                    className="px-2.5 py-1 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-medium text-slate-700 transition-colors"
                  >
                    {qr.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="h-[540px] w-full relative bg-slate-100">
              {MAPS_API_KEY ? (
                <APIProvider apiKey={MAPS_API_KEY} language="en" region="MV">
                  <InnerMapCanvas
                    searchQuery={committedQuery}
                    searchNonce={searchNonce}
                    onPlacesResolved={handlePlacesResolved}
                    onStatusChange={handleMapStatus}
                  />
                </APIProvider>
              ) : (
                <div className="h-full flex flex-col items-center justify-center p-8 text-center space-y-2">
                  <MapPin className="w-6 h-6 text-slate-400" />
                  <p className="text-sm font-medium text-slate-800">
                    Google Maps JavaScript API key is initializing
                  </p>
                  <p className="text-xs text-slate-500 max-w-sm">
                    Reload the preview after environment configuration completes to view the interactive Maldives Atoll Map.
                  </p>
                </div>
              )}
            </div>

            {mapError && (
              <div className="px-5 py-3 bg-amber-50 border-t border-amber-200 text-xs text-amber-900">
                {mapError}
              </div>
            )}

            {resolvedPlaces.length > 0 && (
              <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-slate-600">
                  Live Places matched:{' '}
                  <strong className="font-mono tabular-nums text-slate-900">
                    {resolvedPlaces.length}
                  </strong>
                  {selectedPlace ? ` · Selected: ${selectedPlace.name}` : ''}
                </span>
                {selectedPlace && (
                  <span className="font-mono tabular-nums text-[11px] text-slate-500">
                    {selectedPlace.lat.toFixed(4)}, {selectedPlace.lng.toFixed(4)}
                  </span>
                )}
              </div>
            )}
          </section>

          {/* Right: Live Grounded Intelligence (Google Maps OR Google Search) */}
          <section className="xl:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div className="space-y-1 border-b border-slate-100 pb-3">
              <h2 className="text-base font-semibold text-slate-900">
                Live Grounded Resort Intelligence
              </h2>
              <p className="text-xs text-slate-500">
                Switch between real-time Google Maps geographic data or live Google Search web verification
              </p>
            </div>

            <ValidatedForm onSubmit={handleRunGroundedLookup} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => setGroundMode('maps')}
                  className={`inline-flex items-center justify-center gap-1.5 py-2 rounded-md text-xs font-medium transition-colors ${
                    groundMode === 'maps'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <MapPin className="w-3.5 h-3.5 text-teal-800" />
                  <span>Google Maps Grounding</span>
                </button>
                <button
                  type="button"
                  onClick={() => setGroundMode('search')}
                  className={`inline-flex items-center justify-center gap-1.5 py-2 rounded-md text-xs font-medium transition-colors ${
                    groundMode === 'search'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Globe className="w-3.5 h-3.5 text-teal-800" />
                  <span>Google Search Grounding</span>
                </button>
              </div>

              <textarea
                rows={3}
                value={groundPrompt}
                onChange={(e) => setGroundPrompt(e.target.value)}
                placeholder="Ask about island location, seaplane transfer access, dining, or seasonal resort updates..."
                className="w-full p-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 resize-none"
              />

              <button
                type="submit"
                disabled={groundLoading || !groundPrompt.trim()}
                className="w-full h-10 inline-flex items-center justify-center gap-2 rounded-lg bg-teal-900 text-white text-xs font-medium hover:bg-teal-800 disabled:opacity-50 transition-colors"
              >
                {groundLoading ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Fetching grounded briefing…</span>
                  </>
                ) : (
                  <span>
                    Run {groundMode === 'maps' ? 'Google Maps' : 'Google Search'} Intelligence
                  </span>
                )}
              </button>
            </ValidatedForm>

            {groundError && (
              <div className="p-3.5 rounded-lg border border-red-200 bg-red-50 text-xs text-red-800 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{groundError}</span>
              </div>
            )}

            {groundText ? (
              <div className="space-y-4 pt-2 border-t border-slate-100">
                <div className="text-sm leading-relaxed text-slate-800 whitespace-pre-wrap">
                  {groundText}
                </div>

                {groundSources.length > 0 && (
                  <div className="pt-3 border-t border-slate-100 space-y-2">
                    <p className="text-xs font-semibold text-slate-900">
                      Verified Grounding Sources ({groundSources.length})
                    </p>
                    <ul className="space-y-2">
                      {groundSources.map((src, i) => (
                        <li
                          key={`${src.uri}-${i}`}
                          className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-1"
                        >
                          <a
                            href={src.uri}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 font-medium text-teal-800 hover:underline break-words"
                          >
                            <span>{src.title}</span>
                            <ExternalLink className="w-3 h-3 shrink-0" />
                          </a>
                          {src.snippet && (
                            <p className="text-[11px] text-slate-600 line-clamp-2">
                              &ldquo;{src.snippet}&rdquo;
                            </p>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            ) : (
              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600 space-y-1.5">
                <p className="font-medium text-slate-800">Ready for live Maldives lookup</p>
                <p>
                  Select any resort on the left or run a grounded query to retrieve real-time transfer routes, island geography, and cited sources.
                </p>
              </div>
            )}
          </section>
        </div>
      ) : (
        <Suspense fallback={<div className="min-h-[420px] rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-center text-sm text-slate-500">Loading 3D villa model…</div>}>
          <MaldivesVilla3D
            propertyName={selectedPlace?.name || properties[0]?.name || 'Maldives Overwater Pool Villa'}
            atollName="Interactive 3D Lagoon & Overwater Suite Architecture"
          />
        </Suspense>
      )}
    </div>
  );
}
