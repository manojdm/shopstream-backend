export interface GoldenQuery {
  id: string;
  query: string;
  expectAnyInTop3: string[];
  mustNotOutrank?: string[];
  expectRank1?: string;
  requiresLlm?: boolean;
}

export const GOLDEN_QUERIES: GoldenQuery[] = [
  {
    id: 'G1',
    query: 'wireless listening for commuting',
    expectAnyInTop3: ['PRD-001'],
    mustNotOutrank: ['PRD-002', 'PRD-010', 'PRD-019'],
  },
  {
    id: 'G2',
    query: 'gift for someone who runs',
    expectAnyInTop3: ['PRD-004', 'PRD-008'],
    mustNotOutrank: ['PRD-006'],
  },
  {
    id: 'G3',
    query: 'morning coffee ritual',
    expectAnyInTop3: ['PRD-005'],
    mustNotOutrank: ['PRD-002'],
  },
  {
    id: 'G4',
    query: 'USB hub but smaller',
    expectAnyInTop3: ['PRD-011'],
  },
  {
    id: 'G5',
    query: 'something for my home office',
    expectAnyInTop3: ['PRD-003', 'PRD-006', 'PRD-012', 'PRD-031', 'PRD-032'],
  },
  {
    id: 'G6',
    query: 'keep my phone alive on a long trip',
    expectAnyInTop3: ['PRD-007'],
  },
  {
    id: 'G7',
    query: 'cozy night in',
    expectAnyInTop3: ['PRD-033', 'PRD-034', 'PRD-016', 'PRD-023'],
  },
  {
    id: 'G8',
    query: "running when it's dark outside",
    expectAnyInTop3: ['PRD-018'],
  },
  {
    id: 'G9',
    query: 'stay dry biking to work',
    expectAnyInTop3: ['PRD-019'],
  },
  {
    id: 'G10',
    query: 'earbudz',
    expectAnyInTop3: ['PRD-001'],
  },
  {
    id: 'G11',
    query: 'SKU-ELEC-002',
    expectAnyInTop3: ['PRD-002'],
    expectRank1: 'PRD-002',
  },
  {
    id: 'G12',
    query: 'gift under $30 for a coffee lover',
    expectAnyInTop3: ['PRD-028', 'PRD-029'],
    mustNotOutrank: ['PRD-005', 'PRD-025'],
    requiresLlm: true,
  },
  {
    id: 'G13',
    query: 'sore legs after a long run',
    expectAnyInTop3: ['PRD-035'],
  },
  {
    id: 'G14',
    query: 'slow pour coffee without a machine',
    expectAnyInTop3: ['PRD-005'],
  },
];
