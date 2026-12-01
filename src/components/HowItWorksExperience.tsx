import React, { useState } from 'react';
import { ArrowUpRight, GitBranch, LockKeyhole, Map, Route, ShieldCheck, Workflow } from 'lucide-react';
import { AtollJourneyInstrument } from './AtollJourneyInstrument';

type ViewId = 'instrument' | 'architecture' | 'workflow' | 'safeguards';

const views: Array<{ id: ViewId; label: string; eyebrow: string; title: string; description: string }> = [
  { id: 'instrument', label: 'Interactive journey', eyebrow: '01 / SEE THE BIG PICTURE', title: 'Three stations. One connected guest journey.', description: 'Explore a physical metaphor for how destination knowledge, enquiry operations and human review connect.' },
  { id: 'architecture', label: 'System map', eyebrow: '02 / SEE THE PARTS', title: 'How the platform fits together.', description: 'A system-level map of the public site, secure workspace, API, operational modules, records and conditional external services.' },
  { id: 'workflow', label: 'Lead workflow', eyebrow: '03 / FOLLOW A REAL REQUEST', title: 'From first enquiry to an approved reply.', description: 'Follow the lead through intake, validation, duplicate checks, secure storage, response preparation and a human send decision.' },
  { id: 'safeguards', label: 'Human controls', eyebrow: '04 / SEE THE BOUNDARIES', title: 'Automation helps prepare. People stay in control.', description: 'The safeguards are part of the workflow, not an afterthought.' },
];

function SafeguardsView() {
  const rules = [
    { icon: LockKeyhole, number: '01', title: 'Private workspace', body: 'Guest and partner records stay behind sign-in, server-side authorisation and tenant access checks. Public visitors see the product story, not private operations data.' },
    { icon: ShieldCheck, number: '02', title: 'Evidence before certainty', body: 'A rate, villa category or availability status should only be represented as confirmed when its source and freshness support that statement. Missing evidence becomes a hold or clarification task.' },
    { icon: Workflow, number: '03', title: 'Human-approved messages', body: 'The WhatsApp workflow stages a draft. Automatic outbound sending is blocked; an authorised person reviews and performs the send action.' },
    { icon: GitBranch, number: '04', title: 'Partner separation', body: 'Partner access is scoped to its own authorised workspace, property allocation and records. Platform-level administration remains separate.' },
  ];
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {rules.map(({ icon: Icon, number, title, body }) => (
        <article key={number} className="rounded-2xl border border-[#c8d6d0] bg-white p-6">
          <div className="flex items-center justify-between">
            <span className="font-mono text-xs text-teal-800">{number} / 04</span>
            <Icon size={20} className="text-teal-800" />
          </div>
          <h4 className="mt-8 font-display text-xl font-semibold text-[#102b32]">{title}</h4>
          <p className="mt-3 text-sm leading-7 text-slate-600">{body}</p>
        </article>
      ))}
    </div>
  );
}

