import { useEffect, useRef, useState, type MouseEvent } from "react";
import { keyColor } from "../lib/camelot";
import type { Track } from "../lib/types";

type Props = {
  tracks: Track[];
  /** Ids of the tracks that pass the filters; the rest are drawn faint. */
  visible: Set<string>;
  selectedId: string | null;
  onSelect: (id: string) => void;
};

const PAD = { top: 12, right: 14, bottom: 30, left: 34 };
const ENERGY = { min: 1, max: 10 };

function readVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || "#5b636b";
}

export function BpmEnergyPlot({ tracks, visible, selectedId, onSelect }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(320);
  const height = 210;
  const placed = tracks.filter((track) => track.bpm !== null && track.energy !== null);
  const bpms = placed.map((track) => track.bpm!);
  const bpmMin = Math.floor((Math.min(...bpms, 120) - 3) / 5) * 5;
  const bpmMax = Math.ceil((Math.max(...bpms, 130) + 3) / 5) * 5;

  const x = (bpm: number) =>
    PAD.left + ((bpm - bpmMin) / (bpmMax - bpmMin)) * (width - PAD.left - PAD.right);
  const y = (energy: number) =>
    PAD.top +
    (1 - (energy - ENERGY.min) / (ENERGY.max - ENERGY.min)) * (height - PAD.top - PAD.bottom);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas?.parentElement || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(Math.round(entry.contentRect.width));
    });
    observer.observe(canvas.parentElement);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);

    const ink = readVar("--ink-muted");
    const rule = readVar("--rule");
    const signal = readVar("--signal");
    context.font = "500 11px 'Archivo Variable', system-ui, sans-serif";
    context.lineWidth = 1;

    // Grid: a line every 5 BPM and every 3 energy steps, labels on the edges.
    context.strokeStyle = rule;
    context.fillStyle = ink;
    context.textAlign = "center";
    for (let bpm = bpmMin; bpm <= bpmMax; bpm += 5) {
      context.beginPath();
      context.moveTo(x(bpm) + 0.5, PAD.top);
      context.lineTo(x(bpm) + 0.5, height - PAD.bottom);
      context.stroke();
      if ((bpm - bpmMin) % 10 === 0)
        context.fillText(String(bpm), x(bpm), height - PAD.bottom + 16);
    }
    context.textAlign = "right";
    for (const energy of [1, 4, 7, 10]) {
      context.beginPath();
      context.moveTo(PAD.left, y(energy) + 0.5);
      context.lineTo(width - PAD.right, y(energy) + 0.5);
      context.stroke();
      context.fillText(String(energy), PAD.left - 8, y(energy) + 4);
    }

    // Faint tracks first so the matching ones sit on top.
    const ordered = [...placed].sort(
      (a, b) => Number(visible.has(a.id)) - Number(visible.has(b.id)),
    );
    for (const track of ordered) {
      const shown = visible.has(track.id);
      context.globalAlpha = shown ? 1 : 0.22;
      context.beginPath();
      context.arc(x(track.bpm!), y(track.energy!), shown ? 6 : 4.5, 0, Math.PI * 2);
      context.fillStyle = track.key ? keyColor(track.key) : rule;
      context.fill();
      context.strokeStyle = ink;
      context.stroke();
    }
    context.globalAlpha = 1;

    const selected = placed.find((track) => track.id === selectedId);
    if (selected) {
      context.beginPath();
      context.arc(x(selected.bpm!), y(selected.energy!), 11, 0, Math.PI * 2);
      context.strokeStyle = signal;
      context.lineWidth = 3;
      context.stroke();
    }
  });

  function onClick(event: MouseEvent<HTMLCanvasElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    const px = event.clientX - rect.left;
    const py = event.clientY - rect.top;
    let best: { id: string; distance: number } | null = null;
    for (const track of placed) {
      if (!visible.has(track.id)) continue;
      const distance = Math.hypot(x(track.bpm!) - px, y(track.energy!) - py);
      if (distance < 14 && (!best || distance < best.distance)) best = { id: track.id, distance };
    }
    if (best) onSelect(best.id);
  }

  const shownCount = placed.filter((track) => visible.has(track.id)).length;
  return (
    <figure className="plot">
      <figcaption className="panel-title">
        <span>Tempo and energy</span>
        <span className="panel-meta">{shownCount} plotted</span>
      </figcaption>
      <div className="plot-frame">
        <canvas
          ref={canvasRef}
          style={{ width: "100%", height }}
          onClick={onClick}
          role="img"
          aria-label={`Scatter plot of ${shownCount} tracks, BPM from ${bpmMin} to ${bpmMax} across, energy from 1 to 10 up. Click a dot to select its track; the table lists the same tracks.`}
        />
        <span className="plot-axis plot-axis-x" aria-hidden="true">
          BPM
        </span>
        <span className="plot-axis plot-axis-y" aria-hidden="true">
          Energy
        </span>
      </div>
    </figure>
  );
}
