import React from 'react';
import { createRoot } from 'react-dom/client';
import '../v19/Rarevo-WhatsApp-Automation-Platform/frontend/src/tenant.js';
import '../v19/Rarevo-WhatsApp-Automation-Platform/frontend/src/index.css';
import BusinessTeamPage from '../v19/Rarevo-WhatsApp-Automation-Platform/frontend/src/pages/BusinessTeamPage.jsx';
import LeadsPage from '../v19/Rarevo-WhatsApp-Automation-Platform/frontend/src/pages/LeadsPage.jsx';
import FollowUpSequencePage from '../v19/Rarevo-WhatsApp-Automation-Platform/frontend/src/pages/FollowUpSequencePage.jsx';
import AutomationBuilderView from '../v19/Rarevo-WhatsApp-Automation-Platform/frontend/src/components/AutomationBuilderView.jsx';
import { api } from '../v19/Rarevo-WhatsApp-Automation-Platform/frontend/src/api.js';
import ReportsPage from '../v19/Rarevo-WhatsApp-Automation-Platform/frontend/src/pages/ReportsPage.jsx';
import CustomerPage from '../v19/Rarevo-WhatsApp-Automation-Platform/frontend/src/pages/CustomerPage.jsx';
import NotificationBell from '../v19/Rarevo-WhatsApp-Automation-Platform/frontend/src/components/NotificationBell.jsx';
import HealthPage from '../v19/Rarevo-WhatsApp-Automation-Platform/frontend/src/pages/HealthPage.jsx';
import StoragePage from '../v19/Rarevo-WhatsApp-Automation-Platform/frontend/src/pages/StoragePage.jsx';
import InviteAcceptPage from '../v19/Rarevo-WhatsApp-Automation-Platform/frontend/src/pages/InviteAcceptPage.jsx';
const U = window.__TEST_USER;
const of = window.fetch; window.fetch = (u, o = {}) => of(u, { ...o, headers: { ...(o.headers || {}), 'X-Test-User': JSON.stringify(U.user) } });
const inv = location.hash.match(/^#\/invite\/([A-Za-z0-9_-]+)/);
const page = location.hash === '#cust' ? <CustomerPage phone="919876500001" user={U.user} bizActions={U.actions} navigate={(p) => { window.__nav = p; }} /> : location.hash === '#bell' ? <div style={{ padding: 20, display: 'flex', justifyContent: 'flex-end' }}><NotificationBell onOpenLink={(b, l) => { window.__opened = [b, l]; }} /></div> : location.hash === '#health' ? <HealthPage user={U.user} navigate={(p) => { window.__nav = p; }} subParts={['1']} /> : location.hash === '#hov' ? <HealthPage user={U.user} navigate={() => {}} subParts={[]} /> : location.hash === '#sto' ? <StoragePage mode="business" /> : location.hash === '#rep' ? <ReportsPage mode="business" user={U.user} bizActions={U.actions} /> : location.hash === '#prep' ? <ReportsPage mode="platform" user={U.user} onOpenBusiness={(id, pg) => { window.__opened = [id, pg]; }} /> : location.hash === '#fu' ? <FollowUpSequencePage user={U.user} bizActions={U.actions} /> : location.hash === '#leads' ? <LeadsPage user={U.user} bizActions={U.actions} /> : inv ? <InviteAcceptPage token={inv[1]} onDone={() => (window.__done = true)} /> : <BusinessTeamPage user={U.user} bizActions={U.actions} />;
function Builder() {
  const [a, setA] = React.useState(null);
  React.useEffect(() => { api.chatbots.get(window.__BOT_ID).then(setA); }, []);
  if (!a) return <div>loading</div>;
  return <AutomationBuilderView automation={a} onBack={() => {}} onSave={({ config }) => api.chatbots.update(a.id, { config })} onToggleStatus={() => {}} activeTab="builder" onTabChange={() => {}} onNavigate={() => {}} />;
}
createRoot(document.getElementById('root')).render(location.hash === '#builder' ? <Builder /> : page);
