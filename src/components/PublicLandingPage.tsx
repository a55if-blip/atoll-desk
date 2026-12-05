import React, { useState } from 'react';
import { ArrowDown, ArrowRight, ArrowUpRight, Check, Compass, Layers3, LockKeyhole, MessageCircle, RadioTower, ShieldCheck, Waves, ChartNoAxesCombined, Users, MapPinned, Menu, X } from 'lucide-react';
import { HowItWorksExperience } from './HowItWorksExperience';

const capabilities = [
  { icon: Compass, number: '01', title: 'Know the destination', body: 'A structured view of Maldives resorts, islands, villas and the details that make every property distinct.' },
  { icon: RadioTower, number: '02', title: 'Bring every enquiry together', body: 'A clearer path from first contact to a qualified lead, with WhatsApp and sales workflows designed around people.' },
  { icon: ShieldCheck, number: '03', title: 'Work from verified facts', body: 'Keep rates, availability, approvals and their sources distinct. Unknown information stays unknown until confirmed.' },
];

const featureAreas = [
  { id: 'destination', workspaceModule: 'resorts', label: 'Destination intelligence', eyebrow: '01 / KNOW THE PRODUCT', title: 'The right resort detail, in one place.', description: 'Bring island, resort, villa, media and transfer context together so a sales team can understand what is being offered before preparing a guest response.', icon: MapPinned, items: [['Resort & villa catalogue', 'Organise properties, room categories, facilities and resort-specific facts.'], ['Spatial destination view', 'Explore atolls, island geography and property context.'], ['Rate & availability evidence', 'Keep source, validity and confirmation status visible; unverified data is not a live quote.']] },
  { id: 'guest', workspaceModule: 'enquiries', label: 'Guest & lead operations', eyebrow: '02 / UNDERSTAND THE ENQUIRY', title: 'Keep every guest conversation connected.', description: 'Move from first enquiry to a prepared quotation with contact context, conversation history and a clear human review point.', icon: MessageCircle, items: [['Enquiry management', 'Capture the request, guest details, dates, party size and preferred villa.'], ['WhatsApp workflow', 'Bring messaging operations and lead context into the same workspace.'], ['AI-assisted preparation', 'Help organise facts and draft responses while keeping outbound messages under human approval.']] },
  { id: 'growth', workspaceModule: 'ads_channels', label: 'Growth & attribution', eyebrow: '03 / UNDERSTAND PERFORMANCE', title: 'See where demand comes from.', description: 'Connect campaign oversight with partner domains and enquiry outcomes, while keeping spend limits and approval boundaries explicit.', icon: ChartNoAxesCombined, items: [['Campaign oversight', 'Review Google and other channel performance without implying automatic campaign changes.'], ['Partner domain management', 'Give each approved partner a distinct digital workspace and identity.'], ['Lead attribution', 'Relate enquiries to their source so teams can understand what is working.']] },
  { id: 'partners', workspaceModule: 'partner_platform', label: 'Partner workspaces', eyebrow: '04 / WORK AS ONE NETWORK', title: 'A shared platform. Separate partner operations.', description: 'Atoll Desk is designed to support a platform owner and partner businesses with clear workspace boundaries and auditable commercial rules.', icon: Users, items: [['Partner-specific access', 'Keep each partner’s operational records within its authorised workspace.'], ['Property allocation', 'Make selected resorts and services available to the right partner.'], ['Commercial transparency', 'Record booking attribution, agreed margin splits and their contractual basis.']] }
];

const steps = [
  ['Discover', 'Understand the property, the guest and the request.'],
  ['Verify', 'Check the source, freshness, room category and availability.'],
  ['Respond', 'Prepare a useful answer for a person to review and send.'],
  ['Learn', 'Keep the context and history connected to the next conversation.'],
];

