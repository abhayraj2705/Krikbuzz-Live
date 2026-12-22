import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../test/render.tsx';
import { AuthForm } from './AuthForm.tsx';
import { useAuth } from './auth-context.ts';

const asha = { token: 'tok', user: { id: 'u1', email: 'asha@example.com', name: 'Asha', role: 'fan' } };

function Who() {
  const { user, signOut } = useAuth();
  return user ? (
    <button type="button" onClick={signOut}>
      {`Signed in as ${user.name}`}
    </button>
  ) : (
    <AuthForm />
  );
}

const renderForm = () => renderWithProviders(<Who />);

const reply = (status: number, body: unknown) =>
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify(body), { status }));

beforeEach(() => localStorage.clear());

describe('AuthForm', () => {
  it('logs in, and remembers the session across a reload', async () => {
    const fetch = reply(200, asha);
    const { unmount } = renderForm();
    await userEvent.type(screen.getByLabelText('Email'), 'asha@example.com');
    await userEvent.type(screen.getByLabelText('Password'), 'password123');
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }));

    expect(await screen.findByText('Signed in as Asha')).toBeInTheDocument();
    expect(fetch.mock.calls[0]![0]).toBe('/api/auth/login');
    expect(JSON.parse(fetch.mock.calls[0]![1]!.body as string)).toEqual({ email: 'asha@example.com', password: 'password123' });

    unmount();
    renderForm();
    expect(screen.getByText('Signed in as Asha')).toBeInTheDocument();
  });

  it('signs up with a name', async () => {
    const fetch = reply(201, asha);
    renderForm();
    await userEvent.click(screen.getByRole('button', { name: /create an account/i }));
    await userEvent.type(screen.getByLabelText('Name'), 'Asha');
    await userEvent.type(screen.getByLabelText('Email'), 'asha@example.com');
    await userEvent.type(screen.getByLabelText('Password'), 'password123');
    await userEvent.click(screen.getByRole('button', { name: 'Sign up' }));

    expect(await screen.findByText('Signed in as Asha')).toBeInTheDocument();
    expect(fetch.mock.calls[0]![0]).toBe('/api/auth/signup');
    expect(JSON.parse(fetch.mock.calls[0]![1]!.body as string)).toEqual({
      name: 'Asha',
      email: 'asha@example.com',
      password: 'password123',
    });
  });

  it("shows the server's message when login fails, and keeps what was typed", async () => {
    reply(401, { error: { code: 'BAD_CREDENTIALS', message: 'Email or password is wrong.' } });
    renderForm();
    await userEvent.type(screen.getByLabelText('Email'), 'asha@example.com');
    await userEvent.type(screen.getByLabelText('Password'), 'nope');
    await userEvent.click(screen.getByRole('button', { name: 'Log in' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Email or password is wrong.');
    expect(screen.getByLabelText('Email')).toHaveValue('asha@example.com');
  });

  it('signs out and forgets the session', async () => {
    localStorage.setItem('krikbuzz.auth', JSON.stringify(asha));
    renderForm();
    await userEvent.click(screen.getByRole('button', { name: 'Signed in as Asha' }));
    expect(screen.getByRole('button', { name: 'Log in' })).toBeInTheDocument();
    expect(localStorage.getItem('krikbuzz.auth')).toBeNull();
  });

  it('ignores a stored session it cannot read', () => {
    localStorage.setItem('krikbuzz.auth', '{not json');
    renderForm();
    expect(screen.getByRole('button', { name: 'Log in' })).toBeInTheDocument();
  });
});
