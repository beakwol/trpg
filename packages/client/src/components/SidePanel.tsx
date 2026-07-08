import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { C2S, MAX_CURVE_POINTS, type Visibility } from '@trpg/shared';
import { api, assetUrl, session } from '../api';
import { useRoomStore } from '../state/roomStore';
import i18n from '../i18n';

const VISIBILITIES: Visibility[] = ['public', 'private', 'gm_only', 'hidden'];

export default function SidePanel() {
  const { t } = useTranslation();
  const you = useRoomStore((s) => s.you);
  const players = useRoomStore((s) => s.players);

  if (!you) return null;
  const isGm = you.role === 'gm';

  return (
    <aside className="side-panel">
      <MyProfile />

      <section>
        <h2>{t('room.participants')}</h2>
        <ul className="participants">
          {players.map((p) => (
            <li key={p.memberId} className={p.connected ? '' : 'offline'}>
              <span
                className={p.connected ? 'presence on' : 'presence'}
                title={p.connected ? t('room.online') : t('room.offline')}
              />
              {p.avatarUrl ? (
                <img className="participant-avatar" src={assetUrl(p.avatarUrl)!} alt="" />
              ) : (
                <span className="participant-avatar empty" />
              )}
              <span className="nick" title={p.nickname}>
                {p.alias || p.nickname}
              </span>
              <span className={p.role === 'gm' ? 'badge gm' : 'badge'}>
                {p.role === 'gm' ? t('room.roleGm') : t('room.rolePlayer')}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <ObjectInspector />

      {isGm && <GmSnapshots />}
      {isGm && <CameraCurveEditor />}
    </aside>
  );
}

/** 내 프로필: 별명(상시 변경)·아바타 이미지·플레이어블 아바타(맵 토큰) 배치 */
function MyProfile() {
  const { t } = useTranslation();
  const you = useRoomStore((s) => s.you);
  const players = useRoomStore((s) => s.players);
  const viewMode = useRoomStore((s) => s.viewMode);
  const send = useRoomStore((s) => s.send);
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  const me = players.find((p) => p.memberId === you?.memberId);
  const [alias, setAlias] = useState(me?.alias ?? '');

  useEffect(() => {
    if (me?.alias !== undefined) setAlias(me.alias);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me?.alias]);

  if (!you) return null;
  const avatar = me?.avatarUrl || null;

  const applyAlias = () => {
    if (alias.trim()) send(C2S.MemberUpdateProfile, { alias: alias.trim() });
  };

  const uploadAvatar = async (file: File) => {
    const sess = session.get();
    if (!sess) return;
    setUploading(true);
    try {
      const { url } = await api.uploadAsset(file, sess.token);
      send(C2S.MemberUpdateProfile, { avatarUrl: url });
    } finally {
      setUploading(false);
    }
  };

  const placeAvatar = () => {
    if (!avatar) return;
    // 45도 뷰에서는 스탠딩(세운 이미지), 탑뷰에서는 평면 이미지 토큰으로 배치
    send(C2S.ObjectCreate, {
      type: viewMode === 'view45' ? 'wall' : 'image',
      label: alias || you.nickname,
      assetUrl: avatar,
      x: 260,
      y: 260,
      w: 90,
      h: 130,
      ownerId: you.memberId,
    });
  };

  return (
    <section className="my-profile">
      <h2>{t('profile.title')}</h2>
      <div className="row">
        {avatar ? (
          <img className="profile-avatar" src={assetUrl(avatar)!} alt="" />
        ) : (
          <span className="profile-avatar empty" />
        )}
        <div className="profile-fields">
          <div className="row">
            <input
              value={alias}
              maxLength={20}
              onChange={(e) => setAlias(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) applyAlias();
              }}
              placeholder={t('profile.alias')}
            />
            <button onClick={applyAlias}>{t('profile.aliasApply')}</button>
          </div>
          <div className="row">
            <button className="ghost" onClick={() => fileRef.current?.click()} disabled={uploading}>
              {uploading ? t('map.uploading') : t('profile.uploadAvatar')}
            </button>
            <button onClick={placeAvatar} disabled={!avatar}>
              {t('profile.placeAvatar')}
            </button>
          </div>
        </div>
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) uploadAvatar(f);
          e.target.value = '';
        }}
      />
    </section>
  );
}

