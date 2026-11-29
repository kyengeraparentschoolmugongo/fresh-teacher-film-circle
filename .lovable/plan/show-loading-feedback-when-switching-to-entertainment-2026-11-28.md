# Show loading feedback when switching to Entertainment

## Problem
Tapping Entertainment starts loading the Freshflix home's movie data. Nothing on screen changes until that data arrives, so the app can look frozen.

## What the user will see
1. **Right away on tap:** the Entertainment tab switches to its active look and its icon pulses gently, so the tap clearly registered.
2. **Thin red progress bar** across the top of the screen in the Freshflix red. It moves while the page loads and finishes when the page appears. It shows for any page change that takes a moment, in the Library too.
3. **Freshflix skeleton screen:** if loading takes more than about 300 ms, a page shaped like Freshflix appears (logo bar, a hero block, shimmering shelf cards) instead of the Library page staying frozen.
4. Going back to Library gets the same top bar and instant tab feedback.

## Technical details
- `app-bottom-nav.tsx`: read `useRouterState` for `status === 'pending'` and the pending location. Mark the target tab active right away, and add `data-pending` for the icon pulse (CSS in `styles.css`; turned off under `prefers-reduced-motion`).
- New `src/components/route-progress-bar.tsx`, mounted in `__root.tsx`: a fixed 3px bar driven by router pending state, with a 150 ms show delay so fast changes don't flash. `role="progressbar"` and `aria-busy`.
- `freshflix.index.tsx`: add a `pendingComponent` that reuses the existing Freshflix shelf skeletons, plus `pendingMs: 300` and `pendingMinMs: 400` so it doesn't flicker.
- Test: the tab shows as pending/active as soon as navigation to `/freshflix` starts.
