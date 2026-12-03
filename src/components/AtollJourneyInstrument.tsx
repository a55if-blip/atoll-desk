import React, { useMemo, useState } from 'react';
import { ArrowRight, CheckCircle2, Compass, MessageCircle, ShieldCheck } from 'lucide-react';
import { Plate, IsoFigure, Solid, Wire, Line } from './anatomy-kit/react/draw';
import { cylinder, fitProjection, iso, ring, segment, slabOf } from './anatomy-kit/iso-kit';
import './anatomy-kit/iso.css';

const stages = [
  { id: 'discover', title: 'Discover', detail: 'Understand the resort, island, villa category and guest request.', icon: Compass, readout: '01 · Destination context connected' },
  { id: 'qualify', title: 'Qualify', detail: 'Capture the enquiry, validate details, check duplicates and keep its source and received time.', icon: MessageCircle, readout: '02 · Enquiry checked and recorded' },
  { id: 'approve', title: 'Respond', detail: 'Prepare a fact-based draft, then leave the final decision and send action with a person.', icon: ShieldCheck, readout: '03 · Human approval remains in control' },
] as const;

const projection = fitProjection(
  [[-12, -12, 0], [276, 174, 66], [130, 75, 92], [225, 130, 88]],
  760, 430, { pad: 38, azimuth: 45, elevation: 30 },
);

const base = slabOf({ x: 0, y: 0, w: 264, d: 164, r: 14 }, 0, 12, projection);
const deck = slabOf({ x: 12, y: 12, w: 240, d: 140, r: 10 }, 12, 5, projection);
const feet = [
  cylinder(16, 16, 8, -10, 10, projection, 20, 1),
  cylinder(248, 16, 8, -10, 10, projection, 20, 1),
  cylinder(16, 148, 8, -10, 10, projection, 20, 1),
  cylinder(248, 148, 8, -10, 10, projection, 20, 1),
];
const stations = [
  { x: 28, y: 48, w: 48, d: 58, h: 24, color: '#7dd3c7' },
  { x: 108, y: 48, w: 48, d: 58, h: 34, color: '#60a5fa' },
  { x: 188, y: 48, w: 48, d: 58, h: 44, color: '#fbbf72' },
].map((station) => ({
  ...station,
  body: slabOf({ x: station.x, y: station.y, w: station.w, d: station.d, r: 6 }, 17, station.h, projection),
  cap: slabOf({ x: station.x + 4, y: station.y + 4, w: station.w - 8, d: station.d - 8, r: 4 }, 17 + station.h, 4, projection),
}));

const bolts = [
  [10, 10], [132, 8], [254, 10], [10, 154], [132, 156], [254, 154],
  [88, 20], [176, 20], [88, 142], [176, 142],
] as const;
const boltPaths = bolts.map(([x, y]) => cylinder(x, y, 2.7, 17, 2.2, projection, 12, 0.5));
const dial = cylinder(232, 126, 16, 17, 5, projection, 36, 1.5);
const dialRing = ring(232, 126, 11, 22.5, projection, 48);
const stationCenters = stations.map((station) => iso([station.x + station.w / 2, station.y + station.d / 2, 18 + station.h], projection));
const topRails = [
  segment([78, 76, 24], [108, 76, 24], projection),
  segment([158, 76, 24], [188, 76, 24], projection),
  segment([76, 34, 18], [188, 34, 18], projection),
];

