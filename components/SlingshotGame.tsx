/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState, useCallback } from 'react';
import { getStrategyHint, TargetCandidate } from '../services/strategyEngine';
import { Point, Bubble, Particle, BubbleColor, FloatingScore, StarParticle, GameStats } from '../types';
import {
  Loader2, Trophy, Crosshair, Play, MousePointerClick,
  Target, Lightbulb, Monitor, Zap, Flame, BarChart3, Palette, Layers
} from 'lucide-react';

// ── Constants ──────────────────────────────────────────────────────
const PINCH_THRESHOLD = 0.05;
const GRAVITY = 0.0;
const FRICTION = 0.998;

const BUBBLE_RADIUS = 22;
const ROW_HEIGHT = BUBBLE_RADIUS * Math.sqrt(3);
const GRID_COLS = 12;
const GRID_ROWS = 8;
const SLINGSHOT_BOTTOM_OFFSET = 220;

const MAX_DRAG_DIST = 180;
const MIN_FORCE_MULT = 0.15;
const MAX_FORCE_MULT = 0.45;

const INITIAL_ROWS = 5;
const BUBBLES_PER_LEVEL = 3; // Extra rows added per level

// ── Color Config ───────────────────────────────────────────────────
const COLOR_CONFIG: Record<BubbleColor, { hex: string; points: number; label: string; glow: string }> = {
  red:    { hex: '#ff5252', points: 100, label: 'Red',    glow: 'rgba(255,82,82,0.4)' },
  blue:   { hex: '#448aff', points: 150, label: 'Blue',   glow: 'rgba(68,138,255,0.4)' },
  green:  { hex: '#69f0ae', points: 200, label: 'Green',  glow: 'rgba(105,240,174,0.4)' },
  yellow: { hex: '#ffd740', points: 250, label: 'Yellow', glow: 'rgba(255,215,64,0.4)' },
  purple: { hex: '#b388ff', points: 300, label: 'Purple', glow: 'rgba(179,136,255,0.4)' },
  orange: { hex: '#ffab40', points: 500, label: 'Orange', glow: 'rgba(255,171,64,0.4)' },
};

const COLOR_KEYS: BubbleColor[] = ['red', 'blue', 'green', 'yellow', 'purple', 'orange'];

// ── Helpers ────────────────────────────────────────────────────────
const adjustColor = (color: string, amount: number) => {
  const hex = color.replace('#', '');
  const r = Math.max(0, Math.min(255, parseInt(hex.substring(0, 2), 16) + amount));
  const g = Math.max(0, Math.min(255, parseInt(hex.substring(2, 4), 16) + amount));
  const b = Math.max(0, Math.min(255, parseInt(hex.substring(4, 6), 16) + amount));
  const toHex = (c: number) => c.toString(16).padStart(2, '0');
  return '#' + toHex(r) + toHex(g) + toHex(b);
};

const generateStarfield = (width: number, height: number, count: number): StarParticle[] => {
  return Array.from({ length: count }, () => ({
    x: Math.random() * width,
    y: Math.random() * height,
    size: Math.random() * 2 + 0.5,
    opacity: Math.random() * 0.6 + 0.2,
    speed: Math.random() * 0.3 + 0.05,
    twinklePhase: Math.random() * Math.PI * 2,
  }));
};

// ══════════════════════════════════════════════════════════════════
// Component
// ══════════════════════════════════════════════════════════════════

