const loaders = {
  pharmacy: () => import('./pharmacy.js'),
  medical: () => import('./pharmacy.js'),
  kirana: () => import('./kirana.js'),
  grocery: () => import('./kirana.js'),
  electronics: () => import('./electronics.js'),
  garments: () => import('./garments.js'),
  footwear: () => import('./garments.js'),
  hardware: () => import('./general.js'),
  cosmetics: () => import('./general.js'),
  retail: () => import('./general.js'),
};

export async function loadStarterCatalog(storeType = 'pharmacy') {
  const loader = loaders[String(storeType).toLowerCase()] || loaders.retail;
  const module = await loader();
  return module.default;
}
