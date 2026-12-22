"use client";

import { Html, useTexture } from "@react-three/drei";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import * as THREE from "three";
import { HERO_DISHES, type HeroDishKey } from "./dishes";

type Point = [number, number, number];
type Item = "lamp" | HeroDishKey;
const damp = THREE.MathUtils.damp;

/** Width, width-to-height ratio and depth of each photographed object. */
const SHAPE: Record<Item, { width: number; ratio: number; depth: number }> = {
  lamp: { width: 3.3, ratio: 1.611, depth: 0.55 },
  dosa: { width: 2.05, ratio: 1.397, depth: 0.3 },
  biryani: { width: 1.85, ratio: 1.441, depth: 0.5 },
  jamun: { width: 1.2, ratio: 1.124, depth: 0.4 },
  paneer: { width: 1.85, ratio: 1.59, depth: 0.45 },
};
const FILES = Object.fromEntries((Object.keys(SHAPE) as Item[]).map((k) => [k, `/scene/${k}.webp`])) as Record<Item, string>;
useTexture.preload(Object.values(FILES));

const DIM = new THREE.Color("#cbbfa6"); // matches the photos to the evening light of the wall
const LIT = new THREE.Color("#fffaf0");

/** A photo on a domed surface: its middle is nearer than its rim, so it has real depth when it turns. */
function Photo({ item, lit }: { item: Item; lit: boolean }) {
  const map = useTexture(FILES[item], (t) => {
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
  });
  const material = useRef<THREE.MeshBasicMaterial>(null);
  const { width, ratio, depth } = SHAPE[item];
  const geometry = useMemo(() => {
    const plane = new THREE.PlaneGeometry(width, width / ratio, 40, 32);
    const p = plane.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = (p.getX(i) / width) * 2;
      const y = ((p.getY(i) * ratio) / width) * 2;
      p.setZ(i, depth * Math.sqrt(Math.max(0, 1 - 0.5 * (x * x + y * y))) - depth * 0.6);
    }
    return plane;
  }, [width, ratio, depth]);
  useFrame((_, dt) => {
    material.current?.color.lerp(lit ? LIT : DIM, 1 - Math.exp(-6 * dt));
  });
  return <mesh geometry={geometry}><meshBasicMaterial ref={material} map={map} color={DIM} transparent alphaTest={0.02} toneMapped={false} /></mesh>;
}

/** A soft round gradient, used for glow, smoke and shadow. */
function useSoft(strength: number) {
  return useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 128;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      const soft = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
      soft.addColorStop(0, `rgba(255,255,255,${strength})`);
      soft.addColorStop(0.45, `rgba(255,255,255,${strength * 0.38})`);
      soft.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = soft;
      ctx.fillRect(0, 0, 128, 128);
    }
    return new THREE.CanvasTexture(canvas);
  }, [strength]);
}

function Lamp({ onRub }: { onRub: () => void }) {
  const group = useRef<THREE.Group>(null);
  const glow = useRef<THREE.SpriteMaterial>(null);
  const soft = useSoft(1);
  const [near, setNear] = useState(false);
  useFrame((state, dt) => {
    if (!group.current || !glow.current) return;
    group.current.rotation.y = damp(group.current.rotation.y, state.pointer.x * (near ? 0.42 : 0.22), 3, dt);
    group.current.rotation.x = damp(group.current.rotation.x, -state.pointer.y * 0.08, 3, dt);
    group.current.position.y = damp(group.current.position.y, near ? -1.27 : -1.33, 5, dt);
    glow.current.opacity = damp(glow.current.opacity, near ? 0.42 : 0.16, 4, dt);
  });
  return (
    <>
      <sprite position={[0, -1.1, -0.9]} scale={[6, 3.8, 1]} raycast={() => null}><spriteMaterial ref={glow} map={soft} color="#e0a04a" transparent opacity={0.16} depthWrite={false} /></sprite>
      <sprite position={[0.05, -2.3, -0.5]} scale={[4, 0.55, 1]} raycast={() => null}><spriteMaterial map={soft} color="#000000" transparent opacity={0.9} depthWrite={false} /></sprite>
      <group ref={group} position={[0, -1.33, 0]}
        onPointerOver={(e) => { e.stopPropagation(); setNear(true); }} onPointerOut={() => setNear(false)}
        onClick={(e) => { e.stopPropagation(); onRub(); }}>
        <Photo item="lamp" lit={near} />
      </group>
    </>
  );
}

const PUFFS = 26;
function Smoke() {
  const group = useRef<THREE.Group>(null);
  const soft = useSoft(0.6);
  useFrame(({ clock }) => {
    group.current?.children.forEach((child, i) => {
      const t = (i / PUFFS + clock.elapsedTime * 0.03) % 1;
      child.position.set(-1.6 + t * 1.9 + Math.sin(t * 5 + clock.elapsedTime * 0.3) * 0.5 * t, -0.93 + t * 3.1, -0.3 - t);
      child.scale.setScalar(0.12 + t * 1.7);
      (child as THREE.Sprite).material.opacity = Math.sin(Math.PI * Math.sqrt(t)) * 0.22;
    });
  });
  return (
    <group ref={group}>
      {Array.from({ length: PUFFS }, (_, i) => (
        <sprite key={i} raycast={() => null}><spriteMaterial map={soft} color="#f1e8d4" transparent opacity={0} depthWrite={false} /></sprite>
      ))}
    </group>
  );
}

