"use client";

import { Bounds, OrbitControls } from "@react-three/drei";
import { Canvas } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import type { Seat } from "./booking-types";

type Point = { seat: Seat; x: number; y: number; z: number };

function seatColor(seat: Seat, selected: boolean) {
  if (selected) return "#d9583b";
  if (seat.status === "held") return "#e6bb68";
  if (seat.status === "sold") return "#aeb8b2";
  if (seat.accessible) return "#91b4c8";
  return "#9cc5a8";
}

function SeatInstances({ points, selected, onToggle, onHoverSeat }: { points: Point[]; selected: Set<string>; onToggle: (id: string) => void; onHoverSeat: (seat: Seat | null) => void }) {
  const mesh = useRef<THREE.InstancedMesh>(null);

  useEffect(() => {
    const instanceMesh = mesh.current;
    if (!instanceMesh) return;
    const object = new THREE.Object3D();
    const color = new THREE.Color();
    points.forEach((point, index) => {
      object.position.set(point.x, point.y + 0.2, point.z);
      object.rotation.set(0, 0, 0);
      object.scale.set(0.78, 0.38, 0.68);
      object.updateMatrix();
      instanceMesh.setMatrixAt(index, object.matrix);
      color.set(seatColor(point.seat, selected.has(point.seat.id)));
      instanceMesh.setColorAt(index, color);
    });
    instanceMesh.instanceMatrix.needsUpdate = true;
    if (instanceMesh.instanceColor) instanceMesh.instanceColor.needsUpdate = true;
  }, [points, selected]);

  useEffect(() => () => { document.body.style.cursor = ""; }, []);

  if (!points.length) return null;

  return <>
    <instancedMesh
      ref={mesh}
      args={[undefined, undefined, points.length]}
      onPointerMove={(event) => {
        event.stopPropagation();
        const seat = event.instanceId === undefined ? undefined : points[event.instanceId]?.seat;
        onHoverSeat(seat ?? null);
        document.body.style.cursor = seat?.status === "available" ? "pointer" : "default";
      }}
      onPointerOut={() => { onHoverSeat(null); document.body.style.cursor = ""; }}
      onClick={(event) => {
        event.stopPropagation();
        const seat = event.instanceId === undefined ? undefined : points[event.instanceId]?.seat;
        if (seat?.status === "available") onToggle(seat.id);
      }}
    >
      <boxGeometry args={[1, 1, 1]} />
      <meshStandardMaterial roughness={0.62} metalness={0.01} />
    </instancedMesh>
  </>;
}

function HtmlSeatTooltip({ seat }: { seat: Seat }) {
  const amount = new Intl.NumberFormat("en-IN", { style: "currency", currency: seat.currency, maximumFractionDigits: 0 }).format(seat.price_minor / 100);
  return <div className="scene-seat-tooltip" role="status">
    <strong>{seat.section_name} · {seat.row_label}{seat.seat_number}</strong>
    <span>{seat.status === "available" ? amount : seat.status === "held" ? "On hold" : "Sold"}{seat.accessible ? " · Accessible" : ""}</span>
  </div>;
}

export default function SeatScene({ seats, selected, onToggle }: { seats: Seat[]; selected: Set<string>; onToggle: (id: string) => void }) {
  const [hoveredSeat, setHoveredSeat] = useState<Seat | null>(null);
  const { points, centerX, stageZ, stageWidth } = useMemo(() => {
    if (!seats.length) return { points: [], centerX: 0, stageZ: -3, stageWidth: 8 };
    const minX = Math.min(...seats.map((seat) => seat.x));
    const maxX = Math.max(...seats.map((seat) => seat.x));
    const minY = Math.min(...seats.map((seat) => seat.y));
    const maxY = Math.max(...seats.map((seat) => seat.y));
    const spanX = Math.max(maxX - minX, 0.001);
    const spanZ = Math.max(maxY - minY, 0.001);
    const coordinateSteps = (values: number[]) => {
      const sorted = [...new Set(values)].sort((a, b) => a - b);
      return sorted.slice(1).map((value, index) => value - sorted[index]).filter((step) => step > 0);
    };
    const xSteps = coordinateSteps(seats.map((seat) => seat.x)).sort((a, b) => a - b);
    const zSteps = coordinateSteps(seats.map((seat) => seat.y)).sort((a, b) => a - b);
    const medianStep = (steps: number[], span: number) => steps.length ? steps[Math.floor(steps.length / 2)] : span;
    const scaleX = Math.min(1.15 / medianStep(xSteps, spanX), 28 / spanX);
    const scaleZ = Math.min(1.15 / medianStep(zSteps, spanZ), 28 / spanZ);
    const midX = (minX + maxX) / 2;
    const midY = (minY + maxY) / 2;
    const layoutPoints = seats.map((seat) => ({
      seat,
      x: (seat.x - midX) * scaleX,
      y: Math.max(-2, Math.min(2, seat.z * Math.min(scaleX, scaleZ))),
      z: (midY - seat.y) * scaleZ,
    }));
    const minDepth = Math.min(...layoutPoints.map((point) => point.z));
    const width = spanX * scaleX;
    return {
      points: layoutPoints,
      centerX: 0,
      stageZ: minDepth - 3,
      stageWidth: Math.max(8, Math.min(width + 6, 34)),
    };
  }, [seats]);

  return <div className="seat-canvas" role="group" aria-label="Interactive 3D seating view">
    <Canvas
      camera={{ position: [0, 25, 30], fov: 38 }}
      dpr={[1, 1.35]}
      frameloop="demand"
      fallback={<div className="scene-fallback">3D seating isn’t available in this browser. Use the seat map instead.</div>}
    >
      <color attach="background" args={["#f7faf7"]} />
      <ambientLight intensity={1.65} />
      <directionalLight position={[-8, 16, 10]} intensity={1.6} color="#fff3e6" />
      <directionalLight position={[8, 10, -8]} intensity={0.8} color="#d6ebdd" />
      <Bounds fit observe clip margin={1.2}>
        <group>
          <mesh position={[centerX, 0.12, stageZ]}>
            <boxGeometry args={[stageWidth, 0.24, 1.3]} />
            <meshStandardMaterial color="#244d40" roughness={0.75} />
          </mesh>
          <mesh position={[centerX, 0.28, stageZ + 0.66]}>
            <boxGeometry args={[stageWidth * 0.84, 0.12, 0.08]} />
            <meshStandardMaterial color="#d9583b" emissive="#7f2b18" emissiveIntensity={0.12} />
          </mesh>
          <SeatInstances points={points} selected={selected} onToggle={onToggle} onHoverSeat={setHoveredSeat} />
        </group>
      </Bounds>
      <OrbitControls makeDefault enableDamping dampingFactor={0.12} enablePan={false} minDistance={8} maxDistance={56} minPolarAngle={0.18} maxPolarAngle={Math.PI / 2.08} />
    </Canvas>
    {hoveredSeat && <HtmlSeatTooltip seat={hoveredSeat} />}
    {seats.length === 0 && <div className="scene-fallback">Seat details aren’t available yet.</div>}
  </div>;
}
