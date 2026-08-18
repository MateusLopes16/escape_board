import { Panel } from './PlayerBoard';

/** Placeholder for the GM console: sessions, live spectate, hints, codes. */
export function GameMaster() {
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <h1 className="text-lg font-semibold">Game master console</h1>
      <Panel title="Games &amp; sessions">Not built yet — build order step 3.</Panel>
      <Panel title="Live spectate">Not built yet — build order step 8.</Panel>
      <Panel title="Hints, money, codes">Not built yet — build order steps 9–11.</Panel>
    </div>
  );
}
