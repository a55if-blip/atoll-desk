import React, { useState } from 'react';
import { CheckCircle2, Lock, QrCode, RefreshCw, ShieldCheck, Smartphone, Terminal } from 'lucide-react';

export interface WhatsAppConnectProps {
  bridgeUrl?: string;
  bridgeReachable?: boolean;
  sessionLinked?: boolean;
  syncedChatsCount?: number;
  onScanClick?: () => void;
  onProbeBridge?: () => void;
  probing?: boolean;
}

export function WhatsAppConnect({
  bridgeUrl = 'http://127.0.0.1:8787',
  bridgeReachable = false,
  sessionLinked = false,
  syncedChatsCount = 0,
  onScanClick,
  onProbeBridge,
  probing = false,
}: WhatsAppConnectProps) {
  const [scanRequested, setScanRequested] = useState(false);

  const handleScan = () => {
    setScanRequested(true);
    onScanClick?.();
  };

  return (
    <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
        <div>
          <div className="flex items-center gap-2">
            <Smartphone className="w-4 h-4 text-teal-800" />
            <h3 className="text-base font-semibold text-slate-900">
              WhatsApp Business Device Bridge Connect
            </h3>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Link your business WhatsApp device to the local loopback bridge at{' '}
            <span className="font-mono text-slate-800">{bridgeUrl}</span> for supervised read-only
            chat synchronization.
          </p>
        </div>

        <span
          className={`text-xs font-mono font-semibold whitespace-nowrap ${
            sessionLinked
              ? 'text-emerald-700'
              : bridgeReachable
              ? 'text-amber-700'
              : 'text-slate-500'
          }`}
        >
          {sessionLinked
            ? `Linked (${syncedChatsCount} chats)`
            : bridgeReachable
            ? 'Bridge Online · Awaiting QR Scan'
            : 'Local Bridge Standby'}
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
        {/* QR Code Visual Placeholder Frame */}
        <div className="lg:col-span-5 flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center space-y-3 min-h-[250px]">
          <div className="w-40 h-40 rounded-xl bg-white border border-slate-200 shadow-xs flex flex-col items-center justify-center gap-2 p-4">
            {sessionLinked ? (
              <>
                <CheckCircle2 className="w-10 h-10 text-emerald-600" />
                <span className="text-xs font-semibold text-emerald-800">Device Linked</span>
              </>
            ) : (
              <>
                <QrCode className="w-16 h-16 text-slate-800" strokeWidth={1.5} />
                <span className="text-[10px] font-mono uppercase tracking-wider text-slate-500">
                  {scanRequested ? 'Open Live QR Tab' : 'QR Pairing Frame'}
                </span>
              </>
            )}
          </div>

          <div className="space-y-1">
            <p className="text-xs font-medium text-slate-800">
              {sessionLinked
                ? `Active session on ${bridgeUrl}`
                : 'Ephemeral QR — Never Stored in Database'}
            </p>
            <p className="text-[11px] font-mono text-slate-500">
              human_approved_to_send = false · raw_contact_persisted = false
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={handleScan}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-teal-900 text-white text-xs font-medium hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0"
            >
              <QrCode className="w-3.5 h-3.5" />
              <span>Scan with WhatsApp</span>
            </button>

            {onProbeBridge && (
              <button
                type="button"
                disabled={probing}
                onClick={onProbeBridge}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white text-slate-800 text-xs font-medium hover:bg-slate-50 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${probing ? 'animate-spin' : ''}`} />
                <span>Check 8787</span>
              </button>
            )}
          </div>
        </div>

        {/* Step-by-Step Business Device Linking Instructions */}
        <div className="lg:col-span-7 space-y-4">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            How to Link Your Business Device to {bridgeUrl}
          </h4>

          <ol className="space-y-3 text-xs text-slate-700">
            <li className="flex items-start gap-3">
              <span className="font-mono font-semibold text-teal-900 bg-teal-50 border border-teal-200 rounded-md px-2 py-0.5 shrink-0">
                01
              </span>
              <div className="space-y-0.5">
                <p className="font-semibold text-slate-900">
                  Start the local Pulse / Baileys bridge on port 8787
                </p>
                <p className="text-slate-600 leading-relaxed">
                  Ensure the local bridge service is bound strictly to loopback{' '}
                  <span className="font-mono text-slate-800">{bridgeUrl}</span> and verify with{' '}
                  <span className="font-mono text-slate-800">curl -sS {bridgeUrl}/status</span>.
                </p>
              </div>
            </li>

            <li className="flex items-start gap-3">
              <span className="font-mono font-semibold text-teal-900 bg-teal-50 border border-teal-200 rounded-md px-2 py-0.5 shrink-0">
                02
              </span>
              <div className="space-y-0.5">
                <p className="font-semibold text-slate-900">
                  Open WhatsApp Business on your mobile device
                </p>
                <p className="text-slate-600 leading-relaxed">
                  Navigate to <span className="font-medium text-slate-900">Settings → Linked Devices → Link a Device</span>{' '}
                  on your business phone (******3388).
                </p>
              </div>
            </li>

            <li className="flex items-start gap-3">
              <span className="font-mono font-semibold text-teal-900 bg-teal-50 border border-teal-200 rounded-md px-2 py-0.5 shrink-0">
                03
              </span>
              <div className="space-y-0.5">
                <p className="font-semibold text-slate-900">
                  Click &ldquo;Scan with WhatsApp&rdquo; &amp; authorize selected chats
                </p>
                <p className="text-slate-600 leading-relaxed">
                  Point your phone camera at the live QR code. Once paired, chats such as{' '}
                  <span className="font-medium text-slate-900">MSRA Enquiries</span> sync in
                  read-only draft mode with zero automated outbound replies.
                </p>
              </div>
            </li>
          </ol>

          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <Terminal className="w-3.5 h-3.5 text-teal-800" />
              Endpoint: {bridgeUrl}/status
            </span>
            <span className="inline-flex items-center gap-1.5 text-emerald-800">
              <ShieldCheck className="w-3.5 h-3.5" />
              Loopback-Only · Draft-Only Lock
            </span>
            <span className="inline-flex items-center gap-1.5 text-slate-600">
              <Lock className="w-3.5 h-3.5" />
              Zero QR Persistence
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
export default WhatsAppConnect;
