import type { GridData } from '../grid.ts';

export const sample: GridData = {
  rows: [
    ['Order', 'Product', 'Cost', ''],
    ['', '', 'Retail', 'Bulk'],
    ['001', 'Black tea\ngift box', '40', '32'],
    ['002', 'Coffee', '', '15'],
    ['003', 'Milk', '15', '12']
  ],
  merges: [[0, 0, 2, 1], [0, 1, 2, 1], [0, 2, 1, 2]]
};
