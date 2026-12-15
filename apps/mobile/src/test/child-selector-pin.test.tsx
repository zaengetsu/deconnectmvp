import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route } from 'react-router-dom';
import { json, mockApi, signedInAs } from './http';
import { sessionStore } from '../lib/session';

vi.mock('@ionic/react', async () => {
  const actual = await vi.importActual<typeof import('@ionic/react')>('@ionic/react');
  return {
    ...actual,
    IonPage: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
    IonContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
    IonIcon: () => <i />,
    useIonViewWillEnter: () => {},
  };
});

import ChildSelectorPage from '../pages/public/ChildSelectorPage';
import { useAuthStore } from '../stores/auth.store';

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const click = (el: Element) => act(async () => { (el as HTMLElement).click(); });
const button = (host: HTMLElement, text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === text || b.textContent?.includes(text))!;
async function typePin(host: HTMLElement, pin: string) {
  for (const d of pin) await click([...host.querySelectorAll('button')].find((b) => b.textContent === d)!);
  await click(button(host, 'OK'));
  await flush();
}

const child = (hasPin: boolean) => ({
  id: 'child-1', parentId: 'parent-1', displayName: 'Léo', age: 8, avatarUrl: null, totalPoints: 0,
  level: 1, streakDays: 0, lastActivityDate: null, deviceLinkedAt: null, isActive: true, createdAt: '2026-01-01T00:00:00Z', hasPin,
});
const childAuth = { accessToken: 'at-child', refreshToken: 'rt-child', child: { id: 'child-1', parentId: 'parent-1', displayName: 'Léo' } };

async function renderPage() {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  let path = '';
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={['/child-selector']}>
        <Route path="/child-selector" component={ChildSelectorPage} />
        <Route path="*" render={({ location }) => { path = location.pathname; return null; }} />
      </MemoryRouter>,
    );
  });
  await flush();
  return { host, path: () => path };
}

describe('Bascule vers l’espace enfant', () => {
  beforeEach(async () => {
    await signedInAs('parent');
    useAuthStore.setState({ user: { id: 'parent-1', email: 'camille@test.fr' } as never, session: await sessionStore.get() });
  });

  it('enfant sans PIN : le parent choisit le code, le confirme, puis l’espace enfant s’ouvre', async () => {
    const api = mockApi({
      'GET /v1/children': [child(false)],
      'PUT /v1/children/child-1/pin': { success: true },
      'POST /v1/auth/child/login': childAuth,
    });
    const { host, path } = await renderPage();

    await click(button(host, 'Léo'));
    expect(host.textContent).toContain('Code de Léo');
    expect(host.textContent).toContain('Choisissez un code à 4 chiffres');

    await typePin(host, '4821');
    expect(host.textContent).toContain('Tapez le même code une seconde fois');
    expect(api.list()).not.toContain('PUT /v1/children/child-1/pin');

    await typePin(host, '4821');
    expect(api.calls.find((c) => c.method === 'PUT')).toMatchObject({ path: '/v1/children/child-1/pin', body: { pin: '4821' } });
    expect(api.calls.find((c) => c.path === '/v1/auth/child/login')).toMatchObject({ body: { childId: 'child-1', pin: '4821' } });
    expect(path()).toBe('/child/home');
  });

  it('codes différents : rien n’est enregistré, on recommence', async () => {
    const api = mockApi({ 'GET /v1/children': [child(false)] });
    const { host } = await renderPage();
    await click(button(host, 'Léo'));
    await typePin(host, '1111');
    await typePin(host, '2222');
    expect(host.textContent).toContain('Les deux codes ne correspondent pas');
    expect(host.textContent).toContain('Choisissez un code à 4 chiffres');
    expect(api.list()).not.toContain('PUT /v1/children/child-1/pin');
  });

  it('enfant avec PIN : saisie directe, et « Code oublié » permet au parent d’en choisir un nouveau', async () => {
    const api = mockApi({
      'GET /v1/children': [child(true)],
      'POST /v1/auth/child/login': json(401, { code: 'PIN_INVALID', message: 'PIN incorrect' }),
    });
    const { host } = await renderPage();
    await click(button(host, 'Léo'));
    expect(host.textContent).toContain('Bonjour Léo');
    await typePin(host, '0000');
    expect(host.textContent).toContain('PIN incorrect');
    expect(api.list()).not.toContain('PUT /v1/children/child-1/pin');

    await click(button(host, 'Code oublié'));
    expect(host.textContent).toContain('Code de Léo');
  });
});
