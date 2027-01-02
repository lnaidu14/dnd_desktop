export const DEFAULT_GRID_SIZE = 100;
export const MAX_GRID_CELLS = 5000;

export function gridSizeError(size: number | string, width?: number, height?: number): string | null {
  const value = typeof size === "number" ? size : Number(size);
  if (size === "" || !Number.isSafeInteger(value) || value <= 0) {
    return "Enter a positive whole number for the grid size.";
  }
  if (width && height && Math.ceil(width / value) * Math.ceil(height / value) > MAX_GRID_CELLS) {
    return `This grid would exceed ${MAX_GRID_CELLS.toLocaleString()} cells. Increase the grid size.`;
  }
  return null;
}

export function gridExceedsLimit(rows: number, cols: number): boolean {
  return !Number.isSafeInteger(rows) || !Number.isSafeInteger(cols) ||
    rows < 0 || cols < 0 || rows * cols > MAX_GRID_CELLS;
}
