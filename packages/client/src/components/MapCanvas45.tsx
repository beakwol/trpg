import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useThree, type ThreeEvent } from '@react-three/fiber';
import { Html, useGLTF, useTexture } from '@react-three/drei';
import * as THREE from 'three';
import { useTranslation } from 'react-i18next';
import { C2S, angleForZoom, canMoveObject, type MapObject } from '@trpg/shared';
import { api, assetUrl, session } from '../api';
import { useRoomStore } from '../state/roomStore';

/** 1px(2D 좌표) = 0.01 world unit — 탑뷰(top2d)와 좌표계 호환 유지 (맵 공유 시 배치 재현) */
const PX = 0.01;
const FOV = 50;
const MIN_DIST = 2;
const MAX_DIST = 60;
const TOKEN_COLORS = ['#e05563', '#4f8cff', '#42b883', '#e6a23c', '#9b6dff', '#38bdf8', '#f472b6'];

interface View {
  tx: number;
  tz: number;
  dist: number;
}

interface NodeProps {
  o: MapObject;
  selected: boolean;
  onDown: (e: ThreeEvent<PointerEvent>) => void;
}

const visBadge = (o: MapObject) =>
  o.visibility === 'private' ? '🔒 ' : o.visibility === 'gm_only' ? '👁 ' : o.visibility === 'hidden' ? '🙈 ' : '';

/** 현재 줌 거리(dist) → 확대율 % (0 = 최대 축소, 100 = 최대 확대) */
function zoomPctOf(dist: number): number {
  return ((MAX_DIST - dist) / (MAX_DIST - MIN_DIST)) * 100;
}

/**
 * 줌 연동 카메라: GM이 설정한 구간표(cameraCurve)를 단조 곡선 보간해
 * 확대율에 따라 각도가 점진적으로 변한다. 미설정 시 45도 고정.
 */
function CameraRig({ view }: { view: View }) {
  const camera = useThree((s) => s.camera);
  const cameraCurve = useRoomStore((s) => s.cameraCurve);
  useEffect(() => {
    const angle = THREE.MathUtils.degToRad(angleForZoom(cameraCurve, zoomPctOf(view.dist)));
    camera.position.set(view.tx, Math.sin(angle) * view.dist, view.tz + Math.cos(angle) * view.dist);
    camera.lookAt(view.tx, 0, view.tz);
  }, [camera, view, cameraCurve]);
  return null;
}

function SelectRing({ r }: { r: number }) {
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]}>
      <ringGeometry args={[r * 1.1, r * 1.3, 32]} />
      <meshBasicMaterial color="#4f8cff" side={THREE.DoubleSide} />
    </mesh>
  );
}

function TokenNode({ o, selected, onDown }: NodeProps) {
  const r = (o.w * PX) / 2;
  return (
    <group position={[(o.x + o.w / 2) * PX, 0, (o.y + o.h / 2) * PX]} onPointerDown={onDown}>
      <mesh position={[0, 0.15, 0]}>
        <cylinderGeometry args={[r, r, 0.3, 24]} />
        <meshStandardMaterial color={o.color} />
      </mesh>
      {selected && <SelectRing r={r} />}
      {(o.label || o.visibility !== 'public') && (
        <Html center position={[0, 0.55, 0]} zIndexRange={[10, 0]}>
          <span className="token3d-label">
            {visBadge(o)}
            {o.label}
          </span>
        </Html>
      )}
    </group>
  );
}

/** 바닥에 눕힌 2D 이미지 */
function FlatImageNode({ o, selected, onDown }: NodeProps) {
  const tex = useTexture(assetUrl(o.assetUrl!)!);
  return (
    <group position={[(o.x + o.w / 2) * PX, 0.01, (o.y + o.h / 2) * PX]} onPointerDown={onDown}>
      <mesh rotation={[-Math.PI / 2, 0, -THREE.MathUtils.degToRad(o.rotation)]}>
        <planeGeometry args={[o.w * PX, o.h * PX]} />
        <meshBasicMaterial map={tex} transparent toneMapped={false} />
      </mesh>
      {selected && <SelectRing r={(Math.max(o.w, o.h) * PX) / 2} />}
    </group>
  );
}

