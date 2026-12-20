'use client';

import { Canvas, useFrame } from '@react-three/fiber';
import { Float, MeshDistortMaterial } from '@react-three/drei';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { OrbState } from '@/lib/friday';

const LOOK: Record<OrbState, { color: string; emissive: string; speed: number; distort: number; spin: number }> = {
  idle: { color: '#2f6bff', emissive: '#0a1966', speed: 1.2, distort: 0.28, spin: 0.15 },
  connecting: { color: '#46a0ff', emissive: '#12307a', speed: 2.2, distort: 0.34, spin: 0.5 },
  listening: { color: '#4b98ff', emissive: '#1a4fd0', speed: 2.6, distort: 0.4, spin: 0.25 },
  thinking: { color: '#5b7bff', emissive: '#2a2a9a', speed: 3.4, distort: 0.46, spin: 1.1 },
  acting: { color: '#38b6ff', emissive: '#0f5aa8', speed: 3.8, distort: 0.36, spin: 0.7 },
  done: { color: '#35d6b0', emissive: '#0a6b58', speed: 1.4, distort: 0.2, spin: 0.2 },
  error: { color: '#ff5d6c', emissive: '#7a1020', speed: 1.8, distort: 0.22, spin: 0.1 },
};

function Blob({ state }: { state: OrbState }) {
  const mesh = useRef<THREE.Mesh>(null);
  const mat = useRef<THREE.Material & { speed: number; distort: number; color: THREE.Color; emissive: THREE.Color }>(null);
  const target = useMemo(() => ({ c: new THREE.Color(), e: new THREE.Color() }), []);

  useFrame((_, dt) => {
    const look = LOOK[state];
    const m = mat.current;
    if (mesh.current) mesh.current.rotation.y += dt * look.spin;
    if (!m) return;
    const k = 1 - Math.pow(0.001, dt); // frame-rate independent easing
    m.speed += (look.speed - m.speed) * k;
    m.distort += (look.distort - m.distort) * k;
    m.color.lerp(target.c.set(look.color), k);
    m.emissive.lerp(target.e.set(look.emissive), k);
  });

  return (
    <Float speed={1.6} rotationIntensity={0.25} floatIntensity={0.6}>
      <mesh ref={mesh}>
        <icosahedronGeometry args={[1.25, 24]} />
        {/* @ts-expect-error drei's material ref type is wider than what we read here */}
        <MeshDistortMaterial ref={mat} color="#2f6bff" emissive="#0a1966" emissiveIntensity={0.6} roughness={0.12} metalness={0.25} clearcoat={1} speed={1.2} distort={0.28} />
      </mesh>
    </Float>
  );
}

/** WebGL cloud orb (three.js via react-three-fiber). Falls back to nothing if WebGL is missing; the caller handles that. */
export default function FridayOrb3D({ state, onLost }: { state: OrbState; onLost: () => void }) {
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false; // three.js drops the context itself on unmount: that is not a failure
    };
  }, []);
  return (
    <Canvas dpr={[1, 2]} camera={{ position: [0, 0, 4.2], fov: 42 }} gl={{ antialias: true, alpha: true }} style={{ background: 'transparent' }}
      onCreated={({ gl }) => gl.domElement.addEventListener('webglcontextlost', () => alive.current && onLost())}
    >
      <ambientLight intensity={0.7} />
      <directionalLight position={[3, 4, 5]} intensity={2.2} color="#bfe6ff" />
      <pointLight position={[-4, -2, 2]} intensity={14} color="#2457f0" />
      <Blob state={state} />
    </Canvas>
  );
}
