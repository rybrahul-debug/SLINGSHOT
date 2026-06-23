# 🚀 Cosmic Slingshot

A premium webcam-controlled bubble shooter built with React, MediaPipe hand tracking, and Canvas rendering.

## Features

- 🖐️ **Hand Tracking** — Use your webcam and pinch gestures to aim and shoot
- 🎯 **Smart Strategy Advisor** — Heuristic engine analyzes the board and recommends optimal shots
- 🔥 **Combo System** — Chain consecutive matches for score multipliers (×2, ×3, ×4…)
- 📈 **Level Progression** — Clear all bubbles to advance to increasingly challenging levels
- ✨ **Premium Visuals** — Starfield background, neon glows, particle explosions, screen shake
- 📊 **Live Stats** — Track accuracy, shots fired, bubbles popped, and best combos

## Run Locally

**Prerequisites:** Node.js (18+)

1. Install dependencies:
   ```bash
   npm install
   ```

2. Start the dev server:
   ```bash
   npm run dev
   ```

3. Open `http://localhost:3000` in your browser and allow camera access.

## How to Play

1. Show your hand to the webcam
2. Pinch (thumb + index finger) near the ball at the bottom
3. Pull back like a slingshot while maintaining the pinch
4. Release your pinch to launch!
5. Match 3+ same-color bubbles to pop them
6. Chain matches for combo multipliers

## Tech Stack

- **React 19** — UI framework
- **MediaPipe Hands** — Real-time hand tracking
- **Canvas 2D** — Game rendering
- **Vite** — Build tool
- **TypeScript** — Type safety
