import { Suspense, lazy, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { session } from '../api';
import { useRoomStore } from '../state/roomStore';
import MapCanvas from '../components/MapCanvas';
import ChatPanel from '../components/ChatPanel';
import SidePanel from '../components/SidePanel';
import DockPanel from '../components/DockPanel';
import DialogueOverlay from '../components/DialogueOverlay';

// three.js 포함 번들이 크므로 45도 뷰 룸에서만 지연 로딩
const MapCanvas45 = lazy(() => import('../components/MapCanvas45'));

export default function RoomPage() {
  const { code } = useParams<{ code: string }>();
  const nav = useNavigate();
  const { t } = useTranslation();
  const connection = useRoomStore((s) => s.connection);
  const roomName = useRoomStore((s) => s.roomName);
  const viewMode = useRoomStore((s) => s.viewMode);
  const you = useRoomStore((s) => s.you);
  const gmMode = useRoomStore((s) => s.gmMode);
  const setGmMode = useRoomStore((s) => s.setGmMode);
  const connect = useRoomStore((s) => s.connect);
  const disconnect = useRoomStore((s) => s.disconnect);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const sess = session.get();
    if (!sess || !code) {
      nav('/');
      return;
    }
    connect(code.toUpperCase(), sess.token, sess.name).catch(() => {
      useRoomStore.setState({ connection: 'lost' });
    });
    return () => disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);

  const copyCode = () => {
    navigator.clipboard.writeText(code ?? '').then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };

  if (connection === 'lost') {
    return (
      <div className="center-screen">
        <p>{t('room.connectionLost')}</p>
        <button onClick={() => nav('/')}>{t('room.leave')}</button>
      </div>
    );
  }

  if (connection !== 'connected' || !you) {
    return <div className="center-screen">{t('room.connecting')}</div>;
  }

  return (
    <div className="room-layout">
      <header className="room-header">
        <h1>{roomName}</h1>
        <span className="room-code">
          {t('room.code')}: <code>{code}</code>
          <button className="ghost small" onClick={copyCode}>
            {copied ? t('room.copied') : t('room.copyCode')}
          </button>
        </span>
        <span className="badge">{viewMode === 'view45' ? t('lobby.viewModeView45') : t('lobby.viewModeTop2d')}</span>
        {you.role === 'gm' && (
          <span className="gm-mode-toggle" title={t('gm.modeHint')}>
            <button
              className={gmMode === 'builder' ? 'seg active' : 'seg'}
              onClick={() => setGmMode('builder')}
              title={t('gm.modeBuilderFull')}
            >
              {t('gm.modeBuilder')}
            </button>
            <button
              className={gmMode === 'keeper' ? 'seg active' : 'seg'}
              onClick={() => setGmMode('keeper')}
              title={t('gm.modeKeeperFull')}
            >
              {t('gm.modeKeeper')}
            </button>
          </span>
        )}
        <span className={you.role === 'gm' ? 'badge gm' : 'badge'}>
          {you.role === 'gm' ? t('room.roleGm') : t('room.rolePlayer')} · {you.nickname}
        </span>
        <button
          className="ghost"
          onClick={() => {
            disconnect();
            nav('/');
          }}
        >
          {t('room.leave')}
        </button>
      </header>
      <div className="room-main">
        <DockPanel side="left" title={t('panel.participantsTitle')} width={270}>
          <SidePanel />
        </DockPanel>
        <div className="map-area">
          {viewMode === 'view45' ? (
            <Suspense fallback={<div className="map-canvas center-screen">{t('room.connecting')}</div>}>
              <MapCanvas45 />
            </Suspense>
          ) : (
            <MapCanvas />
          )}
          <DialogueOverlay />
        </div>
        <DockPanel side="right" title={t('panel.chatTitle')} width={350}>
          <ChatPanel />
        </DockPanel>
      </div>
    </div>
  );
}
