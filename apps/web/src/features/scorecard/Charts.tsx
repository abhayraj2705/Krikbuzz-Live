import { type PointerEvent, type ReactNode, type Ref, useLayoutEffect, useRef, useState } from 'react';
import { OVERS, overText, runsAt, type Side, ticksTo, totalAfter } from './chart-data.ts';

const LEFT = 30;
const TOP = 14;
const BOTTOM = 22;
const OVER_TICKS = [1, 5, 10, 15, 20];
const WICKET = 'var(--color-leather)';
const axisText = 'fill-muted text-[11px]';
/** Text over a line stays readable on a rim of the chart's own background. */
const RIM = { paintOrder: 'stroke', stroke: 'white', strokeWidth: 4, strokeLinejoin: 'round' } as const;

/** The width the chart has, so its text and marks keep their size on every screen instead of scaling. */
function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(340);
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box || typeof ResizeObserver !== 'function') return;
    const observer = new ResizeObserver(() => {
      // Nought while its tab is hidden: keep the last real width.
      if (box.clientWidth > 0) setWidth(box.clientWidth);
    });
    observer.observe(box);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

interface FrameProps {
  title: string;
  /** What the picked over brought. Always takes its line, so the chart never jumps. */
  readout: ReactNode;
  legend: ReactNode;
  /** The whole chart in words. */
  description: string;
  width: number;
  height: number;
  boxRef: Ref<HTMLDivElement>;
  yTicks: number[];
  xOf: (over: number) => number;
  yOf: (runs: number) => number;
  overAt: (x: number) => number;
  onPick: (over: number | null) => void;
  children: ReactNode;
}

/** What both graphs share: the title, legend, picked over's numbers, axes, and picking an over by mouse or touch. */
function Frame({ title, readout, legend, description, width, height, boxRef, yTicks, xOf, yOf, overAt, onPick, children }: FrameProps) {
  const pick = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    onPick(Math.min(OVERS, Math.max(1, overAt(event.clientX - box.left))));
  };
  return (
    <figure className="rounded-md border border-rule bg-white p-3">
      <figcaption className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <span className="font-semibold">{title}</span>
        <span className="flex flex-wrap gap-x-3 text-xs text-muted">{legend}</span>
      </figcaption>
      <p className="mt-1 min-h-5 text-sm tabular-nums">{readout}</p>
      <div ref={boxRef}>
        <svg
          role="img"
          aria-label={description}
          width={width}
          height={height}
          // Sideways drags read the chart; up and down still scroll the page.
          className="block touch-pan-y"
          onPointerDown={pick}
          onPointerMove={pick}
          // A finger's pick stays after it lifts, so it can be read.
          onPointerLeave={(event) => {
            if (event.pointerType === 'mouse') onPick(null);
          }}
        >
          {yTicks.map((runs) => (
            <g key={runs}>
              <line x1={LEFT} x2={width} y1={yOf(runs)} y2={yOf(runs)} stroke="var(--color-rule)" strokeWidth={1} />
              <text x={LEFT - 6} y={yOf(runs) + 4} textAnchor="end" className={axisText}>
                {runs}
              </text>
            </g>
          ))}
          {OVER_TICKS.map((over) => (
            <text key={over} x={xOf(over)} y={height - 6} textAnchor="middle" className={axisText}>
              {over}
            </text>
          ))}
          {children}
        </svg>
      </div>
    </figure>
  );
}

function Key({ color, round = false, children }: { color: string; round?: boolean; children: ReactNode }) {
  return (
    <span className="flex items-center gap-1.5">
      <span aria-hidden="true" className={round ? 'size-2 rounded-full' : 'h-0.5 w-3.5'} style={{ background: color }} />
      {children}
    </span>
  );
}

