import type { BallFacts } from '@krikbuzz/cricket';

export type Outcome =
  | 'dot'
  | 'dot_leave'
  | 'dot_beaten'
  | 'runs1'
  | 'runs2'
  | 'runs3'
  | 'four'
  | 'six'
  | 'wide'
  | 'wide_runs'
  | 'noball'
  | 'noball_runs'
  | 'noball_four'
  | 'noball_six'
  | 'bye'
  | 'bye_runs'
  | 'legbye'
  | 'legbye_runs'
  | 'bowled'
  | 'caught'
  | 'caught_behind'
  | 'lbw'
  | 'stumped'
  | 'runout_striker'
  | 'runout_other';

/** Which bank a ball's line comes from. */
export function outcomeOf(ball: BallFacts): Outcome {
  if (ball.wicket) {
    switch (ball.wicket.kind) {
      case 'bowled':
        return 'bowled';
      case 'lbw':
        return 'lbw';
      case 'stumped':
        return 'stumped';
      case 'runout':
        return ball.wicket.playerOutId === ball.strikerId ? 'runout_striker' : 'runout_other';
      case 'caught':
        return ball.zone === 'keeper' || ball.zone === 'slip' ? 'caught_behind' : 'caught';
    }
  }
  switch (ball.extraType) {
    case 'wide':
      return ball.extras > 1 ? 'wide_runs' : 'wide';
    case 'noball':
      return ball.batRuns === 4 ? 'noball_four' : ball.batRuns === 6 ? 'noball_six' : ball.batRuns > 0 ? 'noball_runs' : 'noball';
    case 'bye':
      return ball.extras > 1 ? 'bye_runs' : 'bye';
    case 'legbye':
      return ball.extras > 1 ? 'legbye_runs' : 'legbye';
    case null:
      break;
  }
  if (ball.batRuns === 4) return 'four';
  if (ball.batRuns === 6) return 'six';
  if (ball.batRuns === 1 || ball.batRuns === 2 || ball.batRuns === 3) return `runs${ball.batRuns}`;
  if (ball.shot === 'leave') return 'dot_leave';
  if (ball.zone === 'keeper') return 'dot_beaten';
  return 'dot';
}

/*
 * Hand-written lines. Slots: {batter} and {bowler} are surnames, {to} is where the ball went ("to cover",
 * "back to the bowler"), {over} is the boundary it cleared ("over long-on") and {at} is where a catch was
 * taken ("at cover"). Lines carry no numbers, so the score beside them is the only place figures appear.
 */