const workspaceGroups = [
  {
    title: 'Control plane',
    description: 'Platform oversight, partner access and release controls.',
    modules: [
      ['Overview & rollout', 'overview'],
      ['Partners & platform', 'partner_platform'],
      ['Release readiness', 'readiness'],
    ],
  },
  {
    title: 'Commercial operations',
    description: 'Property knowledge, guest requests, availability and acquisition.',
    modules: [
      ['Resorts & rates', 'resorts'],
      ['Market Intelligence', 'market_intelligence'],
      ['Property gallery & studio', 'media_studio'],
      ['Atoll map & 3D villa', 'spatial_atlas'],
      ['Availability & stop-sale', 'availability'],
      ['Enquiries & quotations', 'enquiries'],
      ['WhatsApp layer', 'whatsapp'],
      ['Ads & channels', 'ads_channels'],
    ],
  },
  {
    title: 'Intelligence & finance',
    description: 'AI-assisted work, human-supervised orchestration and financial records.',
    modules: [
      ['Atoll AI Desk', 'ai_desk'],
      ['JEV Nano workforce', 'workforce'],
      ['Accounting & AR/AP', 'accounting'],
      ['Treasury & analytics', 'treasury'],
    ],
  },
];

export function PublicLandingPage() {
  const [activeFeature, setActiveFeature] = useState('destination');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const selectedFeature = featureAreas.find((feature) => feature.id === activeFeature) ?? featureAreas[0];
  const FeatureIcon = selectedFeature.icon;
  const goToWorkspace = () => { window.location.href = '/app'; };
  const goToPartnerWorkspace = () => { window.location.href = '/app/partner/reservationsandsales'; };
  const showFeature = (id: string) => {
    setActiveFeature(id);
    setMobileMenuOpen(false);
    window.setTimeout(() => document.getElementById('features')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0);
  };

  return (
    <div className="min-h-screen overflow-hidden bg-[#071c25] text-white selection:bg-teal-300 selection:text-[#071c25]">
      <header className="relative z-20 border-b border-white/10">
        <div className="mx-auto flex h-[76px] max-w-7xl items-center justify-between px-5 sm:px-8">
          <a href="/" aria-label="Atoll Desk home" className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-teal-200/30 bg-teal-300/10 text-teal-200"><Waves size={19}/></span>
            <span className="font-display text-lg font-semibold tracking-tight">atoll<span className="text-teal-300">desk</span></span>
          </a>
          <nav className="hidden items-center gap-8 text-sm text-slate-300 md:flex">
            <a className="transition hover:text-white" href="#platform">Platform</a>
            <a className="transition hover:text-white" href="#features">Features</a>
            <a className="transition hover:text-white" href="#how-it-works">How it works</a>
            <a className="transition hover:text-white" href="#workspace">Workspace</a>
            <a className="transition hover:text-white" href="#principles">Our principles</a>
          </nav>
          <div className="flex items-center gap-2">
          <button onClick={goToPartnerWorkspace} className="hidden items-center gap-2 rounded-full border border-white/20 px-3 py-2.5 text-sm font-semibold text-teal-100 transition hover:border-teal-200/60 hover:bg-white/5 sm:inline-flex">
            Partner login <ArrowUpRight size={15}/>
          </button>
          <button onClick={goToWorkspace} className="inline-flex items-center gap-2 rounded-full border border-teal-200/40 bg-teal-300 px-4 py-2.5 text-sm font-semibold text-[#08242b] transition hover:bg-teal-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-teal-200">
            <span className="sm:hidden">Sign in</span><span className="hidden sm:inline">Workspace login</span> <ArrowUpRight size={16}/>
          </button>
          <button type="button" aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'} aria-expanded={mobileMenuOpen} aria-controls="mobile-navigation" onClick={() => setMobileMenuOpen((open) => !open)} className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/20 text-white md:hidden">
            {mobileMenuOpen ? <X size={19}/> : <Menu size={19}/>}
          </button>
          </div>
        </div>
        {mobileMenuOpen && <nav id="mobile-navigation" aria-label="Mobile navigation" className="border-t border-white/10 bg-[#081f28] px-5 py-4 md:hidden">
          {[['Platform','#platform'],['Features','#features'],['How it works','#how-it-works'],['Workspace','#workspace'],['Our principles','#principles']].map(([label,href]) => <a key={href} href={href} onClick={() => setMobileMenuOpen(false)} className="block border-b border-white/10 py-3 text-sm text-slate-200 last:border-0">{label}</a>)}
        </nav>}
      </header>

      <main>
        <section className="relative isolate min-h-[690px] border-b border-white/10">
          <div className="absolute inset-0 -z-20 bg-[radial-gradient(ellipse_at_72%_42%,rgba(13,148,136,0.22),transparent_38%),linear-gradient(120deg,#071c25_10%,#0b303a_58%,#071c25)]"/>
          <div className="absolute inset-0 -z-10 opacity-[0.12]" style={{backgroundImage:'linear-gradient(rgba(180,230,220,.25) 1px,transparent 1px),linear-gradient(90deg,rgba(180,230,220,.25) 1px,transparent 1px)',backgroundSize:'72px 72px',maskImage:'linear-gradient(to bottom,black,transparent 90%)'}}/>
          <div className="pointer-events-none absolute right-[-10%] top-[5%] -z-10 h-[680px] w-[680px] opacity-80 sm:right-[0%]">
            <svg viewBox="0 0 700 700" className="h-full w-full" fill="none" aria-hidden="true">
              <defs><radialGradient id="lagoon" cx="50%" cy="50%" r="50%"><stop offset="0" stopColor="#5eead4" stopOpacity=".28"/><stop offset=".48" stopColor="#0f766e" stopOpacity=".12"/><stop offset="1" stopColor="#082f49" stopOpacity="0"/></radialGradient></defs>
              <circle cx="350" cy="350" r="320" fill="url(#lagoon)"/>
              {[95,145,198,252,306].map((r,i)=><circle key={r} cx="350" cy="350" r={r} stroke="#99f6e4" strokeOpacity={.35-i*.045} strokeWidth="1" strokeDasharray={i%2?'3 8':'1 6'}/>)}
              <path d="M105 348c40-54 83-70 121-39 36 30 48 80 91 81 45 1 63-68 111-72 48-4 80 40 117 23 20-9 34-28 49-52" stroke="#ccfbf1" strokeOpacity=".55" strokeWidth="2"/>
              <path d="M155 458c54-28 81-15 113 7 35 24 61 21 91-7 30-28 66-38 104-14 32 20 57 17 89-6" stroke="#5eead4" strokeOpacity=".5" strokeWidth="2"/>
              <ellipse cx="350" cy="350" rx="112" ry="72" transform="rotate(-18 350 350)" fill="#9ee8c7" fillOpacity=".16" stroke="#b6f2dc" strokeOpacity=".7" strokeWidth="2"/>
              <ellipse cx="350" cy="350" rx="78" ry="42" transform="rotate(-18 350 350)" fill="#0b4c50" fillOpacity=".7" stroke="#99f6e4" strokeOpacity=".55"/>
              <circle cx="350" cy="350" r="7" fill="#d1fae5"/><circle cx="350" cy="350" r="17" stroke="#d1fae5" strokeOpacity=".5"/>
            </svg>
          </div>
          <div className="mx-auto grid min-h-[690px] max-w-7xl items-center gap-10 px-5 py-20 sm:px-8 lg:grid-cols-[1.05fr_.95fr]">
            <div className="max-w-2xl">
              <div className="mb-8 inline-flex items-center gap-2 rounded-full border border-teal-200/20 bg-teal-200/[0.07] px-3 py-1.5 text-[11px] font-medium uppercase tracking-[.2em] text-teal-100"><span className="h-1.5 w-1.5 rounded-full bg-teal-300"/> Built around the Maldives</div>
              <h1 className="font-display text-5xl font-semibold leading-[1.06] tracking-[-.045em] sm:text-6xl lg:text-[68px]">The Maldives is a world of islands.<br/><span className="text-teal-200">Make every detail</span> connected.</h1>
              <p className="mt-8 max-w-xl text-base leading-8 text-slate-300 sm:text-lg">From the first island discovery to the final guest conversation, Atoll Desk brings resort knowledge, enquiries and the work behind every stay into one considered workspace.</p>
              <div className="mt-10 flex flex-col gap-3 sm:flex-row">
                <a href="#platform" className="inline-flex items-center justify-center gap-2 rounded-full bg-teal-300 px-6 py-3.5 text-sm font-semibold text-[#08242b] transition hover:bg-teal-200">Explore the platform <ArrowRight size={17}/></a>
                <button onClick={goToWorkspace} className="inline-flex items-center justify-center gap-2 rounded-full border border-white/20 px-6 py-3.5 text-sm font-semibold text-white transition hover:border-white/50 hover:bg-white/5">Team workspace <ArrowUpRight size={16}/></button>
                <button onClick={goToPartnerWorkspace} className="inline-flex items-center justify-center gap-2 rounded-full border border-teal-200/30 px-6 py-3.5 text-sm font-semibold text-teal-100 transition hover:border-teal-200/70 hover:bg-teal-200/5">Reservations &amp; Sales login <ArrowUpRight size={16}/></button>
                <a href="/app?module=partner_platform" className="inline-flex items-center justify-center gap-2 rounded-full border border-teal-200/30 px-6 py-3.5 text-sm font-semibold text-teal-100 transition hover:border-teal-200/70 hover:bg-teal-200/5">Register as a partner <ArrowUpRight size={16}/></a>
              </div>
              <div className="mt-14 flex flex-wrap items-center gap-x-7 gap-y-3 border-t border-white/10 pt-6 text-xs text-slate-400">
                <span className="inline-flex items-center gap-2"><Check size={14} className="text-teal-300"/> Human-supervised service</span>
                <span className="inline-flex items-center gap-2"><Check size={14} className="text-teal-300"/> Source-aware information</span>
                <span className="inline-flex items-center gap-2"><Check size={14} className="text-teal-300"/> Connected workflows</span>
              </div>
            </div>
            <div className="relative hidden min-h-[480px] lg:block">
              <div className="absolute right-0 top-12 w-[390px] rounded-[28px] border border-white/15 bg-[#0b2932]/80 p-5 shadow-2xl shadow-black/30 backdrop-blur-sm">
                <div className="flex items-center justify-between border-b border-white/10 pb-4"><div><p className="text-[10px] uppercase tracking-[.2em] text-teal-200">Atoll intelligence</p><p className="mt-1 text-sm font-medium">A connected picture</p></div><Layers3 size={19} className="text-teal-200"/></div>
                <div className="mt-5 space-y-3">
                  {[['Island & resort knowledge','destination'],['Guest enquiry context','guest'],['Verified rate evidence','destination'],['Human-approved response','guest']].map(([item,id],i)=><button type="button" key={item} onClick={() => showFeature(id)} className="flex w-full items-center gap-3 rounded-xl border border-white/[.08] bg-white/[.035] p-3 text-left transition hover:border-teal-200/40 hover:bg-white/[.08] focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-200"><span className="font-mono text-xs text-teal-300">0{i+1}</span><span className="text-sm text-slate-200">{item}</span><ArrowUpRight size={15} className="ml-auto text-teal-300"/></button>)}
                </div>
                <div className="mt-5 rounded-xl bg-teal-300/[.08] p-4"><p className="text-[10px] uppercase tracking-[.18em] text-teal-200">The operating idea</p><p className="mt-2 text-sm leading-6 text-slate-200">One clear thread from destination knowledge to a guest-ready answer.</p></div>
              </div>
              <div className="absolute bottom-2 left-2 w-[245px] rounded-2xl border border-white/15 bg-[#123a40]/90 p-4 shadow-xl backdrop-blur">
                <div className="flex items-center gap-2 text-xs text-teal-100"><MessageCircle size={15}/> Guest communication</div>
                <p className="mt-3 text-sm leading-6 text-slate-200">A thoughtful response begins with the right context.</p>
                <div className="mt-3 h-1 w-full overflow-hidden rounded-full bg-white/10"><div className="h-full w-2/3 rounded-full bg-teal-300"/></div>
                <p className="mt-2 text-[10px] text-slate-400">Designed for a human handoff</p>
              </div>
            </div>
          </div>
          <a href="#platform" className="absolute bottom-6 left-1/2 hidden -translate-x-1/2 items-center gap-2 text-[10px] uppercase tracking-[.2em] text-slate-400 md:flex">Scroll to explore <ArrowDown size={13}/></a>
        </section>

        <section id="platform" className="bg-[#f3f6f3] py-24 text-[#102b32] sm:py-28">
          <div className="mx-auto max-w-7xl px-5 sm:px-8">
            <div className="grid gap-8 lg:grid-cols-[.8fr_1.2fr] lg:items-end">
              <div><p className="text-xs font-semibold uppercase tracking-[.22em] text-teal-800">A clearer way to operate</p><h2 className="mt-5 max-w-lg font-display text-4xl font-semibold leading-tight tracking-[-.035em] sm:text-5xl">Not another booking form. A better way to connect the work.</h2></div>
              <p className="max-w-2xl text-base leading-8 text-slate-600 lg:justify-self-end">Maldives travel is built on detail: island geography, resort character, villa categories, transfer realities, seasonal terms and the people asking the questions. Atoll Desk gives those details a place to meet.</p>
            </div>
            <div className="mt-16 grid gap-5 md:grid-cols-3">
              {capabilities.map(({icon:Icon,number,title,body},index)=><button type="button" key={number} onClick={() => showFeature(index === 1 ? 'guest' : 'destination')} className="group block border-t border-[#b8c9c3] pt-6 text-left transition hover:border-teal-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-teal-700"><div className="flex items-center justify-between"><span className="font-mono text-xs text-teal-800">{number} / 03</span><Icon size={22} strokeWidth={1.5} className="text-teal-800"/></div><h3 className="mt-12 font-display text-2xl font-semibold tracking-tight">{title}</h3><p className="mt-4 max-w-sm text-sm leading-7 text-slate-600">{body}</p><span className="mt-6 inline-flex items-center gap-2 text-xs font-semibold text-teal-900">Explore feature <ArrowUpRight size={14}/></span></button>)}
            </div>
          </div>
        </section>

        <section id="method" className="border-y border-white/10 bg-[#0a252e] py-24 sm:py-28">
          <div className="mx-auto max-w-7xl px-5 sm:px-8">
            <div className="max-w-2xl"><p className="text-xs font-semibold uppercase tracking-[.22em] text-teal-200">From first signal to thoughtful service</p><h2 className="mt-5 font-display text-4xl font-semibold tracking-[-.035em] sm:text-5xl">Every conversation has a journey.</h2><p className="mt-5 text-base leading-8 text-slate-300">The platform is designed to keep each step connected without pretending that an unknown fact is confirmed or that automation replaces judgement.</p></div>
            <div className="mt-16 grid gap-0 md:grid-cols-4">
              {steps.map(([title,body],i)=><button type="button" key={title} onClick={() => showFeature(i < 2 ? 'destination' : i === 2 ? 'guest' : 'growth')} className="relative border-l border-teal-100/20 py-2 pl-6 pr-5 text-left transition hover:border-teal-300 md:min-h-[190px]"><span className="font-mono text-xs text-teal-300">0{i+1}</span><h3 className="mt-8 font-display text-xl font-semibold">{title}</h3><p className="mt-3 text-sm leading-6 text-slate-400">{body}</p><span className="mt-4 inline-flex items-center gap-2 text-xs font-semibold text-teal-200">Explore this step <ArrowUpRight size={13}/></span>{i<3&&<ArrowRight size={17} className="absolute right-4 top-3 hidden text-teal-300/60 md:block"/>}</button>)}
            </div>
          </div>
        </section>

        <HowItWorksExperience />

        <section id="features" className="bg-[#f3f6f3] py-24 text-[#102b32] sm:py-28">
          <div className="mx-auto max-w-7xl px-5 sm:px-8">
            <div className="max-w-3xl">
              <p className="text-xs font-semibold uppercase tracking-[.22em] text-teal-800">Explore the workspace</p>
              <h2 className="mt-5 font-display text-4xl font-semibold leading-tight tracking-[-.035em] sm:text-5xl">Four connected parts. One operating picture.</h2>
              <p className="mt-5 text-base leading-8 text-slate-600">Explore the areas Atoll Desk brings together. Each view is designed around the practical work of selling and operating Maldives stays.</p>
            </div>
            <div className="mt-12 grid gap-8 lg:grid-cols-[.72fr_1.28fr]">
              <div className="flex flex-col gap-2" role="tablist" aria-label="Atoll Desk feature areas">
                {featureAreas.map((feature) => {
                  const Icon = feature.icon;
                  const active = feature.id === activeFeature;
                  const tabClass = 'flex items-center gap-4 rounded-2xl border p-4 text-left transition ' + (active ? 'border-teal-800 bg-[#0b3038] text-white shadow-lg shadow-teal-950/10' : 'border-[#c8d5d0] bg-white/60 text-[#18373d] hover:border-teal-700 hover:bg-white');
                  return <button key={feature.id} id={'feature-tab-' + feature.id} type="button" role="tab" tabIndex={active ? 0 : -1} aria-selected={active} aria-controls="feature-panel" onClick={() => setActiveFeature(feature.id)} onKeyDown={(event) => { if (!['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'Home', 'End'].includes(event.key)) return; event.preventDefault(); const current = featureAreas.findIndex((item) => item.id === feature.id); const nextIndex = event.key === 'Home' ? 0 : event.key === 'End' ? featureAreas.length - 1 : (current + (event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : featureAreas.length - 1)) % featureAreas.length; setActiveFeature(featureAreas[nextIndex].id); event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[nextIndex]?.focus(); }} className={tabClass}>
                    <span className={'flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ' + (active ? 'bg-teal-300/15 text-teal-200' : 'bg-teal-900/5 text-teal-900')}><Icon size={20}/></span>
                    <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{feature.label}</span><span className={'mt-1 block text-xs ' + (active ? 'text-slate-300' : 'text-slate-500')}>{feature.eyebrow}</span></span>
                    <ArrowRight size={16} className={active ? 'text-teal-200' : 'text-slate-400'}/>
                  </button>;
                })}
              </div>
              <div id="feature-panel" role="tabpanel" aria-labelledby={'feature-tab-' + activeFeature} aria-live="polite" className="rounded-[28px] border border-[#c4d3cd] bg-white p-6 shadow-sm sm:p-9">
                <div className="flex items-center justify-between gap-4">
                  <span className="text-xs font-semibold uppercase tracking-[.2em] text-teal-800">{selectedFeature.eyebrow}</span>
                  <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-teal-900 text-teal-100"><FeatureIcon size={22}/></span>
                </div>
                <h3 className="mt-7 max-w-xl font-display text-3xl font-semibold leading-tight tracking-[-.03em] sm:text-4xl">{selectedFeature.title}</h3>
                <p className="mt-4 max-w-2xl text-sm leading-7 text-slate-600">{selectedFeature.description}</p>
                <div className="mt-8 grid gap-3">
                  {selectedFeature.items.map(([title, body], index) => <div key={title} className="flex gap-4 rounded-xl bg-[#f1f6f3] p-4">
                    <span className="mt-0.5 font-mono text-xs text-teal-800">0{index + 1}</span>
                    <div><h4 className="text-sm font-semibold text-[#16343a]">{title}</h4><p className="mt-1 text-sm leading-6 text-slate-600">{body}</p></div>
                  </div>)}
                </div>
                <a href={`/app?module=${selectedFeature.workspaceModule}`} className="mt-8 inline-flex items-center gap-2 rounded-full bg-[#0b3038] px-5 py-3 text-sm font-semibold text-white transition hover:bg-teal-900">Open the workspace <ArrowUpRight size={16}/></a>
              </div>
            </div>
          </div>
        </section>

        <section id="workspace" className="scroll-mt-8 bg-[#f3f6f3] py-24 text-[#102b32] sm:py-28">
          <div className="mx-auto max-w-7xl px-5 sm:px-8">
            <div className="max-w-3xl">
              <p className="text-xs font-semibold uppercase tracking-[.22em] text-teal-800">Inside the workspace</p>
              <h2 className="mt-5 font-display text-4xl font-semibold leading-tight tracking-[-.035em] sm:text-5xl">Every operating area has a place.</h2>
              <p className="mt-5 text-base leading-8 text-slate-600">Explore the full Atoll Desk module directory. Sign-in and role permissions determine which workspace areas you can open; this directory does not grant access.</p>
            </div>
            <div className="mt-12 grid gap-8 lg:grid-cols-3">
              {workspaceGroups.map((group) => (
                <div key={group.title} className="rounded-2xl border border-[#c8d5d0] bg-white p-5 sm:p-6">
                  <h3 className="font-display text-xl font-semibold">{group.title}</h3>
                  <p className="mt-2 min-h-12 text-sm leading-6 text-slate-600">{group.description}</p>
                  <div className="mt-5 divide-y divide-[#e1e9e5]">
                    {group.modules.map(([label, moduleId]) => (
                      <a key={moduleId} href={'/app?module=' + moduleId} className="group flex items-center justify-between gap-3 py-3 text-sm font-medium text-[#18373d] transition hover:text-teal-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-700">
                        <span>{label}</span><ArrowUpRight size={15} className="shrink-0 text-teal-800 transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
                      </a>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            <p className="mt-6 text-xs leading-6 text-slate-500">Release Readiness and other restricted areas remain subject to platform-owner permissions. Provider connections and live operational data are shown only when configured and verified.</p>
          </div>
        </section>

        <section id="principles" className="bg-[#e7efeb] py-24 text-[#102b32] sm:py-28">
          <div className="mx-auto grid max-w-7xl gap-12 px-5 sm:px-8 lg:grid-cols-[1fr_1fr] lg:items-center">
            <div><p className="text-xs font-semibold uppercase tracking-[.22em] text-teal-800">Built with boundaries</p><h2 className="mt-5 font-display text-4xl font-semibold leading-tight tracking-[-.035em] sm:text-5xl">Technology should make the human work more dependable.</h2><p className="mt-6 max-w-xl text-base leading-8 text-slate-600">Guest details and operational records belong inside authorized workspaces. Public visitors can understand what Atoll Desk does; private information stays behind sign-in and server-side access controls.</p></div>
            <div className="space-y-3">
              {[['Private by design','Operational information stays behind authenticated access.'],['Evidence before certainty','Rates and availability are only presented as verified when their evidence supports it.'],['People stay in control','Customer-facing messages require human approval.']].map(([title,body])=><div key={title} className="flex gap-4 border-b border-[#b8c9c3] py-5"><span className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-teal-900 text-teal-100"><LockKeyhole size={15}/></span><div><h3 className="font-semibold">{title}</h3><p className="mt-1 text-sm leading-6 text-slate-600">{body}</p></div></div>)}
            </div>
          </div>
        </section>

        <section className="bg-[#071c25] py-20">
          <div className="mx-auto flex max-w-7xl flex-col gap-8 px-5 sm:px-8 md:flex-row md:items-end md:justify-between">
            <div className="max-w-2xl"><p className="text-xs font-semibold uppercase tracking-[.22em] text-teal-200">Atoll Desk</p><h2 className="mt-4 font-display text-4xl font-semibold tracking-[-.035em] sm:text-5xl">A connected view of the Maldives, and the work behind every stay.</h2></div>
            <button onClick={goToWorkspace} className="inline-flex shrink-0 items-center justify-center gap-2 rounded-full bg-teal-300 px-6 py-3.5 text-sm font-semibold text-[#08242b] transition hover:bg-teal-200">Enter team workspace <ArrowUpRight size={17}/></button>
          </div>
        </section>
      </main>
      <footer className="border-t border-white/10 bg-[#06171e] py-7"><div className="mx-auto flex max-w-7xl flex-col gap-3 px-5 text-xs text-slate-500 sm:px-8 md:flex-row md:items-center md:justify-between"><span>© {new Date().getFullYear()} Atoll Desk</span><span>Maldives resort intelligence · Enquiry operations · Partner workspaces</span><a href="/app" className="text-teal-200 hover:text-white">Team sign in <ArrowUpRight size={12} className="inline"/></a></div></footer>
    </div>
  );
}

export default PublicLandingPage;
