import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowUpRight,
  CheckCircle2,
  Download,
  Lock,
  MessageSquare,
  QrCode,
  RefreshCw,
  Search,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Unlink,
  Users,
} from 'lucide-react';

export type WaWebStatus = 'disconnected' | 'connecting' | 'qr_ready' | 'connected' | 'error';

export interface WaWebStatusPayload {
  status: WaWebStatus;
  qrDataUrl: string | null;
  qrGeneratedAt: string | null;
  qrSequence: number;
  linkedAccount: {
    maskedPhone: string;
    displayName: string;
    connectedAt: string;
  } | null;
  lastError: string | null;
  syncStats: {
    chatsCount: number;
    groupsCount: number;
    directChatsCount: number;
    messagesCount: number;
    historySynced: boolean;
    lastSyncAt: string | null;
  };
  guards: {
    readOnlySync: true;
    human_approved_to_send: false;
    raw_contact_persisted: false;
    qr_persisted_to_db: false;
    openPgpSessionStoreReady: boolean;
  };
}

export interface LiveWhatsAppChat {
  chatKey: string;
  title: string;
  maskedRef: string;
  isGroup: boolean;
  unreadCount: number;
  messageCount: number;
  lastTimestamp: number;
  lastMessagePreview: string;
  isMsraEnquiriesGroup: boolean;
}

export interface LiveWhatsAppMessage {
  id: string;
  chatKey: string;
  senderLabel: string;
  fromMe: boolean;
  timestamp: number;
  text: string;
  isMsraEnquiryLike: boolean;
}

interface WhatsAppWebQrPanelProps {
  authHeaders: () => Promise<Headers>;
  onImportedChat: (intelPayload: any, summaryText: string) => void;
  onSendMessageToMsraParser: (rawMessageText: string, sourceTitle: string) => void;
}

