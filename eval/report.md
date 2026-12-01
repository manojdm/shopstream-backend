# Search evaluation

HYBRID+LLM applies query understanding: a rewritten phrase is embedded beside the raw query, and explicit price or category limits become hard filters.

## KEYWORD

Hit@3 0.86 · MRR@10 0.78 · failing G10, G13

| query | pass | best rank | top 3                     |
| ----- | ---- | --------- | ------------------------- |
| G1    | yes  | 1         | PRD-001, PRD-019, PRD-010 |
| G2    | yes  | 1         | PRD-004, PRD-018, PRD-024 |
| G3    | yes  | 3         | PRD-028, PRD-026, PRD-005 |
| G4    | yes  | 2         | PRD-002, PRD-011, PRD-015 |
| G5    | yes  | 1         | PRD-006, PRD-012, PRD-032 |
| G6    | yes  | 1         | PRD-007, PRD-017, PRD-030 |
| G7    | yes  | 1         | PRD-023, PRD-018, PRD-033 |
| G8    | yes  | 1         | PRD-018, PRD-024, PRD-004 |
| G9    | yes  | 1         | PRD-019, PRD-006, PRD-012 |
| G10   | no   | —         | —                         |
| G11   | yes  | 1         | PRD-002                   |
| G12   | yes  | 1         | PRD-028, PRD-029, PRD-026 |
| G13   | no   | 8         | PRD-020, PRD-017, PRD-018 |
| G14   | yes  | 1         | PRD-005, PRD-025, PRD-028 |

## SEMANTIC

Hit@3 1.00 · MRR@10 1.00 · failing none

| query | pass | best rank | top 3                     |
| ----- | ---- | --------- | ------------------------- |
| G1    | yes  | 1         | PRD-001, PRD-010, PRD-009 |
| G2    | yes  | 1         | PRD-008, PRD-004, PRD-017 |
| G3    | yes  | 1         | PRD-005, PRD-029, PRD-026 |
| G4    | yes  | 1         | PRD-011, PRD-002          |
| G5    | yes  | 1         | PRD-006, PRD-032, PRD-036 |
| G6    | yes  | 1         | PRD-007, PRD-015, PRD-030 |
| G7    | yes  | 1         | PRD-023, PRD-033, PRD-034 |
| G8    | yes  | 1         | PRD-018, PRD-024, PRD-008 |
| G9    | yes  | 1         | PRD-019                   |
| G10   | yes  | 1         | PRD-001, PRD-014, PRD-009 |
| G11   | yes  | 1         | PRD-002, PRD-007, PRD-015 |
| G12   | yes  | 1         | PRD-029, PRD-028, PRD-005 |
| G13   | yes  | 1         | PRD-035, PRD-017, PRD-020 |
| G14   | yes  | 1         | PRD-005, PRD-026, PRD-025 |

## HYBRID

Hit@3 1.00 · MRR@10 0.95 · failing none

| query | pass | best rank | top 3                     |
| ----- | ---- | --------- | ------------------------- |
| G1    | yes  | 1         | PRD-001, PRD-010, PRD-009 |
| G2    | yes  | 1         | PRD-004, PRD-008, PRD-017 |
| G3    | yes  | 1         | PRD-005, PRD-029, PRD-026 |
| G4    | yes  | 1         | PRD-011, PRD-002, PRD-015 |
| G5    | yes  | 1         | PRD-006, PRD-032, PRD-012 |
| G6    | yes  | 1         | PRD-007, PRD-030, PRD-015 |
| G7    | yes  | 1         | PRD-023, PRD-033, PRD-034 |
| G8    | yes  | 1         | PRD-018, PRD-024, PRD-004 |
| G9    | yes  | 1         | PRD-019, PRD-024, PRD-017 |
| G10   | yes  | 1         | PRD-001, PRD-014, PRD-009 |
| G11   | yes  | 1         | PRD-002, PRD-007, PRD-015 |
| G12   | yes  | 1         | PRD-029, PRD-028, PRD-005 |
| G13   | yes  | 3         | PRD-017, PRD-020, PRD-035 |
| G14   | yes  | 1         | PRD-005, PRD-026, PRD-025 |

## HYBRID+LLM

Hit@3 1.00 · MRR@10 0.92 · failing none

| query | pass | best rank | top 3                     |
| ----- | ---- | --------- | ------------------------- |
| G1    | yes  | 1         | PRD-001, PRD-010, PRD-009 |
| G2    | yes  | 1         | PRD-004, PRD-008, PRD-017 |
| G3    | yes  | 1         | PRD-005, PRD-029, PRD-026 |
| G4    | yes  | 2         | PRD-002, PRD-011, PRD-015 |
| G5    | yes  | 1         | PRD-006, PRD-032, PRD-031 |
| G6    | yes  | 1         | PRD-007, PRD-015, PRD-030 |
| G7    | yes  | 1         | PRD-023, PRD-033, PRD-034 |
| G8    | yes  | 1         | PRD-018, PRD-024, PRD-004 |
| G9    | yes  | 1         | PRD-019, PRD-024, PRD-008 |
| G10   | yes  | 1         | PRD-001, PRD-014, PRD-009 |
| G11   | yes  | 1         | PRD-002, PRD-007, PRD-015 |
| G12   | yes  | 1         | PRD-029, PRD-028, PRD-027 |
| G13   | yes  | 3         | PRD-020, PRD-017, PRD-035 |
| G14   | yes  | 1         | PRD-005, PRD-025, PRD-026 |

## Tuning log

No weight or seed-description changes in this run.
