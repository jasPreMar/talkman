// Whether something has a size to be seen at. Kept apart from the reading of the page so it
// can be tested without one.

const NONE = 0.5;

/**
 * Has an element nothing to show for its box? A box with no width or no height shows nothing,
 * unless the element is a shape drawn with a stroke: a straight line is as wide as its stroke,
 * and its box says it has no width at all.
 */
export function hasNoSize(width: number, height: number, stroked: boolean): boolean {
  return stroked ? width < NONE && height < NONE : width < NONE || height < NONE;
}
