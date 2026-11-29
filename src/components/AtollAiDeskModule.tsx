import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Send,
  Trash2,
  ExternalLink,
  Globe,
  MapPin,
  Sparkles,
  LogIn,
  Loader2,
  AlertCircle,
} from 'lucide-react';
import { CatalogProperty, ChatMessageItem, Property } from '../types/atoll';
import { useAuth } from '../context/AuthContext';

interface AtollAiDeskModuleProps {
  properties: Property[];
  catalogProperties: CatalogProperty[];
}

const MODEL_OPTIONS = [
  { id: 'gemini-4-hydrogen', label: 'Balanced Desk (Fast + Grounding)' },
  { id: 'gemini-4-neon', label: 'Deep Analysis (Complex Tariffs & Contracts)' },
  { id: 'gemini-4-carbon', label: 'Executive Reasoning (Multi-Property Strategy)' },
  { id: 'gemini-3.1-flash-lite', label: 'Quick Draft (High-Throughput)' },
] as const;

const STARTER_PROMPTS = [
  'Draft a warm, human-approval-pending WhatsApp quote summary for 5 nights Half Board at a North Malé luxury resort under MV-TAX-2025-V1.',
  'Explain how Maldives 10% Service Charge, 17% TGST, and $12 vs $6 Green Tax apply to a resort vs guesthouse split stay.',
  'Compare seaplane vs speedboat transfer logistics from Velana International Airport (MLE) for Baa Atoll and Ari Atoll resorts.',
];

