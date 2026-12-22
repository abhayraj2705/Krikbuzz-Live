import type { AskReply } from '@krikbuzz/contracts';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders, signedIn, urlOf } from '../../test/render.tsx';
import { AskPanel } from './AskPanel.tsx';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const reply = (answer: string, extra: Partial<AskReply> = {}): AskReply => ({
  answer,
  refused: false,
  asOfSeq: 120,
  asOfOver: '6.4',
  via: 'ai',
  ...extra,
});

function api(answer: (question: string) => Response) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    if (urlOf(input) !== '/api/matches/demo/ask' || init?.method !== 'POST') throw new Error(`Unexpected ${urlOf(input)}`);
    const { question } = JSON.parse(init.body as string) as { question: string };
    return Promise.resolve(answer(question));
  });
}

const renderPanel = () => renderWithProviders(<AskPanel matchId="demo" />);
const answers = () => within(screen.getByRole('list', { name: 'Answers' }));

beforeEach(() => localStorage.clear());

describe('AskPanel', () => {
  it('asks a visitor to log in first', () => {
    renderPanel();
    expect(screen.getByRole('heading', { name: 'Log in' })).toBeInTheDocument();
    expect(screen.getByText(/ask about the match/i)).toBeInTheDocument();
  });

  it('only points to the login form when another panel already shows one', () => {
    renderWithProviders(<AskPanel matchId="demo" signInHere={false} />);
    expect(screen.queryByRole('heading', { name: 'Log in' })).toBeNull();
    expect(screen.getByText(/log in to ask/i)).toBeInTheDocument();
  });

  it('sends the question with the token and shows the answer, as of its over', async () => {
    const session = signedIn();
    const fetch = api(() => json(reply('Chennai Comets are 40/0 after 6.4 overs, chasing 139.')));
    renderPanel();
    await userEvent.type(screen.getByRole('textbox', { name: 'Your question' }), '  score?  ');
    await userEvent.click(screen.getByRole('button', { name: 'Ask' }));

    expect(await answers().findByText('Chennai Comets are 40/0 after 6.4 overs, chasing 139.')).toBeInTheDocument();
    expect(answers().getByText('score?')).toBeInTheDocument();
    expect(answers().getByText('As of over 6.4')).toBeInTheDocument();
    const init = fetch.mock.calls[0]![1]!;
    expect(JSON.parse(init.body as string)).toEqual({ question: 'score?' });
    expect(init.headers).toMatchObject({ authorization: `Bearer ${session.token}` });
    expect(screen.getByRole('textbox', { name: 'Your question' })).toHaveValue('');
  });

  it('asks a suggested question in one tap, newest answer first', async () => {
    signedIn();
    api((q) => json(reply(`Answer to ${q}`)));
    renderPanel();
    await userEvent.click(screen.getByRole('button', { name: "What's the score?" }));
    await answers().findByText("Answer to What's the score?");
    await userEvent.click(screen.getByRole('button', { name: 'Who is bowling?' }));
    await answers().findByText('Answer to Who is bowling?');
    const items = answers().getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('Who is bowling?');
    expect(items[1]).toHaveTextContent("What's the score?");
  });

  it('shows a refusal plainly, without an over stamp', async () => {
    signedIn();
    api(() => json(reply('I could not find that player in this match.', { refused: true, reason: 'unknown_player' })));
    renderPanel();
    await userEvent.type(screen.getByRole('textbox', { name: 'Your question' }), 'How is Tendulkar?{Enter}');
    expect(await answers().findByText('I could not find that player in this match.')).toBeInTheDocument();
    expect(answers().queryByText(/As of over/)).toBeNull();
  });

  it('says when the fan has asked too much', async () => {
    signedIn();
    api(() => json({ error: { code: 'TOO_MANY_QUESTIONS', message: 'That is 30 questions this minute. Try again shortly.' } }, 429));
    renderPanel();
    await userEvent.type(screen.getByRole('textbox', { name: 'Your question' }), 'score?{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('That is 30 questions this minute.');
  });

  it('signs the fan out when the token is no longer accepted', async () => {
    signedIn();
    api(() => json({ error: { code: 'UNAUTHENTICATED', message: 'Please log in.' } }, 401));
    renderPanel();
    await userEvent.type(screen.getByRole('textbox', { name: 'Your question' }), 'score?{Enter}');
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Log in' })).toBeInTheDocument());
  });

  it('does not send an empty question', async () => {
    signedIn();
    const fetch = api(() => json(reply('x')));
    renderPanel();
    expect(screen.getByRole('button', { name: 'Ask' })).toBeDisabled();
    await userEvent.type(screen.getByRole('textbox', { name: 'Your question' }), '   {Enter}');
    expect(fetch).not.toHaveBeenCalled();
  });
});
