/**
 * Code d'invitation saisi avant d'être connecté : gardé le temps de se connecter ou de créer son
 * compte, puis repris par l'écran « Rejoindre une famille ». Il n'est effacé qu'une fois envoyé ou
 * abandonné : la redirection qui suit la connexion ne doit pas le faire perdre.
 */
const KEY = 'rk_pending_invitation';

export const pendingInvitation = {
  save(code: string) {
    try { localStorage.setItem(KEY, code); } catch { /* stockage indisponible */ }
  },
  get(): string | null {
    try { return localStorage.getItem(KEY); } catch { return null; }
  },
  clear() {
    try { localStorage.removeItem(KEY); } catch { /* stockage indisponible */ }
  },
};

/** Où aller après la connexion ou l'inscription : l'invitation en attente d'abord, sinon l'espace parent. */
export function afterSignIn(fallback = '/parent/dashboard'): string {
  const code = pendingInvitation.get();
  return code ? `/join-family?token=${encodeURIComponent(code)}` : fallback;
}
