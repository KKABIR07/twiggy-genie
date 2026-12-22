"use client";

import { ContactShadows, Environment, Html, Instance, Instances, Lightformer } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useMemo, useRef, useState, type ReactNode } from "react";
import * as THREE from "three";
import { HERO_DISHES, type HeroDishKey } from "./dishes";

const BRASS = { color: "#d9971c", metalness: 1, roughness: 0.24 };
const STEEL = { color: "#f4f7f8", metalness: 0.75, roughness: 0.25 };
const v = (x: number, y: number) => new THREE.Vector2(x, y);
const smooth = (points: THREE.Vector2[]) =>
  new THREE.SplineCurve(points).getPoints(80).map((p) => v(Math.max(p.x, 0), p.y));

function Lamp({ onRub }: { onRub: () => void }) {
  const group = useRef<THREE.Group>(null);
  const [rubbed, setRubbed] = useState(false);
  const { body, lid, spout, handle } = useMemo(() => {
    const profile = [v(0, -0.62), v(0.62, -0.62), v(0.66, -0.55), v(0.24, -0.42), v(0.22, -0.34), v(0.7, -0.2), v(1.02, 0.02), v(1.05, 0.16), v(0.86, 0.32), v(0.5, 0.42), v(0.46, 0.48)];
    const top = [v(0.5, 0), v(0.46, 0.08), v(0.3, 0.24), v(0.1, 0.36), v(0.06, 0.42), v(0.13, 0.5), v(0.1, 0.6), v(0, 0.66)];
    const spoutPath = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.7, 0.02, 0), new THREE.Vector3(-1.25, 0.05, 0),
      new THREE.Vector3(-1.62, 0.32, 0), new THREE.Vector3(-1.95, 0.6, 0),
    ]);
    const spoutGeometry = new THREE.TubeGeometry(spoutPath, 40, 0.3, 20);
    // Narrow the tube towards its mouth.
    const position = spoutGeometry.attributes.position;
    const point = new THREE.Vector3();
    for (let i = 0; i < position.count; i++) {
      const t = Math.floor(i / 21) / 40;
      const centre = spoutPath.getPointAt(Math.min(t, 1));
      point.fromBufferAttribute(position, i).sub(centre).multiplyScalar(1 - 0.62 * t).add(centre);
      position.setXYZ(i, point.x, point.y, point.z);
    }
    spoutGeometry.computeVertexNormals();
    const handlePath = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.9, 0.2, 0), new THREE.Vector3(1.4, 0.55, 0), new THREE.Vector3(1.8, 0.3, 0),
      new THREE.Vector3(1.6, -0.12, 0), new THREE.Vector3(0.95, -0.06, 0),
    ]);
    return {
      body: new THREE.LatheGeometry(smooth(profile), 96),
      lid: new THREE.LatheGeometry(smooth(top), 64),
      spout: spoutGeometry,
      handle: new THREE.TubeGeometry(handlePath, 48, 0.085, 14),
    };
  }, []);
  useFrame((state, dt) => {
    if (!group.current) return;
    const t = state.clock.elapsedTime;
    const wobble = rubbed ? Math.sin(t * 16) * 0.07 : 0;
    group.current.rotation.z = THREE.MathUtils.damp(group.current.rotation.z, wobble, 10, dt);
    group.current.rotation.y = THREE.MathUtils.damp(group.current.rotation.y, state.pointer.x * 0.35, 3, dt);
  });
  return (
    <group
      ref={group}
      position={[0.15, -1.25, 0]}
      onPointerOver={(e) => { e.stopPropagation(); setRubbed(true); }}
      onPointerOut={() => setRubbed(false)}
      onClick={(e) => { e.stopPropagation(); onRub(); }}
    >
      <mesh geometry={body}><meshStandardMaterial {...BRASS} side={THREE.DoubleSide} /></mesh>
      <mesh geometry={spout}><meshStandardMaterial {...BRASS} side={THREE.DoubleSide} /></mesh>
      <mesh geometry={handle}><meshStandardMaterial {...BRASS} /></mesh>
      <mesh geometry={lid} position={[0, 0.44, 0]}>
        <meshStandardMaterial color="#c2185b" metalness={0.55} roughness={0.28} emissive="#c2185b" emissiveIntensity={rubbed ? 0.5 : 0.08} />
      </mesh>
      <mesh position={[0, 0.1, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[1.045, 0.035, 12, 80]} />
        <meshStandardMaterial color="#c2185b" metalness={0.5} roughness={0.3} />
      </mesh>
    </group>
  );
}

