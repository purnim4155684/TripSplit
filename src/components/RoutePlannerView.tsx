import { useState, type FormEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Compass,
  MapPin,
  Pencil,
  Plus,
  Settings,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { RouteStop, StopSuggestion, TravelMode } from '../types/trip';
import { insertStopBetween, normalizeStopSequence, reorderStops } from '../utils/finance';
import { SvgJourneyMap } from './SvgJourneyMap';
import { GoogleMapsRouteView } from './GoogleMapsRouteView';

interface RoutePlannerViewProps {
  tripName: string;
  stops: RouteStop[];
  isEditable: boolean;
  onUpdateStops: (nextStops: RouteStop[], removedStopIds?: string[]) => Promise<void> | void;
  onUpdateSingleStop?: (
    stopId: string,
    patch: Partial<
      Pick<
        RouteStop,
        'name' | 'arrivalAt' | 'departureAt' | 'durationLabel' | 'travelModeFromPrev' | 'notes'
      >
    >,
  ) => Promise<void> | void;
  canOpenTripSettings?: boolean;
  onOpenTripSettings?: () => void;
}

const TRAVEL_MODES: Array<{ value: TravelMode; label: string }> = [
  { value: 'car', label: 'Car / Cab' },
  { value: 'train', label: 'Train' },
  { value: 'bus', label: 'Bus' },
  { value: 'flight', label: 'Flight' },
  { value: 'bike', label: 'Bike / Two-wheeler' },
  { value: 'walk', label: 'Walking' },
];

export function RoutePlannerView({
  tripName,
  stops,
  isEditable,
  onUpdateStops,
  onUpdateSingleStop,
  canOpenTripSettings = false,
  onOpenTripSettings,
}: RoutePlannerViewProps) {
  const ordered = [...stops].sort((a, b) => a.order - b.order);

  const hasGoogleMapsKey = Boolean(
    import.meta.env.VITE_GOOGLE_MAPS_API_KEY &&
      import.meta.env.VITE_GOOGLE_MAPS_API_KEY !== 'MY_GOOGLE_MAPS_API_KEY',
  );
  const [mapView, setMapView] = useState<'svg' | 'gmaps'>(hasGoogleMapsKey ? 'gmaps' : 'svg');
  const [selectedStopId, setSelectedStopId] = useState<string | null>(ordered[0]?.id ?? null);
  const [insertAfterId, setInsertAfterId] = useState<string | null | undefined>(undefined);
  const [editingStopId, setEditingStopId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Form state for adding/editing a stop
  const [formName, setFormName] = useState('');
  const [formArrival, setFormArrival] = useState('');
  const [formDeparture, setFormDeparture] = useState('');
  const [formDuration, setFormDuration] = useState('');
  const [formMode, setFormMode] = useState<TravelMode>('car');
  const [formNotes, setFormNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  // AI Stop Suggestions state keyed by stopId
  const [suggestions, setSuggestions] = useState<Record<string, StopSuggestion>>({});
  const [suggestionLoadingId, setSuggestionLoadingId] = useState<string | null>(null);
  const [suggestionError, setSuggestionError] = useState<Record<string, string>>({});

  function openInsertForm(afterId: string | null) {
    setEditingStopId(null);
    setInsertAfterId(afterId);
    setFormName('');
    setFormArrival('');
    setFormDeparture('');
    setFormDuration('4 hrs');
    setFormMode('car');
    setFormNotes('');
    setFormError(null);
  }

  function openEditForm(stop: RouteStop) {
    setInsertAfterId(undefined);
    setEditingStopId(stop.id);
    setFormName(stop.name);
    setFormArrival(stop.arrivalAt);
    setFormDeparture(stop.departureAt);
    setFormDuration(stop.durationLabel);
    setFormMode(stop.travelModeFromPrev ?? 'car');
    setFormNotes(stop.notes);
    setFormError(null);
  }

  function closeForm() {
    setInsertAfterId(undefined);
    setEditingStopId(null);
    setFormError(null);
  }

  async function handleSaveStop(e: FormEvent) {
    e.preventDefault();
    if (!formName.trim()) {
      setFormError('Stop name is required.');
      return;
    }

    setSaving(true);
    try {
      if (editingStopId) {
        const targetStop = ordered.find((s) => s.id === editingStopId);
        const patch = {
          name: formName.trim(),
          arrivalAt: formArrival,
          departureAt: formDeparture,
          durationLabel: formDuration.trim(),
          travelModeFromPrev: targetStop?.order === 0 ? null : formMode,
          notes: formNotes.trim(),
        };
        if (onUpdateSingleStop) {
          await onUpdateSingleStop(editingStopId, patch);
        } else {
          const updated = ordered.map((s) =>
            s.id === editingStopId ? { ...s, ...patch } : s,
          );
          await onUpdateStops(normalizeStopSequence(updated));
        }
        setSelectedStopId(editingStopId);
      } else if (insertAfterId !== undefined) {
        const newId = `stop_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
        const next = insertStopBetween(
          ordered,
          {
            id: newId,
            name: formName.trim(),
            arrivalAt: formArrival,
            departureAt: formDeparture,
            durationLabel: formDuration.trim() || 'Stopover',
            travelModeFromPrev: formMode,
            notes: formNotes.trim(),
            lat: null,
            lng: null,
          },
          insertAfterId,
        );
        await onUpdateStops(next);
        setSelectedStopId(newId);
      }
      closeForm();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save stop.');
    } finally {
      setSaving(false);
    }
  }

  async function handleModeChange(stopId: string, nextMode: TravelMode) {
    if (onUpdateSingleStop) {
      await onUpdateSingleStop(stopId, { travelModeFromPrev: nextMode });
      return;
    }
    const updated = ordered.map((s) =>
      s.id === stopId ? { ...s, travelModeFromPrev: nextMode } : s,
    );
    await onUpdateStops(normalizeStopSequence(updated));
  }

  async function handleMove(index: number, delta: -1 | 1) {
    const target = index + delta;
    if (target < 0 || target >= ordered.length) return;
    await onUpdateStops(reorderStops(ordered, index, target));
  }

  async function handleDeleteStop(stopId: string) {
    if (ordered.length <= 2) return;
    const remaining = ordered.filter((s) => s.id !== stopId);
    await onUpdateStops(normalizeStopSequence(remaining), [stopId]);
    if (selectedStopId === stopId) {
      setSelectedStopId(remaining[0]?.id ?? null);
    }
  }

  async function handleFetchSuggestions(stop: RouteStop, index: number) {
    const prevStop = index > 0 ? ordered[index - 1] : null;
    setSuggestionLoadingId(stop.id);
    setSuggestionError((prev) => {
      const next = { ...prev };
      delete next[stop.id];
      return next;
    });

    try {
      const res = await fetch('/api/ai/stop-suggestions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stopName: stop.name,
          prevStopName: prevStop?.name ?? null,
          travelMode: stop.travelModeFromPrev ?? 'car',
          tripName,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not load travel suggestions.');
      }
      setSuggestions((prev) => ({ ...prev, [stop.id]: data as StopSuggestion }));
    } catch (err) {
      setSuggestionError((prev) => ({
        ...prev,
        [stop.id]: err instanceof Error ? err.message : 'Suggestions unavailable.',
      }));
    } finally {
      setSuggestionLoadingId(null);
    }
  }

  const isFormOpen = insertAfterId !== undefined || editingStopId !== null;

  return (
    <section className="space-y-6" aria-label="Multi-stop route planner">
      {/* Visualizer Header & Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-[#18181B]">Route &amp; Multi-Stop Itinerary</h2>
          <p className="text-sm text-[#57534E]">
            Insert stops mid-route, switch travel modes per leg, or inspect geographic routing.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center p-1 bg-white border border-[#E5E2DC] rounded-lg">
            <button
              type="button"
              onClick={() => setMapView('gmaps')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                mapView === 'gmaps'
                  ? 'bg-[#18181B] text-white'
                  : 'text-[#57534E] hover:text-[#18181B]'
              }`}
            >
              Google Maps
            </button>
            <button
              type="button"
              onClick={() => setMapView('svg')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                mapView === 'svg'
                  ? 'bg-[#18181B] text-white'
                  : 'text-[#57534E] hover:text-[#18181B]'
              }`}
            >
              Journey Diagram
            </button>
          </div>

          {canOpenTripSettings && onOpenTripSettings && (
            <button
              type="button"
              onClick={onOpenTripSettings}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#18181B] bg-white border border-[#E5E2DC] rounded-lg hover:bg-[#FAF9F6] transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
            >
              <Settings className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Trip Settings</span>
            </button>
          )}

          {isEditable && (
            <button
              type="button"
              onClick={() => openInsertForm(ordered[ordered.length - 1]?.id ?? null)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#1D4ED8] text-white rounded-lg hover:bg-[#1E3A8A] transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Add Stop</span>
            </button>
          )}
        </div>
      </div>

      {/* Map / Route Visualizer */}
      {mapView === 'svg' ? (
        <SvgJourneyMap
          stops={ordered}
          selectedStopId={selectedStopId}
          onSelectStop={setSelectedStopId}
          onInsertAfter={(afterId) => openInsertForm(afterId)}
          isEditable={isEditable}
        />
      ) : (
        <GoogleMapsRouteView stops={ordered} />
      )}

      {/* Inline Add / Edit Stop Form */}
      {isFormOpen && (
        <form
          onSubmit={handleSaveStop}
          className="bg-white border border-[#1D4ED8]/40 rounded-xl p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-4 border-b border-[#E5E2DC] pb-3">
            <h3 className="text-base font-semibold text-[#18181B]">
              {editingStopId
                ? `Edit Stop: ${formName}`
                : insertAfterId
                  ? `Insert Stop After ${ordered.find((s) => s.id === insertAfterId)?.name ?? ''}`
                  : 'Add New Route Stop'}
            </h3>
            <button
              type="button"
              onClick={closeForm}
              className="text-xs font-medium text-[#57534E] hover:text-[#18181B] px-2 py-1"
            >
              Cancel
            </button>
          </div>

          {formError && (
            <p className="text-xs font-medium text-[#B91C1C]" role="alert">
              {formError}
            </p>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label htmlFor="stop-name" className="block text-xs font-medium text-[#57534E] mb-1">
                City or Stop Name
              </label>
              <input
                id="stop-name"
                type="text"
                required
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                placeholder="e.g. Ajmer"
                className="w-full px-3 py-2 text-sm bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>

            <div>
              <label htmlFor="stop-mode" className="block text-xs font-medium text-[#57534E] mb-1">
                Travel Mode to Reach Here
              </label>
              <select
                id="stop-mode"
                value={formMode}
                onChange={(e) => setFormMode(e.target.value as TravelMode)}
                disabled={editingStopId === ordered[0]?.id}
                className="w-full px-3 py-2 text-sm bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8] disabled:opacity-50"
              >
                {TRAVEL_MODES.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="stop-duration" className="block text-xs font-medium text-[#57534E] mb-1">
                Planned Stay Duration
              </label>
              <input
                id="stop-duration"
                type="text"
                value={formDuration}
                onChange={(e) => setFormDuration(e.target.value)}
                placeholder="e.g. 2 nights or 4 hrs"
                className="w-full px-3 py-2 text-sm bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>

            <div>
              <label htmlFor="stop-arrival" className="block text-xs font-medium text-[#57534E] mb-1">
                Arrival Date &amp; Time
              </label>
              <input
                id="stop-arrival"
                type="datetime-local"
                value={formArrival.slice(0, 16)}
                onChange={(e) => setFormArrival(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>

            <div>
              <label htmlFor="stop-departure" className="block text-xs font-medium text-[#57534E] mb-1">
                Departure Date &amp; Time
              </label>
              <input
                id="stop-departure"
                type="datetime-local"
                value={formDeparture.slice(0, 16)}
                onChange={(e) => setFormDeparture(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>

            <div>
              <label htmlFor="stop-notes" className="block text-xs font-medium text-[#57534E] mb-1">
                Notes
              </label>
              <input
                id="stop-notes"
                type="text"
                value={formNotes}
                onChange={(e) => setFormNotes(e.target.value)}
                placeholder="Check-in details, landmarks..."
                className="w-full px-3 py-2 text-sm bg-[#FAF9F6] border border-[#E5E2DC] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={closeForm}
              className="px-4 py-2 text-xs font-medium text-[#57534E] border border-[#E5E2DC] rounded-lg hover:text-[#18181B]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-xs font-medium bg-[#1D4ED8] text-white rounded-lg hover:bg-[#1E3A8A] disabled:opacity-60"
            >
              {saving ? 'Saving...' : editingStopId ? 'Save Stop Changes' : 'Insert Stop into Route'}
            </button>
          </div>
        </form>
      )}

      {/* Ordered Stop Ledger List */}
      <div className="bg-white border border-[#E5E2DC] rounded-xl divide-y divide-[#E5E2DC]">
        {ordered.map((stop, idx) => {
          const isSelected = selectedStopId === stop.id;
          const stopSug = suggestions[stop.id];
          const sugErr = suggestionError[stop.id];
          const isLoadingSug = suggestionLoadingId === stop.id;

          return (
            <div
              key={stop.id}
              className={`p-5 transition-colors ${isSelected ? 'bg-[#FAF9F6]/80' : 'bg-white'}`}
            >
              <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
                <div className="space-y-1.5 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#57534E]">
                    <span className="font-mono tabular-nums font-semibold text-[#18181B]">
                      Stop {idx + 1}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="capitalize">
                      {stop.type === 'origin'
                        ? 'Origin'
                        : stop.type === 'destination'
                          ? 'Destination'
                          : 'Intermediate Stop'}
                    </span>
                    {stop.durationLabel && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{stop.durationLabel}</span>
                      </>
                    )}
                    {stop.arrivalAt && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          Arr {stop.arrivalAt.replace('T', ' ').slice(0, 16)}
                        </span>
                      </>
                    )}
                    {stop.departureAt && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          Dep {stop.departureAt.replace('T', ' ').slice(0, 16)}
                        </span>
                      </>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <MapPin className="w-4 h-4 text-[#1D4ED8] shrink-0" aria-hidden="true" />
                    <h3 className="text-lg font-semibold text-[#18181B]">{stop.name}</h3>
                  </div>

                  {stop.notes && (
                    <p className="text-sm text-[#57534E] leading-relaxed pl-6">{stop.notes}</p>
                  )}

                  {/* Leg travel mode control for stops after origin */}
                  {idx > 0 && (
                    <div className="pl-6 pt-2 flex flex-wrap items-center gap-3">
                      <label
                        htmlFor={`leg-mode-${stop.id}`}
                        className="text-xs text-[#57534E]"
                      >
                        From {ordered[idx - 1].name} via:
                      </label>
                      <select
                        id={`leg-mode-${stop.id}`}
                        value={stop.travelModeFromPrev ?? 'car'}
                        disabled={!isEditable}
                        onChange={(e) => handleModeChange(stop.id, e.target.value as TravelMode)}
                        className="px-2.5 py-1 text-xs font-medium bg-[#FAF9F6] border border-[#E5E2DC] rounded-md text-[#18181B] focus:outline-none focus:border-[#1D4ED8] disabled:opacity-60"
                      >
                        {TRAVEL_MODES.map((m) => (
                          <option key={m.value} value={m.value}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>

                {/* Action buttons */}
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleFetchSuggestions(stop, idx)}
                    disabled={isLoadingSug}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#1D4ED8] border border-[#E5E2DC] rounded-lg hover:border-[#1D4ED8] transition-colors whitespace-nowrap min-h-[36px]"
                  >
                    <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{isLoadingSug ? 'Loading tips...' : 'Local Tips'}</span>
                  </button>

                  {isEditable && idx < ordered.length - 1 && (
                    <button
                      type="button"
                      onClick={() => openInsertForm(stop.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#18181B] border border-[#E5E2DC] rounded-lg hover:bg-[#FAF9F6] transition-colors whitespace-nowrap min-h-[36px]"
                    >
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Insert After</span>
                    </button>
                  )}

                  {isEditable && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleMove(idx, -1)}
                        disabled={idx === 0}
                        aria-label={`Move ${stop.name} earlier`}
                        className="p-2 text-[#57534E] border border-[#E5E2DC] rounded-lg hover:text-[#18181B] disabled:opacity-30 min-h-[36px] min-w-[36px] flex items-center justify-center"
                      >
                        <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMove(idx, 1)}
                        disabled={idx === ordered.length - 1}
                        aria-label={`Move ${stop.name} later`}
                        className="p-2 text-[#57534E] border border-[#E5E2DC] rounded-lg hover:text-[#18181B] disabled:opacity-30 min-h-[36px] min-w-[36px] flex items-center justify-center"
                      >
                        <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditForm(stop)}
                        aria-label={`Edit ${stop.name}`}
                        className="p-2 text-[#57534E] border border-[#E5E2DC] rounded-lg hover:text-[#18181B] min-h-[36px] min-w-[36px] flex items-center justify-center"
                      >
                        <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                      {ordered.length > 2 && (
                        <button
                          type="button"
                          onClick={() => handleDeleteStop(stop.id)}
                          aria-label={`Delete ${stop.name}`}
                          className="p-2 text-[#57534E] border border-[#E5E2DC] rounded-lg hover:text-[#B91C1C] min-h-[36px] min-w-[36px] flex items-center justify-center"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>

              {/* AI Stop Suggestions Display */}
              {sugErr && (
                <p className="mt-3 pl-6 text-xs text-[#B91C1C]" role="alert">
                  {sugErr}
                </p>
              )}

              {stopSug && (
                <div className="mt-4 ml-6 pt-3 border-t border-[#E5E2DC] grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                  <div>
                    <div className="font-semibold text-[#18181B] flex items-center gap-1.5 mb-1">
                      <Compass className="w-3.5 h-3.5 text-[#1D4ED8]" aria-hidden="true" />
                      <span>Places to Visit</span>
                    </div>
                    <ul className="space-y-1 text-[#57534E]">
                      {stopSug.placesToVisit.map((p, i) => (
                        <li key={i}>• {p}</li>
                      ))}
                    </ul>
                  </div>

                  <div>
                    <div className="font-semibold text-[#18181B] mb-1">Local Food to Try</div>
                    <ul className="space-y-1 text-[#57534E]">
                      {stopSug.localFood.map((f, i) => (
                        <li key={i}>• {f}</li>
                      ))}
                    </ul>
                  </div>

                  <div className="space-y-1">
                    <div className="font-semibold text-[#18181B]">
                      Leg Time: <span className="font-mono">{stopSug.estimatedLegDuration}</span>
                    </div>
                    <p className="text-[#57534E] leading-relaxed">{stopSug.travelTip}</p>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
