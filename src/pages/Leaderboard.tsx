import { KeyboardEvent, ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import {
  LeaderGroup,
  LeaderIndividual,
  LeaderTeam,
  getAppSettings,
  leaderboardGroups,
  leaderboardIndividual,
  leaderboardTeams,
} from '../lib/api';
import { CountUp, Confetti } from '../components/Celebrate';
import { DEFAULT_AVATAR_BG, getDefaultAvatar, presetChibiUrl } from '../lib/avatars';
import { fmtKmTotal } from '../lib/format';
import { Icon } from '../components/Icons';
import './Leaderboard.css';

type Tab = 'individual' | 'group' | 'team';
const TABS: { id: Tab; label: string }[] = [
  { id: 'individual', label: 'Individual' },
  { id: 'group', label: 'Group' },
  { id: 'team', label: 'Team' },
];

type Load<T> = { status: 'loading' } | { status: 'error'; error: string } | { status: 'ready'; rows: T[] };

const isTab = (v: string | null): v is Tab => v === 'individual' || v === 'group' || v === 'team';
const ordinal = (n: number) => {
  const suffix = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th';
  return `${n}${suffix}`;
};
const hasKm = (rows: { total_km: number | null }[]) => rows.length > 0 && rows.every((r) => r.total_km != null);
/** Everybody tied on rank 1 => nothing has been counted yet (rows include 0 km). */
const allTied = (rows: { rank: number }[]) => rows.length > 1 && rows.every((r) => r.rank === rows[0].rank);

/** Loads a board the first time `active` is true (only the tab being viewed is fetched). */
function useBoard<T>(fetcher: () => Promise<T[]>, active: boolean) {
  const [state, setState] = useState<Load<T>>({ status: 'loading' });
  const started = useRef(false);
  const load = useCallback(() => {
    let alive = true;
    setState({ status: 'loading' });
    fetcher()
      .then((rows) => alive && setState({ status: 'ready', rows }))
      .catch((e: unknown) => alive && setState({ status: 'error', error: e instanceof Error ? e.message : String(e) }));
    return () => {
      alive = false;
    };
  }, [fetcher]);
  useEffect(() => {
    if (!active || started.current) return;
    started.current = true;
    load(); // no cleanup: a StrictMode re-mount must not drop the first (and only) fetch
  }, [active, load]);
  return [state, load] as const;
}

function Avatar({ src, seed, chibi, bg, size = 40, className = '' }: {
  src: string | null; seed: string; chibi?: string | null; bg?: string | null; size?: number; className?: string;
}) {
  const fallback = getDefaultAvatar(seed);
  // A chibi preset is drawn from the app's own file (no picture data from the database).
  const first = presetChibiUrl(chibi) || src || fallback;
  const [url, setUrl] = useState(first);
  useEffect(() => setUrl(first), [first]);
  return (
    <img
      className={`lb-avatar ${className}`}
      style={chibi ? { background: bg || DEFAULT_AVATAR_BG } : undefined}
      src={url}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      onError={() => url !== fallback && setUrl(fallback)}
    />
  );
}

function Km({ km }: { km: number | null }) {
  if (km == null) return null;
  return (
    <span className="lb-km">
      {fmtKmTotal(km)}
      <small> km</small>
    </span>
  );
}

/** rank null => not ranked yet (everyone tied before any run counts). */
function RankBadge({ rank }: { rank: number | null }) {
  if (rank == null)
    return (
      <span className="lb-rank">
        <span aria-hidden="true">–</span>
        <span className="lb-sr">Not ranked yet</span>
      </span>
    );
  return (
    <span className="lb-rank">
      <span className="lb-sr">Rank </span>
      {rank}
    </span>
  );
}

function MeChip({ label }: { label: string }) {
  return <span className="lb-me">{label}</span>;
}

/* ───────── Podium (results, only after an admin reveals distances) ───────── */

type PodiumItem = { key: string; rank: number; name: string; sub: string; km: number; mine: boolean; pic: ReactNode };

const stepDelay = (rank: number) => (rank >= 3 ? 0 : rank === 2 ? 220 : 440);

function Podium({ items, title, userId }: { items: PodiumItem[]; title: string; userId: string }) {
  if (items.length === 0) return null;
  const meOnPodium = items.some((i) => i.mine);
  // Visual order 2 · 1 · 3; ties keep their shared rank number.
  const order = [items[1], items[0], items[2]].filter(Boolean) as PodiumItem[];
  return (
    <section className="lb-podium" aria-label={title}>
      <h2 className="lb-podium-title">{title}</h2>
      <ol className="lb-podium-row">
        {order.map((it) => (
          <li key={it.key} className={`lb-podium-place p${Math.min(it.rank, 3)}${it.mine ? ' is-me' : ''}`}>
            <span className="lb-podium-pic">{it.pic}</span>
            <span className="lb-podium-name" title={it.name}>{it.name}</span>
            <span className="lb-podium-sub">{it.sub}</span>
            <span className="lb-podium-km"><CountUp value={it.km} format={fmtKmTotal} delayMs={stepDelay(it.rank) + 350} /><small> km</small></span>
            <span className="lb-podium-step" aria-label={`Rank ${it.rank}`}>{it.rank}</span>
          </li>
        ))}
      </ol>
      <Confetti onceKey={`vr-results-confetti-${userId}`} big={meOnPodium} />
    </section>
  );
}

function podiumFor(tab: Tab, rows: unknown[]): PodiumItem[] {
  const top = (rows as { rank: number; total_km: number | null }[]).filter((r) => r.total_km != null && r.total_km > 0).slice(0, 3);
  if (tab === 'individual')
    return (top as LeaderIndividual[]).map((r) => ({
      key: r.user_id, rank: r.rank, name: r.display_name, sub: r.team ?? '', km: r.total_km ?? 0, mine: r.is_me,
      pic: <Avatar src={r.avatar_url} seed={r.user_id} chibi={r.avatar_chibi} bg={r.avatar_bg} size={64} className="lb-podium-av" />,
    }));
  if (tab === 'group')
    return (top as LeaderGroup[]).map((g) => ({
      key: g.group_id, rank: g.rank, name: g.name, sub: `${g.member_count} members`, km: g.total_km ?? 0, mine: g.is_mine,
      pic: <Avatar src={g.avatar_url} seed={g.group_id} size={64} className="lb-podium-av" />,
    }));
  return (top as LeaderTeam[]).map((t) => ({
    key: t.team, rank: t.rank, name: `Team ${t.team}`, sub: `${t.member_count} members`, km: t.total_km ?? 0, mine: t.is_mine,
    pic: <span className="lb-team-code lb-podium-av" aria-hidden="true">{t.team}</span>,
  }));
}

/* ───────── Individual ───────── */

function IndividualBoard({ rows }: { rows: LeaderIndividual[] }) {
  if (rows.length === 0) return <Empty text="No registered runners yet." />;
  const tied = allTied(rows);
  return (
    <>
      {tied && <Empty text="No runs have been counted yet. Ranks appear after the first day of the event." soft />}
      {(
        <ol className="lb-list" aria-label="All runners">
          {rows.map((r) => (
            <li key={r.user_id} className={`${r.is_me ? 'is-me' : ''}${!tied && r.rank <= 3 ? ' is-top' : ''}`} aria-current={r.is_me ? 'true' : undefined} data-me={r.is_me || undefined}>
              <RankBadge rank={tied ? null : r.rank} />
              <Avatar src={r.avatar_url} seed={r.user_id} chibi={r.avatar_chibi} bg={r.avatar_bg} />
              <span className="lb-who">
                <span className="lb-name">{r.display_name}</span>
                <span className="lb-sub">
                  {r.team && <span>{r.team}</span>}
                  {r.is_me && <MeChip label="You" />}
                </span>
              </span>
              <Km km={r.total_km} />
            </li>
          ))}
        </ol>
      )}
    </>
  );
}

/* ───────── Groups ───────── */

function GroupBoard({ rows }: { rows: LeaderGroup[] }) {
  if (rows.length === 0)
    return (
      <Empty text="No groups yet.">
        <Link className="btn-ghost" to="/team">
          Create a group
        </Link>
      </Empty>
    );
  const tied = allTied(rows);
  return (
    <>
      {tied && <Empty text="No runs have been counted yet. Ranks appear after the first day of the event." soft />}
      <ol className="lb-list" aria-label="Groups">
        {rows.map((g) => (
          <li
            key={g.group_id}
            className={`${g.is_mine ? 'is-me' : ''}${!tied && g.rank <= 3 ? ' is-top' : ''}`}
            aria-current={g.is_mine ? 'true' : undefined}
            data-me={g.is_mine || undefined}
          >
            <RankBadge rank={tied ? null : g.rank} />
            <Avatar src={g.avatar_url} seed={g.group_id} />
            <span className="lb-who">
              <span className="lb-name">{g.name}</span>
              <span className="lb-sub">
                <span className="lb-members">
                  {g.member_count}/4 members
                </span>
                {g.is_mine && <MeChip label="Your group" />}
              </span>
            </span>
            <Km km={g.total_km} />
          </li>
        ))}
      </ol>
    </>
  );
}

/* ───────── Teams ───────── */

function TeamBoard({ rows }: { rows: LeaderTeam[] }) {
  if (rows.length === 0) return <Empty text="No teams to show." />;
  const tied = allTied(rows);
  const max = Math.max(0, ...rows.map((t) => t.total_km ?? 0));
  return (
    <>
      {tied && <Empty text="No runs have been counted yet. Ranks appear after the first day of the event." soft />}
      <ol className="lb-list lb-teams" aria-label="Teams">
        {rows.map((t) => (
          <li
            key={t.team}
            className={`${t.is_mine ? 'is-me' : ''}${!tied && t.rank <= 3 ? ' is-top' : ''}`}
            aria-current={t.is_mine ? 'true' : undefined}
            data-me={t.is_mine || undefined}
          >
            <RankBadge rank={tied ? null : t.rank} />
            <span className="lb-team-code" aria-hidden="true">
              {t.team}
            </span>
            <span className="lb-who">
              <span className="lb-name">{t.team}</span>
              <span className="lb-sub">
                <span className="lb-members">
                  {t.member_count} {t.member_count === 1 ? 'member' : 'members'}
                </span>
                {t.is_mine && <MeChip label="Your team" />}
              </span>
              {t.total_km != null && max > 0 && (
                <span className="lb-team-bar" aria-hidden="true">
                  <span style={{ width: `${Math.max(2, (t.total_km / max) * 100)}%` }} />
                </span>
              )}
            </span>
            <Km km={t.total_km} />
          </li>
        ))}
      </ol>
    </>
  );
}

/* ───────── Shared bits ───────── */

function Empty({ text, soft, children }: { text: string; soft?: boolean; children?: ReactNode }) {
  return (
    <div className={`lb-empty${soft ? ' soft' : ''}`}>
      <p>{text}</p>
      {children}
    </div>
  );
}

function Skeleton() {
  return (
    <div className="lb-list lb-skeleton" aria-hidden="true">
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="lb-skel-row">
          <span />
          <span />
          <span />
        </div>
      ))}
    </div>
  );
}

