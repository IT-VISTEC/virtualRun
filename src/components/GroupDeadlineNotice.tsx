import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { getMyGroup, type AppSettings, type MyGroup } from '../lib/api';
import { Icon } from './Icons';

const GROUP_MAX = 4;
const fmtLock = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
const daysLeft = (iso: string) => Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000));
/** Once per day, and again after every new sign-in (last_sign_in_at changes on each login). */
const seenKey = (login: string) => `vr-group-notice-${new Date().toISOString().slice(0, 10)}-${login}`;

/**
 * Pop-up while groups are still open: once a day, for runners without a group
 * (or whose group still has free spots). Hidden after the lock.
 */
export default function GroupDeadlineNotice({ settings, inGroup }: { settings: AppSettings | null; inGroup: boolean }) {
  const { user } = useAuth();
  const login = `${user?.id ?? ''}:${user?.last_sign_in_at ?? ''}`;
  const [open, setOpen] = useState(false);
  const [group, setGroup] = useState<MyGroup | null>(null);

  useEffect(() => {
    if (!settings || Date.now() >= new Date(settings.group_lock_at).getTime()) return;
    try {
      if (localStorage.getItem(seenKey(login))) return;
    } catch {
      /* storage blocked: still show */
    }
    let alive = true;
    (inGroup ? getMyGroup() : Promise.resolve(null))
      .then((g) => {
        if (!alive) return;
        if (g && g.members.length >= GROUP_MAX) return; // full group: nothing to do
        setGroup(g);
        setOpen(true);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [settings, inGroup, login]);

  if (!open || !settings) return null;
  const close = () => {
    try {
      localStorage.setItem(seenKey(login), '1');
    } catch {
      /* ignore */
    }
    setOpen(false);
  };
  const lock = fmtLock(settings.group_lock_at);
  const left = daysLeft(settings.group_lock_at);
  const spots = group ? GROUP_MAX - group.members.length : 0;

  return (
    <div className="modal-backdrop" onClick={close}>
      <div className="modal gdn" role="dialog" aria-modal="true" aria-labelledby="gdn-title" onClick={(e) => e.stopPropagation()}>
        <span className="gdn-ic" aria-hidden="true">
          <Icon name="users" size={26} />
        </span>
        <span className="gdn-pill">
          <Icon name="clock" size={14} /> {left <= 1 ? 'Last day' : `${left} days left`}
        </span>
        {group ? (
          <>
            <h2 id="gdn-title">Your group has {spots} open {spots === 1 ? 'spot' : 'spots'}</h2>
            <p className="muted">
              Invite teammates to <b>{group.name}</b> before <b>{lock}</b> (Bangkok). After that, groups are locked.
            </p>
            <div className="gdn-code">
              <span className="muted small">Join code</span>
              <strong>{group.join_code}</strong>
            </div>
          </>
        ) : (
          <>
            <h2 id="gdn-title">Groups are open until {lock}</h2>
            <p className="muted">
              Team up with up to 4 people and every km you run adds to your group. You can create or join a group until{' '}
              <b>{lock}</b> (Bangkok).
            </p>
          </>
        )}
        <div className="gdn-actions">
          <Link to="/team" className="btn-accent" onClick={close}>
            {group ? 'Open my group' : 'Create or join a group'}
          </Link>
          <button type="button" className="btn-link" onClick={close}>
            Not now
          </button>
        </div>
      </div>
    </div>
  );
}
