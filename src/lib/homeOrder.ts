/**
 * The running order of Home below the customer's own card, as blocks to render.
 *
 * The CMS sections come in the admin's app order (`GET /home?platform=app`,
 * seeded as: slider, meal plans, dishes, then the rest). Two blocks are not CMS
 * types and ride behind an anchor instead, so switching one section off never
 * takes an unrelated block down with it:
 *
 *  - meal boxes go straight after the dishes (or the categories, or the plans,
 *    whichever the admin left on first) — dishes always before boxes;
 *  - the delivery-coverage card goes after the first of the pitch sections.
 */
import type { AppSectionType, HomeSection } from './api/types/home';

export const MEAL_BOXES_AFTER: AppSectionType[] = ['featured_menu', 'category_showcase', 'plans'];
export const COVERAGE_AFTER: AppSectionType[] = ['testimonials', 'why_us', 'how_it_works', 'faq'];

export type HomeBlock =
  | { kind: 'section'; key: string; section: HomeSection }
  | { kind: 'meal_boxes'; key: 'meal_boxes' }
  | { kind: 'coverage'; key: 'coverage' };

function anchorOf(sections: HomeSection[], candidates: AppSectionType[]): AppSectionType | null {
  return candidates.find((type) => sections.some((s) => s.type === type)) ?? null;
}

export function homeBlocks(sections: HomeSection[]): HomeBlock[] {
  const mealBoxesAnchor = anchorOf(sections, MEAL_BOXES_AFTER);
  const coverageAnchor = anchorOf(sections, COVERAGE_AFTER);

  const blocks: HomeBlock[] = [];
  for (const section of sections) {
    blocks.push({ kind: 'section', key: section.type, section });
    if (section.type === mealBoxesAnchor) blocks.push({ kind: 'meal_boxes', key: 'meal_boxes' });
    if (section.type === coverageAnchor) blocks.push({ kind: 'coverage', key: 'coverage' });
  }

  // Every anchor switched off: the bundles still have a place.
  if (mealBoxesAnchor === null) blocks.push({ kind: 'meal_boxes', key: 'meal_boxes' });

  return blocks;
}

/** Just the order, by key — what the tests and debugging care about. */
export function homeBlockKeys(sections: HomeSection[]): string[] {
  return homeBlocks(sections).map((b) => b.key);
}
