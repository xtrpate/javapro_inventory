export function addStockPath(productId, locationId) {
  const query = new URLSearchParams({ from: 'inventory', product: productId });
  if (locationId) query.set('location', locationId);
  return '/stock-in?' + query;
}
