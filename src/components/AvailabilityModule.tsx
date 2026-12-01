import React, { useState } from 'react';
import { ValidatedForm } from './ValidatedForm';
import { ShieldAlert, CheckCircle2, Ban, Clock, HelpCircle } from 'lucide-react';
import { AvailabilityRecord, AvailabilityState, Property } from '../types/atoll';
import { AVAILABILITY_DATES } from '../data/seedData';
import { REFERENCE_TODAY } from '../engine/atollEngine';

interface AvailabilityModuleProps {
  properties: Property[];
  availability: AvailabilityRecord[];
  onUpdateAvailability: (record: AvailabilityRecord) => void;
}

const STATE_META: Record<
  AvailabilityState,
  { label: string; short: string; cellClass: string; textClass: string }
> = {
  Available: {
    label: 'Available — Positively confirmed by authorized source',
    short: 'AVAIL',
    cellClass: 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100',
    textClass: 'text-emerald-700',
  },
  Restricted: {
    label: 'Restricted — Documented min-stay or blackout rule',
    short: 'RESTR',
    cellClass: 'bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100',
    textClass: 'text-amber-700',
  },
  'Stop Sale': {
    label: 'Stop Sale — Supplier confirmed closure (blocks quoting)',
    short: 'STOP',
    cellClass: 'bg-red-50 border-red-200 text-red-800 hover:bg-red-100',
    textClass: 'text-red-700',
  },
  Unknown: {
    label: 'Unknown — No authorized evidence (never treated as available)',
    short: 'UNKN',
    cellClass: 'bg-slate-100 border-slate-300 text-slate-700 hover:bg-slate-200',
    textClass: 'text-slate-600',
  },
  Expired: {
    label: 'Expired — Prior evidence stale, requires revalidation',
    short: 'EXPR',
    cellClass: 'bg-orange-50 border-orange-200 text-orange-800 hover:bg-orange-100',
    textClass: 'text-orange-700',
  },
};

