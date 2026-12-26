import type { ChatMessage } from '@krikbuzz/contracts';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders, signedIn, urlOf } from '../../test/render.tsx';
import { addChatMessage, removeChatMessage } from './api.ts';
import { ChatPanel } from './ChatPanel.tsx';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const message = (id: string, text: string, extra: Partial<ChatMessage> = {}): ChatMessage => ({
  id,
  matchId: 'demo',
  userId: 'u9',
  name: 'Ravi',
  text,
  createdAt: '2026-12-26T10:00:00.000Z',
  ...extra,
});

/** The chat API: the list, and what a post replies. */
function api({ list = [] as ChatMessage[], post = (text: string) => json({ message: message('new', text, { userId: 'u1', name: 'Asha' }) }, 201) } = {}) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    if (urlOf(input) !== '/api/matches/demo/chat') throw new Error(`Unexpected ${urlOf(input)}`);
    if (init?.method === 'POST') return Promise.resolve(post((JSON.parse(init.body as string) as { text: string }).text));
    return Promise.resolve(json({ messages: list }));
  });
}

const renderPanel = (signInHere = true) => renderWithProviders(<ChatPanel matchId="demo" signInHere={signInHere} />);
const list = () => within(screen.getByRole('list', { name: 'Chat messages' }));
const shown = async () => within(await screen.findByRole('list', { name: 'Chat messages' }));
const box = () => screen.getByRole('textbox', { name: 'Your message' });

beforeEach(() => localStorage.clear());

describe('ChatPanel', () => {
  it('shows the chat to a visitor, with a login form to post', async () => {
    api({ list: [message('a', 'What a catch!')] });
    renderPanel();
    expect((await shown()).getByText('What a catch!')).toBeInTheDocument();
    expect(list().getByText('Ravi')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Log in' })).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Your message' })).toBeNull();
  });

  it('only points to the login form when another panel already shows one', async () => {
    api();
    renderPanel(false);
    expect(await screen.findByText('No messages yet. Say hello to the other fans.')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Log in' })).toBeNull();
    expect(screen.getByText('Log in to chat with the other fans.')).toBeInTheDocument();
  });

  it('shows skeletons while loading, then an error with a retry', async () => {
    let fail = true;
    vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
      Promise.resolve(fail ? json({ error: { code: 'INTERNAL', message: 'x' } }, 500) : json({ messages: [message('a', 'Back again')] })),
    );
    renderPanel();
    expect(screen.getByRole('status', { name: 'Loading the chat' })).toBeInTheDocument();
    expect(await screen.findByRole('alert')).toHaveTextContent('The chat did not load.');
    fail = false;
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect((await shown()).getByText('Back again')).toBeInTheDocument();
  });

  it('posts with the token, shows the message once and clears the box', async () => {
    const session = signedIn();
    const fetch = api();
    const { client } = renderPanel();
    await userEvent.type(await screen.findByRole('textbox', { name: 'Your message' }), '  Come on Mumbai  ');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect((await shown()).getByText('Come on Mumbai')).toBeInTheDocument();
    expect(list().getByText('(you)')).toBeInTheDocument();
    const init = fetch.mock.calls.find(([, i]) => i?.method === 'POST')![1]!;
    expect(JSON.parse(init.body as string)).toEqual({ text: 'Come on Mumbai' });
    expect(init.headers).toMatchObject({ authorization: `Bearer ${session.token}` });
    expect(box()).toHaveValue('');
    // The same message on the WebSocket is not shown twice.
    act(() => addChatMessage(client, 'demo', message('new', 'Come on Mumbai', { userId: 'u1', name: 'Asha' })));
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(list().getAllByText('Come on Mumbai')).toHaveLength(1);
  });

  it('keeps a blocked message in the box, with the reason, so it can be rephrased', async () => {
    signedIn();
    api({ post: () => json({ error: { code: 'MESSAGE_BLOCKED', message: 'That message was not posted: keep the chat friendly.' } }, 422) });
    renderPanel();
    await userEvent.type(await screen.findByRole('textbox', { name: 'Your message' }), 'something rude{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('keep the chat friendly');
    expect(box()).toHaveValue('something rude');
    expect(box()).toHaveAttribute('aria-invalid', 'true');
    // Editing clears the error.
    await userEvent.type(box(), '!');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says when the fan is sending too fast', async () => {
    signedIn();
    api({ post: () => json({ error: { code: 'TOO_MANY_MESSAGES', message: 'That is 5 messages in 10 seconds. Wait a moment.' } }, 429) });
    renderPanel();
    await userEvent.type(await screen.findByRole('textbox', { name: 'Your message' }), 'hi{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('5 messages in 10 seconds');
  });

  it('signs the fan out when the token is no longer accepted', async () => {
    signedIn();
    api({ post: () => json({ error: { code: 'UNAUTHENTICATED', message: 'Please log in.' } }, 401) });
    renderPanel();
    await userEvent.type(await screen.findByRole('textbox', { name: 'Your message' }), 'hi{Enter}');
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Log in' })).toBeInTheDocument());
  });

  it('does not send an empty message, and counts down near the limit', async () => {
    signedIn();
    const fetch = api();
    renderPanel();
    await screen.findByRole('textbox', { name: 'Your message' });
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
    await userEvent.type(box(), '   {Enter}');
    expect(fetch.mock.calls.filter(([, i]) => i?.method === 'POST')).toHaveLength(0);
    await userEvent.clear(box());
    await userEvent.click(box());
    await userEvent.paste('x'.repeat(250));
    expect(screen.getByText('30 characters left')).toBeInTheDocument();
  });

  it('adds live messages and removes retracted ones', async () => {
    api({ list: [message('a', 'First')] });
    const { client } = renderPanel();
    (await shown()).getByText('First');
    // React Query tells the component on a timer, so the checks wait for it.
    act(() => addChatMessage(client, 'demo', message('b', 'Second')));
    expect(await list().findByText('Second')).toBeInTheDocument();
    act(() => removeChatMessage(client, 'demo', 'a'));
    await waitFor(() => expect(list().queryByText('First')).toBeNull());
    expect(list().getAllByRole('listitem').map((li) => li.textContent)).toEqual([expect.stringContaining('Second')]);
  });
});
