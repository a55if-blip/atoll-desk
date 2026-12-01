export type AtollDeskRoute = 'public' | 'workspace';

/**
 * The platform apex is the public marketing surface. The authenticated
 * operations app is explicit at /app. Partner hosts retain their own
 * workspace at their host root.
 */
export function resolveAtollDeskRoute(hostname: string, pathname: string): AtollDeskRoute {
  const host = hostname.trim().toLowerCase().replace(/\.$/, '');
  const path = pathname.trim() || '/';
  const isPlatformMarketingHost = host === 'atolldesk.xyz' || host === 'www.atolldesk.xyz';
  const isWorkspacePath = path === '/app' || path.startsWith('/app/');
  return isPlatformMarketingHost && !isWorkspacePath ? 'public' : 'workspace';
}
