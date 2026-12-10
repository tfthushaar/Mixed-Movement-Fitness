import { Building2, CalendarDays, Dumbbell, Home, Inbox as InboxIcon, LogOut, Megaphone, Settings as SettingsIcon, UserPlus, Users, UsersRound, type LucideIcon } from 'lucide-react';
import { Suspense, lazy, type ReactNode } from 'react';

import { AppProvider, useApp, useRoute, useSession } from './lib/app';
import { viewGym } from './lib/data';
import { supabase } from './lib/supabase';
import { Auth } from './pages/Auth';
import Demo from './pages/Demo';
import { Button, ConfirmHost, GymLogo, Loading, ToastHost } from './ui/ui';

const HomePage = lazy(() => import('./pages/Home'));
const MembersPage = lazy(() => import('./pages/Members'));
const MemberPage = lazy(() => import('./pages/Member'));
const ProgramsPage = lazy(() => import('./pages/Programs'));
const FeedPage = lazy(() => import('./pages/Feed'));
const InboxPage = lazy(() => import('./pages/Inbox'));
const TeamPage = lazy(() => import('./pages/Team'));
const SettingsPage = lazy(() => import('./pages/Settings'));
const PlatformPage = lazy(() => import('./pages/Platform'));
const SchedulePage = lazy(() => import('./pages/Schedule'));
const TrialsPage = lazy(() => import('./pages/Trials'));

interface NavItem {
  path: string;
  label: string;
  icon: LucideIcon;
  count?: number;
  show: boolean;
  /** Shown in the phone's bottom bar (the rest are reached from Settings). */
  phone: boolean;
}

function Shell() {
  const { me, gym, members, isOwner, refresh } = useApp();
  const visiting = me.platform_admin && gym != null && gym.id !== me.gym_id;
  const route = useRoute();
  const page = route[0] ?? (gym ? '' : 'gyms');
  const waiting = members.reduce((n, m) => n + m.openCheckins + m.unread, 0);

  const items: NavItem[] = [
    { path: '', label: 'Home', icon: Home, show: !!gym, phone: true },
    { path: 'schedule', label: 'Schedule', icon: CalendarDays, show: !!gym, phone: true },
    { path: 'members', label: 'Members', icon: Users, show: !!gym, phone: true },
    { path: 'inbox', label: 'Inbox', icon: InboxIcon, count: waiting, show: !!gym, phone: true },
    { path: 'trials', label: 'Trials', icon: UserPlus, show: !!gym, phone: false },
    { path: 'programs', label: 'Programs', icon: Dumbbell, show: !!gym, phone: false },
    { path: 'feed', label: 'Feed', icon: Megaphone, show: !!gym, phone: false },
    { path: 'team', label: 'Team', icon: UsersRound, show: !!gym && isOwner, phone: false },
    { path: 'gyms', label: 'All gyms', icon: Building2, show: me.platform_admin, phone: false },
    { path: 'settings', label: 'Settings', icon: SettingsIcon, show: true, phone: true },
  ];
  const visible = items.filter((i) => i.show);
  const current = (path: string) => (path === '' ? page === '' : page === path || (path === 'members' && page === 'member'));

  let content: ReactNode;
  switch (page) {
    case '':
      content = <HomePage />;
      break;
    case 'members':
      content = route[1] ? <MemberPage id={route[1]} tab={route[2]} /> : <MembersPage />;
      break;
    case 'schedule':
      content = <SchedulePage />;
      break;
    case 'trials':
      content = <TrialsPage />;
      break;
    case 'programs':
      content = <ProgramsPage />;
      break;
    case 'feed':
      content = <FeedPage />;
      break;
    case 'inbox':
      content = <InboxPage />;
      break;
    case 'team':
      content = <TeamPage />;
      break;
    case 'gyms':
      content = <PlatformPage />;
      break;
    case 'settings':
      content = <SettingsPage />;
      break;
    default:
      content = <HomePage />;
  }

  return (
    <div className="shell">
      <nav className="side" aria-label="Main">
        <div className="brand">
          {gym && <GymLogo name={gym.name} branding={gym.branding} size={38} />}
          <div className="grow">
            <div className="brand-name">{gym?.name ?? 'Metakai'}</div>
            <div className="tiny faint">MMF Studio · Powered by Metakai</div>
          </div>
        </div>
        {visible.map((i) => (
          <a key={i.path} className="nav" href={`#/${i.path}`} aria-current={current(i.path) ? 'page' : undefined}>
            <i.icon size={19} />
            {i.label}
            {i.count ? <span className="count">{i.count}</span> : null}
          </a>
        ))}
        <div className="side-foot">
          <div className="small strong truncate">{me.display_name}</div>
          <div className="tiny faint" style={{ marginBottom: 8 }}>
            {me.platform_admin ? 'Platform admin · ' : ''}
            {me.role === 'owner' ? 'Owner' : 'Trainer'}
          </div>
          <Button variant="secondary" size="sm" icon={LogOut} onClick={() => supabase.auth.signOut()}>
            Sign out
          </Button>
        </div>
      </nav>
      <main className="main" id="main">
        {visiting && (
          <div className="notice row wrap" style={{ marginBottom: 'var(--gap)' }} role="status">
            <span className="grow small">
              <strong>{`Viewing ${gym!.name}`}</strong> as platform admin. Everything you do here happens in this gym.
            </span>
            <Button
              size="sm"
              variant="secondary"
              onClick={async () => {
                await viewGym(null);
                await refresh();
                window.location.hash = '#/gyms';
              }}
            >
              Back to my gym
            </Button>
          </div>
        )}
        <Suspense fallback={<Loading />}>{content}</Suspense>
      </main>
      <nav className="bottom-nav" aria-label="Main">
        {visible
          .filter((i) => i.phone)
          .map((i) => (
            <a key={i.path} href={`#/${i.path}`} aria-current={current(i.path) ? 'page' : undefined}>
              <i.icon size={22} />
              {i.label}
              {i.count ? <span className="nav-dot">{i.count > 9 ? '9+' : i.count}</span> : null}
            </a>
          ))}
      </nav>
    </div>
  );
}

export default function App() {
  const { session, ready } = useSession();
  const route = useRoute();
  if (!ready) return <Loading />;
  if (route[0] === 'demo')
    return (
      <>
        <Demo />
        <ToastHost />
      </>
    );
  return (
    <>
      {session ? (
        <AppProvider key={session.user.id} session={session}>
          {({ me, error }) =>
            me == null ? (
              error ? (
                <div className="auth">
                  <div className="card auth-card stack">
                    <h2>Couldn’t open your gym</h2>
                    <p className="muted">{error}</p>
                    <Button onClick={() => window.location.reload()}>Try again</Button>
                    <Button variant="secondary" onClick={() => supabase.auth.signOut()}>
                      Sign out
                    </Button>
                  </div>
                </div>
              ) : (
                <Loading />
              )
            ) : me.role === 'member' ? (
              <div className="auth">
                <div className="card auth-card stack">
                  <h2>This is a member account</h2>
                  <p className="muted">Members use the Metakai Train app. Gym staff sign in here with their username.</p>
                  <Button onClick={() => supabase.auth.signOut()}>Sign out</Button>
                </div>
              </div>
            ) : (
              <Shell />
            )
          }
        </AppProvider>
      ) : (
        <Auth />
      )}
      <ToastHost />
      <ConfirmHost />
    </>
  );
}