function MyStanding({
  tab,
  state,
  onJump,
}: {
  tab: Tab;
  state: Load<LeaderIndividual> | Load<LeaderGroup> | Load<LeaderTeam>;
  onJump: () => void;
}) {
  if (state.status !== 'ready') return null;
  const rows = state.rows as Array<{ rank: number; is_me?: boolean; is_mine?: boolean; total_km: number | null }>;
  const mine = rows.find((r) => r.is_me || r.is_mine);
  const tied = allTied(rows);

  if (!mine) {
    if (tab === 'group')
      return (
        <div className="lb-standing">
          <span className="lb-standing-text">You are not in a group yet.</span>
          <Link className="btn-link" to="/team">
            Create or join a group
          </Link>
        </div>
      );
    return null;
  }

  // Nothing counted yet: the board shows its own notice, so skip the standing bar.
  if (tied) return null;

  const what = tab === 'individual' ? 'You are' : tab === 'group' ? 'Your group is' : 'Your team is';
  return (
    <div className="lb-standing">
      <span className="lb-standing-text">
        {what} <strong>{ordinal(mine.rank)}</strong> of {rows.length}
        {mine.total_km != null && <> &middot; {fmtKmTotal(mine.total_km)} km</>}
      </span>
      {rows.length > 6 && (
        <button type="button" className="btn-link" onClick={onJump}>
          Show me
        </button>
      )}
    </div>
  );
}