export function HowItWorksExperience() {
  const [activeView, setActiveView] = useState<ViewId>('instrument');
  const selected = views.find((view) => view.id === activeView) ?? views[0];

  return (
    <section id="how-it-works" className="scroll-mt-8 bg-[#071c25] py-24 sm:py-28">
      <div className="mx-auto max-w-7xl px-5 sm:px-8">
        <div className="max-w-3xl">
          <p className="text-xs font-semibold uppercase tracking-[.22em] text-teal-200">How Atoll Desk works</p>
          <h2 className="mt-5 font-display text-4xl font-semibold leading-tight tracking-[-.04em] text-white sm:text-5xl">Understand it from four different angles.</h2>
          <p className="mt-5 text-base leading-8 text-slate-300">Explore the journey as an interactive instrument, inspect the system map, follow a real lead workflow, or understand the safeguards that keep people in control.</p>
        </div>

        <div className="mt-12 flex flex-wrap gap-2" role="tablist" aria-label="Ways to explore how Atoll Desk works">
          {views.map((view, index) => {
            const active = view.id === activeView;
            return (
              <button
                key={view.id}
                type="button"
                role="tab"
                aria-selected={active}
                aria-controls="how-it-works-panel"
                tabIndex={active ? 0 : -1}
                id={'how-tab-' + view.id}
                onClick={() => setActiveView(view.id)}
                onKeyDown={(event) => {
                  if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft' && event.key !== 'Home' && event.key !== 'End') return;
                  event.preventDefault();
                  const current = views.findIndex((item) => item.id === view.id);
                  const nextIndex = event.key === 'Home' ? 0 : event.key === 'End' ? views.length - 1 : (current + (event.key === 'ArrowRight' ? 1 : views.length - 1)) % views.length;
                  setActiveView(views[nextIndex].id);
                  event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[nextIndex]?.focus();
                }}
                className={'rounded-full border px-4 py-2.5 text-sm font-medium transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-teal-200 ' + (active ? 'border-teal-200 bg-teal-200 text-[#08242b]' : 'border-white/15 bg-white/[.03] text-slate-300 hover:border-teal-200/50 hover:text-white')}
              >
                <span className="mr-2 font-mono text-[10px] opacity-70">0{index + 1}</span>{view.label}
              </button>
            );
          })}
        </div>

        <div id="how-it-works-panel" role="tabpanel" aria-labelledby={'how-tab-' + activeView} className="mt-8">
          <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[.2em] text-teal-200">{selected.eyebrow}</p>
              <h3 className="mt-2 font-display text-2xl font-semibold text-white sm:text-3xl">{selected.title}</h3>
              <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-400">{selected.description}</p>
            </div>
            {activeView !== 'instrument' && activeView !== 'safeguards' && (
              <a href={activeView === 'architecture' ? '/explainers/atoll-architecture.html' : '/explainers/atoll-lead-workflow.html'} target="_blank" rel="noreferrer" className="inline-flex shrink-0 items-center gap-2 text-xs font-semibold text-teal-200 hover:text-white">
                Open full diagram <ArrowUpRight size={14} />
              </a>
            )}
          </div>

          {activeView === 'instrument' && <AtollJourneyInstrument />}
          {activeView === 'architecture' && (
            <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#f7faf8]">
              <iframe title="Interactive Atoll Desk system architecture diagram" src="/explainers/atoll-architecture.html" loading="lazy" className="block h-[680px] w-full border-0 sm:h-[760px]" />
              <div className="flex items-center justify-between border-t border-[#d7e2dc] bg-white px-4 py-3 text-xs text-slate-500">
                <span className="inline-flex items-center gap-2"><Map size={14} /> Explore nodes and connections in the diagram</span>
                <span>System architecture</span>
              </div>
            </div>
          )}
          {activeView === 'workflow' && (
            <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#f7faf8]">
              <iframe title="Interactive lead intake and human approval workflow diagram" src="/explainers/atoll-lead-workflow.html" loading="lazy" className="block h-[680px] w-full border-0 sm:h-[760px]" />
              <div className="flex items-center justify-between border-t border-[#d7e2dc] bg-white px-4 py-3 text-xs text-slate-500">
                <span className="inline-flex items-center gap-2"><Route size={14} /> Follow the normal path and exception branches</span>
                <span>Lead workflow</span>
              </div>
            </div>
          )}
          {activeView === 'safeguards' && <SafeguardsView />}
        </div>

        <div className="mt-8 flex flex-col gap-3 border-t border-white/10 pt-6 text-xs leading-6 text-slate-500 sm:flex-row sm:items-center sm:justify-between">
          <span>These are product and workflow explanations, not a live status dashboard. Provider connections depend on configuration and verification.</span>
          <a href="/app" className="inline-flex shrink-0 items-center gap-2 font-semibold text-teal-200 hover:text-white">Go to the team workspace <ArrowUpRight size={14} /></a>
        </div>
      </div>
    </section>
  );
}

export default HowItWorksExperience;