/** The run race: each side's total, over by over, on one pair of axes, with a dot where wickets fell. */
export function RunRace({ sides, target }: { sides: Side[]; target: number | null }) {
  const [boxRef, width] = useWidth();
  const [picked, setPicked] = useState<number | null>(null);
  const height = width > 500 ? 260 : 210;
  const right = width - 80; // room for a finished side's name and score
  const yTicks = ticksTo(Math.max(20, target ?? 0, ...sides.map((s) => s.points.at(-1)!.runs)));
  const xOf = (over: number) => LEFT + ((right - LEFT) * over) / OVERS;
  const yOf = (runs: number) => height - BOTTOM - ((height - BOTTOM - TOP) * runs) / yTicks.at(-1)!;

  // A finished side's name goes beside its line's end. One still batting stops mid-chart, beside the other
  // side's line, so its name goes clear of both: above when it is ahead at that point, below when behind.
  const ends = sides.map((side) => {
    const end = side.points.at(-1)!;
    const at = { side, x: xOf(end.x), y: yOf(end.runs) };
    const rival = sides.find((s) => s !== side);
    if (!rival || end.x >= OVERS - 1) return { ...at, dx: 8, dy: 4, anchor: 'start' as const };
    const ahead = end.runs >= runsAt(rival, end.x);
    return ahead ? { ...at, dx: 4, dy: -10, anchor: 'end' as const } : { ...at, dx: 0, dy: 20, anchor: 'start' as const };
  });
  const [a, b] = ends;
  // Two finished sides that ended close together: push the names apart.
  if (a && b && a.dx === 8 && b.dx === 8 && Math.abs(a.y - b.y) < 14) {
    const [upper, lower] = a.y <= b.y ? [a, b] : [b, a];
    const middle = (a.y + b.y) / 2;
    upper.dy = middle - 3 - upper.y;
    lower.dy = middle + 11 - lower.y;
  }

  // Opens on the last full over both sides have had, so the totals compare like with like.
  const over = picked ?? Math.max(1, Math.floor(Math.min(...sides.map((s) => s.points.at(-1)!.x))));
  const totals = sides.flatMap((s) => {
    const total = totalAfter(s, over);
    return total ? [`${s.team} ${total}`] : [];
  });
  return (
    <Frame
      title="Run race"
      legend={
        <>
          {sides.map((s) => (
            <Key key={s.innings} color={s.color}>
              {s.team}
            </Key>
          ))}
          <Key color={WICKET} round>
            Wicket
          </Key>
        </>
      }
      readout={
        <>
          <span className="text-muted">{`Over ${over}: `}</span>
          <span className="font-semibold">{totals.join(', ') || 'not bowled yet'}</span>
        </>
      }
      description={`Total runs by over. ${sides.map((s) => `${s.team} ${s.score}, over ${s.overs.at(-1)!.over}`).join('; ')}.${target === null ? '' : ` Target ${target}.`}`}
      width={width}
      height={height}
      boxRef={boxRef}
      yTicks={yTicks}
      xOf={xOf}
      yOf={yOf}
      overAt={(x) => Math.round(((x - LEFT) / (right - LEFT)) * OVERS)}
      onPick={setPicked}
    >
      {target !== null && (
        <>
          <line x1={LEFT} x2={right} y1={yOf(target)} y2={yOf(target)} stroke="var(--color-muted)" strokeWidth={1} strokeDasharray="4 4" />
          <text x={LEFT + 4} y={yOf(target) - 4} className={axisText} style={RIM}>
            {`Target ${target}`}
          </text>
        </>
      )}
      {picked !== null && <line x1={xOf(picked)} x2={xOf(picked)} y1={TOP} y2={height - BOTTOM} stroke="var(--color-muted)" strokeWidth={1} />}
      {sides.map((s) => (
        <g key={s.innings}>
          <polyline
            points={s.points.map((p) => `${xOf(p.x)},${yOf(p.runs)}`).join(' ')}
            fill="none"
            stroke={s.color}
            strokeWidth={2}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          {s.points
            .filter((p) => p.wickets > 0)
            .map((p) => (
              <circle key={p.over} cx={xOf(p.x)} cy={yOf(p.runs)} r={5} fill={WICKET} stroke="white" strokeWidth={2} />
            ))}
        </g>
      ))}
      {ends.map(({ side, x, y, dx, dy, anchor }) => (
        <text key={side.innings} x={x + dx} y={y + dy} textAnchor={anchor} className="fill-ink text-xs font-semibold" style={RIM}>
          {`${side.team} ${side.score}`}
        </text>
      ))}
    </Frame>
  );
}

