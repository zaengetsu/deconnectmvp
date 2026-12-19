import { describe, it, expect, vi, beforeEach } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route } from 'react-router-dom';
import { mockApi, signedInAs } from './http';
import { sessionStore } from '../lib/session';
import { pendingInvitation } from '../lib/pending-invitation';

vi.mock('@ionic/react', async () => {
  const actual = await vi.importActual<typeof import('@ionic/react')>('@ionic/react');
  return {
    ...actual,
    IonPage: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
    IonContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
    useIonRouter: () => ({ canGoBack: () => false, goBack: () => {}, push: () => {} }),
  };
});

import JoinFamilyPage from '../pages/public/JoinFamilyPage';
import { useAuthStore } from '../stores/auth.store';

const button = (host: HTMLElement, text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent === text)!;
const click = (el: Element) => act(async () => { (el as HTMLElement).click(); await new Promise((r) => setTimeout(r, 0)); });

async function renderPage(url: string) {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement('div');
  document.body.appendChild(host);
  let path = '';
  await act(async () => {
    createRoot(host).render(
      <MemoryRouter initialEntries={[url]}>
        <Route path="/join-family" component={JoinFamilyPage} />
        <Route path="*" render={({ location }) => { path = location.pathname; return null; }} />
      </MemoryRouter>,
    );
  });
  return { host, path: () => path };
}

describe('Rejoindre une famille', () => {
  beforeEach(() => { pendingInvitation.clear(); });

  it('pas encore connecté : le code est gardé pour après la connexion', async () => {
    useAuthStore.setState({ user: null, session: null });
    const api = mockApi({});
    const { host, path } = await renderPage('/join-family?token=ABC234');
    await click(button(host, 'Continuer'));
    expect(path()).toBe('/login');
    expect(api.list()).toEqual([]);
    expect(pendingInvitation.get()).toBe('ABC234');
  });

  it('connecté : le code est envoyé et le parent arrive sur son tableau de bord', async () => {
    await signedInAs('parent');
    useAuthStore.setState({ user: { id: 'parent-2', email: 'alex@test.fr' } as never, session: await sessionStore.get() });
    const api = mockApi({ 'POST /v1/family/invitations/accept': { ownerName: 'Camille', role: 'co_parent' } });
    pendingInvitation.save('ABC234');
    const { host, path } = await renderPage('/join-family?token=ABC234');
    await click(button(host, 'Rejoindre'));
    expect(pendingInvitation.get()).toBeNull();
    expect(api.calls[0]).toMatchObject({ body: { token: 'ABC234' } });
    expect(path()).toBe('/parent/dashboard');
  });
});
