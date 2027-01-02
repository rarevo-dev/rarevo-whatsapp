import { useState, useEffect, useRef } from 'react';
import { api } from './api.js';
import { Building2, UserCog, UserPlus, BarChart3, HardDrive, AlertTriangle, Users, Settings, Info } from 'lucide-react';
import { C, FONT } from './constants.js';
import { HELP } from './optionHelp.js';
import { useHashRoute } from './hooks/useHashRoute.js';
import LoginGate, { loginPath } from './components/LoginGate.jsx';
import PublicHome from './pages/public/HomePage.jsx';
import CreateAccount from './pages/public/CreateAccount.jsx';
import ConnectGuide from './pages/public/ConnectGuide.jsx';
import BackendMessagesPage from './pages/BackendMessagesPage.jsx';
import ServicesPage from './pages/ServicesPage.jsx';
import AccountRequestsPage, { REQUESTS_CHANGED } from './pages/AccountRequestsPage.jsx';
import SetupWizard from './components/SetupWizard.jsx';
import AccountAlerts from './components/Topbar.jsx';
import ChangePasswordModal, { PasswordBanner } from './components/ChangePasswordModal.jsx';
import ChatRequestPopup from './components/ChatRequestPopup.jsx';
import { NAV_ITEMS, canOpen, businessPages } from './components/Sidebar.jsx';
import AppFrame from './components/AppFrame.jsx';
import HealthPage from './pages/HealthPage.jsx';
import ChatsPage from './components/ChatsPage.jsx';
import HomePage from './pages/HomePage.jsx';
import ChatbotBuilderPage from './pages/ChatbotBuilderPage.jsx';
import StoragePage from './pages/StoragePage.jsx';
import BusinessTeamPage from './pages/BusinessTeamPage.jsx';
import LeadsPage from './pages/LeadsPage.jsx';
import FollowUpSequencePage from './pages/FollowUpSequencePage.jsx';
import MarketingPage from './pages/MarketingPage.jsx';
import ReportsPage from './pages/ReportsPage.jsx';
import CustomerPage from './pages/CustomerPage.jsx';
import TemplateBuilderPage from './pages/TemplateBuilderPage.jsx';
import ContactsPage from './pages/ContactsPage.jsx';
import BulkMessagePage from './pages/BulkMessagePage.jsx';
import AdminSettingsPage from './pages/AdminSettingsPage.jsx';
import MediaLibraryPage from './pages/MediaLibraryPage.jsx';
import AboutUsPage from './pages/AboutUsPage.jsx';
import AiAgentBuilderPage from './pages/AiAgentBuilderPage.jsx';
import BusinessesPage from './pages/BusinessesPage.jsx';
import BusinessPicker from './pages/BusinessPicker.jsx';
import { HelpButton, HelpPanel, useHelp } from './components/PageHelp.jsx';
import { OptionBanner } from './components/OptionStatus.jsx';
import RecordsPage from './pages/RecordsPage.jsx';
import TeamPage from './pages/TeamPage.jsx';
import SupportPage from './pages/SupportPage.jsx';
import SupportDeskPage from './pages/SupportDeskPage.jsx';
import { useNavCounts } from './hooks/useNavCounts.js';
import SubmissionsPage from './pages/SubmissionsPage.jsx';
import OtpWorkspace from './pages/OtpWorkspace.jsx';
import { getBusinessId, setBusinessId, onBusinessChange } from './tenant.js';

const VALID_PAGES = new Set([
  'home', 'chatbot-builder', 'template-builder', 'chats', 'records',
  'contacts', 'bulk-message', 'admin-settings', 'media-library', 'about',
  'ai-agent-builder', 'businesses', 'team', 'health', 'storage', 'business-storage', 'business-team', 'leads',
  'follow-ups', 'marketing', 'reports', 'platform-reports', 'customer', 'support', 'support-desk', 'submissions', 'otp', 'account-requests', 'app-messages', 'services',
]);

// Pages that work without a selected business (platform level).
const PLATFORM_PAGES = new Set(['businesses', 'about', 'team', 'health', 'storage', 'platform-reports', 'account-requests']);
// Settings are per business (WhatsApp, tags, fields, integrations, MCP…) except the team's Users tab.

const LOGIN_PAGE = 'rarevo.loginPage'; // where this person signed in; signing out returns there

