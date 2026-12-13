// Node module hook: resolve 'cloudflare:workers' to the local stand-in.
export async function resolve(specifier, context, next) {
  if (specifier === 'cloudflare:workers') return { url: new URL('./cloudflare-workers.js', import.meta.url).href, shortCircuit: true };
  return next(specifier, context);
}