const PUFFS = 34;
function Smoke() {
  const group = useRef<THREE.Group>(null);
  const texture = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 128;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      const soft = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
      soft.addColorStop(0, "rgba(255,255,255,0.9)");
      soft.addColorStop(0.5, "rgba(255,255,255,0.35)");
      soft.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = soft;
      ctx.fillRect(0, 0, 128, 128);
    }
    return new THREE.CanvasTexture(canvas);
  }, []);
  useFrame(({ clock }) => {
    group.current?.children.forEach((child, i) => {
      const t = (i / PUFFS + clock.elapsedTime * 0.045) % 1;
      const sway = Math.sin(t * 6 + clock.elapsedTime * 0.35) * 0.55 * t;
      child.position.set(-1.82 + t * 1.7 + sway, -0.62 + t * 3.3, -1.1 * t);
      child.scale.setScalar(0.18 + t * 1.5);
      (child as THREE.Sprite).material.opacity = Math.sin(Math.PI * Math.sqrt(t)) * 0.42;
    });
  });
  return (
    <group ref={group}>
      {Array.from({ length: PUFFS }, (_, i) => (
        <sprite key={i} raycast={() => null}>
          <spriteMaterial map={texture} color="#fff6df" transparent opacity={0} depthWrite={false} />
        </sprite>
      ))}
    </group>
  );
}

/** Scales the whole arrangement so nothing is cut off, whatever the shape of the stage. */
function Fit({ children }: { children: ReactNode }) {
  const viewport = useThree((s) => s.viewport);
  return <group scale={Math.min(viewport.width / 6.3, viewport.height / 5.5, 1.1)} position={[0, -0.1, 0]}>{children}</group>;
}

function Bowl({ color }: { color?: string }) {
  const geometry = useMemo(
    () => new THREE.LatheGeometry([v(0, -0.36), v(0.26, -0.36), v(0.5, -0.2), v(0.64, 0.06), v(0.68, 0.08), v(0.6, 0.02), v(0.45, -0.16)], 48),
    [],
  );
  return <mesh geometry={geometry}><meshStandardMaterial {...STEEL} {...(color ? { color } : {})} side={THREE.DoubleSide} /></mesh>;
}

/** Fixed pseudo-random numbers, so the food looks the same on every render. */
const noise = (i: number) => { const n = Math.sin(i * 127.1) * 43758.5453; return n - Math.floor(n); };

function Biryani() {
  const grains = useMemo(() => Array.from({ length: 260 }, (_, i) => {
    const angle = noise(i) * Math.PI * 2;
    const radius = Math.sqrt(noise(i + 500)) * 0.56;
    return {
      position: [Math.cos(angle) * radius, 0.336 * Math.sqrt(1 - (radius / 0.565) ** 2), Math.sin(angle) * radius] as const,
      rotation: [noise(i + 90) * 3, noise(i + 40) * 3, noise(i + 10) * 3] as const,
      color: ["#fff6dc", "#ffd98a", "#f59e1b"][i % 3],
    };
  }), []);
  return (
    <>
      <Bowl color="#d98a4a" />
      <mesh position={[0, -0.02, 0]} scale={[1, 0.6, 1]}><sphereGeometry args={[0.56, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2]} /><meshStandardMaterial color="#f6b84a" roughness={0.9} /></mesh>
      <Instances limit={260}>
        <capsuleGeometry args={[0.017, 0.09, 2, 6]} />
        <meshStandardMaterial roughness={0.7} />
        {grains.map((g, i) => <Instance key={i} position={g.position} rotation={g.rotation} color={g.color} />)}
      </Instances>
      {[0, 1, 2].map((i) => <mesh key={i} position={[Math.cos(i * 2.1) * 0.22, 0.31, Math.sin(i * 2.1) * 0.22]} rotation={[0.4, i, 0.3]}><sphereGeometry args={[0.075, 10, 6]} /><meshStandardMaterial color="#2e8b4f" roughness={0.6} /></mesh>)}
    </>
  );
}