/* ───────── Page ───────── */

export default function Leaderboard() {
  const { isAdmin, user } = useAuth();
  const [params, setParams] = useSearchParams();
  const qTab = params.get('tab');
  const tab: Tab = isTab(qTab) ? qTab : 'individual';
  const tabRefs = useRef<Record<Tab, HTMLButtonElement | null>>({ individual: null, group: null, team: null });
  const panelRef = useRef<HTMLDivElement>(null);

  const [ind, reloadInd] = useBoard(leaderboardIndividual, tab === 'individual');
  const [grp, reloadGrp] = useBoard(leaderboardGroups, tab === 'group');
  const [team, reloadTeam] = useBoard(leaderboardTeams, tab === 'team');
  const [revealed, setRevealed] = useState<boolean | null>(null);
  const [teamsRevealed, setTeamsRevealed] = useState(false);

  useEffect(() => {
    let alive = true;
    getAppSettings()
      .then((s) => {
        if (!alive) return;
        setRevealed(!!s.reveal_distances);
        setTeamsRevealed(!!s.reveal_teams);
      })
      .catch(() => alive && setRevealed(null));
    return () => {
      alive = false;
    };
  }, []);

  const state = tab === 'individual' ? ind : tab === 'group' ? grp : team;
  const reload = tab === 'individual' ? reloadInd : tab === 'group' ? reloadGrp : reloadTeam;

  const setTab = (t: Tab) => {
    const next = new URLSearchParams(params);
    if (t === 'individual') next.delete('tab');
    else next.set('tab', t);
    setParams(next, { replace: true });
  };

  const onTabKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    const i = TABS.findIndex((t) => t.id === tab);
    let n = -1;
    if (e.key === 'ArrowRight') n = (i + 1) % TABS.length;
    else if (e.key === 'ArrowLeft') n = (i + TABS.length - 1) % TABS.length;
    else if (e.key === 'Home') n = 0;
    else if (e.key === 'End') n = TABS.length - 1;
    if (n < 0) return;
    e.preventDefault();
    setTab(TABS[n].id);
    tabRefs.current[TABS[n].id]?.focus();
  };

  const jumpToMe = () => {
    const el = panelRef.current?.querySelector<HTMLElement>('[data-me]');
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.setAttribute('tabindex', '-1');
    el.focus({ preventScroll: true });
  };

  // Distances visible? (revealed for everyone, or admin preview while still hidden.)
  const shownKm = state.status === 'ready' && hasKm(state.rows as { total_km: number | null }[]);
  // Team km can be revealed on their own (reveal_teams); individual and group km stay hidden then.
  const teamOnly = tab === 'team' && teamsRevealed && revealed === false;
  const adminPreview = shownKm && isAdmin && revealed === false && !teamOnly;

  return (
    <div className="page lb-page">
      <header className="page-head reveal">
        <div>
          <h1>Leaderboard</h1>
          <p className="muted">1–15 Dec</p>
        </div>
      </header>

      <div className="lb-tabs reveal" role="tablist" aria-label="Leaderboard type">
        {TABS.map((t) => (
          <button
            key={t.id}
            ref={(el) => (tabRefs.current[t.id] = el)}
            type="button"
            role="tab"
            id={`lb-tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls="lb-panel"
            tabIndex={tab === t.id ? 0 : -1}
            className={tab === t.id ? 'on' : undefined}
            onClick={() => setTab(t.id)}
            onKeyDown={onTabKey}
          >
            {t.label}
          </button>
        ))}
      </div>

      {shownKm ? (
        adminPreview ? (
          <p className="lb-note admin">
            <Icon name="shield" size={16} />
            Admin view: distances are shown to admins only. Other runners see ranks only.
          </p>
        ) : teamOnly ? (
          <p className="lb-note">
            <Icon name="clock" size={16} />
            Team totals are rounded, count runs up to yesterday and update once a day
          </p>
        ) : null
      ) : (
        <p className="lb-note">
          <Icon name="lock" size={16} />
          Distances stay hidden until the event ends · today's runs join the ranking after midnight
        </p>
      )}

      <div
        id="lb-panel"
        ref={panelRef}
        role="tabpanel"
        aria-labelledby={`lb-tab-${tab}`}
        aria-busy={state.status === 'loading'}
        className="lb-panel"
      >
        {state.status === 'loading' && <Skeleton />}
        {state.status === 'error' && (
          <div className="alert lb-error" role="alert">
            <span>Couldn't load the leaderboard: {state.error}</span>
            <button type="button" className="btn-ghost" onClick={reload}>
              Try again
            </button>
          </div>
        )}
        {state.status === 'ready' && (
          <>
            {revealed === true && (
              <Podium
                userId={user?.id ?? ''}
                items={podiumFor(tab, state.rows)}
                title={tab === 'individual' ? 'Top runners' : tab === 'group' ? 'Top groups' : 'Top teams'}
              />
            )}
            <MyStanding tab={tab} state={state} onJump={jumpToMe} />
            {tab === 'individual' && <IndividualBoard rows={state.rows as LeaderIndividual[]} />}
            {tab === 'group' && <GroupBoard rows={state.rows as LeaderGroup[]} />}
            {tab === 'team' && <TeamBoard rows={state.rows as LeaderTeam[]} />}
          </>
        )}
      </div>
    </div>
  );
}
