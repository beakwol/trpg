import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { C2S, canMoveObject, type MapObject } from '@trpg/shared';
import { api, assetUrl, session } from '../api';
import { useRoomStore } from '../state/roomStore';

const MIN_SCALE = 0.2;
const MAX_SCALE = 4;
const TOKEN_COLORS = ['#e05563', '#4f8cff', '#42b883', '#e6a23c', '#9b6dff', '#38bdf8', '#f472b6'];

interface DragState {
  mode: 'pan' | 'object';
  pointerId: number;
  startClientX: number;
  startClientY: number;
  origin: { x: number; y: number };
  objectId?: string;
  lastSent: number;
}

export default function MapCanvas() {
  const { t } = useTranslation();
  const objects = useRoomStore((s) => s.objects);
  const background = useRoomStore((s) => s.background);
  const you = useRoomStore((s) => s.you);
  const send = useRoomStore((s) => s.send);
  const selectedObjectId = useRoomStore((s) => s.selectedObjectId);
  const selectObject = useRoomStore((s) => s.selectObject);
  const moveObjectLocal = useRoomStore((s) => s.moveObjectLocal);
  const gmMode = useRoomStore((s) => s.gmMode);

  const [view, setView] = useState({ x: 60, y: 40, scale: 1 });
  const [uploading, setUploading] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const bgInputRef = useRef<HTMLInputElement>(null);
  const imgInputRef = useRef<HTMLInputElement>(null);
  const drag = useRef<DragState | null>(null);

  if (!you) return null;
  const viewer = { memberId: you.memberId, role: you.role };
  const isGm = you.role === 'gm';

  const onWheel = (e: React.WheelEvent) => {
    const r = ref.current!.getBoundingClientRect();
    const mx = e.clientX - r.left;
    const my = e.clientY - r.top;
    setView((v) => {
      const ns = Math.min(MAX_SCALE, Math.max(MIN_SCALE, v.scale * (e.deltaY < 0 ? 1.1 : 1 / 1.1)));
      const k = ns / v.scale;
      return { scale: ns, x: mx - k * (mx - v.x), y: my - k * (my - v.y) };
    });
  };

  const onCanvasPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    selectObject(null);
    drag.current = {
      mode: 'pan',
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origin: { x: view.x, y: view.y },
      lastSent: 0,
    };
    ref.current!.setPointerCapture(e.pointerId);
  };

  const onObjectPointerDown = (e: React.PointerEvent, obj: MapObject) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    selectObject(obj.id);
    if (!canMoveObject(obj, viewer)) return;
    drag.current = {
      mode: 'object',
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origin: { x: obj.x, y: obj.y },
      objectId: obj.id,
      lastSent: 0,
    };
    ref.current!.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.pointerId) return;
    const dx = e.clientX - d.startClientX;
    const dy = e.clientY - d.startClientY;
    if (d.mode === 'pan') {
      setView((v) => ({ ...v, x: d.origin.x + dx, y: d.origin.y + dy }));
    } else if (d.objectId) {
      const nx = d.origin.x + dx / view.scale;
      const ny = d.origin.y + dy / view.scale;
      moveObjectLocal(d.objectId, nx, ny);
      const now = Date.now();
      if (now - d.lastSent > 50) {
        d.lastSent = now;
        send(C2S.ObjectMove, { objectId: d.objectId, x: nx, y: ny });
      }
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.pointerId) return;
    if (d.mode === 'object' && d.objectId) {
      const obj = useRoomStore.getState().objects[d.objectId];
      if (obj) send(C2S.ObjectMove, { objectId: d.objectId, x: obj.x, y: obj.y });
    }
    drag.current = null;
  };

  const centerOfView = () => {
    const r = ref.current?.getBoundingClientRect();
    const cx = (r?.width ?? 600) / 2;
    const cy = (r?.height ?? 400) / 2;
    return { x: (cx - view.x) / view.scale, y: (cy - view.y) / view.scale };
  };

  const addToken = () => {
    const c = centerOfView();
    send(C2S.ObjectCreate, {
      type: 'token',
      label: isGm ? '' : you.nickname,
      color: TOKEN_COLORS[Math.floor(Math.random() * TOKEN_COLORS.length)],
      x: c.x,
      y: c.y,
      w: 72,
      h: 72,
    });
  };

  const withUpload = async (file: File, fn: (url: string) => void) => {
    const sess = session.get();
    if (!sess) return;
    setUploading(true);
    try {
      const { url } = await api.uploadAsset(file, sess.token);
      fn(url);
    } finally {
      setUploading(false);
    }
  };

  const onImageFile = (file: File) =>
    withUpload(file, (url) => {
      const c = centerOfView();
      send(C2S.ObjectCreate, { type: 'image', label: file.name, assetUrl: url, x: c.x, y: c.y, w: 200, h: 200 });
    });

  const onBgFile = (file: File) => withUpload(file, (url) => send(C2S.MapSetBackground, { url }));

  const objs = Object.values(objects).sort((a, b) => a.zIndex - b.zIndex);

  return (
    <div
      className="map-canvas"
      ref={ref}
      onWheel={onWheel}
      onPointerDown={onCanvasPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
    >
      <div className="map-world" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}>
        {background && <img className="map-bg" src={assetUrl(background)!} alt="" draggable={false} />}
        {objs.map((o) => (
          <div
            key={o.id}
            className={[
              'map-object',
              o.type,
              selectedObjectId === o.id ? 'selected' : '',
              o.visibility !== 'public' ? 'nonpublic' : '',
            ].join(' ')}
            style={{
              left: o.x,
              top: o.y,
              width: o.w,
              height: o.h,
              zIndex: o.zIndex,
              transform: `rotate(${o.rotation}deg)`,
              background: o.type === 'token' ? o.color : undefined,
            }}
            onPointerDown={(e) => onObjectPointerDown(e, o)}
          >
            {(o.type === 'image' || o.type === 'wall') && o.assetUrl ? (
              // 탑뷰에서는 벽 이미지도 평면으로 표시 (뷰 모드는 룸 고정이므로 공유 맵 열람 대비 폴백)
              <img src={assetUrl(o.assetUrl)!} alt={o.label} draggable={false} />
            ) : o.type === 'model' ? (
              <span className="token-label">🧊 {o.label}</span>
            ) : (
              <span className="token-label">{o.label}</span>
            )}
            {o.visibility !== 'public' && (
              <span className="vis-badge">
                {o.visibility === 'private' ? '🔒' : o.visibility === 'gm_only' ? '👁' : '🙈'}
              </span>
            )}
          </div>
        ))}
      </div>

      {/* 키퍼 모드(GM 진행용)에서는 제작 도구를 숨겨 실수 방지 — 이동/선택은 그대로 가능 */}
      {(!isGm || gmMode === 'builder') && (
        <div className="map-toolbar">
          <button onClick={addToken}>{t('map.addToken')}</button>
          <button onClick={() => imgInputRef.current?.click()}>{t('map.addImage')}</button>
          {isGm && (
            <>
              <button onClick={() => bgInputRef.current?.click()}>{t('map.setBackground')}</button>
              {background && (
                <button onClick={() => send(C2S.MapSetBackground, { url: null })}>{t('map.clearBackground')}</button>
              )}
            </>
          )}
          {uploading && <span className="muted">{t('map.uploading')}</span>}
        </div>
      )}
      <div className="map-hint">{t('map.zoomHint')}</div>

      <input
        ref={imgInputRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onImageFile(f);
          e.target.value = '';
        }}
      />
      <input
        ref={bgInputRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onBgFile(f);
          e.target.value = '';
        }}
      />
    </div>
  );
}