export const BANK: Record<Outcome, readonly string[]> = {
  dot: [
    '{bowler} to {batter}, solid in defence, no run.',
    '{batter} gets right behind it and blocks {to}.',
    '{bowler} keeps it tight, and {batter} cannot find a gap.',
    'Well bowled by {bowler}, {batter} pushes it {to} and stays put.',
    '{batter} looks for a run, but the fielder is quick {to}.',
    'Dot ball. {bowler} wins the duel against {batter}.',
    '{batter} plays it {to}, straight at the man, no run.',
    'Tidy from {bowler}, and {batter} has to respect it.',
  ],
  dot_leave: [
    '{bowler} to {batter}, left alone outside off.',
    '{batter} shoulders arms, and it carries through to the keeper.',
    'Good judgement from {batter}, who lets it go.',
    '{bowler} goes wide of off, and {batter} is happy to leave it.',
    '{batter} watches it all the way past, no stroke offered.',
    'Left well by {batter}. {bowler} will want it straighter.',
  ],
  dot_beaten: [
    '{bowler} beats {batter} outside off, lovely delivery!',
    'Past the edge! {batter} is squared up by {bowler}.',
    '{batter} plays and misses, and {bowler} has a little smile.',
    'Beaten! {bowler} finds some movement and {batter} is groping.',
    '{bowler} to {batter}, through to the keeper, nothing doing.',
    'Too good from {bowler}, {batter} could not lay bat on that.',
  ],
  runs1: [
    '{batter} works it {to} for a single.',
    '{bowler} to {batter}, pushed {to}, and they take a single.',
    'Quick single! {batter} drops it {to} and scampers through.',
    '{batter} nudges it {to} to keep the strike moving.',
    'Easy single for {batter}, played {to}.',
    '{batter} turns it {to}, just the single on offer.',
    '{batter} rotates the strike with a single {to}.',
  ],
  runs2: [
    '{batter} places it {to} and they come back for a couple.',
    'Good running! {batter} pushes {to} and they hurry back for more.',
    '{bowler} to {batter}, worked {to}, and they take a couple.',
    '{batter} finds the gap {to}, a well-run couple.',
    '{batter} gets a couple {to} with hard running.',
    '{batter} punches it {to}, and the fielder has a long way to go.',
  ],
  runs3: [
    '{batter} drives {to}, and they run hard to collect plenty.',
    'Great running! {batter} pushes {to} and they turn it into a big haul.',
    '{batter} finds the gap {to}, and the fielder has a long chase.',
    '{bowler} to {batter}, placed {to}, and they keep running.',
    'Superb running from {batter}, who places it {to} and sprints hard.',
  ],
  four: [
    'FOUR! {batter} drives {bowler} {to}, and it races to the rope.',
    '{batter} finds the gap {to}, four runs.',
    'Glorious shot! {batter} sends it {to} for four.',
    'FOUR! {batter} plays it {to} and nobody moves.',
    '{bowler} strays, and {batter} punishes it {to} for four.',
    '{batter} plays a cracking stroke {to}, and away to the boundary.',
    'Four more! {batter} times it beautifully {to}.',
    'That is put away by {batter}, four {to}.',
  ],
  six: [
    'SIX! {batter} launches {bowler} {over}.',
    'Huge hit! {batter} sends it {over} for six.',
    '{batter} clears the rope {over}, a massive six!',
    'SIX! {batter} picks the length early and deposits it {over}.',
    'Into the stands! {batter} goes {over}.',
    '{bowler} offers width, and {batter} sends it {over} for a maximum.',
    'That is huge! {batter} hits it {over} for six.',
  ],
  wide: [
    '{bowler} strays down the leg side and the umpire signals a wide.',
    'Wide ball. {bowler} loses the line to {batter}.',
    '{bowler} sprays it well wide of off, called a wide.',
    'Too wide, and the umpire calls a wide against {bowler}.',
    '{batter} lets it go, and the umpire signals a wide.',
  ],
  wide_runs: [
    'Wide ball, and it beats the keeper as well, extras mounting for {bowler}.',
    '{bowler} sprays it, a wide that gets away from the keeper too.',
    'A wide, and the keeper cannot gather it, more extras for {batter} and company.',
    'Expensive from {bowler}, a wide that runs away for extras.',
  ],
  noball: [
    '{bowler} oversteps, a no-ball, and {batter} gets a free hit next.',
    'No-ball! {bowler} is over the line, {batter} defends it.',
    'The umpire calls a no-ball, {bowler} will be annoyed with that.',
    '{bowler} to {batter}, no-ball, and the free hit is coming.',
  ],
  noball_runs: [
    'No-ball from {bowler}, and {batter} adds runs {to} as well.',
    '{bowler} oversteps, and {batter} works it {to} for runs on top.',
    'A no-ball, and {batter} picks up runs {to} off it.',
    'No-ball! {batter} pushes it {to} and they scamper through.',
  ],
  noball_four: [
    'No-ball, and {batter} cracks it {to} to the boundary!',
    '{bowler} oversteps, and {batter} sends it {to} to the rope.',
    '{bowler} oversteps again, and {batter} finds the boundary {to}.',
  ],
  noball_six: [
    'No-ball, and {batter} sends it {over} for six!',
    '{bowler} oversteps, and {batter} launches it {over}, a maximum.',
    'Costly from {bowler}, a no-ball hit {over} by {batter} for six.',
  ],
  bye: [
    '{batter} misses, it beats the keeper, and they sneak a bye.',
    'Bye. {bowler} beats {batter}, but they run anyway.',
    'It goes past everyone, and they pinch a bye.',
    '{batter} is beaten, and they scramble a bye to the keeper.',
  ],
  bye_runs: [
    'Byes! {bowler} beats {batter} and the keeper, and it runs away.',
    'It beats {batter} and the keeper, and they collect byes.',
    'Untidy from behind the stumps, byes added after {bowler} beats {batter}.',
  ],
  legbye: [
    'Off the pad, and {batter} scampers a leg bye.',
    '{bowler} hits {batter} on the pad, and they take a leg bye.',
    'Leg bye. {batter} misses the flick, and they run.',
    'It clips the pad, and {batter} steals a leg bye.',
  ],
  legbye_runs: [
    'Off the pad and away, leg byes for {batter}.',
    '{bowler} strays onto the pads, and leg byes run away.',
    'Leg byes! It deflects off {batter} and the fielder has no chance.',
  ],
  bowled: [
    'BOWLED! {bowler} knocks back the stumps, and {batter} is gone.',
    'Clean bowled! {bowler} goes through {batter}.',
    'Timber! {batter} misses, and {bowler} hits the stumps.',
    'OUT! {bowler} beats {batter} and hits the top of off.',
    'Bowled him! {batter} played all round that from {bowler}.',
    '{bowler} has done it, {batter} is bowled and gone.',
  ],
  caught: [
    'OUT! {batter} goes for it and is caught {at} off {bowler}.',
    'Caught! {batter} finds the fielder {at}, and {bowler} celebrates.',
    'Gone! {batter} picks out the man {at}, a wicket for {bowler}.',
    '{bowler} gets {batter}, out to a clean catch {at}.',
    'In the air, and caught {at}! {batter} has to go.',
    'Caught {at}! {bowler} wins the battle against {batter}.',
  ],
  caught_behind: [
    'Caught behind! {batter} nicks {bowler} {at}.',
    'OUT! A thin edge from {batter}, safely taken {at}.',
    'Edged and caught {at}, {bowler} has {batter}.',
    'Gone! {batter} pokes at {bowler} and is caught {at}.',
  ],
  lbw: [
    'LBW! {bowler} traps {batter} in front, and the finger goes up.',
    'Plumb! {batter} is out leg before to {bowler}.',
    'OUT, leg before! {batter} misses, and {bowler} hits the pad.',
    'Huge appeal, and the umpire agrees, {batter} is out lbw.',
    '{bowler} pins {batter} in front, out lbw.',
  ],
  stumped: [
    'Stumped! {batter} charges {bowler}, misses, and the keeper does the rest.',
    'OUT, stumped! {batter} is down the track and nowhere near.',
    '{batter} dances down, {bowler} drags it wide, and the keeper whips off the bails. Stumped!',
    'Stumped! {bowler} deceives {batter} in the flight.',
  ],
  runout_striker: [
    'Run out! {batter} goes for a risky run and is short of the crease.',
    'OUT! Direct hit, and {batter} is run out.',
    'Mix-up in the middle, and {batter} is run out.',
    '{batter} is run out after a sharp throw {to}.',
  ],
  runout_other: [
    'Run out! The non-striker is short of the crease after {batter} calls for a run.',
    'OUT! A mix-up, and the non-striker is run out.',
    '{batter} sets off, the non-striker is sent back too late, run out.',
    'Direct hit at the bowler\'s end, and the non-striker is run out.',
  ],
};

