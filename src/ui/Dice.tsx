import type { CSSProperties } from 'react';

export type Roll = readonly [number, number];

const pips: Record<number, [number, number][]> = {
  1: [[2, 2]],
  2: [[1, 1], [3, 3]],
  3: [[1, 1], [2, 2], [3, 3]],
  4: [[1, 1], [1, 3], [3, 1], [3, 3]],
  5: [[1, 1], [1, 3], [2, 2], [3, 1], [3, 3]],
  6: [[1, 1], [2, 1], [3, 1], [1, 3], [2, 3], [3, 3]],
};

/** How the cube is turned to put each number in front. Opposite sides add up to 7. */
const turnTo: Record<number, string> = {
  1: 'rotateY(0deg)', 6: 'rotateY(180deg)', 3: 'rotateY(-90deg)', 4: 'rotateY(90deg)', 2: 'rotateX(-90deg)', 5: 'rotateX(90deg)',
};
const sidePosition: Record<number, string> = {
  1: 'rotateY(0deg)', 6: 'rotateY(180deg)', 3: 'rotateY(90deg)', 4: 'rotateY(-90deg)', 2: 'rotateX(90deg)', 5: 'rotateX(-90deg)',
};

interface Throw {
  /** Where the die enters, seen from where it stops. */
  from: [string, string];
  /** The line it tumbles around, at a right angle to its path. */
  axis: string;
  spin: string;
  tilt: string;
  delay: string;
}
const fromRight: [Throw, Throw] = [
  { from: ['44cqw', '34cqw'], axis: '34, -44, 0', spin: '-830deg', tilt: '-7deg', delay: '0ms' },
  { from: ['40cqw', '42cqw'], axis: '42, -40, 0', spin: '-960deg', tilt: '9deg', delay: '90ms' },
];
const fromLeft: [Throw, Throw] = [
  { from: ['-40cqw', '42cqw'], axis: '42, 40, 0', spin: '-960deg', tilt: '-8deg', delay: '90ms' },
  { from: ['-44cqw', '34cqw'], axis: '34, 44, 0', spin: '-830deg', tilt: '6deg', delay: '0ms' },
];

function Die({ value, path, rolling }: { value: number; path: Throw; rolling: boolean }) {
  const style = {
    '--from-x': path.from[0], '--from-y': path.from[1], '--axis': path.axis, '--spin': path.spin, '--delay': path.delay,
    '--rest': `rotateZ(${path.tilt}) ${turnTo[value]}`,
  } as CSSProperties;
  return (
    <span className={`die ${rolling ? 'die-rolling' : ''}`} style={style}>
      <span className="die-shadow" />
      <span className="die-hop">
        <span className="die-cube">
          {[1, 2, 3, 4, 5, 6].map((side) => (
            <span key={side} className="die-side" style={{ transform: `${sidePosition[side]} translateZ(calc(var(--die-size) / 2))` }}>
              {pips[side]!.map(([row, column]) => (
                <span key={`${row}${column}`} className="die-pip" style={{ gridRow: row, gridColumn: column }} />
              ))}
            </span>
          ))}
        </span>
      </span>
    </span>
  );
}

/** Two dice. While rolling they tumble in from a corner of the board. Must be inside the board, which sets their size. */
export function Dice({ roll, rollNumber, rolling }: { roll: Roll; rollNumber: number; rolling: boolean }) {
  const paths = rollNumber % 2 === 0 ? fromLeft : fromRight;
  return (
    // The key starts the animation again for every throw.
    <div key={rollNumber} role="img" aria-label={rolling ? 'The dice are rolling' : `Rolled ${roll[0]} and ${roll[1]}`} className="flex justify-center gap-[2cqw] py-1">
      <Die value={roll[0]} path={paths[0]} rolling={rolling} />
      <Die value={roll[1]} path={paths[1]} rolling={rolling} />
    </div>
  );
}