/** GM 전용 (45도 뷰): 확대율 구간별 카메라 각도 설정 — 여러 키프레임, 곡선 보간 */
function CameraCurveEditor() {
  const { t } = useTranslation();
  const viewMode = useRoomStore((s) => s.viewMode);
  const cameraCurve = useRoomStore((s) => s.cameraCurve);
  const send = useRoomStore((s) => s.send);
  const gmMode = useRoomStore((s) => s.gmMode);
  const [rows, setRows] = useState<{ zoom: string; angle: string }[]>([]);

  useEffect(() => {
    setRows(
      (cameraCurve ?? [{ zoom: 0, angle: 45 }, { zoom: 100, angle: 45 }]).map((p) => ({
        zoom: String(p.zoom),
        angle: String(p.angle),
      })),
    );
  }, [cameraCurve]);

  // 카메라 편집은 맵 제작 도구 — 빌더 모드에서만 노출
  if (viewMode !== 'view45' || gmMode !== 'builder') return null;

  const setRow = (i: number, key: 'zoom' | 'angle', value: string) => {
    setRows((rs) => rs.map((r, idx) => (idx === i ? { ...r, [key]: value } : r)));
  };

  const apply = () => {
    const points = rows
      .map((r) => ({ zoom: Number(r.zoom), angle: Number(r.angle) }))
      .filter((p) => Number.isFinite(p.zoom) && Number.isFinite(p.angle));
    send(C2S.CameraSetCurve, { points: points.length ? points : null });
  };

  return (
    <section className="camera-editor">
      <h3>{t('camera.editorTitle')}</h3>
      <p className="muted small-text">{t('camera.hint')}</p>
      {rows.map((r, i) => (
        <div className="row camera-row" key={i}>
          <input
            type="number"
            min={0}
            max={100}
            value={r.zoom}
            onChange={(e) => setRow(i, 'zoom', e.target.value)}
            title={t('camera.zoom')}
          />
          <span className="muted">% →</span>
          <input
            type="number"
            min={5}
            max={85}
            value={r.angle}
            onChange={(e) => setRow(i, 'angle', e.target.value)}
            title={t('camera.angle')}
          />
          <span className="muted">°</span>
          <button className="ghost small" onClick={() => setRows((rs) => rs.filter((_, idx) => idx !== i))}>
            ✕
          </button>
        </div>
      ))}
      <div className="row">
        <button
          className="ghost"
          disabled={rows.length >= MAX_CURVE_POINTS}
          onClick={() => setRows((rs) => [...rs, { zoom: '50', angle: '45' }])}
        >
          {t('camera.addPoint')}
        </button>
        <button onClick={apply}>{t('camera.apply')}</button>
        <button className="ghost" onClick={() => send(C2S.CameraSetCurve, { points: null })}>
          {t('camera.reset')}
        </button>
      </div>
    </section>
  );
}

