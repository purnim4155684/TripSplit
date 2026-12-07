import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  MapPin,
  Pencil,
  Plus,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import type { RouteStop, TravelMode } from '../types/trip';
import { insertStopBetween, normalizeStopSequence, reorderStops } from '../utils/finance';
import { SvgJourneyMap } from './SvgJourneyMap';

interface RoutePlannerViewProps {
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
  stops,
  isEditable,
  onUpdateStops,
  onUpdateSingleStop,
  canOpenTripSettings = false,
  onOpenTripSettings,
}: RoutePlannerViewProps) {
  const ordered = [...stops].sort((a, b) => a.order - b.order);

  const [selectedStopId, setSelectedStopId] = useState<string | null>(ordered[0]?.id ?? null);
  const [insertAfterId, setInsertAfterId] = useState<string | null | undefined>(undefined);
  const [editingStopId, setEditingStopId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Form state for adding/editing a stop
  const [formName, setFormName] = useState('');
  const [formArrival, setFormArrival] = useState('');
  const [formDeparture, setFormDeparture] = useState('');
  const [formMode, setFormMode] = useState<TravelMode>('car');
  const [formNotes, setFormNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  function openInsertForm(afterId: string | null) {
    setEditingStopId(null);
    setInsertAfterId(afterId);
    setFormName('');
    setFormArrival('');
    setFormDeparture('');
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
    setFormMode(stop.travelModeFromPrev ?? 'car');
    setFormNotes(stop.notes);
    setFormError(null);
  }

  function closeForm() {
    setInsertAfterId(undefined);
    setEditingStopId(null);
    setFormError(null);
  }

  const isFormOpen = insertAfterId !== undefined || editingStopId !== null;

  useEffect(() => {
    if (!isEditable || !isFormOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        closeForm();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isEditable, isFormOpen]);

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
            durationLabel: '',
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

  return (
    <section className="space-y-6" aria-label="Multi-stop route planner">
      {/* Visualizer Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-[#18181B]">Route &amp; Multi-Stop Itinerary</h2>
          <p className="text-sm text-[#57534E]">
            Insert stops mid-route, switch travel modes per leg, and organize your journey.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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

      {/* Journey Diagram Visualizer */}
      <SvgJourneyMap
        stops={ordered}
        selectedStopId={selectedStopId}
        onSelectStop={setSelectedStopId}
        onInsertAfter={(afterId) => openInsertForm(afterId)}
        isEditable={isEditable}
      />

      {/* Add / Edit Stop Dialog Box */}
      {isEditable && isFormOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end md:items-center justify-center p-0 md:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="stop-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeForm();
          }}
        >
          <div className="bg-white w-full md:max-w-xl rounded-t-2xl md:rounded-xl border border-[#E5E2DC] max-h-[92vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E5E2DC] flex items-center justify-between gap-4">
              <div>
                <h3 id="stop-modal-title" className="text-lg font-semibold text-[#18181B]">
                  {editingStopId
                    ? `Edit Stop: ${formName || 'Route Stop'}`
                    : insertAfterId
                      ? `Insert Stop After ${ordered.find((s) => s.id === insertAfterId)?.name ?? ''}`
                      : 'Add New Route Stop'}
                </h3>
                <p className="text-xs text-[#57534E]">
                  Set stop details, travel mode, and schedule for this leg
                </p>
              </div>
              <button
                type="button"
                onClick={closeForm}
                aria-label="Close stop dialog"
                className="p-2 text-[#57534E] hover:text-[#18181B] rounded-lg min-h-[40px] min-w-[40px] flex items-center justify-center"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleSaveStop} className="overflow-y-auto p-5 space-y-4">
              {formError && (
                <div
                  className="p-3 bg-[#B91C1C]/10 border border-[#B91C1C]/30 rounded-lg text-xs font-medium text-[#B91C1C]"
                  role="alert"
                >
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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

                <div className="sm:col-span-2">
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

              <div className="pt-3 border-t border-[#E5E2DC] flex justify-end gap-2">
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
                  className="px-5 py-2 text-xs font-medium bg-[#1D4ED8] text-white rounded-lg hover:bg-[#1E3A8A] disabled:opacity-60"
                >
                  {saving ? 'Saving...' : editingStopId ? 'Save Stop Changes' : 'Insert Stop into Route'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Ordered Stop Ledger List */}
      <div className="bg-white border border-[#E5E2DC] rounded-xl divide-y divide-[#E5E2DC]">
        {ordered.map((stop, idx) => {
          const isSelected = selectedStopId === stop.id;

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
                {isEditable && (
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {idx < ordered.length - 1 && (
                      <button
                        type="button"
                        onClick={() => openInsertForm(stop.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#18181B] border border-[#E5E2DC] rounded-lg hover:bg-[#FAF9F6] transition-colors whitespace-nowrap min-h-[36px]"
                      >
                        <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Insert After</span>
                      </button>
                    )}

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
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