export function AtollAiDeskModule({
  properties,
  catalogProperties,
}: AtollAiDeskModuleProps) {
  const { user, getIdToken, signInWithGoogle } = useAuth();
  const [model, setModel] = useState<string>('gemini-4-hydrogen');
  const [groundingMode, setGroundingMode] = useState<'none' | 'search' | 'maps'>('none');
  const [selectedPropertyId, setSelectedPropertyId] = useState<string>('');
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  // Load persisted session history when operator is signed in
  useEffect(() => {
    let active = true;
    const loadHistory = async () => {
      if (!user) return;
      const token = await getIdToken();
      if (!token) return;
      setLoadingHistory(true);
      try {
        const res = await fetch('/api/chat/history?sessionId=default-desk', {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await res.json();
        if (active && res.ok && Array.isArray(data.messages)) {
          setMessages(data.messages);
        }
      } catch {
        // Non-fatal
      } finally {
        if (active) setLoadingHistory(false);
      }
    };
    loadHistory();
    return () => {
      active = false;
    };
  }, [user, getIdToken]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  const propertyContextText = useMemo(() => {
    if (!selectedPropertyId) return undefined;
    const activeProp = properties.find((p) => p.id === selectedPropertyId);
    if (activeProp) {
      return `Property: ${activeProp.name} (${activeProp.kind}, ${activeProp.atoll} Atoll). Transfer: ${activeProp.transferType} ($${activeProp.transferReturnAdultUsd}/adult). Green Tax: $${activeProp.greenTaxPerPaxNightUsd}/pax/night. Supplier: ${activeProp.supplierName}. Room categories: ${activeProp.rooms.map((r) => r.name).join(', ')}.`;
    }
    const cp = catalogProperties.find((c) => c.id === selectedPropertyId);
    if (cp) {
      return `Official Maldives Register Property: ${cp.name} (${cp.kind}, ${cp.atoll} Atoll, Island: ${cp.island}). Capacity: ${cp.rooms} rooms / ${cp.beds} beds. Operator: ${cp.operator}. Status: ${cp.state}. Green Tax: $${cp.kind === 'guesthouse' ? 6 : 12}/pax/night.`;
    }
    return undefined;
  }, [selectedPropertyId, properties, catalogProperties]);

  const handleSend = async (promptOverride?: string) => {
    const text = (promptOverride ?? input).trim();
    if (!text || sending) return;

    setError(null);
    const userMsg: ChatMessageItem = {
      id: `local-u-${Date.now()}`,
      role: 'user',
      content: text,
    };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput('');
    setSending(true);

    try {
      const token = await getIdToken();
      if (!token) {
        throw new Error('Authentication required. Please sign in with Google to use Atoll AI Desk.');
      }
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      };

      const res = await fetch('/api/chat', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          sessionId: 'default-desk',
          model,
          groundingMode,
          propertyContext: propertyContextText,
          messages: nextHistory.map((m) => ({ role: m.role, content: m.content })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Could not complete AI Desk request.');

      setMessages((prev) => [
        ...prev,
        {
          id: `local-m-${Date.now()}`,
          role: 'model',
          modelUsed: data.modelUsed,
          content: data.reply,
          sources: Array.isArray(data.sources) ? data.sources : [],
        },
      ]);
    } catch (err: any) {
      setError(err?.message || 'Unable to reach Atoll AI Desk.');
    } finally {
      setSending(false);
    }
  };

  const handleClearThread = async () => {
    setError(null);
    setMessages([]);
    const token = await getIdToken();
    if (token) {
      await fetch('/api/chat/history?sessionId=default-desk', {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {});
    }
  };

  return (
    <div className="space-y-6">
      {/* Control Header */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-xl font-bold tracking-tight text-slate-900">
              Atoll AI Commercial &amp; Operations Desk
            </h1>
            <p className="text-xs text-slate-500">
              Multi-turn Maldives DMC copilot aligned with MV-TAX-2025-V1, 14-day rate provenance, and draft-only human approval gates
            </p>
          </div>

          <div className="flex items-center gap-2">
            {!user && (
              <button
                type="button"
                onClick={signInWithGoogle}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>Sign in to save history</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleClearThread}
              disabled={messages.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear Thread</span>
            </button>
          </div>
        </div>

        {/* Configuration Controls */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-4 border-t border-slate-100 text-xs">
          <label className="space-y-1">
            <span className="font-medium text-slate-700">Reasoning Mode</span>
            <select
              value={model}
              onChange={(e) => setModel(e.target.value)}
              className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900"
            >
              {MODEL_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <div className="space-y-1">
            <span className="font-medium text-slate-700 block">Live Grounding</span>
            <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg h-9 items-center">
              {(
                [
                  ['none', 'Standard'],
                  ['search', 'Search'],
                  ['maps', 'Maps'],
                ] as const
              ).map(([modeKey, label]) => (
                <button
                  key={modeKey}
                  type="button"
                  onClick={() => setGroundingMode(modeKey)}
                  className={`h-7 rounded-md text-xs font-medium transition-colors ${
                    groundingMode === modeKey
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <label className="space-y-1">
            <span className="font-medium text-slate-700">Bind Property Context (Optional)</span>
            <select
              value={selectedPropertyId}
              onChange={(e) => setSelectedPropertyId(e.target.value)}
              className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900"
            >
              <option value="">All Maldives Operations (General)</option>
              <optgroup label="Active Commercial Properties">
                {properties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.atoll})
                  </option>
                ))}
              </optgroup>
              {catalogProperties.length > 0 && (
                <optgroup label="Official Maldives Register (Top 40)">
                  {catalogProperties.slice(0, 40).map((cp) => (
                    <option key={cp.id} value={cp.id}>
                      {cp.name} ({cp.atoll} · {cp.kind})
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </label>
        </div>
      </section>

      {/* Conversation Transcript & Composer */}
      <section className="bg-white border border-slate-200 rounded-xl flex flex-col min-h-[520px] max-h-[68vh]">
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {loadingHistory ? (
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Loading saved desk session…</span>
            </div>
          ) : messages.length === 0 ? (
            <div className="max-w-2xl mx-auto py-8 space-y-5 text-center">
              <div className="inline-flex items-center justify-center w-10 h-10 rounded-xl bg-teal-50 text-teal-900">
                <Sparkles className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h2 className="text-base font-semibold text-slate-900">
                  Start an Atoll Desk Consultation
                </h2>
                <p className="text-xs text-slate-500">
                  Draft guest quotations, verify Maldives tax rules, compare transfer logistics, or turn on Search / Maps grounding for live resort updates.
                </p>
              </div>
              <div className="grid grid-cols-1 gap-2.5 text-left">
                {STARTER_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => handleSend(prompt)}
                    className="p-3.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs text-slate-800 transition-colors"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-3xl rounded-xl px-4 py-3.5 text-sm leading-relaxed space-y-2.5 ${
                    msg.role === 'user'
                      ? 'bg-teal-900 text-white'
                      : 'bg-slate-50 border border-slate-200 text-slate-900'
                  }`}
                >
                  <div className="flex items-center justify-between gap-4 text-[11px]">
                    <span
                      className={
                        msg.role === 'user' ? 'text-teal-200 font-medium' : 'text-teal-800 font-medium'
                      }
                    >
                      {msg.role === 'user' ? 'Operator' : 'Atoll AI Desk'}
                    </span>
                    {msg.modelUsed && msg.role === 'model' && (
                      <span className="font-mono text-slate-400">{msg.modelUsed}</span>
                    )}
                  </div>
                  <div className="whitespace-pre-wrap">{msg.content}</div>

                  {msg.sources && msg.sources.length > 0 && (
                    <div className="pt-2.5 border-t border-slate-200 space-y-1.5">
                      <p className="text-[11px] font-medium text-slate-600">
                        Grounded Citations ({msg.sources.length})
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {msg.sources.map((src, idx) => (
                          <a
                            key={`${src.uri}-${idx}`}
                            href={src.uri}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white border border-slate-200 text-[11px] text-teal-800 hover:underline"
                          >
                            {src.kind === 'maps' ? (
                              <MapPin className="w-3 h-3 shrink-0" />
                            ) : (
                              <Globe className="w-3 h-3 shrink-0" />
                            )}
                            <span className="truncate max-w-[200px]">{src.title}</span>
                            <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                          </a>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ))
          )}

          {sending && (
            <div className="flex justify-start">
              <div className="rounded-xl px-4 py-3 bg-slate-50 border border-slate-200 text-xs text-slate-600 inline-flex items-center gap-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-800" />
                <span>Drafting response…</span>
              </div>
            </div>
          )}
          <div ref={endRef} />
        </div>

        {error && (
          <div className="mx-6 mb-3 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSend();
          }}
          className="p-4 border-t border-slate-200 flex items-center gap-3"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask Atoll AI Desk about resorts, MV-TAX-2025-V1 quotes, transfers, or WhatsApp reply drafts..."
            className="flex-1 h-10 px-3.5 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            className="h-10 px-4 inline-flex items-center gap-1.5 rounded-lg bg-teal-900 text-white text-xs font-medium hover:bg-teal-800 disabled:opacity-50 transition-colors whitespace-nowrap"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Send</span>
          </button>
        </form>
      </section>
    </div>
  );
}