function formatUnixTime(unixSeconds: number): string {
  if (!unixSeconds) return '';
  try {
    const d = new Date(unixSeconds * 1000);
    return d.toLocaleString(undefined, {
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export function WhatsAppWebQrPanel({
  authHeaders,
  onImportedChat,
  onSendMessageToMsraParser,
}: WhatsAppWebQrPanelProps) {
  const [waStatus, setWaStatus] = useState<WaWebStatusPayload | null>(null);
  const [chats, setChats] = useState<LiveWhatsAppChat[]>([]);
  const [selectedChatKey, setSelectedChatKey] = useState<string | null>(null);
  const [messages, setMessages] = useState<LiveWhatsAppMessage[]>([]);
  const [chatFilter, setChatFilter] = useState<'all' | 'groups' | 'direct'>('all');
  const [chatSearch, setChatSearch] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [panelNotice, setPanelNotice] = useState<{ tone: 'ok' | 'warn'; text: string } | null>(null);

  const fetchStatus = useCallback(async () => {
    try {
      const headers = await authHeaders();
      const res = await fetch('/api/whatsapp/web/status', { headers });
      if (!res.ok) return;
      const data: WaWebStatusPayload = await res.json();
      setWaStatus(data);
    } catch {
      // Transient polling error ignored
    }
  }, [authHeaders]);

  const fetchChats = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (chatFilter !== 'all') params.set('filter', chatFilter);
      if (chatSearch.trim()) params.set('q', chatSearch.trim());
      const headers = await authHeaders();
      const res = await fetch(`/api/whatsapp/web/chats?${params.toString()}`, { headers });
      if (!res.ok) return;
      const data = await res.json();
      if (data.status) setWaStatus(data.status);
      if (Array.isArray(data.chats)) {
        setChats(data.chats);
        setSelectedChatKey((prev) => {
          if (prev && data.chats.some((c: LiveWhatsAppChat) => c.chatKey === prev)) return prev;
          return data.chats[0]?.chatKey || null;
        });
      }
    } catch {
      // Ignore transient poll errors
    }
  }, [authHeaders, chatFilter, chatSearch]);

  const fetchMessages = useCallback(async (chatKey: string) => {
    setLoadingMessages(true);
    try {
      const headers = await authHeaders();
      const res = await fetch(`/api/whatsapp/web/chats/${encodeURIComponent(chatKey)}/messages`, { headers });
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data.messages)) {
        setMessages(data.messages);
      }
    } catch {
      // Ignore transient errors
    } finally {
      setLoadingMessages(false);
    }
  }, [authHeaders]);

  // Initial status & chat hydration
  useEffect(() => {
    void fetchStatus();
    void fetchChats();
  }, [fetchStatus, fetchChats]);

  // Auto-poll QR code rotation & connection state while pairing, and sync chats once connected
  useEffect(() => {
    const status = waStatus?.status;
    if (status === 'connecting' || status === 'qr_ready') {
      const id = window.setInterval(() => {
        void fetchStatus();
      }, 2500);
      return () => window.clearInterval(id);
    }
    if (status === 'connected') {
      void fetchChats();
      const id = window.setInterval(() => {
        void fetchChats();
      }, 5000);
      return () => window.clearInterval(id);
    }
    return undefined;
  }, [waStatus?.status, fetchStatus, fetchChats]);

  useEffect(() => {
    if (selectedChatKey && waStatus?.status === 'connected') {
      void fetchMessages(selectedChatKey);
    } else if (!selectedChatKey) {
      setMessages([]);
    }
  }, [selectedChatKey, waStatus?.status, waStatus?.syncStats?.messagesCount, fetchMessages]);

  const handleStartPairing = async (reset = false) => {
    setBusyAction(reset ? 'reset' : 'connect');
    setPanelNotice(null);
    try {
      const headers = await authHeaders();
      const res = await fetch('/api/whatsapp/web/connect', {
        method: 'POST',
        headers,
        body: JSON.stringify({ reset }),
      });
      const data = await res.json();
      if (!res.ok || data.ok === false) {
        throw new Error(data.error || 'Could not start WhatsApp Web QR pairing.');
      }
      setWaStatus(data);
      if (data.status === 'qr_ready') {
        setPanelNotice({
          tone: 'ok',
          text: 'Live WhatsApp Web QR code generated. Open WhatsApp on your phone → Linked Devices → Link a Device and scan now.',
        });
      } else if (data.status === 'connected') {
        setPanelNotice({
          tone: 'ok',
          text: 'WhatsApp Web is connected and syncing chats & groups.',
        });
        void fetchChats();
      }
    } catch (err: any) {
      setPanelNotice({
        tone: 'warn',
        text: err?.message || 'Unable to generate WhatsApp Web QR code.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleDisconnect = async () => {
    setBusyAction('disconnect');
    setPanelNotice(null);
    try {
      const headers = await authHeaders();
      const res = await fetch('/api/whatsapp/web/disconnect', {
        method: 'POST',
        headers,
        body: JSON.stringify({ logout: true }),
      });
      const data = await res.json();
      setWaStatus(data);
      setChats([]);
      setSelectedChatKey(null);
      setMessages([]);
      setPanelNotice({
        tone: 'ok',
        text: 'WhatsApp Web session unlinked and ephemeral auth files wiped.',
      });
    } catch (err: any) {
      setPanelNotice({
        tone: 'warn',
        text: err?.message || 'Unable to disconnect WhatsApp Web session.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleRefreshGroups = async () => {
    setBusyAction('refresh-groups');
    setPanelNotice(null);
    try {
      const headers = await authHeaders();
      const res = await fetch('/api/whatsapp/web/refresh-groups', {
        method: 'POST',
        headers,
      });
      const data = await res.json();
      if (data.status) setWaStatus(data);
      await fetchChats();
      setPanelNotice({
        tone: 'ok',
        text: 'Refreshed participating WhatsApp groups and synced chat list.',
      });
    } catch (err: any) {
      setPanelNotice({
        tone: 'warn',
        text: err?.message || 'Unable to refresh WhatsApp groups.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleImportChat = async (chat: LiveWhatsAppChat) => {
    setBusyAction(`import-${chat.chatKey}`);
    setPanelNotice(null);
    try {
      const headers = await authHeaders();
      const res = await fetch(
        `/api/whatsapp/web/chats/${encodeURIComponent(chat.chatKey)}/import`,
        {
          method: 'POST',
          headers,
        }
      );
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Failed to import live chat.');
      }
      const summary = data.outcome?.deduplicated
        ? `Refreshed "${chat.title}" (${chat.maskedRef}) in Selected Chats & Intake.`
        : `Imported "${chat.title}" (${chat.maskedRef}) into Selected Chats & Intake (masked, raw_contact_persisted = false).`;
      setPanelNotice({ tone: 'ok', text: summary });
      onImportedChat(data.intel, summary);
    } catch (err: any) {
      setPanelNotice({
        tone: 'warn',
        text: err?.message || 'Unable to import chat into workspace.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const selectedChat = chats.find((c) => c.chatKey === selectedChatKey) || null;
  const status = waStatus?.status || 'disconnected';
  const whatsappConnectionReady = waStatus?.guards.openPgpSessionStoreReady === true;

  return (
    <div className="space-y-6">
      {panelNotice && (
        <div
          className={`p-3.5 rounded-xl border text-xs flex items-center gap-2.5 ${
            panelNotice.tone === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
              : 'bg-amber-50 border-amber-200 text-amber-950'
          }`}
        >
          {panelNotice.tone === 'ok' ? (
            <ShieldCheck className="w-4 h-4 shrink-0 text-emerald-700" />
          ) : (
            <Lock className="w-4 h-4 shrink-0 text-amber-700" />
          )}
          <span>{panelNotice.text}</span>
        </div>
      )}

      {/* Top Row: Live WhatsApp Web QR Code Scanner + Session & Sync Controls */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
        {/* Left: QR Code Pairing Panel */}
        <section className="xl:col-span-5 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between gap-5">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <QrCode className="w-4 h-4 text-teal-800" />
                <h2 className="text-base font-semibold text-slate-900">
                  WhatsApp Connection Security
                </h2>
              </div>
              <span
                className={`text-xs font-mono font-semibold ${
                  status === 'connected'
                    ? 'text-emerald-700'
                    : status === 'qr_ready' || status === 'connecting'
                    ? 'text-amber-700'
                    : 'text-slate-500'
                }`}
              >
                {status === 'connected'
                  ? 'Connected'
                  : status === 'qr_ready'
                  ? `QR Ready (#${waStatus?.qrSequence || 1})`
                  : status === 'connecting'
                  ? 'Connecting...'
                  : status === 'error'
                  ? 'Needs Retry'
                  : !whatsappConnectionReady
                    ? 'Security locked'
                    : 'Disconnected'}
              </span>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Live QR pairing is intentionally disabled until WhatsApp session credentials are
              protected by the required OpenPGP session store. No plaintext credential storage or
              fallback is permitted.
            </p>
          </div>

          {/* QR Canvas / Status Frame */}
          <div className="flex flex-col items-center justify-center py-4 px-4 rounded-xl bg-slate-50 border border-slate-200 min-h-[296px]">
            {status === 'qr_ready' && waStatus?.qrDataUrl ? (
              <div className="flex flex-col items-center gap-3">
                <div className="p-3 bg-white rounded-xl border border-slate-300 shadow-xs">
                  <img
                    src={waStatus.qrDataUrl}
                    alt="WhatsApp Web QR Code — Scan with Linked Devices"
                    className="w-56 h-56 block"
                  />
                </div>
                <p className="text-[11px] font-mono text-slate-600 text-center">
                  Auto-refreshing live QR · Open WhatsApp → Linked Devices → Link a Device
                </p>
              </div>
            ) : status === 'connecting' ? (
              <div className="flex flex-col items-center gap-3 text-center">
                <RefreshCw className="w-8 h-8 text-teal-800 animate-spin" />
                <p className="text-sm font-medium text-slate-900">
                  Contacting WhatsApp Web servers...
                </p>
                <p className="text-xs text-slate-500 max-w-xs">
                  Generating a fresh multi-device QR code. This usually takes 2–5 seconds.
                </p>
              </div>
            ) : status === 'connected' && waStatus?.linkedAccount ? (
              <div className="flex flex-col items-center gap-3 text-center">
                <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center">
                  <CheckCircle2 className="w-6 h-6" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    {waStatus.linkedAccount.displayName}
                  </p>
                  <p className="text-xs font-mono text-slate-600 mt-0.5">
                    Linked Line: {waStatus.linkedAccount.maskedPhone} · Sync Active
                  </p>
                </div>
                <p className="text-xs text-slate-500 max-w-xs">
                  Chats and groups stream into the All-Chats Inbox below as WhatsApp completes
                  history sync.
                </p>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-3.5 text-center max-w-xs">
                <div className="w-14 h-14 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-teal-800">
                  <Smartphone className="w-7 h-7" />
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-slate-900">
                    Secure pairing is not enabled
                  </p>
                  <p className="text-xs text-slate-500">
                    The OpenPGP-protected session store, key provisioning, and recovery checks must
                    be completed before a QR code can be generated.
                  </p>
                </div>
                {waStatus?.lastError && (
                  <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                    {waStatus.lastError}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Primary Pairing Actions */}
          <div className="flex flex-wrap items-center gap-2.5">
            {status !== 'connected' ? (
              <>
                <button
                  type="button"
                  disabled={busyAction !== null || !whatsappConnectionReady}
                  onClick={() => handleStartPairing(false)}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-teal-900 text-white text-xs font-medium hover:bg-teal-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
                >
                  <QrCode className="w-4 h-4" />
                  <span>
                    {busyAction === 'connect'
                      ? 'Generating QR...'
                      : status === 'qr_ready'
                      ? 'Refresh Live QR'
                      : whatsappConnectionReady
                        ? 'Generate WhatsApp Web QR'
                        : 'Pairing disabled — OpenPGP required'}
                  </span>
                </button>
                {status === 'qr_ready' && (
                  <button
                    type="button"
                    disabled={busyAction !== null || !whatsappConnectionReady}
                    onClick={() => handleStartPairing(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white text-slate-800 text-xs font-medium hover:bg-slate-50 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>New Session QR</span>
                  </button>
                )}
              </>
            ) : (
              <>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={handleRefreshGroups}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-900 text-white text-xs font-medium hover:bg-teal-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${busyAction === 'refresh-groups' ? 'animate-spin' : ''}`}
                  />
                  <span>Sync Groups &amp; Chats</span>
                </button>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={handleDisconnect}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-rose-200 bg-rose-50 text-rose-800 text-xs font-medium hover:bg-rose-100 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
                >
                  <Unlink className="w-3.5 h-3.5" />
                  <span>Unlink &amp; Wipe Session</span>
                </button>
              </>
            )}
          </div>
        </section>

        {/* Right: Step-by-Step Phone Pairing Guide + Live Sync Counters & Guardrails */}
        <section className="xl:col-span-7 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between gap-5">
          <div className="space-y-4">
            <div className="border-b border-slate-100 pb-3">
              <h3 className="text-base font-semibold text-slate-900">
                Live Multi-Device Chat Sync &amp; Safety Controls
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Syncs all groups and direct threads into ephemeral session memory for instant search,
                MSRA Enquiries parsing, and selective Cloud SQL import.
              </p>
            </div>

            {/* 4 Live Sync Metric Tiles */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                <p className="text-[11px] font-medium text-slate-500">Synced Chats</p>
                <p className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                  {waStatus?.syncStats.chatsCount ?? 0}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                <p className="text-[11px] font-medium text-slate-500">WhatsApp Groups</p>
                <p className="text-xl font-bold font-mono tabular-nums text-teal-900 mt-1">
                  {waStatus?.syncStats.groupsCount ?? 0}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                <p className="text-[11px] font-medium text-slate-500">Direct Threads</p>
                <p className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                  {waStatus?.syncStats.directChatsCount ?? 0}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                <p className="text-[11px] font-medium text-slate-500">Synced Messages</p>
                <p className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                  {waStatus?.syncStats.messagesCount ?? 0}
                </p>
              </div>
            </div>

            {/* 3-Step Scan Guide */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
              <div className="rounded-lg border border-slate-200 p-3.5 space-y-1">
                <p className="text-[11px] font-mono font-semibold text-teal-800">STEP 01</p>
                <p className="text-xs font-semibold text-slate-900">Complete encrypted storage</p>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Implement and verify the OpenPGP-backed session store, key rotation, and recovery.
                  QR pairing remains disabled until then.
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 p-3.5 space-y-1">
                <p className="text-[11px] font-mono font-semibold text-teal-800">STEP 02</p>
                <p className="text-xs font-semibold text-slate-900">Pairing stays disabled</p>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Do not scan or pair an account until encrypted credential storage and recovery are
                  implemented and verified.
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 p-3.5 space-y-1">
                <p className="text-[11px] font-mono font-semibold text-teal-800">STEP 03</p>
                <p className="text-xs font-semibold text-slate-900">Resume after security review</p>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Once the secure connector is enabled, authorized staff can sync selected chats in
                  read-only mode. Outbound messages remain human-approved.
                </p>
              </div>
            </div>
          </div>

          {/* Governance Guarantees Bar */}
          <div className="rounded-lg border border-teal-900/15 bg-teal-950/[0.03] px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-700">
            <span>read_only_sync = true (zero auto-send)</span>
            <span>human_approved_to_send = false</span>
            <span>qr_persisted_to_db = false</span>
            <span>raw_contact_persisted = false</span>
          </div>
        </section>
      </div>

      {/* Bottom Section: Live All-Chats Master-Detail Inbox */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              All Synced WhatsApp Chats &amp; Groups ({chats.length})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Select any synced chat to view recent messages, import into Customer Intelligence, or
              push an enquiry straight into the MSRA Enquiries parser.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(
                [
                  ['all', 'All Chats'],
                  ['groups', 'Groups'],
                  ['direct', 'Direct'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setChatFilter(id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    chatFilter === id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={chatSearch}
                onChange={(e) => setChatSearch(e.target.value)}
                placeholder="Search MSRA Enquiries or chats..."
                className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-300 bg-white text-slate-900 w-56 focus:outline-none focus:ring-2 focus:ring-teal-800/20 focus:border-teal-800"
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 min-h-[420px]">
          {/* Left: Synced Chat List */}
          <div className="lg:col-span-5 border-b lg:border-b-0 lg:border-r border-slate-200 max-h-[540px] overflow-y-auto divide-y divide-slate-100">
            {chats.length === 0 ? (
              <div className="p-8 text-center space-y-2">
                <MessageSquare className="w-7 h-7 text-slate-300 mx-auto" />
                <p className="text-sm font-medium text-slate-700">
                  {status === 'connected'
                    ? 'Waiting for WhatsApp chat history sync...'
                    : 'No live WhatsApp chats synced yet'}
                </p>
                <p className="text-xs text-slate-500 max-w-xs mx-auto">
                  {status === 'connected'
                    ? 'Click "Sync Groups & Chats" above or wait a few seconds as WhatsApp sends your recent chats and groups.'
                    : 'Live WhatsApp sync is unavailable until the OpenPGP-protected session store passes its security checks.'}
                </p>
              </div>
            ) : (
              chats.map((chat) => {
                const isSelected = chat.chatKey === selectedChatKey;
                return (
                  <button
                    key={chat.chatKey}
                    type="button"
                    onClick={() => setSelectedChatKey(chat.chatKey)}
                    className={`w-full text-left px-4 py-3.5 transition-colors flex flex-col gap-1 ${
                      isSelected
                        ? 'bg-teal-950/[0.05] border-l-2 border-l-teal-900'
                        : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        {chat.isGroup ? (
                          <Users className="w-3.5 h-3.5 text-teal-800 shrink-0" />
                        ) : (
                          <MessageSquare className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                        )}
                        <span className="text-xs font-semibold text-slate-900 truncate">
                          {chat.title}
                        </span>
                        {chat.isMsraEnquiriesGroup && (
                          <span className="text-[10px] font-mono font-semibold text-teal-800 bg-teal-50 border border-teal-200 px-1.5 py-0.5 rounded-sm shrink-0">
                            MSRA
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] font-mono text-slate-400 shrink-0">
                        {formatUnixTime(chat.lastTimestamp)}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 line-clamp-1">{chat.lastMessagePreview}</p>
                    <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
                      <span>
                        {chat.isGroup ? 'Group' : chat.maskedRef} · {chat.messageCount} msgs
                      </span>
                      {chat.unreadCount > 0 && (
                        <span className="text-teal-800 font-semibold">
                          {chat.unreadCount} unread
                        </span>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* Right: Selected Chat Messages & Actions */}
          <div className="lg:col-span-7 flex flex-col justify-between max-h-[540px]">
            {selectedChat ? (
              <>
                <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-semibold text-slate-900 truncate">
                        {selectedChat.title}
                      </h3>
                      <span className="text-[11px] font-mono text-slate-500">
                        {selectedChat.isGroup ? 'WhatsApp Group' : selectedChat.maskedRef}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {messages.length} synced messages in memory · Read-only view (zero auto-send)
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={busyAction === `import-${selectedChat.chatKey}`}
                    onClick={() => handleImportChat(selectedChat)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-900 text-white text-xs font-medium hover:bg-teal-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>
                      {busyAction === `import-${selectedChat.chatKey}`
                        ? 'Importing...'
                        : 'Import Chat to Workspace'}
                    </span>
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto p-5 space-y-3 bg-slate-50/30">
                  {loadingMessages ? (
                    <div className="py-12 text-center text-xs text-slate-500">
                      Loading synced messages...
                    </div>
                  ) : messages.length === 0 ? (
                    <div className="py-12 text-center space-y-1.5">
                      <p className="text-xs font-medium text-slate-700">
                        Chat metadata synced — waiting for recent messages
                      </p>
                      <p className="text-xs text-slate-500 max-w-sm mx-auto">
                        New messages sent to or from this chat appear here in real time, and recent
                        history populates automatically as WhatsApp finishes syncing.
                      </p>
                    </div>
                  ) : (
                    messages.map((msg) => (
                      <div
                        key={msg.id}
                        className={`rounded-xl border p-3.5 space-y-2 ${
                          msg.isMsraEnquiryLike
                            ? 'bg-teal-50/40 border-teal-200'
                            : msg.fromMe
                            ? 'bg-slate-50 border-slate-200'
                            : 'bg-white border-slate-200'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold text-slate-900">
                              {msg.senderLabel}
                            </span>
                            {msg.isMsraEnquiryLike && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-mono font-semibold text-teal-800">
                                <Sparkles className="w-3 h-3" />
                                MSRA Enquiry Detected
                              </span>
                            )}
                          </div>
                          <span className="text-[11px] font-mono text-slate-400">
                            {formatUnixTime(msg.timestamp)}
                          </span>
                        </div>

                        <p className="text-xs text-slate-800 whitespace-pre-wrap leading-relaxed break-words">
                          {msg.text}
                        </p>

                        <div className="flex items-center justify-end pt-1">
                          <button
                            type="button"
                            onClick={() => onSendMessageToMsraParser(msg.text, selectedChat.title)}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                              msg.isMsraEnquiryLike
                                ? 'bg-teal-900 text-white hover:bg-teal-800'
                                : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            <span>Parse in MSRA Enquiries</span>
                            <ArrowUpRight className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center p-10 text-center space-y-2">
                <QrCode className="w-8 h-8 text-slate-300" />
                <p className="text-sm font-medium text-slate-700">
                  Select a synced WhatsApp chat to view messages
                </p>
                <p className="text-xs text-slate-500 max-w-xs">
                  Once paired via the QR code above, click any group or direct chat on the left to
                  read messages and import them into Atoll Desk.
                </p>
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