export function AtollJourneyInstrument() {
  const [active, setActive] = useState(0);
  const selected = stages[active];
  const SelectedIcon = selected.icon;
  const stageDescription = useMemo(() => selected.detail, [selected.detail]);

  return (
    <div className="rounded-[26px] border border-white/10 bg-[#0b2831] p-4 sm:p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[.2em] text-teal-200">Anatomy · interactive system instrument</p>
          <h3 className="mt-2 font-display text-xl font-semibold text-white">One journey, three connected stations</h3>
        </div>
        <span className="rounded-full border border-teal-200/20 px-3 py-1 text-[10px] uppercase tracking-[.15em] text-teal-100">Explore the mechanism</span>
      </div>
      <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#081d25]">
        <div className="iso" data-theme="dark">
          <Plate
            fig="Fig 01"
            title="Atoll operations instrument"
            hint="Select a station below"
            readout={selected.readout}
            keys={[
              { mark: 'raised', label: 'Connected operating modules' },
              { mark: 'lit', label: 'Selected stage' },
              { mark: 'edge', label: 'Information handoff' },
            ]}
            caption="A physical metaphor for the Atoll Desk journey: destination context feeds enquiry operations, and a human review point controls the final response."
          >
            <IsoFigure width={760} height={430} label="Isometric Atoll Desk instrument with three raised stations connected by signal rails">
              <Solid paths={base} tone="lo" />
              {feet.map((part, i) => <Solid key={'foot-' + i} paths={part} tone="mid" />)}
              <Solid paths={deck} tone="hi" />
              {stations.map((station, i) => (
                <g key={stages[i].id} opacity={active === i ? 1 : 0.78}>
                  <Solid paths={station.body} tone={active === i ? 'hi' : 'mid'} lit={active === i} />
                  <Solid paths={station.cap} tone="hi" crease="faint" />
                  <path d={ring(station.x + station.w / 2, station.y + station.d / 2, 5.5, 22 + station.h, projection)} fill="none" stroke={station.color} strokeWidth="2.4" />
                  <circle cx={stationCenters[i][0]} cy={stationCenters[i][1] - 14} r="3.4" fill={station.color} />
                  <circle cx={stationCenters[i][0]} cy={stationCenters[i][1] - 14} r="7" fill="none" stroke={station.color} strokeOpacity=".4" />
                </g>
              ))}
              {boltPaths.map((part, i) => <Solid key={'bolt-' + i} paths={part} tone="lo" crease="none" />)}
              <Solid paths={dial} tone="hi" />
              <path d={dialRing} fill="none" stroke="#b8f2e4" strokeWidth="1.5" />
              {Array.from({ length: 12 }, (_, i) => {
                const a = (Math.PI * 2 * i) / 12;
                return <Line key={'tick-' + i} d={segment([232 + Math.cos(a) * 8.2, 126 + Math.sin(a) * 8.2, 23], [232 + Math.cos(a) * 10.2, 126 + Math.sin(a) * 10.2, 23], projection)} tone="mid" />;
              })}
              <path d={segment([232, 126, 24], [232 + (active === 0 ? 5 : active === 1 ? 1 : -5), 126 - 5, 24], projection)} fill="none" stroke="#fbbf72" strokeWidth="2.5" strokeLinecap="round" />
              <Wire from={stationCenters[0]} to={stationCenters[1]} tone="blue" flow />
              <Wire from={stationCenters[1]} to={stationCenters[2]} tone="green" flow />
              <path d={topRails[2]} fill="none" stroke="#94a3b8" strokeWidth="1.5" strokeDasharray="3 5" />
              {stations.map((station, i) => {
                const point = iso([station.x + station.w / 2, station.y + station.d + 8, 19], projection);
                return <g key={'mark-' + i}><circle cx={point[0]} cy={point[1]} r="4" fill={active === i ? '#5eead4' : '#64748b'} /><circle cx={point[0]} cy={point[1]} r="8" fill="none" stroke={active === i ? '#5eead4' : '#64748b'} strokeOpacity=".35" /></g>;
              })}
              <text x="74" y="346" fill="#a5f3e6" fontSize="12" fontFamily="ui-monospace, monospace">01 / DESTINATION</text>
              <text x="308" y="346" fill="#bfdbfe" fontSize="12" fontFamily="ui-monospace, monospace">02 / ENQUIRY</text>
              <text x="542" y="346" fill="#fed7aa" fontSize="12" fontFamily="ui-monospace, monospace">03 / APPROVAL</text>
            </IsoFigure>
          </Plate>
        </div>
      </div>
      <div className="mt-4 grid gap-2 sm:grid-cols-3">
        {stages.map((stage, index) => {
          const Icon = stage.icon;
          const isActive = index === active;
          return (
            <button key={stage.id} type="button" onClick={() => setActive(index)} aria-pressed={isActive} className={'rounded-xl border p-3 text-left transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-200 ' + (isActive ? 'border-teal-200/50 bg-teal-200/10' : 'border-white/10 bg-white/[.025] hover:bg-white/[.06]')}>
              <span className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-sm font-semibold text-white"><Icon size={15} className="text-teal-200" />{stage.title}</span>
                {isActive ? <CheckCircle2 size={15} className="text-teal-200" /> : <ArrowRight size={14} className="text-slate-500" />}
              </span>
              <span className="mt-2 block text-xs leading-5 text-slate-400">{stage.detail}</span>
            </button>
          );
        })}
      </div>
      <div className="mt-4 rounded-xl border border-teal-200/15 bg-teal-200/[.06] p-4" aria-live="polite">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[.15em] text-teal-100"><SelectedIcon size={14} /> {selected.title} stage</div>
        <p className="mt-2 text-sm leading-6 text-slate-300">{stageDescription}</p>
      </div>
    </div>
  );
}

export default AtollJourneyInstrument;