export function AvailabilityModule({
  properties,
  availability,
  onUpdateAvailability,
}: AvailabilityModuleProps) {
  const [selectedCell, setSelectedCell] = useState<AvailabilityRecord | null>(
    availability.find((a) => a.state === 'Stop Sale') || availability[0] || null
  );
  const [editState, setEditState] = useState<AvailabilityState>(
    selectedCell?.state || 'Available'
  );
  const [editSource, setEditSource] = useState(
    selectedCell?.source || 'Authorized Supplier Bulletin'
  );
  const [editNote, setEditNote] = useState(selectedCell?.restrictionNote || '');
  const [editMinStay, setEditMinStay] = useState<string>(
    selectedCell?.minStayNights ? String(selectedCell.minStayNights) : ''
  );

  const selectRecord = (rec: AvailabilityRecord) => {
    setSelectedCell(rec);
    setEditState(rec.state);
    setEditSource(rec.source);
    setEditNote(rec.restrictionNote || '');
    setEditMinStay(rec.minStayNights ? String(rec.minStayNights) : '');
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCell) return;
    const updated: AvailabilityRecord = {
      ...selectedCell,
      state: editState,
      source: editSource.trim() || 'Authorized Supplier Bulletin',
      verifiedAt: editState === 'Unknown' ? 'Unverified' : REFERENCE_TODAY,
      restrictionNote: editNote.trim() || undefined,
      minStayNights:
        editState === 'Restricted' && editMinStay
          ? Math.max(1, Number(editMinStay))
          : undefined,
    };
    onUpdateAvailability(updated);
    setSelectedCell(updated);
  };

  // Build rows of (property, room) that have availability tracking
  const trackedRows = properties.flatMap((prop) =>
    prop.rooms
      .filter((room) =>
        availability.some(
          (a) => a.propertyId === prop.id && a.roomCategoryId === room.id
        )
      )
      .map((room) => ({ prop, room }))
  );

  const stateCounts: Record<AvailabilityState, number> = {
    Available: availability.filter((a) => a.state === 'Available').length,
    Restricted: availability.filter((a) => a.state === 'Restricted').length,
    'Stop Sale': availability.filter((a) => a.state === 'Stop Sale').length,
    Unknown: availability.filter((a) => a.state === 'Unknown').length,
    Expired: availability.filter((a) => a.state === 'Expired').length,
  };

  return (
    <div className="space-y-8">
      {/* Five-State Policy Summary */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-slate-900">
              Wave 5 — Five-State Availability & Stop-Sale Engine (PR #22)
            </h2>
            <p className="text-xs text-slate-600 max-w-3xl">
              Critical platform invariant: absence of a stop-sale notification never establishes
              availability. Only positive, authorized supplier evidence transitions a room-night
              into <span className="font-medium text-emerald-700">Available</span>.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-2 border-t border-slate-100">
          {(Object.keys(STATE_META) as AvailabilityState[]).map((st) => (
            <div key={st} className="space-y-0.5">
              <p className={`text-xs font-semibold ${STATE_META[st].textClass}`}>
                {st}
              </p>
              <p className="font-mono tabular-nums text-xl font-bold text-slate-900">
                {stateCounts[st]}
              </p>
              <p className="text-[11px] text-slate-500">room-nights</p>
            </div>
          ))}
        </div>
      </section>

      {/* Matrix + Provenance Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <section className="xl:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-6 border-b border-slate-200 flex items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Date-Specific Room Category Matrix
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Select any room-night cell to inspect authorized provenance or record a supplier stop-sale
              </p>
            </div>
            <span className="text-xs font-mono text-slate-500">
              Dec 10 – Dec 17, 2026
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-3 px-5 min-w-[220px]">Property & Category</th>
                  {AVAILABILITY_DATES.map((d) => (
                    <th key={d} className="py-3 px-2 text-center font-mono tabular-nums">
                      {d.slice(5)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {trackedRows.map(({ prop, room }) => (
                  <tr key={`${prop.id}-${room.id}`}>
                    <td className="py-3.5 px-5">
                      <p className="font-medium text-slate-900">{prop.name}</p>
                      <p className="text-xs text-slate-500">{room.name}</p>
                    </td>
                    {AVAILABILITY_DATES.map((date) => {
                      const rec = availability.find(
                        (a) =>
                          a.propertyId === prop.id &&
                          a.roomCategoryId === room.id &&
                          a.date === date
                      );
                      if (!rec) {
                        return (
                          <td key={date} className="p-1.5 text-center text-xs text-slate-400">
                            —
                          </td>
                        );
                      }
                      const meta = STATE_META[rec.state];
                      const isSelected = selectedCell?.id === rec.id;
                      return (
                        <td key={date} className="p-1.5 text-center">
                          <button
                            type="button"
                            onClick={() => selectRecord(rec)}
                            className={`w-full py-2 px-1.5 rounded-md border text-[11px] font-mono font-semibold transition-colors ${
                              meta.cellClass
                            } ${isSelected ? 'ring-2 ring-teal-800 ring-offset-1' : ''}`}
                            title={`${rec.state}: ${rec.source}`}
                          >
                            {meta.short}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Provenance Inspector & Update Panel */}
        <section className="xl:col-span-4 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          {selectedCell ? (
            <>
              <div className="space-y-1 pb-4 border-b border-slate-200">
                <p className="text-xs font-mono text-slate-500">
                  {selectedCell.date} · {selectedCell.id}
                </p>
                <h3 className="text-base font-semibold text-slate-900">
                  {properties.find((p) => p.id === selectedCell.propertyId)?.name}
                </h3>
                <p className="text-xs text-slate-600">
                  {
                    properties
                      .find((p) => p.id === selectedCell.propertyId)
                      ?.rooms.find((r) => r.id === selectedCell.roomCategoryId)?.name
                  }
                </p>
              </div>

              <div className="text-xs space-y-2">
                <div className="flex items-center gap-2 font-semibold">
                  {selectedCell.state === 'Available' && (
                    <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                  )}
                  {selectedCell.state === 'Stop Sale' && (
                    <Ban className="w-4 h-4 text-red-700" />
                  )}
                  {selectedCell.state === 'Restricted' && (
                    <ShieldAlert className="w-4 h-4 text-amber-700" />
                  )}
                  {selectedCell.state === 'Expired' && (
                    <Clock className="w-4 h-4 text-orange-700" />
                  )}
                  {selectedCell.state === 'Unknown' && (
                    <HelpCircle className="w-4 h-4 text-slate-600" />
                  )}
                  <span className={STATE_META[selectedCell.state].textClass}>
                    Current State: {selectedCell.state}
                  </span>
                </div>
                <p className="text-slate-600">{STATE_META[selectedCell.state].label}</p>
                <p className="text-slate-500">
                  Last Verified:{' '}
                  <span className="font-mono text-slate-800">{selectedCell.verifiedAt}</span>
                </p>
              </div>

              <ValidatedForm onSubmit={handleSave} className="space-y-3.5 pt-3 border-t border-slate-200 text-xs">
                <label className="block space-y-1">
                  <span className="font-medium text-slate-700">Record Authorized State</span>
                  <select
                    value={editState}
                    onChange={(e) => setEditState(e.target.value as AvailabilityState)}
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
                  >
                    <option value="Available">Available (Confirmed)</option>
                    <option value="Restricted">Restricted (Min-Stay / Blackout)</option>
                    <option value="Stop Sale">Stop Sale (Supplier Closure)</option>
                    <option value="Unknown">Unknown (Unverified)</option>
                    <option value="Expired">Expired (Stale Evidence)</option>
                  </select>
                </label>

                {editState === 'Restricted' && (
                  <label className="block space-y-1">
                    <span className="font-medium text-slate-700">Minimum Stay (Nights)</span>
                    <input
                      type="number"
                      min={1}
                      max={14}
                      value={editMinStay}
                      onChange={(e) => setEditMinStay(e.target.value)}
                      className="w-full h-9 px-3 rounded-lg border border-slate-300 font-mono text-sm"
                    />
                  </label>
                )}

                <label className="block space-y-1">
                  <span className="font-medium text-slate-700">Authorized Source Reference</span>
                  <input
                    type="text"
                    value={editSource}
                    onChange={(e) => setEditSource(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 text-sm text-slate-900"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="font-medium text-slate-700">Restriction / Stop-Sale Note</span>
                  <input
                    type="text"
                    value={editNote}
                    onChange={(e) => setEditNote(e.target.value)}
                    placeholder="Optional supplier bulletin note"
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 text-sm text-slate-900"
                  />
                </label>

                <button
                  type="submit"
                  className="w-full py-2.5 px-4 rounded-lg bg-teal-900 text-white text-xs font-medium hover:bg-teal-800 transition-colors"
                >
                  Save Availability Evidence
                </button>
              </ValidatedForm>
            </>
          ) : (
            <p className="text-sm text-slate-500">Select a cell to inspect availability evidence.</p>
          )}
        </section>
      </div>
    </div>
  );
}