const SlingshotGame: React.FC = () => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gameContainerRef = useRef<HTMLDivElement>(null);

  // ── Game State Refs ──
  const ballPos = useRef<Point>({ x: 0, y: 0 });
  const ballVel = useRef<Point>({ x: 0, y: 0 });
  const anchorPos = useRef<Point>({ x: 0, y: 0 });
  const isPinching = useRef<boolean>(false);
  const isFlying = useRef<boolean>(false);
  const flightStartTime = useRef<number>(0);
  const bubbles = useRef<Bubble[]>([]);
  const particles = useRef<Particle[]>([]);
  const floatingScores = useRef<FloatingScore[]>([]);
  const stars = useRef<StarParticle[]>([]);
  const scoreRef = useRef<number>(0);
  const comboRef = useRef<number>(0);
  const bestComboRef = useRef<number>(0);
  const shotsFiredRef = useRef<number>(0);
  const bubblesPoppedRef = useRef<number>(0);
  const levelRef = useRef<number>(1);
  const screenShakeRef = useRef<number>(0);

  const aimTargetRef = useRef<Point | null>(null);
  const analyzeRequestRef = useRef<boolean>(false);

  const selectedColorRef = useRef<BubbleColor>('red');

  // ── React State ──
  const [loading, setLoading] = useState(true);
  const [strategyMessage, setStrategyMessage] = useState<string | null>('Initializing strategy engine...');
  const [strategyRationale, setStrategyRationale] = useState<string | null>(null);
  const [aimTarget, setAimTarget] = useState<Point | null>(null);
  const [score, setScore] = useState(0);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [selectedColor, setSelectedColor] = useState<BubbleColor>('red');
  const [availableColors, setAvailableColors] = useState<BubbleColor[]>([]);
  const [recommendedColor, setRecommendedColor] = useState<BubbleColor | null>(null);
  const [comboStreak, setComboStreak] = useState(0);
  const [bestCombo, setBestCombo] = useState(0);
  const [level, setLevel] = useState(1);
  const [shotsFired, setShotsFired] = useState(0);
  const [bubblesPopped, setBubblesPopped] = useState(0);

  // ── Sync State → Refs ──
  useEffect(() => { selectedColorRef.current = selectedColor; }, [selectedColor]);
  useEffect(() => { aimTargetRef.current = aimTarget; }, [aimTarget]);

  // ── Grid Utilities ──
  const getBubblePos = (row: number, col: number, width: number) => {
    const xOffset = (width - (GRID_COLS * BUBBLE_RADIUS * 2)) / 2 + BUBBLE_RADIUS;
    const isOdd = row % 2 !== 0;
    const x = xOffset + col * (BUBBLE_RADIUS * 2) + (isOdd ? BUBBLE_RADIUS : 0);
    const y = BUBBLE_RADIUS + row * ROW_HEIGHT;
    return { x, y };
  };

  const updateAvailableColors = () => {
    const activeColors = new Set<BubbleColor>();
    bubbles.current.forEach(b => { if (b.active) activeColors.add(b.color); });
    setAvailableColors(Array.from(activeColors));
    if (!activeColors.has(selectedColorRef.current) && activeColors.size > 0) {
      const next = Array.from(activeColors)[0];
      setSelectedColor(next);
    }
  };

  const initGrid = useCallback((width: number, rows?: number) => {
    const rowCount = rows || INITIAL_ROWS;
    const newBubbles: Bubble[] = [];
    for (let r = 0; r < rowCount; r++) {
      for (let c = 0; c < (r % 2 !== 0 ? GRID_COLS - 1 : GRID_COLS); c++) {
        if (Math.random() > 0.1) {
          const { x, y } = getBubblePos(r, c, width);
          newBubbles.push({
            id: `${r}-${c}`,
            row: r, col: c, x, y,
            color: COLOR_KEYS[Math.floor(Math.random() * COLOR_KEYS.length)],
            active: true,
          });
        }
      }
    }
    bubbles.current = newBubbles;
    updateAvailableColors();
    setTimeout(() => { analyzeRequestRef.current = true; }, 500);
  }, []);

  // ── Effects ──
  const createExplosion = (x: number, y: number, color: string, count = 20) => {
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + Math.random() * 0.3;
      const speed = 4 + Math.random() * 10;
      particles.current.push({
        x, y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: 1.0,
        color,
        size: 2 + Math.random() * 4,
      });
    }
  };

  const addFloatingScore = (x: number, y: number, points: number, color: string) => {
    floatingScores.current.push({
      id: `fs-${Date.now()}-${Math.random()}`,
      x, y, startY: y,
      text: `+${points}`,
      color,
      life: 1.0,
    });
  };

  // ── Neighbor & Match Logic ──
  const isNeighbor = (a: Bubble, b: Bubble) => {
    const dr = b.row - a.row;
    const dc = b.col - a.col;
    if (Math.abs(dr) > 1) return false;
    if (dr === 0) return Math.abs(dc) === 1;
    if (a.row % 2 !== 0) return dc === 0 || dc === 1;
    return dc === -1 || dc === 0;
  };

  const isPathClear = (target: Bubble) => {
    if (!anchorPos.current) return false;
    const sx = anchorPos.current.x, sy = anchorPos.current.y;
    const dx = target.x - sx, dy = target.y - sy;
    const dist = Math.sqrt(dx * dx + dy * dy);
    const steps = Math.ceil(dist / (BUBBLE_RADIUS / 2));
    for (let i = 1; i < steps - 2; i++) {
      const t = i / steps;
      const cx = sx + dx * t, cy = sy + dy * t;
      for (const b of bubbles.current) {
        if (!b.active || b.id === target.id) continue;
        if (Math.pow(cx - b.x, 2) + Math.pow(cy - b.y, 2) < Math.pow(BUBBLE_RADIUS * 1.8, 2)) return false;
      }
    }
    return true;
  };

  const getAllReachableClusters = (): TargetCandidate[] => {
    const active = bubbles.current.filter(b => b.active);
    const colors = Array.from(new Set(active.map(b => b.color))) as BubbleColor[];
    const all: TargetCandidate[] = [];

    for (const color of colors) {
      const visited = new Set<string>();
      for (const b of active) {
        if (b.color !== color || visited.has(b.id)) continue;
        const cluster: Bubble[] = [];
        const queue = [b];
        visited.add(b.id);
        while (queue.length > 0) {
          const curr = queue.shift()!;
          cluster.push(curr);
          active.filter(n => !visited.has(n.id) && n.color === color && isNeighbor(curr, n))
            .forEach(n => { visited.add(n.id); queue.push(n); });
        }
        cluster.sort((a, b) => b.y - a.y);
        const hittable = cluster.find(m => isPathClear(m));
        if (hittable) {
          const xPct = hittable.x / (gameContainerRef.current?.clientWidth || window.innerWidth);
          let desc = 'Center';
          if (xPct < 0.33) desc = 'Left';
          else if (xPct > 0.66) desc = 'Right';
          all.push({
            id: hittable.id, color, size: cluster.length,
            row: hittable.row, col: hittable.col,
            pointsPerBubble: COLOR_CONFIG[color].points,
            description: desc, chainPotential: 0,
          });
        }
      }
    }
    return all;
  };

  const checkMatches = (startBubble: Bubble): boolean => {
    const toCheck = [startBubble];
    const visited = new Set<string>();
    const matches: Bubble[] = [];
    const targetColor = startBubble.color;

    while (toCheck.length > 0) {
      const curr = toCheck.pop()!;
      if (visited.has(curr.id)) continue;
      visited.add(curr.id);
      if (curr.color === targetColor) {
        matches.push(curr);
        toCheck.push(...bubbles.current.filter(b => b.active && !visited.has(b.id) && isNeighbor(curr, b)));
      }
    }

    if (matches.length >= 3) {
      const basePoints = COLOR_CONFIG[targetColor].points;
      comboRef.current += 1;
      const comboMultiplier = Math.min(comboRef.current, 5);
      const multiplier = (matches.length > 3 ? 1.5 : 1.0) * comboMultiplier;
      let totalPoints = 0;

      matches.forEach(b => {
        b.active = false;
        createExplosion(b.x, b.y, COLOR_CONFIG[b.color].hex, 25);
        totalPoints += Math.floor(basePoints * multiplier);
      });

      bubblesPoppedRef.current += matches.length;
      setBubblesPopped(bubblesPoppedRef.current);

      // Floating score
      const cx = matches.reduce((s, b) => s + b.x, 0) / matches.length;
      const cy = matches.reduce((s, b) => s + b.y, 0) / matches.length;
      addFloatingScore(cx, cy, totalPoints, COLOR_CONFIG[targetColor].hex);

      // Screen shake
      screenShakeRef.current = matches.length > 4 ? 8 : 4;

      scoreRef.current += totalPoints;
      setScore(scoreRef.current);
      setComboStreak(comboRef.current);
      if (comboRef.current > bestComboRef.current) {
        bestComboRef.current = comboRef.current;
        setBestCombo(bestComboRef.current);
      }

      // Check level clear
      const remaining = bubbles.current.filter(b => b.active).length;
      if (remaining === 0) {
        levelRef.current += 1;
        setLevel(levelRef.current);
        const canvas = canvasRef.current;
        if (canvas) {
          setTimeout(() => initGrid(canvas.width, INITIAL_ROWS + levelRef.current), 800);
        }
      }

      return true;
    }

    // No match → reset combo
    comboRef.current = 0;
    setComboStreak(0);
    return false;
  };

  // ── Strategy Analysis ──
  const performAnalysis = () => {
    setIsAnalyzing(true);
    setStrategyMessage('Analyzing tactical options...');
    setStrategyRationale(null);
    setRecommendedColor(null);
    setAimTarget(null);

    const clusters = getAllReachableClusters();
    const maxRow = bubbles.current.reduce((max, b) => b.active ? Math.max(max, b.row) : max, 0);
    const activeBubbles = bubbles.current.filter(b => b.active);

    // Small artificial delay for UX polish (feels more deliberate)
    setTimeout(() => {
      const result = getStrategyHint(clusters, maxRow, activeBubbles);
      const { hint } = result;

      setStrategyMessage(hint.message);
      setStrategyRationale(hint.rationale || null);

      if (typeof hint.targetRow === 'number' && typeof hint.targetCol === 'number') {
        if (hint.recommendedColor) {
          setRecommendedColor(hint.recommendedColor);
          setSelectedColor(hint.recommendedColor);
        }
        const canvasWidth = canvasRef.current?.width || 1000;
        const pos = getBubblePos(hint.targetRow, hint.targetCol, canvasWidth);
        setAimTarget(pos);
      }

      setIsAnalyzing(false);
    }, 200);
  };

  // ── Drawing Helpers ──
  const drawBubble = (ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, colorKey: BubbleColor, highlight = false) => {
    const config = COLOR_CONFIG[colorKey];
    const baseColor = config.hex;

    // Outer glow for highlighted bubbles
    if (highlight) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(x, y, radius + 6, 0, Math.PI * 2);
      ctx.fillStyle = config.glow;
      ctx.filter = 'blur(6px)';
      ctx.fill();
      ctx.restore();
    }

    // Main sphere gradient
    const grad = ctx.createRadialGradient(x - radius * 0.3, y - radius * 0.3, radius * 0.1, x, y, radius);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.2, baseColor);
    grad.addColorStop(1, adjustColor(baseColor, -60));

    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fillStyle = grad;
    ctx.fill();

    // Subtle outline
    ctx.strokeStyle = adjustColor(baseColor, -80);
    ctx.lineWidth = 1;
    ctx.stroke();

    // Glossy highlight
    ctx.beginPath();
    ctx.ellipse(x - radius * 0.3, y - radius * 0.35, radius * 0.25, radius * 0.15, Math.PI / 4, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.fill();
  };

  const drawStarfield = (ctx: CanvasRenderingContext2D, width: number, height: number, time: number) => {
    if (stars.current.length === 0) {
      stars.current = generateStarfield(width, height, 120);
    }

    for (const star of stars.current) {
      const twinkle = Math.sin(time * 0.001 + star.twinklePhase) * 0.3 + 0.7;
      const alpha = star.opacity * twinkle;
      ctx.beginPath();
      ctx.arc(star.x, star.y, star.size, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(200, 210, 255, ${alpha})`;
      ctx.fill();

      // Scroll slowly
      star.y += star.speed;
      if (star.y > height + 5) {
        star.y = -5;
        star.x = Math.random() * width;
      }
    }
  };

  // ══════════════════════════════════════════════════════════════════
  // Main Game Loop
  // ══════════════════════════════════════════════════════════════════

  useEffect(() => {
    if (!videoRef.current || !canvasRef.current || !gameContainerRef.current) return;

    const video = videoRef.current;
    const canvas = canvasRef.current;
    const container = gameContainerRef.current;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    canvas.width = container.clientWidth;
    canvas.height = container.clientHeight;

    anchorPos.current = { x: canvas.width / 2, y: canvas.height - SLINGSHOT_BOTTOM_OFFSET };
    ballPos.current = { ...anchorPos.current };

    initGrid(canvas.width);

    let camera: any = null;
    let hands: any = null;

    const onResults = (results: any) => {
      setLoading(false);

      // Responsive resize
      if (canvas.width !== container.clientWidth || canvas.height !== container.clientHeight) {
        canvas.width = container.clientWidth;
        canvas.height = container.clientHeight;
        anchorPos.current = { x: canvas.width / 2, y: canvas.height - SLINGSHOT_BOTTOM_OFFSET };
        if (!isFlying.current && !isPinching.current) {
          ballPos.current = { ...anchorPos.current };
        }
      }

      const time = performance.now();

      ctx.save();

      // Screen shake
      if (screenShakeRef.current > 0) {
        const shakeX = (Math.random() - 0.5) * screenShakeRef.current * 2;
        const shakeY = (Math.random() - 0.5) * screenShakeRef.current * 2;
        ctx.translate(shakeX, shakeY);
        screenShakeRef.current *= 0.85;
        if (screenShakeRef.current < 0.3) screenShakeRef.current = 0;
      }

      ctx.clearRect(-10, -10, canvas.width + 20, canvas.height + 20);

      // Draw camera feed
      ctx.drawImage(results.image, 0, 0, canvas.width, canvas.height);

      // Dark cosmic overlay
      const overlayGrad = ctx.createLinearGradient(0, 0, 0, canvas.height);
      overlayGrad.addColorStop(0, 'rgba(6, 6, 18, 0.92)');
      overlayGrad.addColorStop(0.5, 'rgba(10, 10, 20, 0.88)');
      overlayGrad.addColorStop(1, 'rgba(8, 8, 16, 0.90)');
      ctx.fillStyle = overlayGrad;
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Starfield
      drawStarfield(ctx, canvas.width, canvas.height, time);

      // Subtle vignette
      const vignetteGrad = ctx.createRadialGradient(
        canvas.width / 2, canvas.height / 2, canvas.height * 0.3,
        canvas.width / 2, canvas.height / 2, canvas.height * 0.8
      );
      vignetteGrad.addColorStop(0, 'transparent');
      vignetteGrad.addColorStop(1, 'rgba(0, 0, 0, 0.4)');
      ctx.fillStyle = vignetteGrad;
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // ── Hand Tracking ──
      let handPos: Point | null = null;
      let pinchDist = 1.0;

      if (results.multiHandLandmarks && results.multiHandLandmarks.length > 0) {
        const lm = results.multiHandLandmarks[0];
        const idxTip = lm[8];
        const thumbTip = lm[4];

        handPos = {
          x: (idxTip.x * canvas.width + thumbTip.x * canvas.width) / 2,
          y: (idxTip.y * canvas.height + thumbTip.y * canvas.height) / 2,
        };

        pinchDist = Math.sqrt(Math.pow(idxTip.x - thumbTip.x, 2) + Math.pow(idxTip.y - thumbTip.y, 2));

        if (window.drawConnectors && window.drawLandmarks) {
          window.drawConnectors(ctx, lm, window.HAND_CONNECTIONS, { color: 'rgba(0,229,255,0.3)', lineWidth: 1 });
          window.drawLandmarks(ctx, lm, { color: 'rgba(0,229,255,0.5)', lineWidth: 1, radius: 2 });
        }

        // Cursor with glow
        ctx.save();
        ctx.beginPath();
        ctx.arc(handPos.x, handPos.y, 22, 0, Math.PI * 2);
        const cursorColor = pinchDist < PINCH_THRESHOLD ? '#69f0ae' : 'rgba(0,229,255,0.6)';
        ctx.strokeStyle = cursorColor;
        ctx.lineWidth = 2;
        ctx.shadowBlur = 12;
        ctx.shadowColor = cursorColor;
        ctx.stroke();
        ctx.restore();
      }

      // ── Slingshot Logic ──
      if (handPos && pinchDist < PINCH_THRESHOLD && !isFlying.current) {
        const distToBall = Math.sqrt(Math.pow(handPos.x - ballPos.current.x, 2) + Math.pow(handPos.y - ballPos.current.y, 2));
        if (!isPinching.current && distToBall < 100) isPinching.current = true;

        if (isPinching.current) {
          ballPos.current = { x: handPos.x, y: handPos.y };
          const dragDx = ballPos.current.x - anchorPos.current.x;
          const dragDy = ballPos.current.y - anchorPos.current.y;
          const dragDist = Math.sqrt(dragDx * dragDx + dragDy * dragDy);

          if (dragDist > MAX_DRAG_DIST) {
            const angle = Math.atan2(dragDy, dragDx);
            ballPos.current.x = anchorPos.current.x + Math.cos(angle) * MAX_DRAG_DIST;
            ballPos.current.y = anchorPos.current.y + Math.sin(angle) * MAX_DRAG_DIST;
          }
        }
      } else if (isPinching.current && (!handPos || pinchDist >= PINCH_THRESHOLD)) {
        isPinching.current = false;
        const dx = anchorPos.current.x - ballPos.current.x;
        const dy = anchorPos.current.y - ballPos.current.y;
        const stretchDist = Math.sqrt(dx * dx + dy * dy);

        if (stretchDist > 30) {
          isFlying.current = true;
          flightStartTime.current = time;
          shotsFiredRef.current += 1;
          setShotsFired(shotsFiredRef.current);
          const powerRatio = Math.min(stretchDist / MAX_DRAG_DIST, 1.0);
          const velMult = MIN_FORCE_MULT + (MAX_FORCE_MULT - MIN_FORCE_MULT) * (powerRatio * powerRatio);
          ballVel.current = { x: dx * velMult, y: dy * velMult };
        } else {
          ballPos.current = { ...anchorPos.current };
        }
      } else if (!isFlying.current && !isPinching.current) {
        const dx = anchorPos.current.x - ballPos.current.x;
        const dy = anchorPos.current.y - ballPos.current.y;
        ballPos.current.x += dx * 0.15;
        ballPos.current.y += dy * 0.15;
      }

      // ── Physics ──
      if (isFlying.current) {
        if (time - flightStartTime.current > 5000) {
          isFlying.current = false;
          ballPos.current = { ...anchorPos.current };
          ballVel.current = { x: 0, y: 0 };
        } else {
          const speed = Math.sqrt(ballVel.current.x ** 2 + ballVel.current.y ** 2);
          const steps = Math.ceil(speed / (BUBBLE_RADIUS * 0.8));
          let collided = false;

          for (let i = 0; i < steps; i++) {
            ballPos.current.x += ballVel.current.x / steps;
            ballPos.current.y += ballVel.current.y / steps;

            if (ballPos.current.x < BUBBLE_RADIUS || ballPos.current.x > canvas.width - BUBBLE_RADIUS) {
              ballVel.current.x *= -1;
              ballPos.current.x = Math.max(BUBBLE_RADIUS, Math.min(canvas.width - BUBBLE_RADIUS, ballPos.current.x));
            }

            if (ballPos.current.y < BUBBLE_RADIUS) { collided = true; break; }

            for (const b of bubbles.current) {
              if (!b.active) continue;
              const d = Math.sqrt(Math.pow(ballPos.current.x - b.x, 2) + Math.pow(ballPos.current.y - b.y, 2));
              if (d < BUBBLE_RADIUS * 1.8) { collided = true; break; }
            }
            if (collided) break;
          }

          ballVel.current.y += GRAVITY;
          ballVel.current.x *= FRICTION;
          ballVel.current.y *= FRICTION;

          if (collided) {
            isFlying.current = false;
            let bestDist = Infinity, bestRow = 0, bestCol = 0, bestX = 0, bestY = 0;

            for (let r = 0; r < GRID_ROWS + 5; r++) {
              const cols = r % 2 !== 0 ? GRID_COLS - 1 : GRID_COLS;
              for (let c = 0; c < cols; c++) {
                const { x, y } = getBubblePos(r, c, canvas.width);
                if (bubbles.current.some(b => b.active && b.row === r && b.col === c)) continue;
                const d = Math.sqrt(Math.pow(ballPos.current.x - x, 2) + Math.pow(ballPos.current.y - y, 2));
                if (d < bestDist) { bestDist = d; bestRow = r; bestCol = c; bestX = x; bestY = y; }
              }
            }

            const newBubble: Bubble = {
              id: `${bestRow}-${bestCol}-${Date.now()}`,
              row: bestRow, col: bestCol, x: bestX, y: bestY,
              color: selectedColorRef.current, active: true,
            };
            bubbles.current.push(newBubble);
            checkMatches(newBubble);
            updateAvailableColors();

            ballPos.current = { ...anchorPos.current };
            ballVel.current = { x: 0, y: 0 };

            // Request strategy analysis for next shot
            analyzeRequestRef.current = true;
          }

          if (ballPos.current.y > canvas.height) {
            isFlying.current = false;
            ballPos.current = { ...anchorPos.current };
            ballVel.current = { x: 0, y: 0 };
          }
        }
      }

      // ── Draw Grid Bubbles ──
      bubbles.current.forEach(b => {
        if (!b.active) return;
        drawBubble(ctx, b.x, b.y, BUBBLE_RADIUS - 1, b.color);
      });

      // ── Laser Sight ──
      const curAim = aimTargetRef.current;
      const curColor = selectedColorRef.current;
      const showLine = curAim && !isFlying.current && (!recommendedColor || recommendedColor === curColor);

      if (showLine) {
        ctx.save();
        const lineColor = COLOR_CONFIG[curColor].hex;

        ctx.shadowBlur = 15;
        ctx.shadowColor = lineColor;

        ctx.beginPath();
        ctx.moveTo(anchorPos.current.x, anchorPos.current.y);
        if (curAim) ctx.lineTo(curAim.x, curAim.y);

        const dashOffset = (time / 15) % 30;
        ctx.setLineDash([20, 15]);
        ctx.lineDashOffset = -dashOffset;
        ctx.strokeStyle = lineColor;
        ctx.lineWidth = 3;
        ctx.globalAlpha = 0.7;
        ctx.stroke();

        if (curAim) {
          ctx.beginPath();
          ctx.arc(curAim.x, curAim.y, BUBBLE_RADIUS + 4, 0, Math.PI * 2);
          ctx.setLineDash([5, 5]);
          ctx.strokeStyle = lineColor;
          ctx.lineWidth = 2;
          ctx.globalAlpha = 0.5;
          ctx.fillStyle = `${lineColor}15`;
          ctx.fill();
          ctx.stroke();
        }

        ctx.restore();
      }

      // ── Slingshot Band (Back) ──
      const bandColor = isPinching.current ? '#ffd740' : 'rgba(0, 229, 255, 0.35)';
      if (!isFlying.current) {
        ctx.beginPath();
        ctx.moveTo(anchorPos.current.x - 35, anchorPos.current.y - 10);
        ctx.lineTo(ballPos.current.x, ballPos.current.y);
        ctx.lineWidth = 5;
        ctx.strokeStyle = bandColor;
        ctx.lineCap = 'round';
        ctx.stroke();
      }

      // ── Projectile Ball ──
      ctx.save();
      if (!isFlying.current) {
        // Neon glow on projectile
        ctx.beginPath();
        ctx.arc(ballPos.current.x, ballPos.current.y, BUBBLE_RADIUS + 8, 0, Math.PI * 2);
        ctx.fillStyle = COLOR_CONFIG[selectedColorRef.current].glow;
        ctx.filter = 'blur(8px)';
        ctx.fill();
        ctx.filter = 'none';
      }
      drawBubble(ctx, ballPos.current.x, ballPos.current.y, BUBBLE_RADIUS, selectedColorRef.current);
      ctx.restore();

      // ── Slingshot Band (Front) ──
      if (!isFlying.current) {
        ctx.beginPath();
        ctx.moveTo(ballPos.current.x, ballPos.current.y);
        ctx.lineTo(anchorPos.current.x + 35, anchorPos.current.y - 10);
        ctx.lineWidth = 5;
        ctx.strokeStyle = bandColor;
        ctx.lineCap = 'round';
        ctx.stroke();
      }

      // ── Slingshot Handle ──
      ctx.beginPath();
      ctx.moveTo(anchorPos.current.x, canvas.height);
      ctx.lineTo(anchorPos.current.x, anchorPos.current.y + 40);
      ctx.lineTo(anchorPos.current.x - 40, anchorPos.current.y);
      ctx.moveTo(anchorPos.current.x, anchorPos.current.y + 40);
      ctx.lineTo(anchorPos.current.x + 40, anchorPos.current.y);
      ctx.lineWidth = 10;
      ctx.lineCap = 'round';
      ctx.strokeStyle = '#3a3a50';
      ctx.stroke();

      // Fork tips glow
      ctx.beginPath();
      ctx.arc(anchorPos.current.x - 40, anchorPos.current.y, 5, 0, Math.PI * 2);
      ctx.arc(anchorPos.current.x + 40, anchorPos.current.y, 5, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0, 229, 255, 0.6)';
      ctx.fill();

      // ── Particles ──
      for (let i = particles.current.length - 1; i >= 0; i--) {
        const p = particles.current[i];
        p.x += p.vx;
        p.y += p.vy;
        p.vx *= 0.96;
        p.vy *= 0.96;
        p.vy += 0.15;
        p.life -= 0.03;
        if (p.life <= 0) { particles.current.splice(i, 1); continue; }

        ctx.globalAlpha = p.life * p.life;
        ctx.beginPath();
        ctx.arc(p.x, p.y, (p.size || 3) * p.life, 0, Math.PI * 2);
        ctx.fillStyle = p.color;
        ctx.shadowBlur = 6;
        ctx.shadowColor = p.color;
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.globalAlpha = 1.0;
      }

      // ── Floating Scores ──
      for (let i = floatingScores.current.length - 1; i >= 0; i--) {
        const fs = floatingScores.current[i];
        fs.life -= 0.015;
        fs.y -= 1.5;
        if (fs.life <= 0) { floatingScores.current.splice(i, 1); continue; }

        ctx.save();
        ctx.globalAlpha = fs.life;
        ctx.font = `bold ${18 + (1 - fs.life) * 8}px 'Outfit', sans-serif`;
        ctx.fillStyle = fs.color;
        ctx.shadowBlur = 10;
        ctx.shadowColor = fs.color;
        ctx.textAlign = 'center';
        ctx.fillText(fs.text, fs.x, fs.y);
        ctx.restore();
      }

      ctx.restore();

      // ── Trigger Strategy Analysis ──
      if (analyzeRequestRef.current) {
        analyzeRequestRef.current = false;
        setTimeout(() => performAnalysis(), 0);
      }
    };

    // ── MediaPipe Setup ──
    if (window.Hands) {
      hands = new window.Hands({
        locateFile: (file: string) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`,
      });
      hands.setOptions({
        maxNumHands: 1,
        modelComplexity: 1,
        minDetectionConfidence: 0.5,
        minTrackingConfidence: 0.5,
      });
      hands.onResults(onResults);
      if (window.Camera) {
        camera = new window.Camera(video, {
          onFrame: async () => {
            if (videoRef.current && hands) await hands.send({ image: videoRef.current });
          },
          width: 1280,
          height: 720,
        });
        camera.start();
      }
    }

    return () => {
      if (camera) camera.stop();
      if (hands) hands.close();
    };
  }, [initGrid]);

  // ── Derived Values ──
  const accuracy = shotsFired > 0 ? Math.round((bubblesPopped / shotsFired) * 100) : 0;
  const recColorConfig = recommendedColor ? COLOR_CONFIG[recommendedColor] : null;
  const borderAccent = recColorConfig ? recColorConfig.hex : 'var(--accent-cyan)';

  // ══════════════════════════════════════════════════════════════════
  // Render
  // ══════════════════════════════════════════════════════════════════

  return (
    <div className="game-layout">

      {/* ── Mobile Blocker ── */}
      <div className="mobile-blocker">
        <Monitor style={{ width: 56, height: 56, color: '#ff5252', animation: 'pulse-opacity 2s ease-in-out infinite' }} />
        <h2 className="mobile-blocker-title">Desktop View Required</h2>
        <p className="mobile-blocker-text">
          This experience requires a larger screen for webcam tracking and game mechanics.
        </p>
        <div className="mobile-blocker-hint">
          <div style={{ width: 8, height: 8, background: 'var(--accent-cyan)', borderRadius: '50%' }} />
          Please maximize your window
        </div>
      </div>

      {/* ── Game Canvas Area ── */}
      <div ref={gameContainerRef} className="game-area">
        <video ref={videoRef} style={{ position: 'absolute', display: 'none' }} playsInline />
        <canvas ref={canvasRef} className="game-canvas" />

        {/* Loading */}
        {loading && (
          <div className="loading-overlay">
            <div className="loading-content">
              <Loader2 style={{ width: 48, height: 48, color: 'var(--accent-cyan)', animation: 'spin 1s linear infinite' }} />
              <p className="loading-text">Starting Engine...</p>
              <p className="loading-sub">Calibrating hand tracking camera</p>
            </div>
          </div>
        )}

        {/* Analyzing Spinner */}
        {isAnalyzing && (
          <div className="analyzing-overlay" style={{ bottom: '220px', transform: 'translate(-50%, 50%)' }}>
            <div className="analyzing-spinner" />
            <p className="analyzing-text">Analyzing...</p>
          </div>
        )}

        {/* HUD: Score */}
        <div className="hud-score">
          <div className="glass-card-glow hud-score-card">
            <div className="hud-score-icon">
              <Trophy style={{ width: 24, height: 24, color: 'var(--accent-cyan)' }} />
            </div>
            <div>
              <p className="hud-score-label">Score</p>
              <p className="hud-score-value">{score.toLocaleString()}</p>
            </div>
          </div>
        </div>

        {/* HUD: Level */}
        <div className="hud-level">
          <div className="glass-card hud-level-badge">
            <Layers style={{ width: 18, height: 18, color: 'var(--accent-purple)' }} />
            <div>
              <p className="hud-score-label">Level</p>
              <p className="level-number">{level}</p>
            </div>
          </div>
        </div>

        {/* HUD: Combo */}
        {comboStreak > 1 && (
          <div className="hud-combo">
            <div className="combo-badge">
              <Flame style={{ width: 18, height: 18, display: 'inline', verticalAlign: 'middle', marginRight: 6 }} />
              {comboStreak}× COMBO!
            </div>
          </div>
        )}

        {/* Color Picker */}
        <div className="color-picker">
          <div className="glass-card color-picker-bar">
            <span className="color-picker-label" style={{ display: 'none' }}>Color</span>
            {availableColors.length === 0 ? (
              <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>No ammo</p>
            ) : (
              COLOR_KEYS.filter(c => availableColors.includes(c)).map(color => {
                const isSelected = selectedColor === color;
                const isRec = recommendedColor === color;
                const config = COLOR_CONFIG[color];
                return (
                  <button
                    key={color}
                    id={`color-btn-${color}`}
                    onClick={() => setSelectedColor(color)}
                    className={`color-btn ${isSelected ? 'selected' : ''}`}
                    style={{
                      background: `radial-gradient(circle at 35% 35%, ${config.hex}, ${adjustColor(config.hex, -60)})`,
                      color: config.hex,
                      boxShadow: isSelected
                        ? `0 0 20px ${config.hex}, inset 0 -4px 4px rgba(0,0,0,0.3)`
                        : '0 4px 8px rgba(0,0,0,0.4), inset 0 -4px 4px rgba(0,0,0,0.3)',
                    }}
                  >
                    {isRec && !isSelected && <span className="color-btn-rec-badge">!</span>}
                    {isSelected && <MousePointerClick style={{ width: 22, height: 22, color: 'rgba(255,255,255,0.9)', filter: 'drop-shadow(0 1px 3px rgba(0,0,0,0.5))' }} />}
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Bottom Tip */}
        {!loading && !isAnalyzing && (
          <div className="hud-tip">
            <div className="tip-pill">
              <Play style={{ width: 12, height: 12, color: 'var(--accent-cyan)', fill: 'var(--accent-cyan)' }} />
              Pinch & Pull to Shoot
            </div>
          </div>
        )}
      </div>

      {/* ── Sidebar ── */}
      <div className="sidebar">

        {/* Strategy Panel */}
        <div className="strategy-panel" style={{ borderColor: borderAccent }}>
          <div className="strategy-header">
            <div className="strategy-title" style={{ color: borderAccent }}>
              <Crosshair style={{ width: 16, height: 16 }} />
              Strategy Advisor
            </div>
            {isAnalyzing && <Loader2 style={{ width: 16, height: 16, color: 'var(--text-muted)', animation: 'spin 1s linear infinite' }} />}
          </div>

          <p className="strategy-message">{strategyMessage}</p>

          {strategyRationale && (
            <div className="strategy-rationale">
              <Lightbulb style={{ width: 14, height: 14, flexShrink: 0, marginTop: 2 }} />
              <span>{strategyRationale}</span>
            </div>
          )}

          {recommendedColor && (
            <div className="strategy-rec-color">
              <Target style={{ width: 14, height: 14 }} />
              <span>Rec. Color:</span>
              <span className="strategy-rec-color-label" style={{ color: COLOR_CONFIG[recommendedColor].hex }}>
                {COLOR_CONFIG[recommendedColor].label}
              </span>
            </div>
          )}
        </div>

        {/* Scrollable Content */}
        <div className="sidebar-scroll">

          {/* Stats */}
          <div>
            <div className="section-header">
              <BarChart3 className="icon-sm" /> Game Stats
            </div>
            <div className="stats-grid">
              <div className="stat-card">
                <p className="stat-label">Score</p>
                <p className="stat-value">{score.toLocaleString()}</p>
              </div>
              <div className="stat-card">
                <p className="stat-label">Level</p>
                <p className="stat-value">{level}</p>
              </div>
              <div className="stat-card">
                <p className="stat-label">Best Combo</p>
                <p className="stat-value-sm" style={{ color: bestCombo > 1 ? 'var(--accent-pink)' : undefined }}>
                  {bestCombo > 0 ? `${bestCombo}×` : '—'}
                </p>
              </div>
              <div className="stat-card">
                <p className="stat-label">Accuracy</p>
                <p className="stat-value-sm" style={{ color: accuracy > 50 ? 'var(--accent-green)' : undefined }}>
                  {shotsFired > 0 ? `${accuracy}%` : '—'}
                </p>
              </div>
              <div className="stat-card">
                <p className="stat-label">Shots Fired</p>
                <p className="stat-value-sm">{shotsFired}</p>
              </div>
              <div className="stat-card">
                <p className="stat-label">Popped</p>
                <p className="stat-value-sm" style={{ color: 'var(--accent-orange)' }}>{bubblesPopped}</p>
              </div>
            </div>
          </div>

          {/* Color Legend */}
          <div>
            <div className="section-header">
              <Palette className="icon-sm" /> Point Values
            </div>
            <div className="color-legend">
              {COLOR_KEYS.map(color => (
                <div key={color} className="color-legend-item">
                  <div className="color-swatch" style={{ background: COLOR_CONFIG[color].hex, color: COLOR_CONFIG[color].hex }} />
                  <span className="color-legend-name">{COLOR_CONFIG[color].label}</span>
                  <span className="color-legend-pts">{COLOR_CONFIG[color].points} pts</span>
                </div>
              ))}
            </div>
          </div>

          {/* How to Play */}
          <div>
            <div className="section-header">
              <Zap className="icon-sm" /> How to Play
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.8 }}>
              <p>1. Show your hand to the webcam</p>
              <p>2. Pinch (thumb + index) near the ball</p>
              <p>3. Pull back like a slingshot</p>
              <p>4. Release to launch!</p>
              <p>5. Match 3+ same-color bubbles to pop</p>
              <p style={{ marginTop: 8, color: 'var(--accent-purple)', fontStyle: 'italic' }}>
                💡 Chain consecutive matches for combo multipliers!
              </p>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="sidebar-footer">
          <p className="sidebar-footer-text">Cosmic Slingshot v1.0</p>
        </div>
      </div>
    </div>
  );
};

export default SlingshotGame;
