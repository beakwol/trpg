import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { ViewMode } from '@trpg/shared';
import { api, session, type Session } from '../api';
import i18n from '../i18n';

type Tab = 'guest' | 'login' | 'register';

export default function Lobby() {
  const { t } = useTranslation();
  const nav = useNavigate();
  const [sess, setSess] = useState<Session | null>(session.get());
  const [tab, setTab] = useState<Tab>('guest');
  const [nickname, setNickname] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [roomName, setRoomName] = useState('');
  const [roomViewMode, setRoomViewMode] = useState<ViewMode>('top2d');
  const [joinCode, setJoinCode] = useState('');
  const [myRooms, setMyRooms] = useState<{ id: string; code: string; name: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (sess) api.myRooms(sess.token).then(setMyRooms).catch(() => setMyRooms([]));
  }, [sess]);

  const run = async (fn: () => Promise<void>) => {
    setError(null);
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'error');
    } finally {
      setBusy(false);
    }
  };

  const doGuest = () =>
    run(async () => {
      if (!nickname.trim()) throw new Error(t('lobby.error.needNickname'));
      const r = await api.guest(nickname.trim());
      const s: Session = { token: r.token, name: r.nickname ?? nickname.trim(), kind: 'guest' };
      session.set(s);
      setSess(s);
    });

  const doLogin = () =>
    run(async () => {
      const r = await api.login(email, password);
      const s: Session = { token: r.token, name: r.user!.displayName, kind: 'user' };
      session.set(s);
      setSess(s);
    });

  const doRegister = () =>
    run(async () => {
      const r = await api.register(email, password, displayName);
      const s: Session = { token: r.token, name: r.user!.displayName, kind: 'user' };
      session.set(s);
      setSess(s);
    });

  const doCreateRoom = () =>
    run(async () => {
      if (!roomName.trim() || !sess) return;
      // 뷰 형식은 생성 시 GM이 결정, 이후 변경 불가
      const r = await api.createRoom(roomName.trim(), sess.token, roomViewMode);
      nav(`/room/${r.code}`);
    });

  const doJoin = () =>
    run(async () => {
      if (!joinCode.trim() || !sess) return;
      try {
        const r = await api.roomByCode(joinCode.trim().toUpperCase(), sess.token);
        nav(`/room/${r.code}`);
      } catch {
        throw new Error(t('lobby.error.roomNotFound'));
      }
    });

  const changeLang = (lng: string) => {
    localStorage.setItem('trpg.lang', lng);
    i18n.changeLanguage(lng);
    document.title = i18n.t('app.title');
  };

  return (
    <div className="lobby">
      <header className="lobby-header">
        <h1>{t('app.title')}</h1>
        <p className="tagline">{t('app.tagline')}</p>
        <label className="lang-select">
          {t('lobby.language')}{' '}
          <select value={i18n.language} onChange={(e) => changeLang(e.target.value)}>
            <option value="ko">한국어</option>
            <option value="en">English</option>
            <option value="ja">日本語</option>
          </select>
        </label>
      </header>

      {error && <div className="error-banner">{error}</div>}

      {!sess ? (
        <section className="card">
          <div className="tabs">
            {(['guest', 'login', 'register'] as Tab[]).map((tb) => (
              <button key={tb} className={tab === tb ? 'tab active' : 'tab'} onClick={() => setTab(tb)}>
                {t(`lobby.${tb === 'guest' ? 'guestTab' : tb === 'login' ? 'loginTab' : 'registerTab'}`)}
              </button>
            ))}
          </div>
          {tab === 'guest' && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                doGuest();
              }}
            >
              <input value={nickname} onChange={(e) => setNickname(e.target.value)} placeholder={t('lobby.nickname')} />
              <button disabled={busy}>{t('lobby.guestStart')}</button>
            </form>
          )}
          {tab === 'login' && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                doLogin();
              }}
            >
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder={t('lobby.email')} />
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={t('lobby.password')}
              />
              <button disabled={busy}>{t('lobby.login')}</button>
            </form>
          )}
          {tab === 'register' && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                doRegister();
              }}
            >
              <input
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder={t('lobby.displayName')}
              />
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder={t('lobby.email')} />
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={t('lobby.password')}
              />
              <button disabled={busy}>{t('lobby.register')}</button>
            </form>
          )}
        </section>
      ) : (
        <>
          <section className="card">
            <div className="session-row">
              <span>{t('lobby.loggedInAs', { name: sess.name })}</span>
              <button
                className="ghost"
                onClick={() => {
                  session.clear();
                  setSess(null);
                  setMyRooms([]);
                }}
              >
                {t('lobby.logout')}
              </button>
            </div>
          </section>

          <section className="card">
            <h2>{t('lobby.createRoom')}</h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                doCreateRoom();
              }}
            >
              <input value={roomName} onChange={(e) => setRoomName(e.target.value)} placeholder={t('lobby.roomName')} />
              <label className="viewmode-select">
                {t('lobby.viewMode')}
                <select value={roomViewMode} onChange={(e) => setRoomViewMode(e.target.value as ViewMode)}>
                  <option value="top2d">{t('lobby.viewModeTop2d')}</option>
                  <option value="view45">{t('lobby.viewModeView45')}</option>
                </select>
              </label>
              <button disabled={busy}>{t('lobby.create')}</button>
            </form>
          </section>

          <section className="card">
            <h2>{t('lobby.joinRoom')}</h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                doJoin();
              }}
            >
              <input
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                placeholder={t('lobby.roomCode')}
                maxLength={6}
              />
              <button disabled={busy}>{t('lobby.join')}</button>
            </form>
          </section>

          <section className="card">
            <h2>{t('lobby.myRooms')}</h2>
            {myRooms.length === 0 ? (
              <p className="muted">{t('lobby.noRooms')}</p>
            ) : (
              <ul className="room-list">
                {myRooms.map((r) => (
                  <li key={r.id}>
                    <button className="link" onClick={() => nav(`/room/${r.code}`)}>
                      {r.name} <code>{r.code}</code>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}
