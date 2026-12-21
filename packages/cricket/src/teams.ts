import type { Team } from './types.ts';

// Invented teams and players. Do not use real cricketers.
const team = (id: string, prefix: string, name: string, shortName: string, names: string[]): Team => {
  const players = names.map((n, i) => ({ id: `${prefix}${i + 1}`, name: n }));
  return { id, name, shortName, players, bowlerIds: players.slice(5).map((p) => p.id) };
};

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
