import type { ReactNode } from 'react';
import { dismissalText, type Innings } from './live-card.ts';

const cell = 'py-1.5 pl-2 text-right font-board text-lg leading-none whitespace-nowrap';

function HeadRow({ first, rest }: { first: string; rest: [short: string, full: string][] }) {
  return (
    <thead>
      <tr className="border-b border-rule text-xs text-muted">
        <th scope="col" className="py-1.5 text-left font-medium">
          {first}
        </th>
        {rest.map(([short, full]) => (
          <th key={short} scope="col" className="w-10 py-1.5 pl-2 text-right font-medium last:w-14">
            <abbr title={full} className="no-underline">
              {short}
            </abbr>
          </th>
        ))}
      </tr>
    </thead>
  );
}

function Line({ label, children }: { label: string; children: ReactNode }) {
  return (
    <p className="border-b border-rule py-2 text-sm">
      <span className="font-semibold">{label}</span> <span className="text-muted">{children}</span>
    </p>
  );
}

const EXTRA_NAMES = [
  ['wide', 'wd'],
  ['noball', 'nb'],
  ['bye', 'b'],
  ['legbye', 'lb'],
] as const;

/** One innings as a printed scorecard has it: batting, extras, total, fall of wickets, then bowling. */
export function InningsTables({ innings, inPlay }: { innings: Innings; inPlay: boolean }) {
  const { score, extras } = innings;
  return (
    <div className="flex flex-col gap-5">
      <div>
        <table className="w-full">
          <caption className="sr-only">{`${innings.battingTeam.name} batting`}</caption>
          <HeadRow
            first="Batting"
            rest={[
              ['R', 'Runs'],
              ['B', 'Balls'],
              ['4s', 'Fours'],
              ['6s', 'Sixes'],
              ['SR', 'Strike rate'],
            ]}
          />
          <tbody>
            {innings.batting.map((b) => {
              const batting = !b.dismissal && inPlay;
              return (
                <tr key={b.id} className="border-b border-rule">
                  <th scope="row" className="py-1.5 text-left font-normal">
                    <span className="font-medium">{b.name}</span>
                    <span className={`block text-xs ${batting ? 'font-semibold text-ink' : 'text-muted'}`}>
                      {batting ? 'batting' : dismissalText(b.dismissal)}
                    </span>
                  </th>
                  <td className={`${cell} font-bold`}>{b.runs}</td>
                  <td className={cell}>{b.balls}</td>
                  <td className={cell}>{b.fours}</td>
                  <td className={cell}>{b.sixes}</td>
                  <td className={cell}>{b.strikeRate.toFixed(1)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <Line label={`Extras ${extras.total}`}>{`(${EXTRA_NAMES.map(([key, short]) => `${short} ${extras[key]}`).join(', ')})`}</Line>
        <Line label={`Total ${score.runs}/${score.wickets}`}>{`(${score.overs} overs, run rate ${score.runRate.toFixed(2)})`}</Line>
        {innings.yetToBat.length > 0 && (
          <Line label={inPlay ? 'Yet to bat' : 'Did not bat'}>{innings.yetToBat.map((p) => p.name).join(', ')}</Line>
        )}
        {innings.fallOfWickets.length > 0 && (
          <Line label="Fall of wickets">
            {innings.fallOfWickets.map((f) => `${f.wicket}-${f.runs} (${f.name}, ${f.overs})`).join(', ')}
          </Line>
        )}
      </div>
      {innings.bowling.length > 0 && (
        <table className="w-full">
          <caption className="sr-only">{`Bowling to ${innings.battingTeam.name}`}</caption>
          <HeadRow
            first="Bowling"
            rest={[
              ['O', 'Overs'],
              ['M', 'Maidens'],
              ['R', 'Runs'],
              ['W', 'Wickets'],
              ['Econ', 'Economy'],
            ]}
          />
          <tbody>
            {innings.bowling.map((b) => (
              <tr key={b.id} className="border-b border-rule">
                <th scope="row" className="py-2.5 text-left font-medium">
                  {b.name}
                </th>
                <td className={cell}>{b.overs}</td>
                <td className={cell}>{b.maidens}</td>
                <td className={cell}>{b.runs}</td>
                <td className={`${cell} font-bold`}>{b.wickets}</td>
                <td className={cell}>{b.economy.toFixed(1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