/** The surname, which is what commentators use: "V. Menon" gives "Menon". */
export const surname = (name: string) => name.trim().split(/\s+/).at(-1) ?? name;

const TO: Record<string, string> = {
  pitch: 'back to the bowler',
  keeper: 'through to the keeper',
  stumps: 'onto the stumps',
  pad: 'onto the pad',
  wide: 'wide of the stumps',
};
const AT: Record<string, string> = { keeper: 'by the keeper', slip: 'at slip' };

const zoneTo = (zone: string) => TO[zone] ?? `to ${zone}`;
const zoneAt = (zone: string) => AT[zone] ?? `at ${zone}`;

/** Spreads consecutive seqs across the bank, so neighbouring balls of one kind rarely share a line. */
const spread = (seq: number) => Math.imul(seq, 2654435761) >>> 0;

/** The bank line for a ball. The same ball and seq always give the same line. */
export function bankLine(ball: BallFacts, seq: number): string {
  const lines = BANK[outcomeOf(ball)];
  const line = lines[spread(seq) % lines.length]!;
  return line
    .replaceAll('{batter}', surname(ball.strikerName))
    .replaceAll('{bowler}', surname(ball.bowlerName))
    .replaceAll('{to}', zoneTo(ball.zone))
    .replaceAll('{over}', `over ${ball.zone}`)
    .replaceAll('{at}', zoneAt(ball.zone));
}
