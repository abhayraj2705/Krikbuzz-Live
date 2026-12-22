import { isDeepStrictEqual } from 'node:util';
import { bankLine } from '@krikbuzz/ai';
import {
  applyBall,
  currentInnings,
  type Delivery,
  fold,
  type MatchState,
  newMatch,
  OVERS,
  STATE_VERSION,
  type Team,
} from '@krikbuzz/cricket';
import {
  type Ball,
  BALL_TTL_MS,
  collections,
  OVER_TTL_MS,
  type OverKey,
  RETAIN_LOOPS,
} from '@krikbuzz/store';
import { type ClientSession, type Db, MongoClient, MongoServerError } from 'mongodb';

export interface WorkerDeps {
  client: MongoClient;
  db: Db;
  matchId: string;
  /** Used only when the match is created. After that, the stored teams are used. */
  teams: [Team, Team];
  simulate: (state: MatchState) => Delivery;
  now: () => number;
  log: (message: string, error?: unknown) => void;
  /** Announces a stored ball, for example on Redis. Must not throw or block. */
  publish?: (ball: Ball) => void;
  /** Called after a ball is stored and published, for example to start its live commentary. Must not block. */
  afterBall?: (ball: Ball, teams: [Team, Team]) => void;
}

/** Another writer moved the match on. Recover and carry on. */
class Conflict extends Error {}

const MAJORITY = { writeConcern: { w: 'majority' as const } };

/**
 * The only writer of balls. Each tick bowls one ball: lock the over if it is new, simulate,
 * then store the ball and the new state in one transaction guarded by loop and lastSeq.
 * Anything unexpected leads to recover(), which rebuilds from the database.
 */
export class MatchWorker {
  readonly #deps: WorkerDeps;
  readonly #c: ReturnType<typeof collections>;
  #ready = false;
  #teams: [Team, Team];
  #loop = 0;
  #lastSeq = 0;
  #state: MatchState | null = null;

  constructor(deps: WorkerDeps) {
    this.#deps = deps;
    this.#c = collections(deps.db);
    this.#teams = deps.teams;
  }

