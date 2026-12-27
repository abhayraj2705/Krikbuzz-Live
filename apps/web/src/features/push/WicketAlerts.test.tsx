import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';
import { renderWithProviders, signedIn, urlOf } from '../../test/render.tsx';
import type { PushEnv } from './alerts.ts';
import { WicketAlerts } from './WicketAlerts.tsx';

const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/abc';
const KEY = 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8';

function fakeEnv(over: Partial<{ permission: NotificationPermission; answer: NotificationPermission; registered: boolean }> = {}) {
  const { permission = 'default', answer = 'granted', registered = true } = over;
  const subscription = { endpoint: ENDPOINT, toJSON: () => ({ endpoint: ENDPOINT, keys: { p256dh: 'p', auth: 'a' } }) };
  const requestPermission = vi.fn(() => Promise.resolve(answer));
  const pushManager = { getSubscription: vi.fn(() => Promise.resolve(null)), subscribe: vi.fn<(options: PushSubscriptionOptionsInit) => Promise<typeof subscription>>(() => Promise.resolve(subscription)) };
  const env: PushEnv = {
    registration: () => Promise.resolve(registered ? ({ pushManager } as unknown as ServiceWorkerRegistration) : undefined),
    permission: () => permission,
    requestPermission,
  };
  return { env, pushManager, requestPermission };
}

let fetchMock: MockInstance<typeof fetch>;
const calls = (method: string, path: string) =>
  fetchMock.mock.calls.filter(([url, init]) => urlOf(url).endsWith(path) && (init?.method ?? 'GET') === method);

beforeEach(() => {
  fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation((url, init) => {
    const path = urlOf(url);
    if (path.endsWith('/api/push/key')) return Promise.resolve(new Response(JSON.stringify({ publicKey: KEY })));
    if (init?.method === 'DELETE') return Promise.resolve(new Response(null, { status: 204 }));
    return Promise.resolve(new Response(JSON.stringify({ matchId: 'demo', loop: 7, expiresAt: new Date().toISOString() }), { status: 201 }));
  });
});

const button = () => screen.getByRole('button', { name: /wicket alerts/i });

describe('WicketAlerts', () => {
  it('is hidden where the browser cannot receive pushes', () => {
    const { container } = renderWithProviders(<WicketAlerts matchId="demo" currentLoop={7} env={null} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('asks a visitor to log in', async () => {
    renderWithProviders(<WicketAlerts matchId="demo" currentLoop={7} env={fakeEnv().env} />);
    await userEvent.click(button());
    expect(screen.getByRole('status')).toHaveTextContent('Log in to turn on wicket alerts.');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('asks for permission, subscribes with the server key and registers for this match', async () => {
    signedIn();
    const { env, pushManager, requestPermission } = fakeEnv();
    renderWithProviders(<WicketAlerts matchId="demo" currentLoop={7} env={env} />);
    expect(button()).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(button());

    await waitFor(() => expect(button()).toHaveAttribute('aria-pressed', 'true'));
    expect(button()).toHaveTextContent('Wicket alerts on');
    expect(screen.getByRole('status')).toHaveTextContent('until this match ends');
    expect(requestPermission).toHaveBeenCalled();
    const { applicationServerKey, userVisibleOnly } = pushManager.subscribe.mock.calls[0]![0];
    expect(userVisibleOnly).toBe(true);
    expect((applicationServerKey as Uint8Array).length).toBe(65);
    const [post] = calls('POST', '/api/matches/demo/push');
    expect(JSON.parse(post![1]!.body as string)).toEqual({ subscription: { endpoint: ENDPOINT, keys: { p256dh: 'p', auth: 'a' } } });
    expect(new Headers(post![1]!.headers).get('authorization')).toBe('Bearer token-u1');
  });

  it('remembers alerts after a reload until the match ends, then shows them off', async () => {
    signedIn();
    const { env } = fakeEnv({ permission: 'granted' });
    const first = renderWithProviders(<WicketAlerts matchId="demo" currentLoop={7} env={env} />);
    await userEvent.click(button());
    await waitFor(() => expect(button()).toHaveAttribute('aria-pressed', 'true'));
    first.unmount();

    const again = renderWithProviders(<WicketAlerts matchId="demo" currentLoop={7} env={env} />);
    expect(button()).toHaveAttribute('aria-pressed', 'true');
    again.rerender(<WicketAlerts matchId="demo" currentLoop={8} env={env} />);
    expect(button()).toHaveAttribute('aria-pressed', 'false');
  });

  it('turns them off for this match', async () => {
    signedIn();
    const { env } = fakeEnv({ permission: 'granted' });
    renderWithProviders(<WicketAlerts matchId="demo" currentLoop={7} env={env} />);
    await userEvent.click(button());
    await waitFor(() => expect(button()).toHaveAttribute('aria-pressed', 'true'));
    await userEvent.click(button());
    await waitFor(() => expect(button()).toHaveAttribute('aria-pressed', 'false'));
    const [del] = calls('DELETE', '/api/matches/demo/push');
    expect(JSON.parse(del![1]!.body as string)).toEqual({ endpoint: ENDPOINT });
  });

  it('says so when notifications are blocked', async () => {
    signedIn();
    renderWithProviders(<WicketAlerts matchId="demo" currentLoop={7} env={fakeEnv({ answer: 'denied' }).env} />);
    await userEvent.click(button());
    expect(await screen.findByRole('status')).toHaveTextContent(/blocked/);
    expect(button()).toHaveAttribute('aria-pressed', 'false');
    expect(calls('POST', '/api/matches/demo/push')).toHaveLength(0);
  });

  it('says so when the app has no service worker', async () => {
    signedIn();
    renderWithProviders(<WicketAlerts matchId="demo" currentLoop={7} env={fakeEnv({ registered: false }).env} />);
    await userEvent.click(button());
    expect(await screen.findByRole('status')).toHaveTextContent(/installed/);
  });
});