/** 2D 이미지를 벽처럼 세운 오브젝트: (x, y)를 바닥선으로 h 높이만큼 기립 */
function WallImageNode({ o, selected, onDown }: NodeProps) {
  const tex = useTexture(assetUrl(o.assetUrl!)!);
  return (
    <group
      position={[(o.x + o.w / 2) * PX, 0, o.y * PX]}
      rotation={[0, -THREE.MathUtils.degToRad(o.rotation), 0]}
      onPointerDown={onDown}
    >
      <mesh position={[0, (o.h * PX) / 2, 0]}>
        <planeGeometry args={[o.w * PX, o.h * PX]} />
        <meshBasicMaterial map={tex} transparent side={THREE.DoubleSide} toneMapped={false} />
      </mesh>
      {selected && <SelectRing r={(o.w * PX) / 2} />}
    </group>
  );
}

/** GLB/glTF 3D 모델: w를 최대 치수로 정규화, 바닥(y=0)에 안착 */
function ModelNode({ o, selected, onDown }: NodeProps) {
  const gltf = useGLTF(assetUrl(o.assetUrl!)!);
  const obj3d = useMemo(() => {
    const cloned = gltf.scene.clone(true);
    const box = new THREE.Box3().setFromObject(cloned);
    const size = box.getSize(new THREE.Vector3());
    const maxDim = Math.max(size.x, size.y, size.z) || 1;
    cloned.scale.setScalar((o.w * PX) / maxDim);
    const scaled = new THREE.Box3().setFromObject(cloned);
    const center = scaled.getCenter(new THREE.Vector3());
    cloned.position.x -= center.x;
    cloned.position.z -= center.z;
    cloned.position.y -= scaled.min.y;
    return cloned;
  }, [gltf.scene, o.w]);
  return (
    <group
      position={[(o.x + o.w / 2) * PX, 0, (o.y + o.w / 2) * PX]}
      rotation={[0, -THREE.MathUtils.degToRad(o.rotation), 0]}
      onPointerDown={onDown}
    >
      <primitive object={obj3d} />
      {selected && <SelectRing r={(o.w * PX) / 2} />}
    </group>
  );
}

/** 배경 이미지를 바닥 텍스처로: 2D 좌표 (0,0)이 이미지 좌상단과 일치 */
function GroundImage({ url }: { url: string }) {
  const tex = useTexture(url);
  const img = tex.image as { width: number; height: number };
  const w = (img?.width ?? 1000) * PX;
  const h = (img?.height ?? 1000) * PX;
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[w / 2, 0, h / 2]}>
      <planeGeometry args={[w, h]} />
      <meshBasicMaterial map={tex} toneMapped={false} />
    </mesh>
  );
}

