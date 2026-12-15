// Configuration publique Supabase pour la synchronisation cloud optionnelle.
// Remplissez ces deux champs (clé publique anon uniquement — jamais service_role)
// selon les instructions de supabase/README.md.

export const CLOUD_CONFIG = {
  url: 'https://zuaeuurbfrrxplgyytra.supabase.co',
  anonKey: 'sb_publishable_GlzwnUe_2nAU2VkdfdzqQw_BnMXPOQe',
  googleClientId: '466920369669-av0ojbcb6p7bo4v8amrfp5dmbjq9j1if.apps.googleusercontent.com',
  oauthRedirectUrl: 'https://planif.carnetdenotes.ca',
};

export function isCloudConfigured(cfg = CLOUD_CONFIG) {
  return Boolean(cfg && typeof cfg.url === 'string' && cfg.url.trim() && typeof cfg.anonKey === 'string' && cfg.anonKey.trim());
}
