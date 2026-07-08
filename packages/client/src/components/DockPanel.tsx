import { useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

type Mode = 'docked' | 'collapsed' | 'floating';

/**
 * 좌우 패널 컨테이너: 고정(docked) 외에
 * ① 화면 안 플로팅 창으로 분리(floating) ② 옆으로 접기(collapsed)를 지원한다.
 * 모드는 사용자별 로컬 설정(localStorage)으로 유지된다.
 */
export default function DockPanel({
  side,
  title,
  width,
  children,
}: {
  side: 'left' | 'right';
  title: string;
  width: number;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const storageKey = `trpg.panel.${side}`;
  const [mode, setModeState] = useState<Mode>(() => {
    const saved = localStorage.getItem(storageKey);
    return saved === 'collapsed' || saved === 'floating' ? saved : 'docked';
  });
  const [pos, setPos] = useState(() => ({
    x: side === 'left' ? 72 : Math.max(72, window.innerWidth - width - 96),
    y: 88,
  }));
  const drag = useRef<{ pointerId: number; dx: number; dy: number } | null>(null);

  const setMode = (m: Mode) => {
    setModeState(m);
    localStorage.setItem(storageKey, m);
  };

  const startDrag = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    drag.current = { pointerId: e.pointerId, dx: e.clientX - pos.x, dy: e.clientY - pos.y };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const onDragMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.pointerId) return;
    setPos({
      x: Math.max(0, Math.min(window.innerWidth - 140, e.clientX - d.dx)),
      y: Math.max(44, Math.min(window.innerHeight - 80, e.clientY - d.dy)),
    });
  };

  const endDrag = () => {
    drag.current = null;
  };

  const expandIcon = side === 'left' ? '▶' : '◀';
  const collapseIcon = side === 'left' ? '◀' : '▶';

  if (mode === 'collapsed') {
    return (
      <div className={`dock-strip ${side}`}>
        <button className="dock-btn" title={t('panel.expand')} onClick={() => setMode('docked')}>
          {expandIcon}
        </button>
        <span className="dock-strip-title">{title}</span>
      </div>
    );
  }

  if (mode === 'floating') {
    return (
      <>
        <div className={`dock-strip ${side}`}>
          <button className="dock-btn" title={t('panel.dock')} onClick={() => setMode('docked')}>
            {expandIcon}
          </button>
          <span className="dock-strip-title">{title}</span>
        </div>
        <div className="dock-floating" style={{ left: pos.x, top: pos.y, width }}>
          <div
            className="dock-header draggable"
            onPointerDown={startDrag}
            onPointerMove={onDragMove}
            onPointerUp={endDrag}
          >
            <span className="dock-title">{title}</span>
            <button className="dock-btn" title={t('panel.dock')} onClick={() => setMode('docked')}>
              ⇤
            </button>
            <button className="dock-btn" title={t('panel.collapse')} onClick={() => setMode('collapsed')}>
              —
            </button>
          </div>
          <div className="dock-content">{children}</div>
        </div>
      </>
    );
  }

  return (
    <div className={`dock docked ${side}`} style={{ width }}>
      <div className="dock-header">
        <span className="dock-title">{title}</span>
        <button className="dock-btn" title={t('panel.float')} onClick={() => setMode('floating')}>
          ⧉
        </button>
        <button className="dock-btn" title={t('panel.collapse')} onClick={() => setMode('collapsed')}>
          {collapseIcon}
        </button>
      </div>
      <div className="dock-content">{children}</div>
    </div>
  );
}
