export function formatDistance(meters: number): string {
  if (meters >= 1000) {
    const km = (meters / 1000).toFixed(1);
    return `${km.endsWith('.0') ? km.slice(0, -2) : km}公里`;
  }
  return `${Math.round(meters)}米`;
}