function Dosa() {
  return (
    <>
      <mesh position={[0, -0.16, 0]}><cylinderGeometry args={[0.86, 0.78, 0.07, 56]} /><meshStandardMaterial {...STEEL} /></mesh>
      <mesh position={[0, 0.06, 0.05]} rotation={[0, 0.35, Math.PI / 2]}><cylinderGeometry args={[0.2, 0.2, 1.75, 40, 1, true]} /><meshStandardMaterial color="#d98324" roughness={0.55} side={THREE.DoubleSide} /></mesh>
      <mesh position={[0, 0.05, 0.05]} rotation={[0, 0.35, Math.PI / 2]}><cylinderGeometry args={[0.13, 0.13, 1.68, 20]} /><meshStandardMaterial color="#f0c14b" roughness={0.9} /></mesh>
      <mesh position={[0.32, -0.02, 0.48]}><cylinderGeometry args={[0.19, 0.15, 0.16, 28]} /><meshStandardMaterial {...STEEL} /></mesh>
      <mesh position={[0.32, 0.065, 0.48]}><cylinderGeometry args={[0.165, 0.165, 0.01, 28]} /><meshStandardMaterial color="#f7f5e6" roughness={0.6} /></mesh>
      <mesh position={[-0.28, -0.02, 0.52]}><cylinderGeometry args={[0.19, 0.15, 0.16, 28]} /><meshStandardMaterial {...STEEL} /></mesh>
      <mesh position={[-0.28, 0.065, 0.52]}><cylinderGeometry args={[0.165, 0.165, 0.01, 28]} /><meshStandardMaterial color="#cf4a1c" roughness={0.5} /></mesh>
    </>
  );
}

function Jamun() {
  return (
    <>
      <Bowl />
      <mesh position={[0, -0.02, 0]}><cylinderGeometry args={[0.58, 0.58, 0.02, 40]} /><meshStandardMaterial color="#d6891f" roughness={0.12} transparent opacity={0.85} /></mesh>
      {[[-0.24, 0.12], [0.24, 0.14], [0, -0.24]].map(([x, z], i) => <mesh key={i} position={[x, 0.1, z]}><sphereGeometry args={[0.23, 32, 24]} /><meshStandardMaterial color="#6e2a10" roughness={0.16} /></mesh>)}
    </>
  );
}

function Chilli() {
  const { flesh, stem } = useMemo(() => {
    const path = new THREE.CatmullRomCurve3([new THREE.Vector3(0.55, 0.32, 0), new THREE.Vector3(0.2, 0.2, 0), new THREE.Vector3(-0.3, -0.05, 0), new THREE.Vector3(-0.72, -0.5, 0)]);
    const tube = new THREE.TubeGeometry(path, 40, 0.19, 18);
    const position = tube.attributes.position;
    const point = new THREE.Vector3();
    for (let i = 0; i < position.count; i++) {
      const t = Math.floor(i / 19) / 40;
      const centre = path.getPointAt(Math.min(t, 1));
      point.fromBufferAttribute(position, i).sub(centre).multiplyScalar(Math.max(0.02, 1 - t ** 2.2)).add(centre);
      position.setXYZ(i, point.x, point.y, point.z);
    }
    tube.computeVertexNormals();
    const stalk = new THREE.CatmullRomCurve3([new THREE.Vector3(0.52, 0.31, 0), new THREE.Vector3(0.72, 0.42, 0), new THREE.Vector3(0.84, 0.62, 0)]);
    return { flesh: tube, stem: new THREE.TubeGeometry(stalk, 12, 0.045, 10) };
  }, []);
  return (
    <>
      <mesh geometry={flesh}><meshStandardMaterial color="#d4141c" roughness={0.18} /></mesh>
      <mesh geometry={stem}><meshStandardMaterial color="#2e7d3c" roughness={0.6} /></mesh>
      <mesh position={[0.54, 0.32, 0]}><sphereGeometry args={[0.185, 20, 14]} /><meshStandardMaterial color="#2e7d3c" roughness={0.6} /></mesh>
    </>
  );
}

const MODELS: Record<HeroDishKey, { model: ReactNode; at: [number, number, number]; phase: number }> = {
  dosa: { model: <Dosa />, at: [-1.8, 1.0, 0.1], phase: 0 },
  biryani: { model: <Biryani />, at: [0.35, 0.5, 0.4], phase: 1.7 },
  jamun: { model: <Jamun />, at: [2.05, 1.05, -0.1], phase: 3.1 },
  chilli: { model: <Chilli />, at: [0.45, 1.95, -0.3], phase: 4.4 },
};