function ObjectInspector() {
  const { t } = useTranslation();
  const you = useRoomStore((s) => s.you);
  const players = useRoomStore((s) => s.players);
  const objects = useRoomStore((s) => s.objects);
  const selectedObjectId = useRoomStore((s) => s.selectedObjectId);
  const send = useRoomStore((s) => s.send);
  const gmMode = useRoomStore((s) => s.gmMode);

  const obj = selectedObjectId ? objects[selectedObjectId] : null;

  const [label, setLabel] = useState('');
  const [w, setW] = useState(80);
  const [h, setH] = useState(80);
  const [rotation, setRotation] = useState(0);
  const [locked, setLocked] = useState(false);
  const [visibility, setVisibility] = useState<Visibility>('public');
  const [allowed, setAllowed] = useState<Set<string>>(new Set());
  const [ownerId, setOwnerId] = useState<string>('');

  useEffect(() => {
    if (!obj) return;
    setLabel(obj.label);
    setW(obj.w);
    setH(obj.h);
    setRotation(obj.rotation);
    setLocked(obj.locked);
    setVisibility(obj.visibility);
    setAllowed(new Set(obj.allowedViewerIds));
    setOwnerId(obj.ownerId ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [obj?.id]);

  if (!you || !obj) return null;
  const isGm = you.role === 'gm';
  const isOwner = obj.ownerId === you.memberId;
  if (!isGm && !isOwner) return null;
  // 키퍼 모드: 진행에 필요한 가시성 공개 전환·소유자 지정만 노출 (제작 편집 숨김)
  const keeperMode = isGm && gmMode === 'keeper';

  const nonGmPlayers = players.filter((p) => p.role !== 'gm');

  const apply = () => {
    send(C2S.ObjectUpdate, {
      objectId: obj.id,
      patch: keeperMode
        ? { ownerId: ownerId || null }
        : { label, w, h, rotation, ...(isGm ? { locked, ownerId: ownerId || null } : {}) },
    });
    if (isGm) {
      send(C2S.ObjectSetVisibility, {
        objectId: obj.id,
        visibility,
        allowedViewerIds: visibility === 'private' ? [...allowed] : [],
      });
    }
  };

  const zEdge = (front: boolean) => {
    const all = Object.values(objects);
    const z = front ? Math.max(...all.map((o) => o.zIndex)) + 1 : Math.min(...all.map((o) => o.zIndex)) - 1;
    send(C2S.ObjectUpdate, { objectId: obj.id, patch: { zIndex: z } });
  };

  return (
    <section className="inspector">
      <h2>{t('object.inspector')}</h2>
      {keeperMode && <p className="muted small-text">{t('gm.keeperInspectorHint')}</p>}
      {!keeperMode && (
        <>
          <label>
            {t('object.label')}
            <input value={label} onChange={(e) => setLabel(e.target.value)} />
          </label>
          <label>
            {t('object.size')}
            <span className="row">
              <input type="number" value={w} min={8} max={4000} onChange={(e) => setW(Number(e.target.value))} />
              ×
              <input type="number" value={h} min={8} max={4000} onChange={(e) => setH(Number(e.target.value))} />
            </span>
          </label>
          <label>
            {t('object.rotation')}
            <input type="number" value={rotation} step={15} onChange={(e) => setRotation(Number(e.target.value))} />
          </label>
          <div className="row">
            <button onClick={() => zEdge(true)}>{t('object.bringFront')}</button>
            <button onClick={() => zEdge(false)}>{t('object.sendBack')}</button>
          </div>
        </>
      )}

      {isGm && (
        <>
          <label>
            {t('object.visibility')}
            <select value={visibility} onChange={(e) => setVisibility(e.target.value as Visibility)}>
              {VISIBILITIES.map((v) => (
                <option key={v} value={v}>
                  {t(`object.visibility.${v}`)}
                </option>
              ))}
            </select>
          </label>
          {visibility === 'private' && (
            <div className="scope-editor">
              <span className="scope-label">{t('object.allowedViewers')}</span>
              {nonGmPlayers.map((p) => (
                <label key={p.memberId} className="indent">
                  <input
                    type="checkbox"
                    checked={allowed.has(p.memberId)}
                    onChange={() => {
                      const next = new Set(allowed);
                      if (next.has(p.memberId)) next.delete(p.memberId);
                      else next.add(p.memberId);
                      setAllowed(next);
                    }}
                  />
                  {p.nickname}
                </label>
              ))}
            </div>
          )}
          <label>
            {t('object.owner')}
            <select value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>
              <option value="">{t('object.noOwner')}</option>
              {players.map((p) => (
                <option key={p.memberId} value={p.memberId}>
                  {p.nickname}
                </option>
              ))}
            </select>
          </label>
          {!keeperMode && (
            <label className="check">
              <input type="checkbox" checked={locked} onChange={(e) => setLocked(e.target.checked)} />
              {t('object.locked')}
            </label>
          )}
        </>
      )}

      <div className="row">
        <button onClick={apply}>{t('object.apply')}</button>
        {!keeperMode && (
          <button className="danger" onClick={() => send(C2S.ObjectDelete, { objectId: obj.id })}>
            {t('object.delete')}
          </button>
        )}
      </div>
    </section>
  );
}

function GmSnapshots() {
  const { t } = useTranslation();
  const snapshots = useRoomStore((s) => s.snapshots);
  const send = useRoomStore((s) => s.send);
  const gmMode = useRoomStore((s) => s.gmMode);
  const [name, setName] = useState('');

  const save = () => {
    send(C2S.SnapshotSave, { name: name.trim() });
    setName('');
  };

  const fmt = new Intl.DateTimeFormat(i18n.language, {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });

  // 빌더: 저장 중심(폼 상단) / 키퍼: 복구(컷 전환) 중심(목록 상단, 저장은 보조)
  const keeper = gmMode === 'keeper';

  const saveForm = (
    <div className="row">
      <input value={name} onChange={(e) => setName(e.target.value)} placeholder={t('gm.snapshotName')} />
      <button className={keeper ? 'ghost' : ''} onClick={save}>
        {t('gm.saveSnapshot')}
      </button>
    </div>
  );

  const list =
    snapshots.length === 0 ? (
      <p className="muted">{t('gm.noSnapshots')}</p>
    ) : (
      <ul className="snapshot-list">
        {snapshots.map((s) => (
          <li key={s.id}>
            <span className="snap-name">{s.name}</span>
            <span className="time">{fmt.format(new Date(s.createdAt))}</span>
            <button
              onClick={() => {
                if (window.confirm(t('gm.restoreConfirm', { name: s.name })))
                  send(C2S.SnapshotRestore, { snapshotId: s.id });
              }}
            >
              {t('gm.restore')}
            </button>
            {!keeper && (
              <button className="danger ghost" onClick={() => send(C2S.SnapshotDelete, { snapshotId: s.id })}>
                {t('gm.deleteSnapshot')}
              </button>
            )}
          </li>
        ))}
      </ul>
    );

  return (
    <section className="gm-tools">
      <h2>{t('gm.tools')}</h2>
      <h3>{t('gm.snapshots')}</h3>
      {keeper ? (
        <>
          {list}
          {saveForm}
        </>
      ) : (
        <>
          {saveForm}
          {list}
        </>
      )}
    </section>
  );
}
