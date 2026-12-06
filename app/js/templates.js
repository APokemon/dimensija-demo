// Starting templates. VK-14, VK-21 and VK-24 are traced from the company's CAD drawings
// (www.e-dimensija.lv product sketches) and expressed as block elements.

import { makeElement as E } from './blocks.js';

const catalog = [
  {
    id: 'vk14', group: 'catalog',
    back: { hollow: true, thickness: 15, wallGlue: 23, ceilGlue: 27 },
    blocks: () => [
      E('hflat', { w: 7.85 }), E('vflat', { h: 7 }), E('chamfer', { w: 5, h: 2.5 }),
      E('cove', { w: 9.75, h: 9.7 }), E('bead', { w: 8.1, h: 16.5, b: 5.5 }),
      E('chamfer', { w: 5, h: 2.6 }), E('cove', { w: 34.7, h: 28.8 }), E('chamfer', { w: 2.6, h: 5 }),
      E('hflat', { w: 7 }), E('vflat', { h: 7.9 }),
    ],
  },
  {
    id: 'vk21', group: 'catalog',
    back: { hollow: true, thickness: 15, wallGlue: 31, ceilGlue: 24 },
    blocks: () => [
      E('hflat', { w: 9.4 }), E('vflat', { h: 9.5 }), E('hflat', { w: 7.1 }),
      E('cove', { w: 13.6, h: 16.6 }), E('vflat', { h: 5.5 }),
      E('ogee', { w: 53.6, h: 46.8, s: 0.75 }), E('vflat', { h: 4.7 }),
      E('ogee', { w: 16.3, h: 8.5, s: 0.65 }), E('vflat', { h: 8.4 }),
    ],
  },
  {
    id: 'vk24', group: 'catalog',
    back: { hollow: true, thickness: 16, wallGlue: 44, ceilGlue: 35 },
    blocks: () => [E('hflat', { w: 7.85 }), E('cove', { w: 102.15, h: 102.15 }), E('vflat', { h: 7.85 })],
  },
];

const ideas = [
  {
    id: 'classic', group: 'ideas',
    back: { hollow: true, thickness: 15, wallGlue: 28, ceilGlue: 26 },
    blocks: () => [
      E('hflat', { w: 15 }), E('vflat', { h: 8 }), E('ovolo', { w: 12, h: 10 }), E('hflat', { w: 3 }),
      E('cove', { w: 40, h: 44 }), E('vflat', { h: 3 }), E('bead', { w: 0, h: 10, b: 4 }),
      E('hflat', { w: 20 }), E('vflat', { h: 15 }),
    ],
  },
  {
    id: 'modern', group: 'ideas',
    back: { hollow: true, thickness: 15, wallGlue: 24, ceilGlue: 22 },
    blocks: () => [E('hflat', { w: 15 }), E('vflat', { h: 8 }), E('chamfer', { w: 30, h: 37 }), E('hflat', { w: 15 }), E('vflat', { h: 15 })],
  },
  {
    id: 'step', group: 'ideas',
    back: { hollow: false, thickness: 15, wallGlue: 30, ceilGlue: 30 },
    blocks: () => [
      E('hflat', { w: 16 }), E('vflat', { h: 20 }), E('hflat', { w: 18 }), E('vflat', { h: 20 }),
      E('hflat', { w: 18 }), E('vflat', { h: 20 }), E('hflat', { w: 28 }), E('vflat', { h: 20 }),
    ],
  },
  {
    id: 'ogee', group: 'ideas',
    back: { hollow: true, thickness: 15, wallGlue: 30, ceilGlue: 28 },
    blocks: () => [
      E('hflat', { w: 15 }), E('vflat', { h: 6 }), E('bead', { w: 0, h: 8, b: 3.5 }), E('hflat', { w: 3 }),
      E('ogee', { w: 55, h: 52, s: 0.7 }), E('vflat', { h: 4 }), E('ovolo', { w: 12, h: 10 }),
      E('hflat', { w: 15 }), E('vflat', { h: 20 }),
    ],
  },
  {
    id: 'led', group: 'ideas', mounting: { type: 'led', ledGap: null },
    back: { hollow: true, thickness: 15, wallGlue: 30, ceilGlue: 18 },
    blocks: () => [
      E('hflat', { w: 16 }), E('vflat', { h: 8 }), E('cove', { w: 30, h: 22 }), E('hflat', { w: 3 }),
      E('ovolo', { w: 40, h: 22 }), E('hflat', { w: 11 }), E('vflat', { h: 18 }),
    ],
  },
];

export const TEMPLATES = [...catalog, ...ideas];

export function designFromTemplate(id) {
  const t = TEMPLATES.find((x) => x.id === id) || TEMPLATES[1];
  return {
    schema: 1,
    templateId: t.id,
    mode: 'block',
    blocks: t.blocks(),
    face: null,
    mounting: { type: 'standard', ledGap: null, ...(t.mounting || {}) },
    back: { ...t.back },
  };
}
