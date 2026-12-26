import { useEffect, useState } from 'react';
import { SnowyPage } from '../holiday/SnowyPage';
import { Avatar } from '../ui/Avatar';
import { Button } from '../ui/Button';

interface AdminUser {
  id: string;
  email: string;
  displayName: string;
  pictureUrl: string | null;
  naughty: boolean;
}

type LoadState = 'loading' | 'ready' | 'denied' | 'failed';

const MESSAGES: Record<Exclude<LoadState, 'ready'>, string> = {
  loading: 'Loading...',
  denied: 'Page not found',
  failed: 'Something went wrong. Reload to try again.',
};

/**
 * Who sees this page is decided by the server refusing its requests. Nothing
 * here is a security check: anyone can read this code in the bundle.
 */
export function AdminPage() {
  const [loadState, setLoadState] = useState<LoadState>('loading');
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [holidayTheme, setHolidayTheme] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);

  useEffect(() => {
    Promise.all([fetch('/api/admin/users'), fetch('/api/admin/holiday-theme')])
      .then(async ([usersRes, themeRes]) => {
        if ([usersRes, themeRes].some((r) => [401, 403].includes(r.status))) {
          setLoadState('denied');
          return;
        }
        if (!usersRes.ok || !themeRes.ok) {
          throw new Error(`Status ${usersRes.status}, ${themeRes.status}`);
        }
        setUsers((await usersRes.json()) as AdminUser[]);
        setHolidayTheme(((await themeRes.json()) as { on: boolean }).on);
        setLoadState('ready');
      })
      .catch((err) => {
        console.error('Failed to load admin page:', err);
        setLoadState('failed');
      });
  }, []);

  const save = async (path: string, body: object, onSaved: () => void) => {
    setSaving(true);
    setSaveFailed(false);
    try {
      const res = await fetch(`/api/admin${path}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(`Status ${res.status}`);
      onSaved();
    } catch (err) {
      console.error('Failed to save:', err);
      setSaveFailed(true);
    } finally {
      setSaving(false);
    }
  };

  const toggleNaughty = (user: AdminUser) => {
    const naughty = !user.naughty;
    void save(
      `/users/${encodeURIComponent(user.id)}/naughty`,
      { naughty },
      () =>
        setUsers((prev) =>
          prev.map((u) => (u.id === user.id ? { ...u, naughty } : u))
        )
    );
  };

  const toggleHolidayTheme = () => {
    const on = !holidayTheme;
    void save('/holiday-theme', { on }, () => setHolidayTheme(on));
  };

  if (loadState !== 'ready') {
    return (
      <SnowyPage>
        <p style={{ color: '#fff', textAlign: 'center', padding: '80px 20px' }}>
          {MESSAGES[loadState]}
        </p>
      </SnowyPage>
    );
  }

  return (
    <SnowyPage>
      <div
        style={{ maxWidth: '600px', margin: '0 auto', padding: '40px 20px' }}
      >
        <h1 style={{ fontSize: '28px', color: '#fff', marginBottom: '8px' }}>
          The Naughty List
        </h1>
        <p
          style={{
            color: 'rgba(255,255,255,0.75)',
            fontSize: '14px',
            marginBottom: '24px',
          }}
        >
          Changes apply the next time that player loads the page.
        </p>
        {saveFailed && (
          <p role="alert" style={{ color: '#fecaca', marginBottom: '12px' }}>
            That change was not saved. Try again.
          </p>
        )}
        <ul
          style={{
            listStyle: 'none',
            backgroundColor: '#fff',
            borderRadius: '12px',
            boxShadow: '0 4px 16px rgba(0,0,0,0.15)',
          }}
        >
          {users.map((user, idx) => (
            <li
              key={user.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '12px',
                padding: '12px 16px',
                borderTop: idx > 0 ? '1px solid #e5e7eb' : 'none',
              }}
            >
              <Avatar url={user.pictureUrl} size={36} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 600, color: '#111827' }}>
                  {user.displayName}
                </div>
                <div
                  style={{
                    fontSize: '13px',
                    color: '#6b7280',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {user.email}
                </div>
              </div>
              <Button
                variant={user.naughty ? 'danger' : 'secondary'}
                role="switch"
                aria-checked={user.naughty}
                aria-label={`${user.displayName} is naughty`}
                disabled={saving}
                onClick={() => toggleNaughty(user)}
              >
                {user.naughty ? 'Naughty' : 'Nice'}
              </Button>
            </li>
          ))}
        </ul>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            marginTop: '24px',
            padding: '12px 16px',
            backgroundColor: '#fff',
            borderRadius: '12px',
            boxShadow: '0 4px 16px rgba(0,0,0,0.15)',
          }}
        >
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 600, color: '#111827' }}>
              Christmas theme
            </div>
            <div style={{ fontSize: '13px', color: '#6b7280' }}>
              For everyone, from their next page load.
            </div>
          </div>
          <Button
            variant={holidayTheme ? 'primary' : 'secondary'}
            role="switch"
            aria-checked={holidayTheme}
            aria-label="Christmas theme"
            disabled={saving}
            onClick={toggleHolidayTheme}
          >
            {holidayTheme ? 'On' : 'Off'}
          </Button>
        </div>
      </div>
    </SnowyPage>
  );
}
