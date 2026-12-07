import { Bike, Bus, Car, Footprints, Plane, Plus, Train } from 'lucide-react';
import type { RouteStop, TravelMode } from '../types/trip';

interface SvgJourneyMapProps {
  stops: RouteStop[];
  selectedStopId: string | null;
  onSelectStop: (stopId: string) => void;
  onInsertAfter: (afterStopId: string) => void;
  isEditable: boolean;
}

const MODE_LABELS: Record<TravelMode, string> = {
  car: 'Car / Cab',
  bus: 'Bus',
  train: 'Train',
  flight: 'Flight',
  bike: 'Bike',
  walk: 'Walk',
};

function ModeIcon({ mode }: { mode: TravelMode }) {
  const cls = 'w-3.5 h-3.5 text-[#1D4ED8]';
  switch (mode) {
    case 'train':
      return <Train className={cls} aria-hidden="true" />;
    case 'bus':
      return <Bus className={cls} aria-hidden="true" />;
    case 'flight':
      return <Plane className={cls} aria-hidden="true" />;
    case 'bike':
      return <Bike className={cls} aria-hidden="true" />;
    case 'walk':
      return <Footprints className={cls} aria-hidden="true" />;
    default:
      return <Car className={cls} aria-hidden="true" />;
  }
}

export function SvgJourneyMap({
  stops,
  selectedStopId,
  onSelectStop,
  onInsertAfter,
  isEditable,
}: SvgJourneyMapProps) {
  if (stops.length === 0) {
    return (
      <div className="bg-white border border-[#E5E2DC] rounded-xl p-8 text-center text-sm text-[#57534E]">
        No route stops added yet.
      </div>
    );
  }

  const ordered = [...stops].sort((a, b) => a.order - b.order);
  const stepWidth = 220;
  const paddingX = 90;
  const svgWidth = Math.max(760, paddingX * 2 + Math.max(0, ordered.length - 1) * stepWidth);
  const svgHeight = 236;

  const points = ordered.map((stop, idx) => {
    const x = paddingX + idx * stepWidth;
    const y = idx % 2 === 0 ? 94 : 142;
    return { stop, x, y, idx };
  });

  return (
    <div
      className="bg-white border border-[#E5E2DC] rounded-xl overflow-hidden"
      data-testid="svg-journey-map"
    >
      <div className="px-5 py-3.5 border-b border-[#E5E2DC] flex items-center justify-between gap-4">
        <div>
          <h3 className="text-sm font-semibold text-[#18181B]">Journey Route Diagram</h3>
          <p className="text-xs text-[#57534E]">
            {ordered.length} stops · Click any stop to inspect notes or insert a mid-route stop
          </p>
        </div>
        <span className="text-xs font-mono tabular-nums text-[#57534E] whitespace-nowrap">
          {ordered[0]?.name} → {ordered[ordered.length - 1]?.name}
        </span>
      </div>

      <div className="overflow-x-auto px-2 py-4">
        <div style={{ minWidth: `${svgWidth}px` }} className="relative">
          <svg
            viewBox={`0 0 ${svgWidth} ${svgHeight}`}
            className="w-full h-[236px] select-none"
            role="img"
            aria-label="Multi-stop trip route diagram"
          >
            {/* Subtle archival grid lines */}
            <line x1="24" y1="44" x2={svgWidth - 24} y2="44" stroke="#F0EDE6" strokeWidth="1" />
            <line x1="24" y1="118" x2={svgWidth - 24} y2="118" stroke="#F0EDE6" strokeWidth="1" strokeDasharray="4 4" />
            <line x1="24" y1="192" x2={svgWidth - 24} y2="192" stroke="#F0EDE6" strokeWidth="1" />

            {/* Connecting curved route legs */}
            {points.slice(1).map((curr, legIdx) => {
              const prev = points[legIdx];
              const midX = (prev.x + curr.x) / 2;
              const d = `M ${prev.x} ${prev.y} C ${midX} ${prev.y}, ${midX} ${curr.y}, ${curr.x} ${curr.y}`;
              return (
                <g key={`leg-${prev.stop.id}-${curr.stop.id}`}>
                  <path
                    d={d}
                    fill="none"
                    stroke="#CBD5E1"
                    strokeWidth="2.5"
                    strokeDasharray={curr.stop.travelModeFromPrev === 'flight' ? '6 5' : undefined}
                  />
                </g>
              );
            })}

            {/* Stop nodes */}
            {points.map(({ stop, x, y, idx }) => {
              const isSelected = selectedStopId === stop.id;
              const isEndpoint = idx === 0 || idx === points.length - 1;
              return (
                <g
                  key={stop.id}
                  onClick={() => onSelectStop(stop.id)}
                  className="cursor-pointer"
                >
                  <circle
                    cx={x}
                    cy={y}
                    r={isSelected ? 20 : 16}
                    fill={isSelected ? '#1D4ED8' : isEndpoint ? '#18181B' : '#FFFFFF'}
                    stroke={isSelected ? '#1E3A8A' : '#18181B'}
                    strokeWidth="2"
                  />
                  <text
                    x={x}
                    y={y + 4}
                    textAnchor="middle"
                    className="font-mono text-[11px] font-semibold"
                    fill={isSelected || isEndpoint ? '#FFFFFF' : '#18181B'}
                  >
                    {idx + 1}
                  </text>
                  <text
                    x={x}
                    y={y > 118 ? y + 38 : y - 42}
                    textAnchor="middle"
                    className="text-[13px] font-semibold"
                    fill="#18181B"
                  >
                    {stop.name.length > 18 ? `${stop.name.slice(0, 16)}…` : stop.name}
                  </text>
                  <text
                    x={x}
                    y={y > 118 ? y + 54 : y - 27}
                    textAnchor="middle"
                    className="text-[11px]"
                    fill="#57534E"
                  >
                    {stop.durationLabel || (idx === 0 ? 'Origin' : idx === points.length - 1 ? 'Destination' : 'Stop')}
                  </text>
                </g>
              );
            })}
          </svg>

          {/* Interactive HTML overlay for travel mode labels & mid-route insert buttons */}
          <div className="absolute inset-0 pointer-events-none">
            {points.slice(1).map((curr, legIdx) => {
              const prev = points[legIdx];
              const leftPct = (((prev.x + curr.x) / 2) / svgWidth) * 100;
              const mode = curr.stop.travelModeFromPrev ?? 'car';
              return (
                <div
                  key={`overlay-${prev.stop.id}`}
                  style={{ left: `${leftPct}%`, top: '50%' }}
                  className="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center gap-1 pointer-events-auto"
                >
                  <div className="flex items-center gap-1.5 bg-[#FAF9F6] border border-[#E5E2DC] rounded-md px-2 py-1 text-[11px] font-medium text-[#18181B]">
                    <ModeIcon mode={mode} />
                    <span>{MODE_LABELS[mode]}</span>
                  </div>
                  {isEditable && (
                    <button
                      type="button"
                      onClick={() => onInsertAfter(prev.stop.id)}
                      title={`Insert stop between ${prev.stop.name} and ${curr.stop.name}`}
                      aria-label={`Insert stop between ${prev.stop.name} and ${curr.stop.name}`}
                      className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-[#1D4ED8] bg-white border border-[#E5E2DC] rounded hover:border-[#1D4ED8] transition-colors whitespace-nowrap"
                    >
                      <Plus className="w-3 h-3" aria-hidden="true" />
                      <span>Insert</span>
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