  /** Loads the match, creating it on first boot, and repairs a state that disagrees with the balls. */
  async recover(): Promise<void> {
    const { matches, balls } = this.#c;
    const _id = this.#deps.matchId;
    let m = await matches.findOne({ _id });
    if (!m) {
      await matches
        .insertOne({
          _id,
          teams: this.#deps.teams,
          status: 'live',
          loop: 0,
          lastSeq: 0,
          loopStarts: [],
          state: null,
          stateVersion: STATE_VERSION,
          createdAt: new Date(this.#deps.now()),
        })
        .catch((error: unknown) => {
          if (!(error instanceof MongoServerError && error.code === 11000)) throw error;
        });
      m = (await matches.findOne({ _id }))!;
    }
    this.#teams = m.teams;
    this.#loop = m.loop;
    this.#lastSeq = m.lastSeq;
    this.#state = null;

    if (m.loop > 0) {
      const start = m.loopStarts.at(-1);
      if (start?.loop !== m.loop) throw new Error(`No start recorded for loop ${m.loop}`);
      const stored = await balls
        .find({ matchId: _id, seq: { $gte: start.seq, $lte: m.lastSeq } }, { sort: { seq: 1 } })
        .toArray();
      if (stored.length !== m.lastSeq - start.seq + 1) throw new Error(`Balls are missing from loop ${m.loop}`);
      const folded = fold(newMatch(m.teams, m.loop), stored);
      if (m.stateVersion !== STATE_VERSION || !isDeepStrictEqual(folded, m.state)) {
        this.#deps.log(`Rebuilt the state of ${_id} from ${stored.length} balls`);
        const repaired = await matches.updateOne(
          { _id, loop: m.loop, lastSeq: m.lastSeq },
          { $set: { state: folded, stateVersion: STATE_VERSION } },
        );
        if (repaired.matchedCount === 0) throw new Conflict();
      }
      this.#state = folded;
    }
    this.#ready = true;
  }

  /** Bowls one ball. Returns it, or null if this tick failed and the worker recovered instead. */
  async tick(): Promise<Ball | null> {
    try {
      if (!this.#ready) await this.recover();
      if (!this.#state || this.#state.complete) await this.#rollover();
      const state = this.#state!;
      await this.#lockIfNew(state);

      const { state: next, ball: facts } = applyBall(state, this.#deps.simulate(state));
      const createdAt = new Date(this.#deps.now());
      const seq = this.#lastSeq + 1;
      const ball: Ball = {
        type: 'ball',
        matchId: this.#deps.matchId,
        seq,
        loop: this.#loop,
        ...facts,
        commentary: bankLine(facts, seq),
        commentarySource: 'bank',
        createdAt,
      };
      await this.#commit(ball, next);
      this.#state = next;
      this.#lastSeq = ball.seq;
      try {
        this.#deps.publish?.(ball);
      } catch (error) {
        this.#deps.log('Publish failed', error); // the ball is stored, and hubs will find it
      }
      try {
        this.#deps.afterBall?.(ball, this.#teams);
      } catch (error) {
        this.#deps.log('After-ball step failed', error);
      }
      return ball;
    } catch (error) {
      // A duplicate seq means another writer got there first: the same as a conflict.
      const duplicate = error instanceof MongoServerError && error.code === 11000;
      if (!(error instanceof Conflict) && !duplicate) this.#deps.log('Tick failed; recovering', error);
      this.#ready = false;
      try {
        await this.recover();
      } catch (recoverError) {
        this.#deps.log('Recovery failed; will retry next tick', recoverError);
      }
      return null;
    }
  }

  async #transaction(fn: (session: ClientSession) => Promise<void>): Promise<void> {
    const session = this.#deps.client.startSession();
    try {
      await session.withTransaction(fn, MAJORITY);
    } finally {
      await session.endSession();
    }
  }

  /** Starts the next loop: new state, its overs open, and over 1 of the loop after it open early. */
  async #rollover(): Promise<void> {
    const { matchId } = this.#deps;
    const loop = this.#loop + 1;
    const state = newMatch(this.#teams, loop);
    const now = this.#deps.now();
    const keys: OverKey[] = [{ matchId, loop: loop + 1, innings: 1, over: 1 }];
    for (const innings of [1, 2]) {
      for (let over = 1; over <= OVERS; over++) keys.push({ matchId, loop, innings, over });
    }
    await this.#transaction(async (session) => {
      const moved = await this.#c.matches.updateOne(
        { _id: matchId, loop: this.#loop, lastSeq: this.#lastSeq },
        {
          $set: { loop, state, stateVersion: STATE_VERSION },
          $push: { loopStarts: { $each: [{ loop, seq: this.#lastSeq + 1 }], $slice: -RETAIN_LOOPS } },
        },
        { session },
      );
      if (moved.matchedCount === 0) throw new Conflict();
      await this.#c.overs.bulkWrite(
        keys.map((key) => ({
          updateOne: {
            filter: key,
            update: {
              $setOnInsert: { status: 'open', runs: null, lockedAt: null, endedAt: null, expiresAt: new Date(now + OVER_TTL_MS) },
            },
            upsert: true,
          },
        })),
        { session },
      );
    });
    this.#loop = loop;
    this.#state = state;
  }

  /** Locks an over just before its first ball, so every accepted prediction existed before the ball did. */
  async #lockIfNew(state: MatchState): Promise<void> {
    const inn = currentInnings(state);
    if (inn.overDeliveries > 0) return;
    const key: OverKey = {
      matchId: this.#deps.matchId,
      loop: this.#loop,
      innings: inn.number,
      over: Math.floor(inn.legalBalls / 6) + 1,
    };
    const locked = await this.#c.overs.updateOne(
      { ...key, status: 'open' },
      { $set: { status: 'locked', lockedAt: new Date(this.#deps.now()) } },
      MAJORITY,
    );
    if (locked.matchedCount === 1) return;
    // Already locked by an earlier attempt that crashed before bowling: fine. Anything else is not.
    const over = await this.#c.overs.findOne(key);
    if (over?.status !== 'locked') {
      throw new Error(`Over ${key.loop}/${key.innings}/${key.over} is ${over?.status ?? 'missing'}`);
    }
  }

  async #commit(ball: Ball, next: MatchState): Promise<void> {
    const { matchId } = this.#deps;
    const endedAt = ball.createdAt;
    await this.#transaction(async (session) => {
      // A copy, because insertOne adds an _id to the object it is given.
      await this.#c.balls.insertOne(
        { ...ball, expiresAt: new Date(endedAt.getTime() + BALL_TTL_MS) },
        { session },
      );
      const moved = await this.#c.matches.updateOne(
        { _id: matchId, loop: this.#loop, lastSeq: ball.seq - 1 },
        { $set: { lastSeq: ball.seq, state: next } },
        { session },
      );
      if (moved.matchedCount === 0) throw new Conflict();
      const key = { matchId, loop: ball.loop, innings: ball.innings };
      if (ball.overComplete) {
        await this.#c.overs.updateOne(
          { ...key, over: ball.over },
          { $set: { status: 'completed', runs: ball.overRuns, endedAt } },
          { session },
        );
      }
      if (ball.inningsComplete) {
        await this.#c.overs.updateMany({ ...key, status: 'open' }, { $set: { status: 'void', endedAt } }, { session });
      }
    });
  }
}
