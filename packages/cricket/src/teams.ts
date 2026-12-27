import type { Team } from './types.ts';

// Invented teams and players. Do not use real cricketers.
const team = (id: string, prefix: string, name: string, shortName: string, names: string[]): Team => {
  const players = names.map((n, i) => ({ id: `${prefix}${i + 1}`, name: n }));
  return { id, name, shortName, players, bowlerIds: players.slice(5).map((p) => p.id) };
};

/** The demo match's teams. */
export const DEMO_TEAMS: [Team, Team] = [
  team('mum', 'p', 'Mumbai Monsoons', 'MUM', [
    'A. Rao', 'R. Kulkarni', 'S. Pillai', 'V. Menon', 'D. Bhatia', 'K. Chawla',
    'N. Sethi', 'P. Gokhale', 'T. Bhosale', 'M. Dsouza', 'Y. Rane',
  ]),
  team('che', 'q', 'Chennai Comets', 'CHE', [
    'H. Raghavan', 'G. Subramanian', 'L. Venkat', 'P. Ramaswamy', 'J. Krishnan', 'K. Iqbal',
    'B. Sundaram', 'C. Arumugam', 'E. Narayan', 'F. Selvam', 'M. Chelliah',
  ]),
];

export interface Fixture {
  /** The match id, used in URLs. */
  id: string;
  teams: [Team, Team];
}

/** Every match the worker plays, all at the same time, in the order the app lists them. `demo` must stay. */
export const FIXTURES: readonly Fixture[] = [
  { id: 'demo', teams: DEMO_TEAMS },
  {
    id: 'kol-del',
    teams: [
      team('kol', 'r', 'Kolkata Kites', 'KOL', [
        'S. Banik', 'A. Mondal', 'T. Haldar', 'R. Sarkar', 'D. Pramanik', 'N. Biswas',
        'J. Talukdar', 'K. Majhi', 'P. Bagchi', 'M. Laskar', 'U. Nandi',
      ]),
      team('del', 's', 'Delhi Drifters', 'DEL', [
        'V. Bansal', 'H. Tandon', 'G. Kakkar', 'S. Luthra', 'R. Ahuja', 'N. Dagar',
        'K. Tokas', 'A. Grover', 'M. Bhasin', 'J. Rathi', 'D. Khurana',
      ]),
    ],
  },
  {
    id: 'blr-hyd',
    teams: [
      team('blr', 't', 'Bengaluru Banyans', 'BLR', [
        'A. Hegde', 'K. Shenoy', 'R. Bhat', 'V. Kamath', 'S. Gowda', 'N. Poojary',
        'P. Acharya', 'M. Udupa', 'T. Kulal', 'D. Naik', 'J. Pinto',
      ]),
      team('hyd', 'u', 'Hyderabad Harriers', 'HYD', [
        'M. Yadagiri', 'S. Kondapalli', 'R. Vemula', 'K. Goud', 'A. Farooqui', 'T. Siddiqui',
        'B. Chary', 'N. Pasha', 'V. Palle', 'D. Gaddam', 'J. Enugu',
      ]),
    ],
  },
];
