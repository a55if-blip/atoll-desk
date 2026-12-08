export type AtollDeskRoute = 'public' | 'workspace';

/** Returns the untrusted partner workspace selector from the explicit app URL. */
export function getPartnerWorkspaceSlug(pathname: string): string | null {
  const match = pathname.trim().match(/^[/]app[/]partner[/]([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)[/]?$/i);
  return match ? match[1].toLowerCase() : null;
}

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
