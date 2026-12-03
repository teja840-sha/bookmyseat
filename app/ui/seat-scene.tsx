"use client";

import { OrbitControls } from "@react-three/drei";
import { Canvas } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";

export type Seat = {
  id: string;
  section_name: string;
  row_label: string;
  seat_number: number;
  price_minor: number;
  currency: string;
  x: number;
  y: number;
  z: number;
  accessible: number;
  seat_type: string;
  status: "available" | "held" | "sold";
};

function SeatInstances({ seats, selected, onToggle }: { seats: Seat[]; selected: Set<string>; onToggle: (id: string) => void }) {
  const instances = useRef<THREE.InstancedMesh>(null);
  const items = useMemo(() => seats.filter((seat) => Number.isFinite(seat.x) && Number.isFinite(seat.y)), [seats]);

  useEffect(() => {
    const mesh = instances.current;
    if (!mesh) return;
    const object = new THREE.Object3D();
    const color = new THREE.Color();
    items.forEach((seat, index) => {
      object.position.set(seat.x, 0, -seat.y);
      object.rotation.set(0, 0, 0);
      object.scale.set(0.78, 0.34, 0.62);
      object.updateMatrix();
      mesh.setMatrixAt(index, object.matrix);
      color.set(selected.has(seat.id) ? "#e46b4b" : seat.status === "available" ? "#d7e8dc" : seat.status === "held" ? "#efc781" : "#495950");
      mesh.setColorAt(index, color);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [items, selected]);

  return <instancedMesh ref={instances} args={[undefined, undefined, items.length]} onClick={(event) => { event.stopPropagation(); if (event.instanceId !== undefined && items[event.instanceId]) onToggle(items[event.instanceId].id); }}>
    <boxGeometry args={[1, 1, 1]} />
    <meshStandardMaterial roughness={0.72} metalness={0.04} />
  </instancedMesh>;
}

export default function SeatScene({ seats, selected, onToggle }: { seats: Seat[]; selected: Set<string>; onToggle: (id: string) => void }) {
  return <div className="seat-canvas" aria-label="Interactive three-dimensional seat map">
    <Canvas camera={{ position: [0, 18, 19], fov: 39 }} dpr={[1, 1.5]} gl={{ antialias: true, powerPreference: "low-power" }}>
      <color attach="background" args={["#102721"]} />
      <ambientLight intensity={1.4} />
      <directionalLight position={[0, 12, -9]} intensity={2.6} color="#ffd5af" />
      <directionalLight position={[-9, 8, 7]} intensity={0.8} color="#a9d4bc" />
      <mesh position={[0, -0.8, -12]}>
        <boxGeometry args={[12, 0.42, 2]} />
        <meshStandardMaterial color="#de7955" emissive="#592716" emissiveIntensity={0.3} roughness={0.64} />
      </mesh>
      <SeatInstances seats={seats} selected={selected} onToggle={onToggle} />
      <gridHelper args={[28, 28, "#335349", "#254238"]} position={[0, -0.58, 0]} />
      <OrbitControls makeDefault enableDamping dampingFactor={0.1} minDistance={8} maxDistance={32} maxPolarAngle={Math.PI / 2.02} />
    </Canvas>
  </div>;
}
