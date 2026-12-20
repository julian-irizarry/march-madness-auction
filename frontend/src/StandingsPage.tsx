import { useMemo, useState } from "react";
import "@fontsource/creepster/latin-400.css";
import "@fontsource/jersey-10/latin-400.css";
import "@fontsource/silkscreen/latin-400.css";

import type { Match } from "./api/protocol";
import type { GameState } from "./game/useGame";
import { DarkRoom } from "./standings/DarkRoom";
import { LitView } from "./standings/LitView";
import { buildModel } from "./standings/model";
import "./css/Standings.css";

type Props = {
  state: GameState;
  matches: Map<string, Match>;
  now: () => number;
  /** Where BACK goes. */
  back?: string;
};

/** The drafted game: the bracket wall in the dark, or with the lights on, the plain numbers. */
function StandingsPage({ state, matches, now, back = "/" }: Props) {
  const [lights, setLights] = useState(false);
  const model = useMemo(
    () =>
      buildModel({
        game: state.game,
        field: state.field,
        matches,
        standings: state.standings,
        you: state.you,
        now: now(),
      }),
    [state, matches, now],
  );
  return lights ? (
    <LitView
      model={model}
      code={state.code}
      back={back}
      onDark={() => setLights(false)}
    />
  ) : (
    <DarkRoom
      model={model}
      code={state.code}
      back={back}
      onLights={() => setLights(true)}
    />
  );
}

export default StandingsPage;