function Scene({ view, setView }: { view: View; setView: React.Dispatch<React.SetStateAction<View>> }) {
  const objects = useRoomStore((s) => s.objects);
  const background = useRoomStore((s) => s.background);
  const you = useRoomStore((s) => s.you);
  const send = useRoomStore((s) => s.send);
  const selectedObjectId = useRoomStore((s) => s.selectedObjectId);
  const selectObject = useRoomStore((s) => s.selectObject);
  const moveObjectLocal = useRoomStore((s) => s.moveObjectLocal);
  const size = useThree((s) => s.size);
  const dragRef = useRef<{ objectId: string; offX: number; offZ: number; lastSent: number } | null>(null);
  const panRef = useRef<{ startX: number; startY: number; startTx: number; startTz: number } | null>(null);

  if (!you) return null;
  const viewer = { memberId: you.memberId, role: you.role };

  // 화면 1px이 바닥에서 몇 world unit인지 (팬 이동량 계산)
  const worldPerPixel = (2 * Math.tan(THREE.MathUtils.degToRad(FOV / 2)) * view.dist) / size.height;

  const startDrag = (o: MapObject) => (e: ThreeEvent<PointerEvent>) => {
    if (e.nativeEvent.button !== 0) return;
    e.stopPropagation();
    selectObject(o.id);
    if (!canMoveObject(o, viewer)) return;
    dragRef.current = { objectId: o.id, offX: o.x * PX - e.point.x, offZ: o.y * PX - e.point.z, lastSent: 0 };
  };

  const onGroundDown = (e: ThreeEvent<PointerEvent>) => {
    if (e.nativeEvent.button !== 0) return;
    selectObject(null);
    panRef.current = {
      startX: e.nativeEvent.clientX,
      startY: e.nativeEvent.clientY,
      startTx: view.tx,
      startTz: view.tz,
    };
  };

  const onGroundMove = (e: ThreeEvent<PointerEvent>) => {
    const d = dragRef.current;
    if (d) {
      const nx = (e.point.x + d.offX) / PX;
      const ny = (e.point.z + d.offZ) / PX;
      moveObjectLocal(d.objectId, nx, ny);
      const now = Date.now();
      if (now - d.lastSent > 50) {
        d.lastSent = now;
        send(C2S.ObjectMove, { objectId: d.objectId, x: nx, y: ny });
      }
      return;
    }
    const p = panRef.current;
    if (p) {
      const dx = e.nativeEvent.clientX - p.startX;
      const dy = e.nativeEvent.clientY - p.startY;
      setView((v) => ({ ...v, tx: p.startTx - dx * worldPerPixel, tz: p.startTz - dy * worldPerPixel }));
    }
  };

  const endPointer = () => {
    const d = dragRef.current;
    if (d) {
      const obj = useRoomStore.getState().objects[d.objectId];
      if (obj) send(C2S.ObjectMove, { objectId: d.objectId, x: obj.x, y: obj.y });
    }
    dragRef.current = null;
    panRef.current = null;
  };

  const objs = Object.values(objects).sort((a, b) => a.zIndex - b.zIndex);

  return (
    <>
      <CameraRig view={view} />
      <ambientLight intensity={0.9} />
      <directionalLight position={[6, 12, 6]} intensity={0.9} />
      <gridHelper args={[60, 60, '#343947', '#232733']} position={[0, -0.005, 0]} />

      {/* 포인터 캐치용 바닥: 빈 곳 드래그 = 팬, 오브젝트 드래그 중 = 바닥 교차점 추적 */}
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, -0.01, 0]}
        onPointerDown={onGroundDown}
        onPointerMove={onGroundMove}
        onPointerUp={endPointer}
        onPointerLeave={endPointer}
      >
        <planeGeometry args={[600, 600]} />
        <meshBasicMaterial color="#14161c" />
      </mesh>

      <Suspense fallback={null}>
        {background && <GroundImage url={assetUrl(background)!} />}
        {objs.map((o) => {
          const sel = o.id === selectedObjectId;
          const down = startDrag(o);
          if (o.type === 'image' && o.assetUrl) return <FlatImageNode key={o.id} o={o} selected={sel} onDown={down} />;
          if (o.type === 'wall' && o.assetUrl) return <WallImageNode key={o.id} o={o} selected={sel} onDown={down} />;
          if (o.type === 'model' && o.assetUrl) return <ModelNode key={o.id} o={o} selected={sel} onDown={down} />;
          return <TokenNode key={o.id} o={o} selected={sel} onDown={down} />;
        })}
      </Suspense>
    </>
  );
}

