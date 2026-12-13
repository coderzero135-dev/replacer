# Replacer motion spec (Apple-style)

## 1. CSS Tokens & Keyframes
- `--ease: cubic-bezier(.32, .72, 0, 1);`
- `--spring: cubic-bezier(.3, 1.4, .5, 1);`
- `--dur-fast: .18s;`
- `--dur-base: .28s;`
- `--dur-panel: .4s;`
- `window-in`: `550 ms`, `opacity: 0; transform: scale(.985) translateY(6px);`
- `page-in`: `400 ms`, `opacity: 0; transform: translateY(8px);`
- Editor stagger: `360 ms`, `40 ms` step (`0, 40, 80, 120, 160 ms`)
- Press feedback: `scale(.97)`
- Sidebar active icon tile: `scale(1.07)` with `400 ms var(--spring)`
- Chevron nudge on hover: `translateX(3px)` with `250 ms var(--ease)`
- Toggle knob: `320 ms var(--spring)` stretch on active
- Shared elements (`layoutId`): sidebar `nav-pill` (`stiffness: 400, damping: 32`), segmented thumb `seg-*` (`stiffness: 500, damping: 36`), Overview `CountUp` (`900 ms`, `[0.32, 0.72, 0, 1]`), list `AnimatePresence`.
- Reduced motion: `@media (prefers-reduced-motion: reduce)` + `<MotionConfig reducedMotion="user">`.

## 2. Caret Pill Overlay Timings
- Fade in: `150 ms`, ease-out, rise `4 px`, `0 ms` delay.
- Fade out: `120 ms`.