const PLACES: Record<HeroDishKey, { at: Point; phase: number }> = {
  dosa: { at: [-1.85, 1.15, 0.1], phase: 0 },
  biryani: { at: [0.2, 0.9, 0.2], phase: 1.7 },
  jamun: { at: [2.05, 1.55, -0.2], phase: 3.1 },
  paneer: { at: [1.85, 0.08, 0.2], phase: 4.4 },
};

function FloatingDish({ dish, active, setActive, onPick }: {
  dish: (typeof HERO_DISHES)[number]; active: boolean;
  setActive: (key: HeroDishKey | null) => void; onPick: (ask: string) => void;
}) {
  const { at, phase } = PLACES[dish.key];
  const { width, ratio } = SHAPE[dish.key];
  const group = useRef<THREE.Group>(null);
  const glow = useRef<THREE.SpriteMaterial>(null);
  const soft = useSoft(1);
  useFrame((state, dt) => {
    const g = group.current;
    if (!g || !glow.current) return;
    const t = state.clock.elapsedTime;
    g.position.y = damp(g.position.y, at[1] + Math.sin(t * 0.7 + phase) * 0.06 + (active ? 0.12 : 0), 5, dt);
    g.position.z = damp(g.position.z, at[2] + (active ? 0.7 : 0), 5, dt);
    g.rotation.x = damp(g.rotation.x, active ? -state.pointer.y * 0.45 : Math.sin(t * 0.4 + phase) * 0.05, 5, dt);
    g.rotation.y = damp(g.rotation.y, active ? state.pointer.x * 0.7 : Math.sin(t * 0.3 + phase) * 0.14, 5, dt);
    g.scale.setScalar(damp(g.scale.x, active ? 1.1 : 1, 6, dt));
    glow.current.opacity = damp(glow.current.opacity, active ? 0.5 : 0, 6, dt);
  });
  const pick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    // On touch the first tap shows the label and the second one asks for the dish.
    if (active || (e.nativeEvent as PointerEvent).pointerType === "mouse") onPick(dish.ask);
    else setActive(dish.key);
  };
  return (
    <group position={[at[0], 0, 0]}>
      <sprite position={[0, at[1], at[2] - 0.6]} scale={[width * 2, (width / ratio) * 2.2, 1]} raycast={() => null}>
        <spriteMaterial ref={glow} map={soft} color="#e9b765" transparent opacity={0} depthWrite={false} />
      </sprite>
      <group ref={group} position={[0, at[1], at[2]]}
        onPointerOver={(e) => { e.stopPropagation(); setActive(dish.key); }} onPointerOut={() => setActive(null)} onClick={pick}>
        <Photo item={dish.key} lit={active} />
      </group>
      {active && (
        <Html center position={[0, at[1] - (width / ratio) * 0.62 - 0.12, 0.8]} style={{ pointerEvents: "none" }} zIndexRange={[5, 0]}>
          <div className="w-max rounded-lg border border-line bg-field-deep/90 px-4 py-2 text-center backdrop-blur">
            <b className="block font-display text-lg font-normal">{dish.name}</b>
            <span className="text-sm text-ink-soft">{dish.note}</span>
          </div>
        </Html>
      )}
    </group>
  );
}

/** Scales the arrangement so nothing is cut off, whatever the shape of the stage. */
function Fit({ children }: { children: ReactNode }) {
  const viewport = useThree((s) => s.viewport);
  return <group scale={Math.min(viewport.width / 6.4, viewport.height / 5.1)}>{children}</group>;
}

function Ready({ onReady }: { onReady: () => void }) {
  useEffect(() => onReady(), [onReady]);
  return null;
}

export type LampSceneProps = {
  active: HeroDishKey | null; setActive: (key: HeroDishKey | null) => void;
  onPick: (ask: string) => void; onRub: () => void; onReady: () => void; running: boolean;
};

export default function LampScene({ active, setActive, onPick, onRub, onReady, running }: LampSceneProps) {
  return (
    <Canvas frameloop={running ? "always" : "never"} dpr={[1, 2]} camera={{ position: [0, 0, 8], fov: 35 }}
      gl={{ alpha: true, antialias: true }} style={{ cursor: active ? "pointer" : "auto", touchAction: "pan-y" }} aria-hidden="true">
      <Suspense fallback={null}>
        <Fit>
          <Smoke />
          <Lamp onRub={onRub} />
          {HERO_DISHES.map((dish) => <FloatingDish key={dish.key} dish={dish} active={active === dish.key} setActive={setActive} onPick={onPick} />)}
        </Fit>
        <Ready onReady={onReady} />
      </Suspense>
    </Canvas>
  );
}