export default function App() {
  const [user, setUser] = useState(null);
  const [pwOpen, setPwOpen] = useState(false);
  const [checking, setChecking] = useState(true);
  const [setupRequired, setSetupRequired] = useState(false);
  const [routeParts, navigate, replaceRoute] = useHashRoute();
  const [menuOpen, setMenuOpen] = useState(false); // phone: the side menu slides over the page

  const [businessId, setBusinessIdState] = useState(getBusinessId());
  const [business, setBusiness] = useState(null);
  useEffect(() => onBusinessChange(setBusinessIdState), []);

  // What the user may do in the selected business (drives which sidebar pages show).
  const [bizActions, setBizActions] = useState(null);
  const [bizRole, setBizRole] = useState(null);
  const [bizFeatures, setBizFeatures] = useState(null); // options the admin approved; null = no limit
  useEffect(() => {
    if (!user || !businessId) { setBizActions(null); setBizRole(null); setBizFeatures(null); return; }
    let cancelled = false;
    setBizActions(null); // never show the last business's menu while the new one loads
    api.myPermissions()
      .then(p => { if (!cancelled) { setBizFeatures(Array.isArray(p?.features) ? p.features : null); setBizActions(Array.isArray(p?.actions) ? p.actions : null); setBizRole(p?.role || null); } })
      .catch(() => { if (!cancelled) setBizActions(null); });
    return () => { cancelled = true; };
  }, [user, businessId]);

  // Which options work now, and why not (menu dots, the bar on each page, the list on Home).
  const [options, setOptions] = useState([]);
  useEffect(() => {
    setOptions([]);
    if (!user || !businessId) return undefined;
    let cancelled = false;
    const load = () => { if (document.visibilityState !== 'hidden') api.optionStatus().then(r => { if (!cancelled) setOptions(r.options || []); }).catch(() => {}); };
    load();
    const t = setInterval(load, 60000);
    return () => { cancelled = true; clearInterval(t); };
  }, [user, businessId]);
  const optionStates = Object.fromEntries(options.map(o => [o.key, o]));

  // New account requests: for the super admin and the Rarevo team, on the "all businesses" side.
  const [openRequests, setOpenRequests] = useState(0);
  const seesRequests = !!user && (user.role === 'admin' || user.isStaff);
  useEffect(() => {
    if (!seesRequests) { setOpenRequests(0); return undefined; }
    let on = true;
    const load = () => { if (document.visibilityState !== 'hidden') api.accountRequests.counts().then(r => { if (on) setOpenRequests(r.counts.new + r.counts.ready); }).catch(() => {}); };
    load(); const t = setInterval(load, 60000); window.addEventListener(REQUESTS_CHANGED, load);
    return () => { on = false; clearInterval(t); window.removeEventListener(REQUESTS_CHANGED, load); };
  }, [seesRequests]);

  const counts = useNavCounts(user ? businessId : null, user?.role === 'admin' || (Array.isArray(bizActions) && bizActions.includes('chats.view')));

  // Load the selected business (name for the switcher/sidebar). If it is gone or
  // forbidden, tenant.js clears the selection and we fall back to the dashboard.
  useEffect(() => {
    if (!user || !businessId) { setBusiness(null); return; }
    let cancelled = false;
    api.businesses.get(businessId)
      .then(b => { if (!cancelled) setBusiness(b); })
      .catch(() => { if (!cancelled) { setBusinessId(''); setBusiness(null); } });
    return () => { cancelled = true; };
  }, [user, businessId]);

  const openBusiness = (id, targetPage = 'home') => {
    setBusinessId(id);
    navigate(targetPage);
  };
  const allBusinesses = () => navigate('businesses');

  const requested = VALID_PAGES.has(routeParts[0]) ? routeParts[0] : null;
  const platformSettings = routeParts[0] === 'admin-settings' && routeParts[1] === 'users';
  // No business chosen → the businesses dashboard is the home screen.
  const loginSlug = routeParts[0] === 'login' && routeParts[1] ? routeParts[1].toLowerCase() : ''; // a business's own login page
  const loginType = loginSlug ? (routeParts[2] === 'support' ? 'support' : 'business') : ({ login: 'business', 'support-login': 'support', 'team-login': 'team', 'admin-login': 'admin' }[routeParts[0]] || ''); // '' = not chosen yet
  const page = requested
    ? (!businessId && !PLATFORM_PAGES.has(requested) && !platformSettings ? 'businesses' : requested)
    : (businessId ? 'home' : 'businesses');
  const subParts = routeParts.slice(1);
  const setPage = (p) => navigate(p);
  const [helpOpen, setHelpOpen] = useHelp(page);

  // Normalize empty hash to #/home so reload always shows a valid URL
  useEffect(() => {
    if (user && !routeParts[0]) replaceRoute(businessId ? 'home' : 'businesses');
  }, [user, routeParts, replaceRoute, businessId]);

  // Support and sales team members start on their Support dashboard (once per
  // business opened; Home stays reachable from the menu).
  const deskLanded = useRef(null);
  useEffect(() => {
    if (!bizRole || !businessId || deskLanded.current === businessId) return;
    deskLanded.current = businessId;
    if (['support_agent', 'sales_agent'].includes(bizRole) && page === 'home' && (!bizFeatures || bizFeatures.includes('support-desk'))) replaceRoute('support-desk');
  }, [bizRole, businessId, page, replaceRoute, bizFeatures]);

  // First page this person may open here (Home may not be one of the approved options).
  const firstPage = Array.isArray(bizActions) ? (NAV_ITEMS.find(i => canOpen(i, { actions: bizActions, features: bizFeatures }))?.id || 'about') : 'home';
  const canOpenPage = (id) => { const item = NAV_ITEMS.find(i => i.id === id); return !!item && canOpen(item, { admin: user?.role === 'admin', actions: bizActions, features: bizFeatures }); };
  const showSettings = user?.role === 'admin' || !bizFeatures || bizFeatures.includes('settings') || bizFeatures.includes('integrations');

  // Page guard: non-admins can only reach pages granted to them (user.pages).
  // admin-settings is allowed if they have any admin-settings:* sub-page.
  useEffect(() => {
    if (!user || user.role === 'admin') return;
    if (page === 'otp' || (bizFeatures?.includes('otp') && !bizFeatures.includes('home'))) return; // an OTP-only business has its own panel
    if (loginSlug) return; // still being sent to the business of that link
    if (page === 'account-requests') { if (!user.isStaff) replaceRoute(businessId ? 'home' : 'businesses'); return; } // Rarevo's own team
    if (page === 'businesses' || page === 'health' || page === 'about' || page === 'storage' || page === 'platform-reports') return; // everyone may see the businesses they were given
    // Inside a business, the member's role there decides (same rule as the sidebar).
    const navItem = NAV_ITEMS.find(i => i.id === page);
    if (navItem && Array.isArray(bizActions)) {
      if (!canOpen(navItem, { actions: bizActions, features: bizFeatures })) replaceRoute(firstPage);
      return;
    }
    if (navItem && businessId) return; // this business's permissions are still loading
    if (page === 'admin-settings' && bizFeatures) { if (!showSettings) replaceRoute(firstPage); return; }
    if (page === 'customer') return; // reached from other pages; the server decides
    if (!Array.isArray(user.pages)) return;
    if (page === 'team') { setPage('businesses'); return; } // admin only
    const allowed = page === 'admin-settings'
      ? user.pages.some(p => p.startsWith('admin-settings'))
      : user.pages.includes(page);
    if (!allowed) setPage('home');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, user, bizActions, bizFeatures, loginSlug, businessId]);

  // Business users (not platform admins): how many businesses they belong to.
  // With exactly one, they go straight into it and never see "All businesses".
  const isPlatformAdmin = user?.role === 'admin';
  const [myBiz, setMyBiz] = useState(null); // { total, items } for members
  useEffect(() => {
    if (!user || isPlatformAdmin) { setMyBiz(null); return; }
    let cancelled = false;
    api.businesses.list({ pageSize: 2, slim: true })
      .then(r => { if (!cancelled) setMyBiz({ total: Number(r.total) || 0, items: r.items || [] }); })
      .catch(() => { if (!cancelled) setMyBiz({ total: 0, items: [] }); });
    return () => { cancelled = true; };
  }, [user, isPlatformAdmin]);
  const singleBusiness = !!user && !isPlatformAdmin && myBiz?.total === 1; // after signing out nothing may open again
  useEffect(() => {
    if (!singleBusiness || loginSlug) return;
    const only = myBiz.items[0];
    if (only && Number(businessId) !== Number(only.id)) openBusiness(only.id, 'home');
    else if (page === 'businesses') navigate('home');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [singleBusiness, businessId, page, loginSlug]);

  // A business's login link opened while already signed in: go to that business if it is theirs,
  // otherwise show its login page so the right person can sign in.
  const [linkDenied, setLinkDenied] = useState('');
  useEffect(() => {
    if (!user || !loginSlug || linkDenied === loginSlug) return;
    let cancelled = false;
    api.businesses.list({ slug: loginSlug, slim: true, pageSize: 1 })
      .then(r => { if (cancelled) return; const b = r.items?.[0]; if (b) openBusiness(b.id, 'home'); else setLinkDenied(loginSlug); })
      .catch(() => { if (!cancelled) setLinkDenied(loginSlug); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, loginSlug, linkDenied]);
  // Platform-level screens are for the platform admin only.
  useEffect(() => {
    if (!user || isPlatformAdmin) return;
    if (page === 'storage' || page === 'platform-reports' || page === 'team' || platformSettings) navigate(businessId ? 'home' : 'businesses');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, user, isPlatformAdmin, platformSettings]);

  useEffect(() => {
    // First check whether the instance needs first-run setup (no users yet).
    // If so, show the setup wizard; otherwise resume the normal session check.
    api.auth.status()
      .then(({ setupRequired: needed }) => {
        if (needed) { setSetupRequired(true); setChecking(false); return null; }
        return api.auth.me()
          .then(({ user }) => setUser(user))
          .catch(() => setUser(null))
          .finally(() => setChecking(false));
      })
      .catch(() => {
        // status unavailable (DB warming) — fall back to a normal session check.
        api.auth.me()
          .then(({ user }) => setUser(user))
          .catch(() => setUser(null))
          .finally(() => setChecking(false));
      });
  }, []);

  const handleLogin = (u, openId, from) => {
    try { localStorage.setItem(LOGIN_PAGE, from); } catch { /* storage blocked */ }
    setLinkDenied('');
    // Start in the business of the link, or let people of several businesses choose.
    if (openId) openBusiness(openId, 'home');
    else if (u.role !== 'admin') { setBusinessId(''); replaceRoute('businesses'); }
    else if (['', 'admin-login', 'team-login', 'login', 'support-login', 'sign-in', 'create-account'].includes(routeParts[0] || '')) replaceRoute('businesses');
    setUser(u);
  };
  const handleLogout = async () => {
    // Everyone returns to their own login page.
    const manages = ['business_admin', 'business_manager'].includes(bizRole);
    let saved = ''; try { saved = localStorage.getItem(LOGIN_PAGE) || ''; } catch { /* storage blocked */ }
    const back = saved || (isPlatformAdmin ? 'admin-login' : user?.isStaff ? 'team-login' : business?.slug ? loginPath(manages ? 'business' : 'support', business.slug) : '');
    await api.auth.logout().catch(() => {});
    setUser(null);
    setBusinessId('');
    navigate(...(back || 'sign-in').split('/'));
  };

  if (checking) {
    return (
      <div style={{
        minHeight: '100%',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontFamily: FONT,
        background: C.pageBg,
      }}>
        <div style={{ fontSize: 13, color: C.textMuted, fontWeight: 500 }}>Loading…</div>
      </div>
    );
  }

  if (setupRequired && !user) {
    return <SetupWizard onComplete={(u) => { setSetupRequired(false); setUser(u); }} />;
  }

  if (routeParts[0] === 'connect-guide') return <ConnectGuide go={navigate} />; // for everyone, signed in or not
  if (!user && !routeParts[0]) return <PublicHome go={navigate} />;
  if (!user && routeParts[0] === 'create-account') return <CreateAccount go={navigate} />;
  if (!user || (loginSlug && linkDenied === loginSlug)) {
    return <LoginGate slug={loginSlug || (routeParts[0] === 'sign-in' && routeParts[1] ? routeParts[1].toLowerCase() : '')} type={loginType} go={navigate} onLogin={handleLogin} />;
  }
  if (loginSlug) return null; // opening that business

  // What the side bar shows on every page: this business or all of them, and who is signed in.
  const platformView = page === 'account-requests' || !singleBusiness && (!businessId || ['businesses', 'team', 'health', 'storage', 'platform-reports'].includes(page) || platformSettings);
  const frame = {
    business: platformView ? null : { id: Number(businessId), name: business?.name || '' },
    user, onPick: setPage, onOpenLink: (bid, link) => (bid ? openBusiness(bid, link) : navigate(link)),
    switcher: singleBusiness ? null : { current: platformView ? null : businessId, onSelect: (id) => openBusiness(id, platformView ? 'home' : page === 'otp' ? 'home' : page), onAll: allBusinesses },
    userMenu: {
      label: isPlatformAdmin ? 'Super admin' : user.isStaff ? 'Rarevo team' : !bizRole ? user.email : ['business_admin', 'business_manager'].includes(bizRole) ? 'Business admin' : 'Support team',
      onPassword: () => setPwOpen(true), onLogout: handleLogout,
      onErrors: isPlatformAdmin || (Array.isArray(bizActions) && bizActions.includes('errors.view')) ? () => navigate('health') : null,
    },
  };

  // A business that only sends login codes has its own screen, for everyone who opens it.
  if (businessId && !PLATFORM_PAGES.has(page) && !platformSettings) {
    const loaded = business && Number(business.id) === Number(businessId);
    if (!loaded && (page === 'otp' || page === 'home')) return <div style={{ padding: 40, fontFamily: FONT, fontSize: 14, color: C.textSecondary }}>Loading…</div>;
    if (loaded && business.category === 'otp') return <>
      <OtpWorkspace key={businessId} frame={{ ...frame, userMenu: { ...frame.userMenu, onErrors: null } }} business={business} user={user} bizActions={bizActions || []} section={page === 'business-team' ? 'team' : page === 'services' ? 'services' : page === 'otp' ? subParts[0] : 'overview'} navigate={navigate} />
      {pwOpen && <ChangePasswordModal onClose={() => setPwOpen(false)} onChanged={() => setUser(u => (u ? { ...u, mustChangePassword: false } : u))} />}
    </>;
  }

  const renderPage = () => {
    switch (page) {
      case 'storage': return <StoragePage mode="platform" onOpenBusiness={openBusiness} />;
      case 'business-storage': return <StoragePage mode="business" />;
      case 'leads': return <LeadsPage user={user} bizActions={bizActions || []} navigate={navigate} />;
      case 'customer': return <CustomerPage phone={subParts[0]} user={user} bizActions={bizActions || []} navigate={navigate} />;
      case 'reports': return <ReportsPage mode="business" user={user} bizActions={bizActions || []} />;
      case 'platform-reports': return <ReportsPage mode="platform" user={user} onOpenBusiness={openBusiness} />;
      case 'follow-ups': return <FollowUpSequencePage user={user} bizActions={bizActions || []} />;
      case 'marketing': return <MarketingPage navigate={navigate} />;
      case 'support-desk': return <SupportDeskPage user={user} />;
      case 'support': return <SupportPage user={user} bizActions={bizActions || []} />;
      case 'business-team': return <BusinessTeamPage slug={business?.slug} user={user} bizActions={bizActions || []} />;
      case 'businesses': if (!isPlatformAdmin) return singleBusiness || !myBiz ? null : <BusinessPicker onOpen={(id) => openBusiness(id, 'home')} />;
        return <BusinessesPage user={user} onOpenBusiness={openBusiness} onNavigate={navigate} />;
      case 'submissions': return <SubmissionsPage navigate={navigate} bizActions={bizActions || []} isAdmin={user?.role === 'admin'} />;
      case 'records': return <RecordsPage navigate={navigate} />;
      case 'team': return <TeamPage user={user} navigate={navigate} />;
      case 'health': return <HealthPage user={user} navigate={navigate} subParts={subParts} onOpenBusiness={openBusiness} />;
      case 'app-messages': return <BackendMessagesPage />;
      case 'services': return <ServicesPage />;
      case 'account-requests': return <AccountRequestsPage user={user} onOpenBusiness={openBusiness} onNavigate={navigate} />;
      case 'home': return <HomePage user={user} onPageChange={setPage} options={options} canOpenPage={canOpenPage} />;
      case 'chats': return <ChatsPage subParts={subParts} navigate={navigate} user={user} />;
      case 'contacts': return <ContactsPage user={user} onNavigate={navigate} canBroadcast={isPlatformAdmin || !bizFeatures || bizFeatures.includes('bulk-message')} />;
      case 'template-builder': return <TemplateBuilderPage subParts={subParts} navigate={navigate} />;
      case 'media-library': return <MediaLibraryPage />;
      case 'bulk-message': return <BulkMessagePage onNavigate={navigate} />;
      case 'chatbot-builder': return <ChatbotBuilderPage subParts={subParts} navigate={navigate} />;
      case 'ai-agent-builder': return <AiAgentBuilderPage user={user} navigate={navigate} />;
      case 'about': return <AboutUsPage />;
      case 'admin-settings': return <AdminSettingsPage onLogout={handleLogout} onNavigate={setPage} subParts={subParts} navigate={navigate} user={user} bizFeatures={isPlatformAdmin ? null : bizFeatures} />;
      default: return <HomePage user={user} onPageChange={setPage} options={options} canOpenPage={canOpenPage} />;
    }
  };

  const settingsAt = platformSettings ? 'admin-settings/users' : page;
  return (
    <AppFrame {...frame} active={settingsAt} wide={(page === 'chatbot-builder' && subParts.length > 0) || page === 'admin-settings'} onPhoneMenu={setMenuOpen}
      brand={platformView ? { sub: isPlatformAdmin ? 'Super admin' : 'All businesses' } : { name: business?.name || 'Loading…', logoUrl: business?.logoUrl, sub: business?.accounts?.[0]?.displayPhoneNumber ? `+${business.accounts[0].displayPhoneNumber}` : 'WhatsApp not connected' }}
      groups={platformView ? [{ items: [
        { key: 'businesses', label: 'Businesses', Icon: Building2 },
        ...(isPlatformAdmin || user.isStaff ? [{ key: 'account-requests', label: 'Requests', Icon: UserPlus, badge: openRequests, badgeText: 'waiting' }] : []),
        ...(isPlatformAdmin ? [{ key: 'team', label: 'Team', Icon: UserCog }, { key: 'platform-reports', label: 'Reports', Icon: BarChart3 }, { key: 'storage', label: 'Storage', Icon: HardDrive }] : []),
        { key: 'health', label: 'Errors and problems', Icon: AlertTriangle },
        ...(isPlatformAdmin ? [{ key: 'admin-settings/users', label: 'All users', Icon: Users }] : []),
      ] }] : businessPages({ user, bizActions, bizFeatures, counts, optionStates })}
      bottom={[...(!platformView && showSettings ? [{ key: 'admin-settings', label: 'Settings', Icon: Settings }] : []), { key: 'about', label: 'About us', Icon: Info }]}
      top={<>
        <AccountAlerts user={user} showSettings={showSettings} business={businessId ? business : null} onNavigate={setPage} />
        <PasswordBanner user={user} onChange={() => setPwOpen(true)} />
        {business && businessId && !platformView && page !== 'about' && (business.status === 'paused' || HELP[page]) && (
          <div style={{ flexShrink: 0, padding: '7px 18px', fontSize: 13, fontFamily: FONT, display: 'flex', gap: 10, alignItems: 'center', background: business.status === 'paused' ? '#FEF3C7' : C.surfaceAlt, color: '#92400E', borderBottom: `1px solid ${C.border}` }}>
            {business.status === 'paused' && <b>Paused. Automations, AI agents and sending are off.</b>}
            <span style={{ flex: 1 }} />
            <HelpButton page={page} open={helpOpen} onToggle={() => setHelpOpen(o => !o)} />
          </div>
        )}
        {business && businessId && helpOpen && <HelpPanel page={page} onClose={() => setHelpOpen(false)} />}
        {businessId && !platformView && <OptionBanner option={optionStates[page === 'admin-settings' && subParts[0] === 'integrations' ? 'integrations' : page]} onOpen={setPage} canOpenPage={canOpenPage} />}
      </>}>
      {/* Team members who can reply get the live "Customer waiting → Accept" popup. */}
      {businessId && Array.isArray(bizActions) && bizActions.includes('chats.reply') && (isPlatformAdmin || !bizFeatures || bizFeatures.includes('support-desk')) && (
        <div style={{ display: menuOpen ? 'none' : undefined }}>{/* the open phone menu must stay readable; the sound goes on */}
          <ChatRequestPopup businessId={businessId} onOpenChat={(wa, contact) => navigate('chats', wa, contact)} />
        </div>
      )}
      {pwOpen && <ChangePasswordModal onClose={() => setPwOpen(false)} onChanged={() => setUser(u => (u ? { ...u, mustChangePassword: false } : u))} />}
      <div key={businessId || 'none'} style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'auto' }}>{renderPage()}</div>
    </AppFrame>
  );
}