/** 45도 고정 시점 3D 맵 (view45 룸 전용). GM이 룸 생성 시 선택하며 변경 불가. */
export default function MapCanvas45() {
  const { t } = useTranslation();
  const you = useRoomStore((s) => s.you);
  const background = useRoomStore((s) => s.background);
  const send = useRoomStore((s) => s.send);
  const gmMode = useRoomStore((s) => s.gmMode);
  const [view, setView] = useState<View>({ tx: 3, tz: 3, dist: 12 });
  const [uploading, setUploading] = useState(false);
  const imgInputRef = useRef<HTMLInputElement>(null);
  const wallInputRef = useRef<HTMLInputElement>(null);
  const modelInputRef = useRef<HTMLInputElement>(null);
  const bgInputRef = useRef<HTMLInputElement>(null);

  if (!you) return null;
  const isGm = you.role === 'gm';

  const onWheel = (e: React.WheelEvent) => {
    setView((v) => ({
      ...v,
      dist: Math.min(MAX_DIST, Math.max(MIN_DIST, v.dist * (e.deltaY > 0 ? 1.1 : 1 / 1.1))),
    }));
  };

  const centerPx = () => ({ x: view.tx / PX, y: view.tz / PX });

  const addToken = () => {
    const c = centerPx();
    send(C2S.ObjectCreate, {
      type: 'token',
      label: isGm ? '' : you.nickname,
      color: TOKEN_COLORS[Math.floor(Math.random() * TOKEN_COLORS.length)],
      x: c.x - 36,
      y: c.y - 36,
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

  const addFlat = (file: File) =>
    withUpload(file, (url) => {
      const c = centerPx();
      send(C2S.ObjectCreate, { type: 'image', label: file.name, assetUrl: url, x: c.x - 100, y: c.y - 100, w: 200, h: 200 });
    });

  const addWall = (file: File) =>
    withUpload(file, (url) => {
      const c = centerPx();
      send(C2S.ObjectCreate, { type: 'wall', label: file.name, assetUrl: url, x: c.x - 100, y: c.y, w: 200, h: 150 });
    });

  const addModel = (file: File) =>
    withUpload(file, (url) => {
      const c = centerPx();
      send(C2S.ObjectCreate, { type: 'model', label: file.name, assetUrl: url, x: c.x - 50, y: c.y - 50, w: 100, h: 100 });
    });

  const setBg = (file: File) => withUpload(file, (url) => send(C2S.MapSetBackground, { url }));

  const fileInput = (ref: React.RefObject<HTMLInputElement>, accept: string, onFile: (f: File) => void) => (
    <input
      ref={ref}
      type="file"
      accept={accept}
      hidden
      onChange={(e) => {
        const f = e.target.files?.[0];
        if (f) onFile(f);
        e.target.value = '';
      }}
    />
  );

  return (
    <div className="map-canvas map-canvas-3d" onWheel={onWheel}>
      <Canvas camera={{ fov: FOV, near: 0.1, far: 500, position: [3, 8, 11] }}>
        <Scene view={view} setView={setView} />
      </Canvas>

      {/* 키퍼 모드(GM 진행용)에서는 제작 도구를 숨겨 실수 방지 — 이동/선택은 그대로 가능 */}
      {(!isGm || gmMode === 'builder') && (
        <div className="map-toolbar">
          <button onClick={addToken}>{t('map.addToken')}</button>
          <button onClick={() => imgInputRef.current?.click()}>{t('map.addFlatImage')}</button>
          <button onClick={() => wallInputRef.current?.click()}>{t('map.addWall')}</button>
          <button onClick={() => modelInputRef.current?.click()}>{t('map.addModel')}</button>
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
      <div className="map-hint">{t('map.zoomHint45')}</div>

      {fileInput(imgInputRef, 'image/*', addFlat)}
      {fileInput(wallInputRef, 'image/*', addWall)}
      {fileInput(modelInputRef, '.glb,.gltf', addModel)}
      {fileInput(bgInputRef, 'image/*', setBg)}
    </div>
  );
}