function FloatingDish({ dish, active, setActive, onPick }: {
  dish: (typeof HERO_DISHES)[number]; active: boolean;
  setActive: (key: HeroDishKey | null) => void; onPick: (ask: string) => void;
}) {
  const { model, at, phase } = MODELS[dish.key];
  const group = useRef<THREE.Group>(null);
  const glow = useRef<THREE.PointLight>(null);
  useFrame((state, dt) => {
    const g = group.current;
    if (!g) return;
    const t = state.clock.elapsedTime;
    const damp = THREE.MathUtils.damp;
    g.position.y = damp(g.position.y, at[1] + Math.sin(t * 0.9 + phase) * 0.1 + (active ? 0.28 : 0), 6, dt);
    g.position.z = damp(g.position.z, at[2] + (active ? 0.7 : 0), 6, dt);
    g.rotation.x = damp(g.rotation.x, 0.5 + (active ? -state.pointer.y * 0.5 : 0), 6, dt);
    g.rotation.y = damp(g.rotation.y, Math.sin(t * 0.4 + phase) * 0.35 + (active ? state.pointer.x * 0.9 : 0), 5, dt);
    g.scale.setScalar(damp(g.scale.x, active ? 1.1 : 0.88, 8, dt));
    if (glow.current) glow.current.intensity = damp(glow.current.intensity, active ? 9 : 0, 8, dt);
  });
  return (
    <group
      ref={group}
      position={at}
      onPointerOver={(e) => { e.stopPropagation(); setActive(dish.key); }}
      onPointerOut={() => setActive(null)}
      onClick={(e) => {
        e.stopPropagation();
        // On touch the first tap shows the label and the second one asks for the dish.
        if (active || (e.nativeEvent as PointerEvent).pointerType === "mouse") onPick(dish.ask);
        else setActive(dish.key);
      }}
    >
      {model}
      <mesh visible={false}><sphereGeometry args={[0.85, 8, 8]} /></mesh>
      <pointLight ref={glow} position={[0, 0.7, 0.9]} color="#ffd166" intensity={0} distance={4} />
      {active && (
        <Html center position={[0, -0.95, 0]} style={{ pointerEvents: "none" }} zIndexRange={[5, 0]}>
          <div className="w-max rounded-xl bg-surface px-3 py-1.5 text-center text-sm shadow-lg">
            <b className="block">{dish.name}</b>
            <span className="text-ink-soft">{dish.note}</span>
          </div>
        </Html>
      )}
    </group>
  );
}

export type LampSceneProps = {
  active: HeroDishKey | null; setActive: (key: HeroDishKey | null) => void;
  onPick: (ask: string) => void; onRub: () => void; running: boolean;
};

export default function LampScene({ active, setActive, onPick, onRub, running }: LampSceneProps) {
  return (
    <Canvas
      frameloop={running ? "always" : "never"}
      dpr={[1, 1.75]}
      camera={{ position: [0, 0.75, 8], fov: 36 }}
      style={{ cursor: active ? "pointer" : "auto", touchAction: "pan-y" }}
      aria-hidden="true"
    >
      <ambientLight intensity={0.7} />
      <directionalLight position={[4, 6, 5]} intensity={2.2} />
      <Environment resolution={128}>
        <Lightformer intensity={3} position={[0, 5, 2]} scale={[8, 3, 1]} color="#fff4d6" />
        <Lightformer intensity={2} position={[-5, 1, 3]} scale={[3, 5, 1]} color="#ffb3cf" />
        <Lightformer intensity={2.4} position={[5, 1, 3]} scale={[3, 5, 1]} color="#ffffff" />
        <Lightformer intensity={0.8} position={[0, -4, 2]} scale={[8, 3, 1]} color="#7a2a50" />
      </Environment>
      <Fit>
      <Smoke />
      <Lamp onRub={onRub} />
      {HERO_DISHES.map((dish) => (
        <FloatingDish key={dish.key} dish={dish} active={active === dish.key} setActive={setActive} onPick={onPick} />
      ))}
      <ContactShadows position={[0, -1.92, 0]} opacity={0.4} scale={9} blur={2.4} far={3} color="#3b0a2a" />
      </Fit>
    </Canvas>
  );
}
