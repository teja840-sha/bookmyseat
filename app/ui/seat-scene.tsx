"use client";

import { Bounds, OrbitControls } from "@react-three/drei";
import { Canvas, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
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

function SeatInstances({ points, selected, stageZ, onToggle, onHoverSeat }: { points: Point[]; selected: Set<string>; stageZ: number; onToggle: (id: string) => void; onHoverSeat: (seat: Seat | null) => void }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const backs = useRef<THREE.InstancedMesh>(null);

  useEffect(() => {
    const instanceMesh = mesh.current;
    const backMesh = backs.current;
    if (!instanceMesh || !backMesh) return;
    const object = new THREE.Object3D();
    const color = new THREE.Color();
    points.forEach((point, index) => {
      const facing = Math.atan2(-point.x, stageZ - point.z);
      object.position.set(point.x, point.y + 0.15, point.z);
      object.rotation.set(0, facing, 0);
      object.scale.set(0.66, 0.17, 0.54);
      object.updateMatrix();
      instanceMesh.setMatrixAt(index, object.matrix);
      color.set(seatColor(point.seat, selected.has(point.seat.id)));
      instanceMesh.setColorAt(index, color);

      const backOffset = new THREE.Vector3(0, 0.34, -0.2).applyAxisAngle(new THREE.Vector3(0, 1, 0), facing);
      object.position.set(point.x + backOffset.x, point.y + backOffset.y, point.z + backOffset.z);
      object.rotation.set(0, facing, 0);
      object.scale.set(0.66, 0.4, 0.1);
      object.updateMatrix();
      backMesh.setMatrixAt(index, object.matrix);
      backMesh.setColorAt(index, color);
    });
    instanceMesh.instanceMatrix.needsUpdate = true;
    if (instanceMesh.instanceColor) instanceMesh.instanceColor.needsUpdate = true;
    backMesh.instanceMatrix.needsUpdate = true;
    if (backMesh.instanceColor) backMesh.instanceColor.needsUpdate = true;
    instanceMesh.computeBoundingSphere();
    backMesh.computeBoundingSphere();
  }, [points, selected, stageZ]);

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
    <instancedMesh ref={backs} args={[undefined, undefined, points.length]}>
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

function SceneControls({ mode, povPoint, stageZ, centerX }: { mode: "3d" | "pov"; povPoint: Point | null; stageZ: number; centerX: number }) {
  const controls = useRef<ComponentRef<typeof OrbitControls>>(null);
  const { camera, invalidate } = useThree();

  useEffect(() => {
    if (mode === "pov" && povPoint) {
      const direction = new THREE.Vector3(centerX - povPoint.x, 0, stageZ - povPoint.z).normalize();
      camera.position.set(povPoint.x + direction.x * 0.18, povPoint.y + 1.32, povPoint.z + direction.z * 0.18);
      controls.current?.target.set(centerX, 2.2, stageZ - 0.4);
    } else {
      camera.position.set(0, 25, 31);
      controls.current?.target.set(centerX, 0, 0);
    }
    camera.lookAt(controls.current?.target ?? new THREE.Vector3(centerX, 0, 0));
    controls.current?.update();
    invalidate();
  }, [camera, centerX, invalidate, mode, povPoint, stageZ]);

  return <OrbitControls
    ref={controls}
    makeDefault
    enableDamping
    dampingFactor={0.09}
    enableRotate
    enabled
    enableZoom
    enablePan={false}
    rotateSpeed={0.78}
    zoomSpeed={0.85}
    mouseButtons={{ LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE }}
    touches={{ ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_ROTATE }}
    minDistance={mode === "pov" ? 3.5 : 8}
    maxDistance={mode === "pov" ? 32 : 56}
    minPolarAngle={0.12}
    maxPolarAngle={mode === "pov" ? Math.PI / 2 : Math.PI * 0.48}
  />;
}

export default function SeatScene({ seats, selected, onToggle, mode = "3d" }: { seats: Seat[]; selected: Set<string>; onToggle: (id: string) => void; mode?: "3d" | "pov" }) {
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
    const depthByRow = new Map<string, { sum: number; count: number }>();
    for (const seat of seats) {
      const entry = depthByRow.get(seat.row_label) ?? { sum: 0, count: 0 };
      entry.sum += seat.y;
      entry.count += 1;
      depthByRow.set(seat.row_label, entry);
    }
    const rowDepths = [...depthByRow.values()].map(({ sum, count }) => sum / count);
    const zSteps = coordinateSteps(rowDepths).sort((a, b) => a - b);
    const medianStep = (steps: number[], span: number) => steps.length ? steps[Math.floor(steps.length / 2)] : span;
    const scaleX = Math.min(1.15 / medianStep(xSteps, spanX), 28 / spanX);
    const scaleZ = Math.min(1.15 / medianStep(zSteps, spanZ), 28 / spanZ);
    const midX = (minX + maxX) / 2;
    const midY = (minY + maxY) / 2;
    const layoutPoints = seats.map((seat) => ({
      seat,
      x: (seat.x - midX) * scaleX,
      y: Math.max(-2, Math.min(2, seat.z * Math.min(scaleX, scaleZ))),
      z: (seat.y - midY) * scaleZ,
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

  const povPoint = useMemo(() => {
    const selectedIds = [...selected];
    const mostRecentlySelected = selectedIds[selectedIds.length - 1];
    const chosen = mostRecentlySelected ? points.find((point) => point.seat.id === mostRecentlySelected) : null;
    if (chosen) return chosen;
    return points.filter((point) => point.seat.status === "available").sort((a, b) => (a.x * a.x + a.z * a.z) - (b.x * b.x + b.z * b.z))[0] ?? points[0] ?? null;
  }, [points, selected]);

  const auditorium = <group>
    <mesh position={[centerX, -0.12, 0]} rotation={[-Math.PI / 2, 0, 0]}>
      <planeGeometry args={[stageWidth + 8, 38]} />
      <meshStandardMaterial color="#e9f0ea" roughness={0.96} />
    </mesh>
    <mesh position={[centerX, 0.12, stageZ]}>
      <boxGeometry args={[stageWidth, 0.24, 1.3]} />
      <meshStandardMaterial color="#244d40" roughness={0.75} />
    </mesh>
    <mesh position={[centerX, 0.28, stageZ + 0.66]}>
      <boxGeometry args={[stageWidth * 0.84, 0.12, 0.08]} />
      <meshStandardMaterial color="#d9583b" emissive="#7f2b18" emissiveIntensity={0.12} />
    </mesh>
    <mesh position={[centerX, 2.2, stageZ - 0.4]}>
      <boxGeometry args={[stageWidth * 0.46, 2.45, 0.16]} />
      <meshStandardMaterial color="#1e2d28" emissive="#8d452d" emissiveIntensity={0.12} roughness={0.72} />
    </mesh>
    <mesh position={[centerX, 2.2, stageZ - 0.29]}>
      <boxGeometry args={[stageWidth * 0.36, 1.78, 0.08]} />
      <meshStandardMaterial color="#bd7650" emissive="#d58b59" emissiveIntensity={0.22} roughness={0.38} />
    </mesh>
    <SeatInstances points={points} selected={selected} stageZ={stageZ} onToggle={onToggle} onHoverSeat={setHoveredSeat} />
  </group>;

  return <div className="seat-canvas" role="group" aria-label="Interactive 3D seating view">
    <Canvas
      camera={{ position: [0, 25, 30], fov: mode === "pov" ? 64 : 38 }}
      dpr={[1, 1.35]}
      fallback={<div className="scene-fallback">3D seating isn’t available in this browser. Use the seat map instead.</div>}
    >
      <color attach="background" args={["#f7faf7"]} />
      <ambientLight intensity={1.65} />
      <directionalLight position={[-8, 16, 10]} intensity={1.6} color="#fff3e6" />
      <directionalLight position={[8, 10, -8]} intensity={0.8} color="#d6ebdd" />
      {mode === "3d" ? <Bounds fit observe clip margin={0.92}>{auditorium}</Bounds> : auditorium}
      <SceneControls mode={mode} povPoint={povPoint} stageZ={stageZ} centerX={centerX} />
    </Canvas>
    {mode === "pov" && povPoint && <div className="scene-pov-label" aria-live="polite"><strong>{selected.has(povPoint.seat.id) ? "Your seat" : "Seat view"}</strong><span>{povPoint.seat.section_name} · {povPoint.seat.row_label}{povPoint.seat.seat_number}</span></div>}
    {mode === "3d" && hoveredSeat && <HtmlSeatTooltip seat={hoveredSeat} />}
    {seats.length === 0 && <div className="scene-fallback">Seat details aren’t available yet.</div>}
  </div>;
}