/** One innings' runs per over as bars, a dot above for each wicket. `max` is shared, so two innings compare by eye. */
export function OverBars({ side, max }: { side: Side; max: number }) {
  const [boxRef, width] = useWidth();
  const [picked, setPicked] = useState<number | null>(null);
  const height = width > 500 ? 190 : 160;
  const yTicks = ticksTo(max);
  const slot = (width - LEFT) / OVERS;
  const bar = Math.min(24, slot - 2);
  const xOf = (over: number) => LEFT + slot * (over - 0.5);
  // Room above the tallest bar for its wickets.
  const top = TOP + 10;
  const yOf = (runs: number) => height - BOTTOM - ((height - BOTTOM - top) * runs) / yTicks.at(-1)!;
  const base = yOf(0);

  const over = picked ?? side.overs.at(-1)!.over;
  const shown = side.overs.find((o) => o.over === over);
  return (
    <Frame
      title={`Runs per over: ${side.team}`}
      legend={
        <Key color={WICKET} round>
          Wicket
        </Key>
      }
      readout={
        <>
          <span className="text-muted">{`Over ${over}: `}</span>
          <span className="font-semibold">{shown ? overText(shown) : 'not bowled yet'}</span>
        </>
      }
      description={`Runs in each over by ${side.team}, ${side.score}. Most in an over: ${Math.max(...side.overs.map((o) => o.runs))}.`}
      width={width}
      height={height}
      boxRef={boxRef}
      yTicks={yTicks}
      xOf={xOf}
      yOf={yOf}
      overAt={(x) => Math.floor((x - LEFT) / slot) + 1}
      onPick={setPicked}
    >
      {side.overs.map((o) => {
        const y = yOf(o.runs);
        const r = Math.min(3, base - y, bar / 2);
        const x = xOf(o.over) - bar / 2;
        return (
          <g key={o.over} opacity={picked === null || picked === o.over ? 1 : 0.45}>
            {o.runs > 0 && (
              // Rounded at the top only: a bar stands on the line.
              <path d={`M${x},${base}V${y + r}q0,${-r} ${r},${-r}h${bar - 2 * r}q${r},0 ${r},${r}V${base}Z`} fill={side.color} />
            )}
            {Array.from({ length: o.wickets }, (_, i) => (
              <circle key={i} cx={xOf(o.over)} cy={y - 7 - i * 9} r={4} fill={WICKET} />
            ))}
          </g>
        );
      })}
    </Frame>
  );
}

/** The same numbers as a table, for anyone who would rather read them, or cannot see the graphs. */
export function OversTable({ sides }: { sides: Side[] }) {
  const last = Math.max(...sides.map((s) => s.overs.at(-1)!.over));
  return (
    <details className="text-sm">
      <summary className="min-h-11 cursor-pointer py-3 font-medium underline underline-offset-2">Show the numbers</summary>
      <table className="w-full tabular-nums">
        <caption className="sr-only">Runs, wickets and total by over</caption>
        <thead>
          <tr className="border-b border-rule text-left text-xs text-muted">
            <th scope="col" className="py-1.5 font-medium">
              Over
            </th>
            {sides.map((s) => (
              <th key={s.innings} scope="col" className="py-1.5 font-medium">
                {s.team}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: last }, (_, i) => i + 1).map((over) => (
            <tr key={over} className="border-b border-rule">
              <th scope="row" className="py-1.5 text-left font-medium">
                {over}
              </th>
              {sides.map((s) => {
                const o = s.overs.find((x) => x.over === over);
                return (
                  <td key={s.innings} className="py-1.5">
                    {o ? `${overText(o)} (${totalAfter(s, over)})` : 'Not bowled'}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}
