import { LayoutDashboard, ListChecks, Plug, IndianRupee, Shield, PackagePlus } from 'lucide-react';
import { FONT } from '../constants.js';
import AppFrame from '../components/AppFrame.jsx';
import { OtpOverview, OtpCodes, OtpConnect, OtpUsage, ACCENT } from '../components/otp/OtpSections.jsx';
import BusinessTeamPage from './BusinessTeamPage.jsx';
import ServicesPage from './ServicesPage.jsx';

/** The whole screen for a business that only sends login codes: no chats, leads or automations. */
export default function OtpWorkspace({ frame, business, user, bizActions, section, navigate }) {
  const can = (a) => user?.role === 'admin' || bizActions.includes(a);
  const items = [{ key: 'overview', label: 'Overview', Icon: LayoutDashboard }, { key: 'codes', label: 'Codes', Icon: ListChecks }, { key: 'connect', label: 'Connect', Icon: Plug }, { key: 'usage', label: 'Cost', Icon: IndianRupee },
    ...(can('team.view') || can('team.manage') ? [{ key: 'team', label: 'Team', Icon: Shield }] : []), ...(can('team.manage') || can('integrations.manage') ? [{ key: 'services', label: 'New services', Icon: PackagePlus }] : [])];
  const now = items.some(x => x.key === section) ? section : 'overview'; const go = (k) => navigate('otp', k); const number = business.accounts?.[0]?.displayPhoneNumber;
  return <AppFrame {...frame} onPick={go} active={now} accent={ACCENT} tint="#E6F4EF" groups={[{ name: 'Login codes', items }]} brand={{ name: business.name, logoUrl: business.logoUrl, sub: number ? `+${number}` : 'WhatsApp not connected' }}
    top={business.status === 'paused' && <p role="status" style={{ margin: 0, padding: '10px 20px', background: '#FEF3C7', color: '#92400E', fontSize: 14.5, fontWeight: 600, fontFamily: FONT }}>This business is paused. No codes are sent.</p>}>
    <main style={{ width: '100%', maxWidth: 1440, margin: '0 auto', padding: 'clamp(14px, 2.4vw, 28px)', paddingBottom: 50, boxSizing: 'border-box' }}>
      {now === 'overview' ? <OtpOverview canManage={can('integrations.manage')} go={go} /> : now === 'codes' ? <OtpCodes /> : now === 'connect' ? <OtpConnect canManage={can('integrations.manage')} /> : now === 'usage' ? <OtpUsage canLimit={can('limits.edit')} /> : now === 'services' ? <ServicesPage /> : <BusinessTeamPage slug={business.slug} user={user} bizActions={bizActions} />}
    </main>
  </AppFrame>;
}
